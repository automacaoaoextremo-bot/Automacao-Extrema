-- AG61: alteração de entidade indisponível e preferências em uma transação.
-- Requer AG60 V3; não atualiza cadastros durante a instalação.
begin;
set local lock_timeout='8s';
do $preflight$
begin
 if to_regprocedure('public.oh_ag60_choose_default_v3(jsonb,uuid,uuid,boolean)') is null
 or to_regclass('public.oh_tucxa_ag60_default_changes') is null then
  raise exception 'AG61: instale primeiro a migração AG60 V3.';
 end if;
end;
$preflight$;

create table if not exists public.oh_tucxa_ag61_entity_changes (
 batch_id uuid primary key,
 organization_id uuid not null,
 entity_id uuid not null,
 actor_id uuid not null,
 source text not null check(source in ('pilot','base-unica')),
 previous_active boolean,
 previous_appointment_enabled boolean,
 new_active boolean not null,
 new_appointment_enabled boolean not null,
 changed_defaults bigint not null,
 future_appointments bigint not null,
 fingerprint text not null,
 applied_at timestamptz not null default now()
);
alter table public.oh_tucxa_ag61_entity_changes enable row level security;
revoke all on public.oh_tucxa_ag61_entity_changes from public,anon,authenticated;
grant select,insert on public.oh_tucxa_ag61_entity_changes to service_role;
grant insert on public.oh_tucxa_ag60_default_changes to service_role;

-- A entidade alvo nunca é elegível, ainda que esteja ativa na prévia.
-- A população é a preferência cadastrada, inclusive pessoas sem histórico válido.
create or replace function public.oh_ag61_entity_impact(p_org uuid,p_entity uuid)
returns jsonb
language plpgsql stable security invoker set search_path=public,pg_temp as $$
declare
 v_entity oh_spiritual_entities%rowtype;
 v_items jsonb;
 v_quantity bigint;
 v_blocked bigint;
 v_future bigint;
begin
 select e.* into v_entity from oh_spiritual_entities e
 join oh_organizations o on o.id=e.organization_id and o.slug='tucxa'
 where e.id=p_entity and e.organization_id=p_org;
 if not found then raise exception 'AG61_ENTITY_NOT_FOUND';end if;
 with history as materialized (
  select h.* from oh_ag60_entity_history(p_org) h where h.entity_id is distinct from p_entity
 ), affected as (
  select p.person_id,coalesce(x.full_name,'Cadastro sem nome')::text as full_name
  from oh_tucxa_pilot_person_preferences p
  join oh_people x on x.id=p.person_id and x.organization_id=p.organization_id
  where p.organization_id=p_org and p.default_entity_id=p_entity
 ), fallback as (
  select case
    when count(*) filter(where lower(trim(e.slug))='passes')=1
      then (array_agg(e.id order by e.id) filter(where lower(trim(e.slug))='passes'))[1]
    when count(*) filter(where lower(trim(e.slug))='passes')=0
      and count(*) filter(where lower(trim(e.slug))='passe')=1
      then (array_agg(e.id order by e.id) filter(where lower(trim(e.slug))='passe'))[1]
    when count(*) filter(where lower(trim(e.slug)) in ('passes','passe'))=0
      and count(*) filter(where lower(trim(e.name)) in ('passes','passe'))=1
      then (array_agg(e.id order by e.id) filter(where lower(trim(e.name)) in ('passes','passe')))[1]
    else null end as id
  from oh_spiritual_entities e
  where e.organization_id=p_org and e.id<>p_entity and e.active is true and e.appointment_enabled is true
   and (lower(trim(e.slug)) in ('passes','passe') or lower(trim(e.name)) in ('passes','passe'))
 ), grouped as (
  select a.person_id,a.full_name,coalesce(jsonb_agg(jsonb_build_object(
   'entity_id',h.entity_id,'kind',h.kind,'n',h.valid_count,'last_day',h.last_date
  )) filter(where h.person_id is not null),'[]'::jsonb) as candidates
  from affected a left join history h on h.person_id=a.person_id
  group by a.person_id,a.full_name
 ), chosen as (
  select g.person_id,g.full_name,coalesce(r.recommended_id,f.id) as recommended_id,
    coalesce(r.recommended_count,0) as valid_count
  from grouped g cross join fallback f
  left join lateral oh_ag60_choose_default_v3(g.candidates,p_entity,f.id,true) r on true
 )
 select coalesce(jsonb_agg(jsonb_build_object(
  'personId',c.person_id,'fullName',c.full_name,
  'recommendedId',e.id,'recommendedName',e.name,'validCount',c.valid_count
 ) order by c.full_name,c.person_id),'[]'::jsonb),
 count(*),count(*) filter(where e.id is null)
 into v_items,v_quantity,v_blocked
 from chosen c left join oh_spiritual_entities e
 on e.id=c.recommended_id and e.organization_id=p_org and e.id<>p_entity
 and e.active is true and e.appointment_enabled is true;
 -- Inclui reservas de hoje e futuras (o alerta não as modifica).
 select count(*) into v_future from oh_consulente_appointments a
 where a.organization_id=p_org and a.entity_id=p_entity
 and a.appointment_date >= (now() at time zone 'America/Sao_Paulo')::date
 and a.cancelled_at is null and a.status::text in ('solicitado','confirmado','aprovado','presente','concluido','ausente');
 return jsonb_build_object('entityId',p_entity,'entityName',v_entity.name,'quantity',v_quantity,
  'blocked',v_blocked,'futureAppointments',v_future,'items',v_items,
  'fingerprint',md5(jsonb_build_array(p_org,p_entity,v_entity.active,v_entity.appointment_enabled,v_items,v_future)::text));
end;
$$;

-- Não permitir que atualizações/deleções diretas deixem preferências órfãs.
-- A RPC move as preferências antes de atualizar a entidade.
create or replace function public.oh_ag61_guard_entity()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if tg_op='UPDATE' then
  if new.active is true and new.appointment_enabled is true then return new;end if;
 end if;
 if exists(select 1 from oh_organizations o where o.id=old.organization_id and o.slug='tucxa')
 and exists(select 1 from oh_tucxa_pilot_person_preferences p
    where p.organization_id=old.organization_id and p.default_entity_id=old.id) then
  raise exception 'AG61_PENDING_DEFAULTS: use a confirmação da inativação';
 end if;
 if tg_op='DELETE' then
  if exists(select 1 from oh_organizations o where o.id=old.organization_id and o.slug='tucxa') and
     exists(select 1 from oh_consulente_appointments a where a.organization_id=old.organization_id and
       (a.entity_id=old.id or a.recommended_by_entity_id=old.id)) then
   raise exception 'AG61_ENTITY_HISTORY_PROTECTED: inative para preservar histórico';
  end if;
  return old;
 end if;
 return new;
end;
$$;
drop trigger if exists oh_ag61_guard_entity_update on public.oh_spiritual_entities;
create trigger oh_ag61_guard_entity_update before update of active,appointment_enabled
 on public.oh_spiritual_entities for each row execute function public.oh_ag61_guard_entity();
drop trigger if exists oh_ag61_guard_entity_delete on public.oh_spiritual_entities;
create trigger oh_ag61_guard_entity_delete before delete
 on public.oh_spiritual_entities for each row execute function public.oh_ag61_guard_entity();

-- Impede novas preferências apontando para entidades já indisponíveis.
-- Preferências antigas não são alteradas pela instalação.
create or replace function public.oh_ag61_guard_preference()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if new.default_entity_id is null then return new;end if;
 if tg_op='UPDATE' then
  if new.default_entity_id is not distinct from old.default_entity_id and new.organization_id=old.organization_id then return new;end if;
 end if;
 if exists(select 1 from oh_organizations o where o.id=new.organization_id and o.slug='tucxa') then
  perform 1 from oh_spiritual_entities e
  where e.id=new.default_entity_id and e.organization_id=new.organization_id
    and e.active is true and e.appointment_enabled is true for share;
  if not found then raise exception 'AG61_UNAVAILABLE_DEFAULT: entidade padrão indisponível';end if;
 end if;
 return new;
end;
$$;
drop trigger if exists oh_ag61_guard_preference_write on public.oh_tucxa_pilot_person_preferences;
create trigger oh_ag61_guard_preference_write before insert or update of default_entity_id,organization_id
 on public.oh_tucxa_pilot_person_preferences for each row execute function public.oh_ag61_guard_preference();

-- p_patch somente de servidor autorizado. Campos não enviados são preservados.
-- Para o piloto, calendário e vínculo do cavalinho são sincronizados dentro da mesma transação.
-- Bloqueios percorrem as mesmas tabelas do AG60; conflito/timeout aborta tudo.
create or replace function public.oh_ag61_apply_entity_change(
 p_org uuid,p_entity uuid,p_actor uuid,p_source text,p_patch jsonb,p_confirm text,p_pilot_sync jsonb)
returns jsonb
language plpgsql volatile security invoker set search_path=public,pg_temp
set lock_timeout='8s' as $$
declare
 v_before oh_spiritual_entities%rowtype;
 v_next oh_spiritual_entities%rowtype;
 v_impact jsonb;
 v_batch uuid:=gen_random_uuid();
 v_quantity bigint;
 v_rows bigint;
 v_cavalinho uuid;
begin
 if p_actor is null or p_source is null or p_source not in ('pilot','base-unica') or jsonb_typeof(p_patch) is distinct from 'object' then
  raise exception 'AG61_INVALID_REQUEST';
 end if;
 lock table public.oh_consulente_appointments,public.oh_people in share mode;
 lock table public.oh_spiritual_entities in share row exclusive mode;
 lock table public.oh_tucxa_pilot_person_preferences in share row exclusive mode;
 select e.* into v_before from oh_spiritual_entities e join oh_organizations o on o.id=e.organization_id and o.slug='tucxa'
 where e.organization_id=p_org and e.id=p_entity;
 if not found then raise exception 'AG61_ENTITY_NOT_FOUND';end if;
 v_next:=jsonb_populate_record(v_before,p_patch);
 if v_next.active is null or v_next.appointment_enabled is null
  or (v_next.active and v_next.appointment_enabled) or (not v_next.active and v_next.appointment_enabled) then
  raise exception 'AG61_INVALID_AVAILABILITY';
 end if;
 v_impact:=oh_ag61_entity_impact(p_org,p_entity);
 v_quantity:=(v_impact->>'quantity')::bigint;
 if (v_impact->>'blocked')::bigint>0 or
  ((v_quantity>0 or (v_impact->>'futureAppointments')::bigint>0) and p_confirm is distinct from v_impact->>'fingerprint') then
  return jsonb_build_object('ok',false,'impact',v_impact);
 end if;
 insert into oh_tucxa_ag60_default_changes(batch_id,organization_id,person_id,previous_preference_existed,previous_entity_id,new_entity_id,previous_updated_at)
 select v_batch,p_org,p.person_id,true,p_entity,(i->>'recommendedId')::uuid,p.updated_at
 from jsonb_array_elements(v_impact->'items') i
 join oh_tucxa_pilot_person_preferences p on p.organization_id=p_org and p.person_id=(i->>'personId')::uuid and p.default_entity_id=p_entity;
 get diagnostics v_rows=row_count;
 if v_rows<>v_quantity then raise exception 'AG61_IMPACT_CHANGED';end if;
 update oh_tucxa_pilot_person_preferences p set default_entity_id=(i->>'recommendedId')::uuid,updated_at=now()
 from jsonb_array_elements(v_impact->'items') i
 where p.organization_id=p_org and p.person_id=(i->>'personId')::uuid and p.default_entity_id=p_entity;
 get diagnostics v_rows=row_count;
 if v_rows<>v_quantity then raise exception 'AG61_IMPACT_CHANGED';end if;
 update oh_spiritual_entities set
   name=v_next.name,slug=v_next.slug,line=v_next.line,entity_type=v_next.entity_type,
   description=v_next.description,usual_materials=v_next.usual_materials,usual_days=v_next.usual_days,
   daily_capacity=v_next.daily_capacity,appointment_notes=v_next.appointment_notes,
   attends_consulentes=v_next.attends_consulentes,primary_medium_person_id=v_next.primary_medium_person_id,
   notes=v_next.notes,active=v_next.active,appointment_enabled=v_next.appointment_enabled,
   pilot_display_order=v_next.pilot_display_order,pilot_display_order_monday=v_next.pilot_display_order_monday,
   pilot_display_order_tuesday=v_next.pilot_display_order_tuesday,
   pilot_cavalinho_whatsapp_enabled=v_next.pilot_cavalinho_whatsapp_enabled,
   pilot_accepts_first_time_transfers=v_next.pilot_accepts_first_time_transfers,
   pilot_allows_nondefault_booking=v_next.pilot_allows_nondefault_booking,
   pilot_allows_same_day_booking=v_next.pilot_allows_same_day_booking,updated_at=now()
 where id=p_entity and organization_id=p_org;
 if p_pilot_sync is not null then
  if p_source<>'pilot' or jsonb_typeof(p_pilot_sync->'schedule') is distinct from 'array' then raise exception 'AG61_INVALID_SYNC';end if;
  v_cavalinho:=nullif(p_pilot_sync->>'cavalinhoPersonId','')::uuid;
  if v_cavalinho is not null and not exists(select 1 from oh_people p where p.id=v_cavalinho and p.organization_id=p_org) then raise exception 'AG61_INVALID_MEDIUM';end if;
  delete from oh_tucxa_pilot_entity_schedule where organization_id=p_org and entity_id=p_entity;
  insert into oh_tucxa_pilot_entity_schedule(organization_id,entity_id,weekday,month_occurrence,default_capacity,active)
  select p_org,p_entity,s.weekday,s.occurrence,v_next.daily_capacity,false
  from jsonb_to_recordset(p_pilot_sync->'schedule') as s(weekday text,occurrence integer);
  delete from oh_person_entity_links where organization_id=p_org and entity_id=p_entity and relationship_type='recebe';
  if v_cavalinho is not null then
   insert into oh_person_entity_links(organization_id,person_id,entity_id,relationship_type,active)
   values(p_org,v_cavalinho,p_entity,'recebe',true);
  end if;
 end if;
 insert into oh_tucxa_ag61_entity_changes(batch_id,organization_id,entity_id,actor_id,source,
  previous_active,previous_appointment_enabled,new_active,new_appointment_enabled,changed_defaults,future_appointments,fingerprint)
 values(v_batch,p_org,p_entity,p_actor,p_source,v_before.active,v_before.appointment_enabled,
  v_next.active,v_next.appointment_enabled,v_quantity,(v_impact->>'futureAppointments')::bigint,v_impact->>'fingerprint');
 return jsonb_build_object('ok',true,'quantity',v_quantity,'batchId',v_batch,'futureAppointments',v_impact->'futureAppointments');
end;
$$;
revoke all on function public.oh_ag61_entity_impact(uuid,uuid),public.oh_ag61_apply_entity_change(uuid,uuid,uuid,text,jsonb,text,jsonb),
 public.oh_ag61_guard_entity(),public.oh_ag61_guard_preference() from public,anon,authenticated;
grant execute on function public.oh_ag61_entity_impact(uuid,uuid),public.oh_ag61_apply_entity_change(uuid,uuid,uuid,text,jsonb,text,jsonb),
 public.oh_ag61_guard_entity(),public.oh_ag61_guard_preference() to service_role;
notify pgrst,'reload schema';
commit;
