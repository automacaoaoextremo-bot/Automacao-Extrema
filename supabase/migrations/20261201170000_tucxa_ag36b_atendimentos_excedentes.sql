-- AG36B: authorized excess appointments; no normal capacity changes.
-- Apply after AG31, AG33, AG34 and AG36A. Transactional, fail closed on unknown RPC definitions.
BEGIN;

CREATE TABLE IF NOT EXISTS public.oh_tucxa_pilot_excess_authorizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  appointment_id uuid NOT NULL,
  entity_id uuid NOT NULL,
  appointment_date date NOT NULL,
  actor_person_id uuid NOT NULL,
  actor_role text NOT NULL CHECK (actor_role IN ('recepcao','coordenacao')),
  operation text NOT NULL CHECK (operation IN ('book','change-entity','change-entity-bulk','reschedule')),
  capacity integer NOT NULL CHECK (capacity > 0),
  booked_before integer NOT NULL CHECK (booked_before >= capacity),
  booked_after integer NOT NULL CHECK (booked_after = booked_before + 1),
  reason text,
  authorized_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.oh_tucxa_pilot_excess_authorizations ADD COLUMN IF NOT EXISTS reason text;
CREATE INDEX IF NOT EXISTS idx_tucxa_ag36b_excess_org_date ON public.oh_tucxa_pilot_excess_authorizations(organization_id, appointment_date, entity_id);
CREATE INDEX IF NOT EXISTS idx_tucxa_ag36b_excess_appointment ON public.oh_tucxa_pilot_excess_authorizations(appointment_id);
ALTER TABLE public.oh_tucxa_pilot_excess_authorizations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.oh_tucxa_pilot_excess_authorizations FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.oh_tucxa_pilot_excess_authorizations TO service_role;

-- Only the approved profile of the latest active membership; never inspect pending updates.
CREATE OR REPLACE FUNCTION public.tucxa_ag36b_approved_role(p_org uuid, p_actor uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $role$
DECLARE v_profile jsonb; v_role text; v_status text;
BEGIN
  SELECT m.agenda_viva_profile,m.status INTO v_profile,v_status
  FROM public.oh_memberships m JOIN public.oh_people p
    ON p.id=m.person_id AND p.organization_id=m.organization_id
  JOIN public.oh_organizations o ON o.id=m.organization_id
  WHERE m.organization_id=p_org AND m.person_id=p_actor AND m.active=true
    AND p.active=true AND p.auth_user_id IS NOT NULL AND o.slug='tucxa'
  ORDER BY m.updated_at DESC, m.id DESC LIMIT 1 FOR SHARE OF m,p;
  IF NOT FOUND OR lower(trim(coalesce(v_status,'')))<>'ativo' THEN RETURN NULL; END IF;
  SELECT r.slug INTO v_role FROM public.oh_roles r
  WHERE r.organization_id=p_org AND r.active=true AND r.slug IN ('recepcao','coordenacao')
    AND ((CASE WHEN jsonb_typeof(v_profile->'functionSlugs')='array' THEN v_profile->'functionSlugs' ELSE '[]'::jsonb END) ? r.slug
      OR EXISTS (SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(v_profile->'selectedFunctions')='array' THEN v_profile->'selectedFunctions' ELSE '[]'::jsonb END) f WHERE f->>'slug'=r.slug))
  ORDER BY CASE r.slug WHEN 'recepcao' THEN 0 ELSE 1 END, r.id LIMIT 1 FOR SHARE OF r;
  RETURN v_role;
END;
$role$;
REVOKE ALL ON FUNCTION public.tucxa_ag36b_approved_role(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE TABLE IF NOT EXISTS public.oh_tucxa_ag36b_consumed_confirmations (
  nonce text PRIMARY KEY CHECK (nonce ~ '^[a-f0-9]{64}$'),
  consumed_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.oh_tucxa_ag36b_consumed_confirmations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.oh_tucxa_ag36b_consumed_confirmations FROM PUBLIC,anon,authenticated,service_role;

-- Must execute under the same target entity/date advisory lock as the legacy RPCs.
-- A stale confirmation cannot authorize more excess appointments than actually confirmed.
CREATE OR REPLACE FUNCTION public.tucxa_ag36b_check_excess(p_role text,p_capacity integer,p_booked integer,p_moving integer,p_max_excess integer,p_entity uuid,p_date date,p_nonce text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $check$
DECLARE v_excess integer;
BEGIN
  IF p_role IS NULL OR p_role NOT IN ('recepcao','coordenacao') THEN RAISE EXCEPTION 'AG36B_FORBIDDEN'; END IF;
  IF p_max_excess IS NULL OR p_max_excess<0 OR p_max_excess>1500 THEN RAISE EXCEPTION 'AG36B_INVALID_CONFIRMATION'; END IF;
  v_excess := greatest(0,p_moving-greatest(0,p_capacity-p_booked));
  IF v_excess>p_max_excess THEN
    RAISE EXCEPTION USING MESSAGE='AG36B_EXCESS_CONFIRMATION_REQUIRED',
      DETAIL=jsonb_build_object('required',v_excess,'capacity',p_capacity,'booked',p_booked,'moving',p_moving,'entityId',p_entity,'date',p_date,'role',p_role)::text;
  END IF;
  IF p_max_excess>0 THEN
    IF p_nonce IS NULL OR p_nonce !~ '^[a-f0-9]{64}$' THEN RAISE EXCEPTION 'AG36B_INVALID_CONFIRMATION'; END IF;
    INSERT INTO public.oh_tucxa_ag36b_consumed_confirmations(nonce) VALUES(p_nonce) ON CONFLICT DO NOTHING;
    IF NOT FOUND THEN RAISE EXCEPTION 'AG36B_CONFIRMATION_ALREADY_USED'; END IF;
  END IF;
END;
$check$;
REVOKE ALL ON FUNCTION public.tucxa_ag36b_check_excess(text,integer,integer,integer,integer,uuid,date,text) FROM PUBLIC,anon,authenticated,service_role;

-- Historical audit is append-only for the app. The current marker follows the destination.
CREATE OR REPLACE FUNCTION public.tucxa_ag36b_record_excess(p_org uuid,p_appointment uuid,p_entity uuid,p_date date,p_actor uuid,p_role text,p_operation text,p_capacity integer,p_booked integer,p_reason text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $audit$
DECLARE v_id uuid;
BEGIN
  IF p_booked<p_capacity THEN RETURN; END IF;
  INSERT INTO public.oh_tucxa_pilot_excess_authorizations(organization_id,appointment_id,entity_id,appointment_date,actor_person_id,actor_role,operation,capacity,booked_before,booked_after,reason)
  VALUES(p_org,p_appointment,p_entity,p_date,p_actor,p_role,p_operation,p_capacity,p_booked,p_booked+1,nullif(trim(p_reason),'')) RETURNING id INTO v_id;
  UPDATE public.oh_consulente_appointments a
    SET metadata=coalesce(a.metadata,'{}'::jsonb)||jsonb_build_object('ag36bExcess',jsonb_build_object('authorizationId',v_id,'role',p_role,'entityId',p_entity,'date',p_date)),updated_at=now()
  WHERE a.organization_id=p_org AND a.id=p_appointment AND a.entity_id=p_entity AND a.appointment_date=p_date;
  IF NOT FOUND THEN RAISE EXCEPTION 'AG36B_AUDIT_TARGET_CHANGED'; END IF;
END;
$audit$;
REVOKE ALL ON FUNCTION public.tucxa_ag36b_record_excess(uuid,uuid,uuid,date,uuid,text,text,integer,integer,text) FROM PUBLIC,anon,authenticated,service_role;

-- Do not carry a former destination's marker to a new date or entity. The audit stays intact.
CREATE OR REPLACE FUNCTION public.tucxa_ag36b_clear_old_marker()
RETURNS trigger LANGUAGE plpgsql SET search_path=public,pg_temp AS $clear$
BEGIN
  IF OLD.entity_id IS DISTINCT FROM NEW.entity_id OR OLD.appointment_date IS DISTINCT FROM NEW.appointment_date THEN
    NEW.metadata := coalesce(NEW.metadata,'{}'::jsonb)-'ag36bExcess';
  END IF;
  RETURN NEW;
END;
$clear$;
REVOKE ALL ON FUNCTION public.tucxa_ag36b_clear_old_marker() FROM PUBLIC,anon,authenticated,service_role;
DROP TRIGGER IF EXISTS trg_tucxa_ag36b_clear_old_marker ON public.oh_consulente_appointments;
CREATE TRIGGER trg_tucxa_ag36b_clear_old_marker BEFORE UPDATE OF entity_id,appointment_date ON public.oh_consulente_appointments
FOR EACH ROW EXECUTE FUNCTION public.tucxa_ag36b_clear_old_marker();

-- AG36B: close legacy range/null-capacity bypasses for NEW available TUCXA overrides.
CREATE OR REPLACE FUNCTION public.tucxa_ag36a_guard_extraordinary_date()
RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
DECLARE v_weekday text; v_occurrence integer;
BEGIN
  IF NOT NEW.available THEN RETURN NEW; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.oh_organizations WHERE id=NEW.organization_id AND slug='tucxa') THEN RETURN NEW; END IF;
  IF NEW.capacity IS NULL OR NEW.starts_on <> NEW.ends_on THEN RAISE EXCEPTION 'AG36_EXTRAORDINARY_DATE_NOT_ALLOWED'; END IF;
  v_weekday := CASE EXTRACT(ISODOW FROM NEW.starts_on) WHEN 1 THEN 'segunda' WHEN 2 THEN 'terca' ELSE '' END;
  v_occurrence := (EXTRACT(DAY FROM NEW.starts_on)::integer-1)/7+1;
  PERFORM pg_advisory_xact_lock(hashtextextended(concat_ws(':','ag36a',NEW.organization_id::text,NEW.entity_id::text,NEW.starts_on::text),0));
  IF v_weekday='' OR v_occurrence>4 OR EXISTS (
    SELECT 1 FROM public.oh_tucxa_pilot_entity_schedule s WHERE s.organization_id=NEW.organization_id
    AND s.entity_id=NEW.entity_id AND s.active AND s.weekday=v_weekday AND s.month_occurrence=v_occurrence
  ) OR EXISTS (
    SELECT 1 FROM public.oh_tucxa_pilot_entity_overrides o WHERE o.organization_id=NEW.organization_id
    AND o.entity_id=NEW.entity_id AND o.id IS DISTINCT FROM NEW.id AND NEW.starts_on BETWEEN o.starts_on AND o.ends_on
  ) THEN RAISE EXCEPTION 'AG36_EXTRAORDINARY_DATE_NOT_ALLOWED'; END IF;
  RETURN NEW;
END; $$;

-- Verify source RPC body against the received migrations, including AG33. Never overwrite divergent production logic.
DO $verify$
BEGIN
  IF (SELECT md5(btrim(replace(prosrc,chr(13),''), chr(32)||chr(9)||chr(10))) FROM pg_proc WHERE oid=to_regprocedure('public.oh_tucxa_pilot_reserve_appointment(uuid,uuid,uuid,date,uuid,text,text,text,text,text,text,timestamptz,text)')) IS DISTINCT FROM '99948a3f28f63ee1cd303f1b22a36afc' THEN
    RAISE EXCEPTION 'AG36B: installed RPC differs: oh_tucxa_pilot_reserve_appointment';
  END IF;
  IF (SELECT md5(btrim(replace(prosrc,chr(13),''), chr(32)||chr(9)||chr(10))) FROM pg_proc WHERE oid=to_regprocedure('public.oh_tucxa_change_appointment_entity(uuid,uuid[],uuid,uuid,text,text,text,text,text)')) IS DISTINCT FROM '54035d0483ee2b3b0edbc62d377e8355' THEN
    RAISE EXCEPTION 'AG36B: installed RPC differs: oh_tucxa_change_appointment_entity';
  END IF;
  IF (SELECT md5(btrim(replace(prosrc,chr(13),''), chr(32)||chr(9)||chr(10))) FROM pg_proc WHERE oid=to_regprocedure('public.oh_tucxa_pilot_reschedule_appointment(uuid,uuid,uuid,uuid,date,text,timestamptz)')) IS DISTINCT FROM 'dc647af818fa44c11cbec6a4bf62abda' THEN
    RAISE EXCEPTION 'AG36B: installed RPC differs: oh_tucxa_pilot_reschedule_appointment';
  END IF;
END;
$verify$;

create or replace function public.oh_tucxa_ag36b_reserve_appointment(
  p_organization_id uuid,
  p_person_id uuid,
  p_entity_id uuid,
  p_appointment_date date,
  p_scheduled_by_person_id uuid,
  p_booking_channel text,
  p_consulente_name text,
  p_whatsapp text,
  p_email text,
  p_notes text,
  p_confirmation_token_hash text,
  p_confirmation_expires_at timestamptz,
  p_appointment_time text default '20:00',
  p_max_excess integer default 0,
  p_confirmation_nonce text default null
)
returns table (
  appointment_id uuid,
  confirmed_order integer,
  confirmed_capacity integer,
  confirmed_status text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_authorizer_role text;
  v_weekday text;
  v_occurrence integer;
  v_capacity integer;
  v_available boolean := true;
  v_override_available boolean;
  v_override_capacity integer;
  v_booked integer := 0;
  v_order integer := 1;
  v_id uuid;
  v_allows_same_day boolean := false;
  v_existing_count integer := 0;
  v_existing_authorized boolean := false;
begin
  v_authorizer_role := public.tucxa_ag36b_approved_role(p_organization_id,p_scheduled_by_person_id);
  IF v_authorizer_role IS NULL THEN RAISE EXCEPTION 'AG36B_FORBIDDEN'; END IF;
  if p_organization_id is null or p_entity_id is null or p_appointment_date is null then
    raise exception using message = 'INVALID_APPOINTMENT_CONTEXT';
  end if;

  v_weekday := case extract(isodow from p_appointment_date)
    when 1 then 'segunda'
    when 2 then 'terca'
    else ''
  end;
  v_occurrence := ((extract(day from p_appointment_date)::integer - 1) / 7) + 1;

  if v_weekday = '' then
    raise exception using message = 'PILOT_DATE_NOT_ALLOWED';
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended(
      concat_ws(':', p_organization_id::text, p_entity_id::text, p_appointment_date::text),
      0
    )
  );

  select greatest(1, coalesce(schedule.default_capacity, entity.daily_capacity, 4))
    into v_capacity
  from public.oh_spiritual_entities entity
  left join public.oh_tucxa_pilot_entity_schedule schedule
    on schedule.organization_id=entity.organization_id and schedule.entity_id=entity.id
    and schedule.weekday=v_weekday and schedule.month_occurrence=v_occurrence and schedule.active=true
  where entity.organization_id=p_organization_id and entity.id=p_entity_id
    and entity.active=true and entity.appointment_enabled=true
    and (schedule.entity_id is not null or exists (
      select 1 from public.oh_tucxa_pilot_entity_overrides special
      where special.organization_id=p_organization_id and special.entity_id=p_entity_id
        and special.available=true and p_appointment_date between special.starts_on and special.ends_on))
  limit 1;

  if v_capacity is null then
    raise exception using message = 'PILOT_ENTITY_NOT_SCHEDULED';
  end if;

  select override.available, override.capacity
    into v_override_available, v_override_capacity
  from public.oh_tucxa_pilot_entity_overrides override
  where override.organization_id = p_organization_id
    and override.entity_id = p_entity_id
    and p_appointment_date between override.starts_on and override.ends_on
  order by override.created_at desc
  limit 1;

  if found then
    v_available := coalesce(v_override_available, true);
    v_capacity := greatest(1, coalesce(v_override_capacity, v_capacity));
  end if;

  if coalesce(v_available, true) is not true then
    raise exception using message = 'PILOT_ENTITY_SUSPENDED';
  end if;

  -- AG31: a flag permite combinar esta Entidade com OUTRA no mesmo dia.
  -- Nunca permite duas reservas na propria Entidade nem uma terceira reserva.
  -- A ordem das reservas nao influencia a permissao.
  select coalesce(e.pilot_allows_same_day_booking,false) into v_allows_same_day
  from public.oh_spiritual_entities e
  where e.organization_id=p_organization_id and e.id=p_entity_id;
  if p_person_id is not null then
    perform pg_advisory_xact_lock(hashtextextended(
      concat_ws(':','ag24',p_organization_id::text,p_person_id::text,p_appointment_date::text),0));
    if exists (select 1 from public.oh_consulente_appointments a
       where a.organization_id=p_organization_id and a.person_id=p_person_id
       and a.appointment_date=p_appointment_date and a.entity_id=p_entity_id
       and a.status in ('solicitado','confirmado','aprovado','presente','concluido')) then
      raise exception using message='PILOT_DUPLICATE_SAME_ENTITY',errcode='23505';
    end if;
    select count(*), coalesce(bool_or(coalesce(e.pilot_allows_same_day_booking,false)),false)
      into v_existing_count, v_existing_authorized
    from public.oh_consulente_appointments a
    left join public.oh_spiritual_entities e
      on e.organization_id=a.organization_id and e.id=a.entity_id
    where a.organization_id=p_organization_id and a.person_id=p_person_id
      and a.appointment_date=p_appointment_date
      and a.status in ('solicitado','confirmado','aprovado','presente','concluido');
    if v_existing_count >= 2 then
      raise exception using message='PILOT_MAX_TWO_PERSON_DATE',errcode='23505';
    end if;
    if v_existing_count > 0 and not (v_allows_same_day or v_existing_authorized) then
      raise exception using message='PILOT_DUPLICATE_PERSON_DATE',errcode='23505';
    end if;
    -- Protecao de servidor tambem na RPC. Restricao de Cavalinho nao e
    -- removida pela autorizacao individual de Filho da Corrente.
    if exists (select 1 from public.oh_person_entity_links l
       where l.organization_id=p_organization_id and l.person_id=p_person_id and l.active=true) then
      raise exception using message='PILOT_ENTITY_PERSON_NOT_ALLOWED',errcode='23514';
    end if;
    if exists (select 1 from public.oh_memberships mm
        join public.oh_roles rr on rr.id=mm.role_id and rr.organization_id=mm.organization_id
       where mm.organization_id=p_organization_id and mm.person_id=p_person_id
         and mm.active=true and mm.status in ('ativo','active')
         and (rr.slug in ('filho-da-corrente','filho-corrente')
           or lower(mm.agenda_viva_profile::text) like '%filho-da-corrente%'))
        and not exists (select 1 from public.oh_tucxa_pilot_person_preferences pf
          where pf.organization_id=p_organization_id and pf.person_id=p_person_id
            and pf.allow_filho_corrente_booking=true) then
      raise exception using message='PILOT_FDC_NOT_ALLOWED',errcode='23514';
    end if;
  end if;

  select count(*)::integer
    into v_booked
  from public.oh_consulente_appointments appointment
  where appointment.organization_id = p_organization_id
    and appointment.entity_id = p_entity_id
    and appointment.appointment_date = p_appointment_date
    and appointment.status in ('solicitado','confirmado','aprovado','presente','concluido');

  PERFORM public.tucxa_ag36b_check_excess(v_authorizer_role,v_capacity,v_booked,1,p_max_excess,p_entity_id,p_appointment_date,p_confirmation_nonce);

  select coalesce(max(
    case
      when coalesce(appointment.metadata->>'order', '') ~ '^[0-9]+$'
        then (appointment.metadata->>'order')::integer
      else 0
    end
  ), 0) + 1
    into v_order
  from public.oh_consulente_appointments appointment
  where appointment.organization_id = p_organization_id
    and appointment.entity_id = p_entity_id
    and appointment.appointment_date = p_appointment_date;

  insert into public.oh_consulente_appointments (
    organization_id, person_id, entity_id, scheduled_by_person_id,
    consulente_name, whatsapp, email, appointment_date, appointment_time,
    status, booking_channel, notes, confirmation_status,
    confirmation_token_hash, confirmation_expires_at, metadata
  ) values (
    p_organization_id, p_person_id, p_entity_id, p_scheduled_by_person_id,
    coalesce(nullif(trim(p_consulente_name), ''), 'Filho de Fora/Consulente'),
    nullif(trim(coalesce(p_whatsapp, '')), ''),
    nullif(trim(coalesce(p_email, '')), ''),
    p_appointment_date,
    coalesce(nullif(trim(p_appointment_time), ''), '20:00'),
    'solicitado',
    coalesce(nullif(trim(p_booking_channel), ''), 'piloto'),
    nullif(trim(coalesce(p_notes, '')), ''),
    'pending',
    nullif(trim(coalesce(p_confirmation_token_hash, '')), ''),
    p_confirmation_expires_at,
    jsonb_build_object(
      'pilot', true,
      'order', v_order,
      'confirmed_order', v_order,
      'pilot_month_occurrence', v_occurrence,
      'pilot_weekday', v_weekday
    )
  ) returning id into v_id;

  PERFORM public.tucxa_ag36b_record_excess(p_organization_id,v_id,p_entity_id,p_appointment_date,p_scheduled_by_person_id,v_authorizer_role,'book',v_capacity,v_booked);
  return query
  select v_id, v_order, greatest(1, v_capacity), 'solicitado'::text;
end;
$$;
REVOKE ALL ON FUNCTION public.oh_tucxa_ag36b_reserve_appointment(uuid,uuid,uuid,date,uuid,text,text,text,text,text,text,timestamptz,text,integer,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.oh_tucxa_ag36b_reserve_appointment(uuid,uuid,uuid,date,uuid,text,text,text,text,text,text,timestamptz,text,integer,text) TO service_role;

create or replace function public.oh_tucxa_ag36b_change_entity(
  p_organization_id uuid,
  p_appointment_ids uuid[],
  p_new_entity_id uuid,
  p_changed_by_person_id uuid,
  p_reason text,
  p_change_mode text default 'individual',
  p_attachment_path text default null,
  p_attachment_name text default null,
  p_attachment_type text default null,
  p_max_excess integer default 0,
  p_confirmation_nonce text default null
)
returns table (appointment_id uuid, previous_entity_id uuid, new_entity_id uuid)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_authorizer_role text;
  v_date date;
  v_weekday text;
  v_occurrence integer;
  v_capacity integer;
  v_override_available boolean;
  v_override_capacity integer;
  v_existing integer;
  v_moving integer;
  v_active_moving integer;
  v_active_moved integer := 0;
  v_next_order integer;
  v_row record;
begin
  v_authorizer_role := public.tucxa_ag36b_approved_role(p_organization_id,p_changed_by_person_id);
  IF v_authorizer_role IS NULL THEN RAISE EXCEPTION 'AG36B_FORBIDDEN'; END IF;
  if p_organization_id is null or p_new_entity_id is null
     or coalesce(array_length(p_appointment_ids, 1), 0) = 0 then
    raise exception using message = 'INVALID_APPOINTMENT_CONTEXT';
  end if;

  if nullif(trim(coalesce(p_reason, '')), '') is null then
    raise exception using message = 'CHANGE_REASON_REQUIRED';
  end if;

  if coalesce(p_change_mode, '') not in ('individual', 'bulk') then
    raise exception using message = 'INVALID_CHANGE_MODE';
  end if;

  -- Lock the source set before using the date and row count. Deadlocks rollback the operation.
  PERFORM 1 FROM public.oh_consulente_appointments a
    WHERE a.organization_id=p_organization_id AND a.id=ANY(p_appointment_ids) ORDER BY a.id FOR UPDATE;
  select min(a.appointment_date), count(*)::integer
    into v_date, v_moving
  from public.oh_consulente_appointments a
  where a.organization_id = p_organization_id
    and a.id = any(p_appointment_ids)
    and a.status <> 'cancelado';

  if v_moving <> array_length(p_appointment_ids, 1) then
    raise exception using message = 'APPOINTMENT_NOT_FOUND';
  end if;

  if exists (
    select 1
    from public.oh_consulente_appointments a
    where a.organization_id = p_organization_id
      and a.id = any(p_appointment_ids)
      and a.appointment_date <> v_date
  ) then
    raise exception using message = 'MULTIPLE_DATES_NOT_ALLOWED';
  end if;

  if exists (
    select 1
    from public.oh_consulente_appointments a
    where a.organization_id = p_organization_id
      and a.id = any(p_appointment_ids)
      and a.entity_id = p_new_entity_id
  ) then
    raise exception using message = 'SAME_ENTITY_NOT_ALLOWED';
  end if;

  v_weekday := case extract(isodow from v_date)
    when 1 then 'segunda'
    when 2 then 'terca'
    else ''
  end;
  v_occurrence := ((extract(day from v_date)::integer - 1) / 7) + 1;
  IF v_weekday='' OR v_occurrence>4 THEN RAISE EXCEPTION 'PILOT_DATE_NOT_ALLOWED'; END IF;

  perform pg_advisory_xact_lock(
    hashtextextended(concat_ws(':', p_organization_id::text, p_new_entity_id::text, v_date::text), 0)
  );

  select greatest(1, coalesce(s.default_capacity, e.daily_capacity, 4))
    into v_capacity
  from public.oh_spiritual_entities e
  left join public.oh_tucxa_pilot_entity_schedule s on s.organization_id=e.organization_id and s.entity_id=e.id
    and s.weekday=v_weekday and s.month_occurrence=v_occurrence and s.active=true
  where e.organization_id=p_organization_id and e.id=p_new_entity_id and e.active=true and e.appointment_enabled=true
    and (s.entity_id is not null or exists (select 1 from public.oh_tucxa_pilot_entity_overrides o
      where o.organization_id=p_organization_id and o.entity_id=p_new_entity_id and o.available=true and v_date between o.starts_on and o.ends_on))
  limit 1;

  if v_capacity is null then
    raise exception using message = 'PILOT_ENTITY_NOT_SCHEDULED';
  end if;

  select o.available, o.capacity
    into v_override_available, v_override_capacity
  from public.oh_tucxa_pilot_entity_overrides o
  where o.organization_id = p_organization_id
    and o.entity_id = p_new_entity_id
    and v_date between o.starts_on and o.ends_on
  order by o.created_at desc
  limit 1;

  if found then
    if coalesce(v_override_available, true) is not true then
      raise exception using message = 'PILOT_ENTITY_SUSPENDED';
    end if;
    v_capacity := greatest(1, coalesce(v_override_capacity, v_capacity));
  end if;

  select count(*)::integer
    into v_existing
  from public.oh_consulente_appointments a
  where a.organization_id = p_organization_id
    and a.entity_id = p_new_entity_id
    and a.appointment_date = v_date
    and a.status in ('solicitado', 'confirmado', 'aprovado', 'presente', 'concluido')
    and not (a.id = any(p_appointment_ids));

  SELECT count(*)::integer INTO v_active_moving FROM public.oh_consulente_appointments a
  WHERE a.organization_id=p_organization_id AND a.id=ANY(p_appointment_ids)
    AND a.status IN ('solicitado','confirmado','aprovado','presente','concluido');
  PERFORM public.tucxa_ag36b_check_excess(v_authorizer_role,v_capacity,v_existing,v_active_moving,p_max_excess,p_new_entity_id,v_date,p_confirmation_nonce);

  IF EXISTS (
    SELECT 1 FROM public.oh_consulente_appointments a JOIN public.oh_spiritual_entities e ON e.id=a.entity_id AND e.organization_id=a.organization_id
    WHERE a.organization_id=p_organization_id AND a.id=ANY(p_appointment_ids)
      AND coalesce(a.metadata->'firstTimeClassificationCorrected','false'::jsonb)<>'true'::jsonb
      AND (a.metadata->'firstTimeAppointment'='true'::jsonb OR a.metadata->'firstTimeIndicatorActive'='true'::jsonb
        OR lower(coalesce(e.slug,'')||' '||coalesce(e.name,'')) ~ '(^|[[:space:]-])primeira[[:space:]-]+vez($|[[:space:]-])')
  ) AND NOT EXISTS (SELECT 1 FROM public.oh_spiritual_entities e WHERE e.organization_id=p_organization_id AND e.id=p_new_entity_id AND e.pilot_accepts_first_time_transfers IS TRUE)
  THEN RAISE EXCEPTION 'AG36B_FIRST_TIME_DESTINATION_FORBIDDEN'; END IF;
  -- A ordem da Entidade de origem não acompanha o agendamento para o destino.
  -- O advisory lock acima torna este cálculo e as atualizações atômicos para
  -- organização + Entidade + data, inclusive em trocas simultâneas.
  select coalesce(max(
    case
      when coalesce(a.metadata->>'order', '') ~ '^[0-9]+$'
        then (a.metadata->>'order')::integer
      else 0
    end
  ), 0) + 1
    into v_next_order
  from public.oh_consulente_appointments a
  where a.organization_id = p_organization_id
    and a.entity_id = p_new_entity_id
    and a.appointment_date = v_date
    and a.status in ('solicitado', 'confirmado', 'aprovado', 'presente', 'concluido')
    and not (a.id = any(p_appointment_ids));

  -- Bloqueia e processa cada agendamento dentro da mesma transação da função.
  -- O RETURN NEXT usa explicitamente as variáveis de saída e evita o
  -- RETURNING ambíguo da implementação anterior.
  for v_row in
    select
      a.id,
      a.entity_id as old_entity_id,
      a.status as old_status,
      e.name as old_entity_name,
      (coalesce(a.metadata->'firstTimeClassificationCorrected','false'::jsonb)<>'true'::jsonb AND coalesce(a.metadata->'firstTimeAppointment','false'::jsonb)<>'true'::jsonb
       AND (a.metadata->'firstTimeIndicatorActive'='true'::jsonb OR lower(coalesce(e.slug,'')||' '||coalesce(e.name,'')) ~ '(^|[[:space:]-])primeira[[:space:]-]+vez($|[[:space:]-])')) as mark_first_time,
      case
        when coalesce(a.metadata->>'order', '') ~ '^[0-9]+$'
          then (a.metadata->>'order')::integer
        else 2147483647
      end as old_order
    from public.oh_consulente_appointments a
    left join public.oh_spiritual_entities e on e.id=a.entity_id and e.organization_id=a.organization_id
    where a.organization_id = p_organization_id
      and a.id = any(p_appointment_ids)
    order by old_order, a.created_at, a.id
    for update of a
  loop
    update public.oh_consulente_appointments a
       set entity_id = p_new_entity_id,
           metadata = coalesce(a.metadata, '{}'::jsonb) || jsonb_build_object(
             'order', v_next_order,
             'confirmed_order', v_next_order,
             'changedEntityAt', now(),
             'changedEntityByPersonId', p_changed_by_person_id,
             'changedEntityReason', trim(p_reason),
             'changedEntityMode', p_change_mode
           ) || CASE WHEN v_row.mark_first_time THEN jsonb_build_object('firstTimeAppointment',true,'firstTimeIndicatorActive',true,
             'firstTimeOriginalEntityId',v_row.old_entity_id,'firstTimeOriginalEntityName',coalesce(v_row.old_entity_name,'Primeira Vez'),
             'firstTimeMarkedAt',coalesce(a.metadata->>'firstTimeMarkedAt',now()::text)) ELSE '{}'::jsonb END,
           updated_at = now()
     where a.id = v_row.id
       and a.organization_id = p_organization_id;

    insert into public.oh_tucxa_appointment_entity_changes (
      organization_id,
      appointment_id,
      previous_entity_id,
      new_entity_id,
      reason,
      change_mode,
      changed_by_person_id,
      attachment_path,
      attachment_name,
      attachment_type
    ) values (
      p_organization_id,
      v_row.id,
      v_row.old_entity_id,
      p_new_entity_id,
      trim(p_reason),
      p_change_mode,
      p_changed_by_person_id,
      p_attachment_path,
      p_attachment_name,
      p_attachment_type
    );

    IF v_row.old_status IN ('solicitado','confirmado','aprovado','presente','concluido') THEN
      PERFORM public.tucxa_ag36b_record_excess(p_organization_id,v_row.id,p_new_entity_id,v_date,p_changed_by_person_id,v_authorizer_role,
        CASE p_change_mode WHEN 'bulk' THEN 'change-entity-bulk' ELSE 'change-entity' END,v_capacity,v_existing+v_active_moved,p_reason);
      v_active_moved := v_active_moved+1;
    END IF;
    appointment_id := v_row.id;
    previous_entity_id := v_row.old_entity_id;
    new_entity_id := p_new_entity_id;
    return next;

    v_next_order := v_next_order + 1;
  end loop;
end;
$$;
REVOKE ALL ON FUNCTION public.oh_tucxa_ag36b_change_entity(uuid,uuid[],uuid,uuid,text,text,text,text,text,integer,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.oh_tucxa_ag36b_change_entity(uuid,uuid[],uuid,uuid,text,text,text,text,text,integer,text) TO service_role;

CREATE OR REPLACE FUNCTION public.oh_tucxa_ag36b_reschedule_appointment(
  p_organization_id uuid,
  p_appointment_id uuid,
  p_actor_person_id uuid,
  p_target_entity_id uuid,
  p_target_date date,
  p_confirmation_token_hash text,
  p_confirmation_expires_at timestamptz,
  p_max_excess integer default 0,
  p_confirmation_nonce text default null
) RETURNS TABLE (appointment_id uuid, confirmed_order integer, confirmed_capacity integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_authorizer_role text;
  a record;
  v_weekday text;
  v_occurrence integer;
  v_capacity integer;
  v_available boolean := true;
  v_override_available boolean;
  v_override_capacity integer;
  v_booked integer;
  v_order integer;
  v_new_metadata jsonb;
BEGIN
  v_authorizer_role := public.tucxa_ag36b_approved_role(p_organization_id,p_actor_person_id);
  IF v_authorizer_role IS NULL THEN RAISE EXCEPTION 'AG36B_FORBIDDEN'; END IF;
  IF p_organization_id IS NULL OR p_appointment_id IS NULL OR p_actor_person_id IS NULL
     OR p_target_entity_id IS NULL OR p_target_date IS NULL
     OR coalesce(length(trim(p_confirmation_token_hash)),0)=0 OR p_confirmation_expires_at IS NULL THEN
    RAISE EXCEPTION USING MESSAGE='INVALID_RESCHEDULE_REQUEST';
  END IF;
  IF p_target_date < (now() AT TIME ZONE 'America/Sao_Paulo')::date THEN
    RAISE EXCEPTION USING MESSAGE='PAST_RESCHEDULE_DATE';
  END IF;
  SELECT id,organization_id,person_id,entity_id,appointment_date,status,metadata,
         arrival_status,arrival_order,forwarded_at
    INTO a
  FROM public.oh_consulente_appointments
  WHERE organization_id=p_organization_id AND id=p_appointment_id
  FOR UPDATE;
  IF a.id IS NULL THEN RAISE EXCEPTION USING MESSAGE='APPOINTMENT_NOT_FOUND'; END IF;
  IF a.status NOT IN ('solicitado','confirmado','aprovado')
     OR a.arrival_status='arrived' OR a.forwarded_at IS NOT NULL THEN
    RAISE EXCEPTION USING MESSAGE='RESCHEDULE_NOT_ALLOWED_AFTER_ARRIVAL';
  END IF;
  IF a.appointment_date=p_target_date AND a.entity_id=p_target_entity_id THEN
    RAISE EXCEPTION USING MESSAGE='RESCHEDULE_TARGET_UNCHANGED';
  END IF;
  IF EXISTS (SELECT 1 FROM public.oh_tucxa_pilot_day_closures
             WHERE organization_id=p_organization_id AND appointment_date=a.appointment_date AND stage='triage') THEN
    RAISE EXCEPTION USING MESSAGE='SOURCE_TRIAGE_FINALIZED';
  END IF;
  IF EXISTS (SELECT 1 FROM public.oh_tucxa_pilot_day_closures
             WHERE organization_id=p_organization_id AND appointment_date=p_target_date AND stage='triage') THEN
    RAISE EXCEPTION USING MESSAGE='TARGET_TRIAGE_FINALIZED';
  END IF;

  v_weekday := CASE EXTRACT(ISODOW FROM p_target_date) WHEN 1 THEN 'segunda' WHEN 2 THEN 'terca' ELSE '' END;
  v_occurrence := (EXTRACT(DAY FROM p_target_date)::integer - 1)/7 + 1;
  IF v_weekday='' OR v_occurrence>4 THEN
    RAISE EXCEPTION USING MESSAGE='PILOT_DATE_NOT_ALLOWED';
  END IF;
  -- Mesma chave advisory da RPC de reserva, impedindo ultrapassar a capacidade em corrida.
  PERFORM pg_advisory_xact_lock(hashtextextended(
    concat_ws(':',p_organization_id::text,p_target_entity_id::text,p_target_date::text),0));
  SELECT GREATEST(1,COALESCE(s.default_capacity,e.daily_capacity,4)) INTO v_capacity
  FROM public.oh_spiritual_entities e
  LEFT JOIN public.oh_tucxa_pilot_entity_schedule s
    ON s.organization_id=e.organization_id AND s.entity_id=e.id
    AND s.weekday=v_weekday AND s.month_occurrence=v_occurrence AND s.active
  WHERE e.organization_id=p_organization_id AND e.id=p_target_entity_id
    AND e.active AND e.appointment_enabled
    AND (s.entity_id IS NOT NULL OR EXISTS (
      SELECT 1 FROM public.oh_tucxa_pilot_entity_overrides special
      WHERE special.organization_id=p_organization_id AND special.entity_id=p_target_entity_id
        AND special.available=true AND p_target_date BETWEEN special.starts_on AND special.ends_on))
  LIMIT 1;
  IF v_capacity IS NULL THEN RAISE EXCEPTION USING MESSAGE='PILOT_ENTITY_NOT_SCHEDULED'; END IF;
  SELECT ov.available,ov.capacity INTO v_override_available,v_override_capacity
  FROM public.oh_tucxa_pilot_entity_overrides ov
  WHERE ov.organization_id=p_organization_id AND ov.entity_id=p_target_entity_id
    AND p_target_date BETWEEN ov.starts_on AND ov.ends_on
  ORDER BY ov.created_at DESC LIMIT 1;
  IF FOUND THEN
    v_available:=COALESCE(v_override_available,true);
    v_capacity:=GREATEST(1,COALESCE(v_override_capacity,v_capacity));
  END IF;
  IF NOT v_available THEN RAISE EXCEPTION USING MESSAGE='PILOT_ENTITY_SUSPENDED'; END IF;
  IF a.entity_id IS DISTINCT FROM p_target_entity_id AND coalesce(a.metadata->'firstTimeClassificationCorrected','false'::jsonb)<>'true'::jsonb
    AND (a.metadata->'firstTimeAppointment'='true'::jsonb OR a.metadata->'firstTimeIndicatorActive'='true'::jsonb OR EXISTS (
      SELECT 1 FROM public.oh_spiritual_entities e WHERE e.organization_id=p_organization_id AND e.id=a.entity_id
      AND lower(coalesce(e.slug,'')||' '||coalesce(e.name,'')) ~ '(^|[[:space:]-])primeira[[:space:]-]+vez($|[[:space:]-])'))
    AND NOT EXISTS (SELECT 1 FROM public.oh_spiritual_entities e WHERE e.organization_id=p_organization_id AND e.id=p_target_entity_id AND e.pilot_accepts_first_time_transfers IS TRUE)
    THEN RAISE EXCEPTION 'AG36B_FIRST_TIME_DESTINATION_FORBIDDEN'; END IF;
  -- AG33: mesma politica AG31, excluindo o agendamento em movimento.
  IF a.person_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(concat_ws(':','ag24',
      p_organization_id::text,a.person_id::text,p_target_date::text),0));
    IF EXISTS (
      SELECT 1 FROM public.oh_consulente_appointments x
      WHERE x.organization_id=p_organization_id AND x.person_id=a.person_id
        AND x.appointment_date=p_target_date AND x.id<>p_appointment_id
        AND x.entity_id=p_target_entity_id
        AND x.status IN ('solicitado','confirmado','aprovado','presente','concluido')
    ) THEN RAISE EXCEPTION USING MESSAGE='PILOT_DUPLICATE_SAME_ENTITY',ERRCODE='23505'; END IF;
    IF (
      SELECT count(*) FROM public.oh_consulente_appointments x
      WHERE x.organization_id=p_organization_id AND x.person_id=a.person_id
        AND x.appointment_date=p_target_date AND x.id<>p_appointment_id
        AND x.status IN ('solicitado','confirmado','aprovado','presente','concluido')
    )>=2 THEN RAISE EXCEPTION USING MESSAGE='PILOT_MAX_TWO_PERSON_DATE',ERRCODE='23505'; END IF;
    IF EXISTS (
      SELECT 1 FROM public.oh_consulente_appointments x
      WHERE x.organization_id=p_organization_id AND x.person_id=a.person_id
        AND x.appointment_date=p_target_date AND x.id<>p_appointment_id
        AND x.status IN ('solicitado','confirmado','aprovado','presente','concluido')
    ) AND NOT EXISTS (
      SELECT 1 FROM public.oh_spiritual_entities e
      WHERE e.organization_id=p_organization_id AND e.pilot_allows_same_day_booking IS TRUE
        AND (e.id=p_target_entity_id OR EXISTS (
          SELECT 1 FROM public.oh_consulente_appointments x
          WHERE x.organization_id=p_organization_id AND x.person_id=a.person_id
            AND x.appointment_date=p_target_date AND x.id<>p_appointment_id
            AND x.entity_id=e.id
            AND x.status IN ('solicitado','confirmado','aprovado','presente','concluido')
        ))
    ) THEN RAISE EXCEPTION USING MESSAGE='PILOT_DUPLICATE_PERSON_DATE',ERRCODE='23505'; END IF;
  END IF;
  SELECT COUNT(*)::integer INTO v_booked FROM public.oh_consulente_appointments x
  WHERE x.organization_id=p_organization_id AND x.entity_id=p_target_entity_id
    AND x.appointment_date=p_target_date AND x.id<>p_appointment_id
    AND x.status IN ('solicitado','confirmado','aprovado','presente','concluido');
  PERFORM public.tucxa_ag36b_check_excess(v_authorizer_role,v_capacity,v_booked,1,p_max_excess,p_target_entity_id,p_target_date,p_confirmation_nonce);
  SELECT COALESCE(MAX(CASE WHEN COALESCE(x.metadata->>'order','')~'^[0-9]+$'
       THEN (x.metadata->>'order')::integer ELSE 0 END),0)+1 INTO v_order
  FROM public.oh_consulente_appointments x
  WHERE x.organization_id=p_organization_id AND x.entity_id=p_target_entity_id
    AND x.appointment_date=p_target_date AND x.id<>p_appointment_id;

  v_new_metadata := jsonb_set(
    COALESCE(a.metadata,'{}'::jsonb),'{reschedule_history}',
    COALESCE(a.metadata->'reschedule_history','[]'::jsonb) ||
    jsonb_build_array(jsonb_build_object('from_date',a.appointment_date,'from_entity_id',a.entity_id,
      'to_date',p_target_date,'to_entity_id',p_target_entity_id,'actor_person_id',p_actor_person_id,'at',now())),
    true
  ) || jsonb_build_object('order',v_order,'confirmed_order',v_order,
                          'pilot_month_occurrence',v_occurrence,'pilot_weekday',v_weekday);
  UPDATE public.oh_consulente_appointments
  SET appointment_date=p_target_date,entity_id=p_target_entity_id,
      metadata=v_new_metadata,status='solicitado',confirmation_status='pending',
      confirmation_token_hash=p_confirmation_token_hash,
      confirmation_expires_at=p_confirmation_expires_at,
      confirmed_at=NULL,confirmation_sent_at=NULL,confirmation_channel=NULL,
      arrival_status='pending',arrival_order=NULL,arrived_at=NULL,
      arrival_registered_by_person_id=NULL,forwarded_at=NULL,forwarded_by_person_id=NULL,
      updated_at=now()
  WHERE id=p_appointment_id AND organization_id=p_organization_id;
  PERFORM public.tucxa_ag36b_record_excess(p_organization_id,p_appointment_id,p_target_entity_id,p_target_date,p_actor_person_id,v_authorizer_role,'reschedule',v_capacity,v_booked);
  -- O cron usa (appointment_id,notification_type) para impedir lembretes duplicados.
  -- Arquivamos o lembrete anterior e liberamos a chave ativa para a NOVA data.
  INSERT INTO public.oh_tucxa_pilot_reschedule_notification_archive
    (organization_id,appointment_id,archived_by_person_id,original_log)
  SELECT p_organization_id,p_appointment_id,p_actor_person_id,to_jsonb(l)
  FROM public.oh_tucxa_pilot_notification_log l
  WHERE l.organization_id=p_organization_id AND l.appointment_id=p_appointment_id
    AND l.notification_type='day_reminder';
  DELETE FROM public.oh_tucxa_pilot_notification_log l
  WHERE l.organization_id=p_organization_id AND l.appointment_id=p_appointment_id
    AND l.notification_type='day_reminder';
  RETURN QUERY SELECT p_appointment_id,v_order,v_capacity;
END;
$$;
REVOKE ALL ON FUNCTION public.oh_tucxa_ag36b_reschedule_appointment(uuid,uuid,uuid,uuid,date,text,timestamptz,integer,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.oh_tucxa_ag36b_reschedule_appointment(uuid,uuid,uuid,uuid,date,text,timestamptz,integer,text) TO service_role;

COMMIT;
