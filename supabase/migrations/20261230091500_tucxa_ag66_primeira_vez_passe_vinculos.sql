-- AG66: transferencia Primeira Vez -> Passe pela Recepcao; nome do contato bloqueado.
-- Sem atualizacao em massa, sem alterar flags do cadastro de entidades, sem alterar migrations anteriores.
begin;
set local lock_timeout='8s';
do $$begin
 if to_regprocedure('public.oh_ag65_first_entity(uuid)') is null
 or to_regprocedure('public.oh_ag65_transfer_default()') is null
 or to_regprocedure('public.oh_ag65_check_unlink(uuid,uuid,uuid,uuid)') is null
 or to_regprocedure('public.tucxa_ag36b_approved_role(uuid,uuid)') is null
 or to_regprocedure('public.oh_tucxa_ag36b_change_entity(uuid,uuid[],uuid,uuid,text,text,text,text,text,integer,text)') is null
 or not exists(select from pg_trigger where tgrelid='public.oh_tucxa_appointment_entity_changes'::regclass and tgname='ag65_transfer_default' and tgenabled in ('O','A') and not tgisinternal)
 or not exists(select from pg_trigger where tgrelid='public.oh_consulente_appointments'::regclass and tgname='ag65_transfer_guard' and tgenabled in ('O','A') and not tgisinternal)
 or not exists(select from pg_trigger where tgrelid='public.oh_consulente_appointments'::regclass and tgname='ag62_first_booking_guard' and tgenabled in ('O','A') and not tgisinternal)
 or not exists(select from pg_trigger where tgrelid='public.oh_tucxa_pilot_person_preferences'::regclass and tgname='ag65_default_guard' and tgenabled in ('O','A') and not tgisinternal)
 or not exists(select from pg_trigger where tgrelid='public.oh_tucxa_consulente_relationships'::regclass and tgname='ag65_link_guard' and tgenabled in ('O','A') and not tgisinternal)
 then raise exception 'AG66_REQUIRES_AG36B_AG65';end if;
end$$;

-- Nome/slug exatos: nao autorizar outra entidade que apenas contenha a palavra Passe.
create or replace function public.oh_ag66_is_passe(p_name text,p_slug text)
returns boolean language sql immutable set search_path=public,pg_temp as $$
 select lower(trim(coalesce(p_name,''))) in ('passe','passes') or lower(trim(coalesce(p_slug,''))) in ('passe','passes')
$$;

-- A permissao preexistente das outras entidades e preservada. A excecao
-- independente da flag somente vale para a funcao ativa de Recepcao.
create or replace function public.oh_ag66_first_destination(p_name text,p_slug text,p_accept boolean,p_role text)
returns boolean language sql immutable set search_path=public,pg_temp as $$
 select not public.oh_ag62_is_first(p_name,p_slug)
 and (coalesce(p_accept,false) or (coalesce(p_role,'')='recepcao' and public.oh_ag66_is_passe(p_name,p_slug)))
$$;

revoke all on function public.oh_ag66_is_passe(text,text),public.oh_ag66_first_destination(text,text,boolean,text) from public,anon,authenticated;
grant execute on function public.oh_ag66_is_passe(text,text),public.oh_ag66_first_destination(text,text,boolean,text) to service_role;

-- Reutilizar o gatilho AG65 existente: preferencia, reserva e historico na mesma transacao.
create or replace function public.oh_ag65_transfer_default()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare person uuid; previous_default uuid; appt record; target record; source_first boolean; marked_first boolean; actor_role text;
begin
 if not exists(select from oh_organizations where id=new.organization_id and slug='tucxa') or new.previous_entity_id is not distinct from new.new_entity_id then return new;end if;
 select oh_ag62_is_first(name,slug) into source_first from oh_spiritual_entities where organization_id=new.organization_id and id=new.previous_entity_id;
 select a.person_id,a.entity_id,a.metadata into appt from oh_consulente_appointments a where a.organization_id=new.organization_id and a.id=new.appointment_id;
 if not found then
  if coalesce(source_first,false) then raise exception 'AG65_TRANSFER_CONTEXT';end if;
  return new;
 end if;
 marked_first:=coalesce(appt.metadata->>'firstTimeClassificationCorrected','false')<>'true'
  and (coalesce(appt.metadata->>'firstTimeAppointment','false')='true' or coalesce(appt.metadata->>'firstTimeIndicatorActive','false')='true');
 if not coalesce(source_first,false) and not marked_first then return new;end if;
 if appt.entity_id is distinct from new.new_entity_id then raise exception 'AG65_TRANSFER_CONTEXT';end if;
 actor_role:=public.tucxa_ag36b_approved_role(new.organization_id,new.changed_by_person_id);
 person:=appt.person_id;
 if person is not null then
  perform 1 from oh_people where id=person and organization_id=new.organization_id for update;
  select default_entity_id into previous_default from oh_tucxa_pilot_person_preferences where organization_id=new.organization_id and person_id=person for update;
 end if;
 select e.id,e.name,e.slug into target from oh_spiritual_entities e where e.organization_id=new.organization_id and e.id=new.new_entity_id
  and e.active and e.appointment_enabled and public.oh_ag66_first_destination(e.name,e.slug,e.pilot_accepts_first_time_transfers,actor_role) for share;
 if not found then raise exception 'AG65_FIRST_DESTINATION';end if;
 -- Transferencia posterior deste mesmo atendimento: atualizar para Passe somente
 -- se a Recepcao realizou a troca e a preferencia ainda corresponde a origem.
 -- Nao sobrescrever uma escolha posterior independente nem remarcar historico.
 if not coalesce(source_first,false) then
  if person is not null and previous_default=new.previous_entity_id and actor_role='recepcao'
     and public.oh_ag66_is_passe(target.name,target.slug) then
   update oh_tucxa_pilot_person_preferences set default_entity_id=new.new_entity_id,updated_at=now()
    where organization_id=new.organization_id and person_id=person;
   insert into oh_tucxa_default_entity_history(organization_id,person_id,previous_entity_id,new_entity_id,changed_by_person_id,changed_at)
    values(new.organization_id,person,previous_default,new.new_entity_id,new.changed_by_person_id,now());
  end if;
  return new;
 end if;
 -- Correcao explicita anterior continua valida se nao ha padrao Primeira Vez.
 if coalesce(appt.metadata->>'firstTimeClassificationCorrected','false')='true' and not exists(
  select from oh_spiritual_entities e where e.organization_id=new.organization_id and e.id=previous_default and oh_ag62_is_first(e.name,e.slug)
 ) then return new;end if;
 -- A RPC legada nao marca o historico. Fazer dentro da mesma transacao,
 -- sem marcar em uma chamada separada antes de saber se a troca foi aceita.
 update oh_consulente_appointments a set metadata=coalesce(a.metadata,'{}'::jsonb)||jsonb_build_object(
  'firstTimeAppointment',true,'firstTimeIndicatorActive',true,'firstTimeClassificationCorrected',false,
  'firstTimeOriginalEntityId',new.previous_entity_id,'firstTimeOriginalEntityName',coalesce((select name from oh_spiritual_entities where organization_id=new.organization_id and id=new.previous_entity_id),'Primeira Vez'),
  'firstTimeMarkedAt',coalesce(a.metadata->>'firstTimeMarkedAt',now()::text))
 where a.organization_id=new.organization_id and a.id=new.appointment_id;
 if person is null then return new;end if;
 if previous_default is distinct from new.new_entity_id then
  insert into oh_tucxa_pilot_person_preferences(organization_id,person_id,default_entity_id,allow_different_entity,updated_at)
   values(new.organization_id,person,new.new_entity_id,false,now())
   on conflict(organization_id,person_id) do update set default_entity_id=excluded.default_entity_id,updated_at=now();
  insert into oh_tucxa_default_entity_history(organization_id,person_id,previous_entity_id,new_entity_id,changed_by_person_id,changed_at)
   values(new.organization_id,person,previous_default,new.new_entity_id,new.changed_by_person_id,now());
 end if;
 return new;
end $$;

-- Reutilizar a RPC AG36B sem alterar o controle de vagas, autorizacao de excesso,
-- calendario, logs ou ordem de atendimento. So o predicado de destino muda.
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
  ) AND NOT EXISTS (SELECT 1 FROM public.oh_spiritual_entities e WHERE e.organization_id=p_organization_id AND e.id=p_new_entity_id AND public.oh_ag66_first_destination(e.name,e.slug,e.pilot_accepts_first_time_transfers,v_authorizer_role))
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


-- Mesmas protecoes e transacoes de vinculo AG65, adicionando detalhe do nome real.
create or replace function public.oh_ag65_check_unlink(p_org uuid,p_id uuid,p_removed uuid,p_actor uuid)
returns void language plpgsql security invoker set search_path=public,pg_temp as $$
declare own_phone text; removed_phone text; removed_name text; candidate uuid; amount integer; recipient uuid; configured uuid; has_config boolean;
begin
 if p_id is null or p_removed is null or p_id=p_removed or not exists(select from oh_organizations where id=p_org and slug='tucxa') then return;end if;
 select oh_ag50_phone(coalesce(nullif(whatsapp,''),normalized_whatsapp)) into own_phone from oh_people where id=p_id and organization_id=p_org and active;
 if not found or own_phone ~ '^[1-9][0-9]9[0-9]{8}$' then return;end if;
 select oh_ag50_phone(coalesce(nullif(whatsapp,''),normalized_whatsapp)) ,full_name into removed_phone,removed_name from oh_people where id=p_removed and organization_id=p_org and active;
 if not found or removed_phone !~ '^[1-9][0-9]9[0-9]{8}$' then return;end if;
 if exists(select from oh_ag65_contacts(p_org,p_id) c where c.contact_id=p_removed) then return;end if;
 select count(*),min(c.contact_id::text)::uuid into amount,candidate from oh_ag65_contacts(p_org,p_id) c;
 if amount=0 then raise exception using message='AG65_LAST_CONTACT',detail=coalesce(nullif(trim(removed_name),''),'Contato vinculado');end if;
 select c.contact_id into configured from oh_tucxa_ag50_contacts c where c.organization_id=p_org and c.person_id=p_id;
 has_config:=found;
 -- Explicitamente escolhido canal institucional (null) nao e um contato
 -- desvinculado. Ainda assim exige ao menos um vinculo valido remanescente.
 if has_config and configured is null then return;end if;
 select r.recipient_id into recipient from oh_ag50_recipients(p_org,array[p_id]) r;
 if exists(select from oh_ag65_contacts(p_org,p_id) c where c.contact_id=recipient) then return;end if;
 if amount<>1 or p_actor is null then raise exception 'AG65_CHOOSE_CONTACT';end if;
 insert into oh_tucxa_ag50_contacts(organization_id,person_id,contact_id,actor_id,updated_at)
 values(p_org,p_id,candidate,p_actor,now())
 on conflict(organization_id,person_id) do update set contact_id=excluded.contact_id,actor_id=excluded.actor_id,updated_at=now();
 insert into oh_tucxa_ag50_events(organization_id,person_id,actor_id,other_id,event) values(p_org,p_id,p_actor,candidate,'ag65-unlink-contact');
end $$;


revoke all on function public.oh_ag65_transfer_default(),public.oh_ag65_check_unlink(uuid,uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.oh_ag65_transfer_default(),public.oh_ag65_check_unlink(uuid,uuid,uuid,uuid) to service_role;
commit;
