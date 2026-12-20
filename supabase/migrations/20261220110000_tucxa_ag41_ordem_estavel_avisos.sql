-- AG41: stable order and read-only historical positions; no old appointment rewritten.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='120s';
LOCK TABLE public.oh_consulente_appointments IN ACCESS EXCLUSIVE MODE;
-- Requires successful AG40-v3.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname='public'
    AND indexname='oh_consulente_appointments_entity_order_uidx' AND indexdef LIKE '%ag38Exclusion%')
  THEN RAISE EXCEPTION 'AG41 requires AG40-v3'; END IF;
END $$;
CREATE TABLE public.oh_tucxa_ag41_moved_positions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.oh_organizations(id),
  appointment_id uuid NOT NULL,
  person_id uuid,
  consulente_name text NOT NULL,
  entity_id uuid NOT NULL,
  appointment_date date NOT NULL,
  appointment_time text,
  booking_order integer CHECK (booking_order > 0),
  movement text NOT NULL CHECK (movement IN ('entity_change','reschedule')),
  target_entity_id uuid,
  target_date date NOT NULL,
  target_order integer,
  moved_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id,entity_id,appointment_date,booking_order)
);
ALTER TABLE public.oh_tucxa_ag41_moved_positions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.oh_tucxa_ag41_moved_positions FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.oh_tucxa_ag41_moved_positions TO service_role;
CREATE INDEX ON public.oh_tucxa_ag41_moved_positions(organization_id,appointment_date,id);
CREATE FUNCTION public.oh_tucxa_ag41_last_moved_order(p_org uuid,p_entity uuid,p_date date)
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT coalesce(max(booking_order),0) FROM public.oh_tucxa_ag41_moved_positions
  WHERE organization_id=p_org AND entity_id=p_entity AND appointment_date=p_date;
$$;
REVOKE ALL ON FUNCTION public.oh_tucxa_ag41_last_moved_order(uuid,uuid,date) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.oh_tucxa_ag41_last_moved_order(uuid,uuid,date) TO service_role;
CREATE FUNCTION public.oh_tucxa_ag41_capture_movement()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_order integer; v_new_order integer; v_kind text;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.oh_organizations WHERE id=OLD.organization_id AND slug='tucxa')
    OR OLD.entity_id IS NULL OR OLD.status='cancelado'
    OR coalesce(OLD.metadata,'{}'::jsonb) ? 'ag38Exclusion'
    OR (OLD.entity_id IS NOT DISTINCT FROM NEW.entity_id AND OLD.appointment_date IS NOT DISTINCT FROM NEW.appointment_date)
  THEN RETURN NEW; END IF;
  IF coalesce(OLD.metadata->>'order','') ~ '^[0-9]+$' THEN
    v_order := nullif((OLD.metadata->>'order')::integer,0);
  END IF;
  IF coalesce(NEW.metadata->>'order','') ~ '^[0-9]+$' THEN
    v_new_order := nullif((NEW.metadata->>'order')::integer,0);
  END IF;
  v_kind := CASE WHEN OLD.appointment_date IS DISTINCT FROM NEW.appointment_date
    OR OLD.confirmation_token_hash IS DISTINCT FROM NEW.confirmation_token_hash
    THEN 'reschedule' ELSE 'entity_change' END;
  INSERT INTO public.oh_tucxa_ag41_moved_positions
    (organization_id,appointment_id,person_id,consulente_name,entity_id,appointment_date,appointment_time,booking_order,movement,target_entity_id,target_date,target_order)
  VALUES (OLD.organization_id,OLD.id,OLD.person_id,coalesce(OLD.consulente_name,'Consulente'),OLD.entity_id,OLD.appointment_date,OLD.appointment_time,v_order,v_kind,NEW.entity_id,NEW.appointment_date,v_new_order);
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.oh_tucxa_ag41_capture_movement() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER trg_oh_tucxa_ag41_capture_movement AFTER UPDATE OF entity_id,appointment_date
 ON public.oh_consulente_appointments FOR EACH ROW EXECUTE FUNCTION public.oh_tucxa_ag41_capture_movement();

-- Protect previously assigned positions even for direct updates; do not change any data.
CREATE FUNCTION public.oh_tucxa_ag41_guard_position()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_order integer;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.oh_organizations WHERE id=NEW.organization_id AND slug='tucxa')
    OR NEW.entity_id IS NULL OR coalesce(NEW.metadata,'{}'::jsonb) ? 'ag38Exclusion'
  THEN RETURN NEW; END IF;
  IF TG_OP='UPDATE' THEN
    IF OLD.entity_id IS NOT DISTINCT FROM NEW.entity_id AND OLD.appointment_date IS NOT DISTINCT FROM NEW.appointment_date THEN
      IF coalesce(OLD.metadata->>'order','') ~ '^[1-9][0-9]*$'
         AND OLD.metadata->>'order' IS DISTINCT FROM NEW.metadata->>'order'
      THEN RAISE EXCEPTION 'AG41_STABLE_ORDER'; END IF;
      IF OLD.metadata->>'order' IS NOT DISTINCT FROM NEW.metadata->>'order' THEN RETURN NEW; END IF;
    END IF;
  END IF;
  IF coalesce(NEW.metadata->>'order','') ~ '^[0-9]+$' THEN
    v_order := (NEW.metadata->>'order')::integer;
    IF EXISTS (SELECT 1 FROM public.oh_tucxa_ag41_moved_positions h
      WHERE h.organization_id=NEW.organization_id AND h.entity_id=NEW.entity_id
        AND h.appointment_date=NEW.appointment_date AND h.booking_order=v_order)
    THEN RAISE EXCEPTION USING ERRCODE='23505',MESSAGE='AG41_HISTORICAL_ORDER_RESERVED'; END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.oh_tucxa_ag41_guard_position() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER trg_oh_tucxa_ag41_guard_position BEFORE INSERT OR UPDATE OF metadata,entity_id,appointment_date
 ON public.oh_consulente_appointments FOR EACH ROW EXECUTE FUNCTION public.oh_tucxa_ag41_guard_position();

-- Preserve existing permission/capacity/first-time rules and exact deployed function bodies.
DO $ag41$
DECLARE r record; v_def text; v_old text; v_new text; v_oid regprocedure;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('public.oh_tucxa_ag36b_change_entity(uuid,uuid[],uuid,uuid,text,text,text,text,text,integer,text)', $old$    and a.status in ('solicitado', 'confirmado', 'aprovado', 'presente', 'concluido')
    and not (a.id = any(p_appointment_ids))
    AND NOT (coalesce(a.metadata, '{}'::jsonb) ? 'ag38Exclusion');$old$, $new$    and (a.status in ('solicitado', 'confirmado', 'aprovado', 'presente', 'concluido') OR EXISTS (SELECT 1 FROM public.oh_organizations o WHERE o.id=p_organization_id AND o.slug='tucxa'))
    and not (a.id = any(p_appointment_ids))
    AND NOT (coalesce(a.metadata, '{}'::jsonb) ? 'ag38Exclusion');
  v_next_order := greatest(v_next_order, public.oh_tucxa_ag41_last_moved_order(p_organization_id,p_new_entity_id,v_date)+1);$new$),
    ('public.oh_tucxa_ag36b_reschedule_appointment(uuid,uuid,uuid,uuid,date,text,timestamp with time zone,integer,text)', $old$AND NOT (coalesce(x.metadata, '{}'::jsonb) ? 'ag38Exclusion');$old$, $new$AND NOT (coalesce(x.metadata, '{}'::jsonb) ? 'ag38Exclusion');
  v_order := greatest(v_order, public.oh_tucxa_ag41_last_moved_order(p_organization_id,p_target_entity_id,p_target_date)+1);$new$),
    ('public.oh_tucxa_ag36b_reserve_appointment(uuid,uuid,uuid,date,uuid,text,text,text,text,text,text,timestamp with time zone,text,integer,text)', $old$AND NOT (coalesce(appointment.metadata, '{}'::jsonb) ? 'ag38Exclusion');$old$, $new$AND NOT (coalesce(appointment.metadata, '{}'::jsonb) ? 'ag38Exclusion');
  v_order := greatest(v_order, public.oh_tucxa_ag41_last_moved_order(p_organization_id,p_entity_id,p_appointment_date)+1);$new$),
    ('public.oh_tucxa_change_appointment_entity(uuid,uuid[],uuid,uuid,text,text,text,text,text)', $old$    and a.status in ('solicitado', 'confirmado', 'aprovado', 'presente', 'concluido')
    and not (a.id = any(p_appointment_ids))
    AND NOT (coalesce(a.metadata, '{}'::jsonb) ? 'ag38Exclusion');$old$, $new$    and (a.status in ('solicitado', 'confirmado', 'aprovado', 'presente', 'concluido') OR EXISTS (SELECT 1 FROM public.oh_organizations o WHERE o.id=p_organization_id AND o.slug='tucxa'))
    and not (a.id = any(p_appointment_ids))
    AND NOT (coalesce(a.metadata, '{}'::jsonb) ? 'ag38Exclusion');
  v_next_order := greatest(v_next_order, public.oh_tucxa_ag41_last_moved_order(p_organization_id,p_new_entity_id,v_date)+1);$new$),
    ('public.oh_tucxa_pilot_reschedule_appointment(uuid,uuid,uuid,uuid,date,text,timestamp with time zone)', $old$AND NOT (coalesce(x.metadata, '{}'::jsonb) ? 'ag38Exclusion');$old$, $new$AND NOT (coalesce(x.metadata, '{}'::jsonb) ? 'ag38Exclusion');
  v_order := greatest(v_order, public.oh_tucxa_ag41_last_moved_order(p_organization_id,p_target_entity_id,p_target_date)+1);$new$),
    ('public.oh_tucxa_pilot_reserve_appointment(uuid,uuid,uuid,date,uuid,text,text,text,text,text,text,timestamp with time zone,text)', $old$AND NOT (coalesce(appointment.metadata, '{}'::jsonb) ? 'ag38Exclusion');$old$, $new$AND NOT (coalesce(appointment.metadata, '{}'::jsonb) ? 'ag38Exclusion');
  v_order := greatest(v_order, public.oh_tucxa_ag41_last_moved_order(p_organization_id,p_entity_id,p_appointment_date)+1);$new$),
    ('public.oh_tucxa_resequence_appointment_orders(uuid,date,uuid)', $old$  if p_organization_id is null or p_appointment_date is null or p_entity_id is null then
    return;
  end if;$old$, $new$  if p_organization_id is null or p_appointment_date is null or p_entity_id is null then
    return;
  end if;
  -- AG41: TUCXA numbers are permanent once communicated.
  if exists (select 1 from public.oh_organizations where id=p_organization_id and slug='tucxa') then
    return;
  end if;$new$)
  ) AS q(signature,old_sql,new_sql) LOOP
    v_oid:=to_regprocedure(r.signature);
    IF v_oid IS NULL THEN RAISE EXCEPTION 'AG41 missing function %',r.signature; END IF;
    v_def:=replace(replace(pg_get_functiondef(v_oid),chr(13)||chr(10),chr(10)),chr(13),chr(10));
    v_old:=replace(replace(r.old_sql,chr(13)||chr(10),chr(10)),chr(13),chr(10));
    v_new:=replace(replace(r.new_sql,chr(13)||chr(10),chr(10)),chr(13),chr(10));
    IF (length(v_def)-length(replace(v_def,v_old,'')))/length(v_old) <> 1 OR strpos(v_def,v_new)>0
    THEN RAISE EXCEPTION 'AG41 unexpected SQL in %; no changes committed',r.signature; END IF;
    EXECUTE replace(v_def,v_old,v_new);
  END LOOP;
END $ag41$;

-- Scope event log expansion to its existing check constraint, guarding the actual list.
DO $$
DECLARE v_name text;
BEGIN
 SELECT conname INTO STRICT v_name FROM pg_constraint
 WHERE conrelid='public.oh_tucxa_ag28_event_dispatches'::regclass AND contype='c'
 AND pg_get_constraintdef(oid) LIKE '%event_type%' AND pg_get_constraintdef(oid) LIKE '%link_request%'
 AND pg_get_constraintdef(oid) LIKE '%entity_change%' AND pg_get_constraintdef(oid) LIKE '%reschedule%'
 AND pg_get_constraintdef(oid) NOT LIKE '%cancellation%';
 EXECUTE format('ALTER TABLE public.oh_tucxa_ag28_event_dispatches DROP CONSTRAINT %I',v_name);
 EXECUTE format('ALTER TABLE public.oh_tucxa_ag28_event_dispatches ADD CONSTRAINT %I CHECK (event_type IN (''link_request'',''entity_change'',''reschedule'',''cancellation''))',v_name);
END $$;
COMMIT;
