-- Somente funcoes. Nenhum agendamento ou cadastro e alterado na instalacao.
begin;
set local lock_timeout='8s';
do $$begin
 if to_regprocedure('public.oh_tucxa_pilot_reschedule_appointment(uuid,uuid,uuid,uuid,date,text,timestamptz)') is null
 or to_regprocedure('public.oh_ag62_change_default(uuid,uuid,uuid)') is null
 or to_regclass('public.oh_ag67_choices') is null then raise exception 'Conferir AG62, AG67 e reagendamento';end if;
end $$;

create or replace function public.oh_doc56_avulso(org uuid,person uuid)
returns boolean language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
 select coalesce((select p.allow_different_entity is true or
 (select count(*) from public.oh_ag67_choices c where c.organization_id=org and c.person_id=person and c.default_id=e.id)
 < case when public.oh_ag66_is_passe(e.name,e.slug) then 2 else 1 end
 from public.oh_tucxa_pilot_person_preferences p join public.oh_spiritual_entities e
 on e.id=p.default_entity_id and e.organization_id=org where p.organization_id=org and p.person_id=person),true)
$$;

create or replace function public.oh_doc56_manage(org uuid,actor uuid,person uuid,op text,
 appt uuid,original date,entity uuid,destination date,token_hash text,deadline timestamptz)
returns integer language plpgsql security invoker set search_path=pg_catalog,public,pg_temp as $$
declare a record; pref record; access_level text:='approved'; new_order int; stamp timestamptz:=now();
begin
 if not exists(select from public.oh_people p join public.oh_organizations o on o.id=p.organization_id
 where o.id=org and o.slug='tucxa' and p.id=actor and p.active and p.auth_user_id is not null)
 or not exists(select from public.oh_people where organization_id=org and id=person and active)
 then raise exception 'DOC56_ACCESS';end if;
 if actor<>person then
  select approval_status into access_level from public.oh_tucxa_consulente_relationships
  where organization_id=org and owner_person_id=actor and related_person_id=person and active
  and approval_status in ('approved','booking_only') order by approval_status limit 1 for share;
  if not found then raise exception 'DOC56_ACCESS';end if;
 end if;
 if op='default' then
  if access_level<>'approved' then raise exception 'DOC56_ACCESS';end if;
  select * into pref from public.oh_tucxa_pilot_person_preferences where organization_id=org and person_id=person for update;
  if not found or pref.default_entity_id is null or pref.default_entity_id=entity or pref.default_entity_changed_at is not null
   then raise exception 'AG62_CHANGE_USED';end if;
  if not exists(select from public.oh_spiritual_entities e where e.id=pref.default_entity_id and e.organization_id=org and not public.oh_ag62_is_first(e.name,e.slug))
   or not exists(select from public.oh_spiritual_entities e where e.id=entity and e.organization_id=org and e.active and e.appointment_enabled and not public.oh_ag62_is_first(e.name,e.slug))
   then raise exception 'AG62_ENTITY';end if;
  update public.oh_tucxa_pilot_person_preferences set default_entity_id=entity,default_entity_changed_at=stamp,
   default_entity_changed_by_person_id=actor,updated_at=stamp where organization_id=org and person_id=person;
  insert into public.oh_tucxa_default_entity_history(organization_id,person_id,previous_entity_id,new_entity_id,changed_by_person_id,changed_at)
   values(org,person,pref.default_entity_id,entity,actor,stamp);
  return 1;
 end if;
 select * into a from public.oh_consulente_appointments where organization_id=org and id=appt and person_id=person for update;
 if not found or (access_level='booking_only' and a.scheduled_by_person_id is distinct from actor)
 or a.appointment_date is distinct from original or a.entity_id is distinct from entity
 or original<(stamp at time zone 'America/Sao_Paulo')::date or a.status not in ('solicitado','confirmado','aprovado')
 or a.arrival_status='arrived' or a.arrived_at is not null or a.forwarded_at is not null
 or coalesce(a.metadata,'{}'::jsonb) ? 'ag38Exclusion'
 or exists(select from public.oh_tucxa_pilot_day_closures where organization_id=org and appointment_date=original and stage='triage')
 then raise exception 'DOC56_CHANGED';end if;
 if op='cancel' then
  update public.oh_consulente_appointments set status='cancelado',confirmation_status='declined',cancelled_at=stamp,
    cancellation_reason='Cancelado pelo painel do consulente',updated_at=stamp,
    metadata=coalesce(metadata,'{}'::jsonb)||jsonb_build_object('doc56CancelledBy',actor)
    where organization_id=org and id=appt and person_id=person;
  return 0;
 elsif op='move' and destination<>original then
  select confirmed_order into strict new_order from public.oh_tucxa_pilot_reschedule_appointment(org,appt,actor,entity,destination,token_hash,deadline);
  return new_order;
 else raise exception 'DOC56_ACTION';end if;
end $$;
revoke all on function public.oh_doc56_avulso(uuid,uuid), public.oh_doc56_manage(uuid,uuid,uuid,text,uuid,date,uuid,date,text,timestamptz) from public,anon,authenticated;
grant execute on function public.oh_doc56_avulso(uuid,uuid), public.oh_doc56_manage(uuid,uuid,uuid,text,uuid,date,uuid,date,text,timestamptz) to service_role;
commit;
