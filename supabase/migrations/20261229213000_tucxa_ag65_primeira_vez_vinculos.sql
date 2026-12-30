-- AG65: Primeira Vez e protecao do ultimo vinculo de WhatsApp.
-- Instalacao transacional, sem saneamento de dados anteriores.
begin;
set local lock_timeout='8s';
do $$begin
 if to_regprocedure('public.oh_ag62_initial_visit(uuid,uuid,boolean,uuid)') is null
 or to_regprocedure('public.oh_ag62_first_booking_guard()') is null
 or to_regprocedure('public.oh_ag59_create_dependent(uuid,uuid,text,text,text,uuid,text,text)') is null
 or strpos(coalesce(pg_get_functiondef(to_regprocedure('public.oh_ag59_create_dependent(uuid,uuid,text,text,text,uuid,text,text)')),''),'or p_mode<>(case when reception then')>0
 or not exists(select from pg_trigger where tgrelid='public.oh_consulente_appointments'::regclass and tgname='ag62_first_booking_guard' and tgenabled in ('O','A') and not tgisinternal)
 or to_regprocedure('public.oh_tucxa_ag48_link(uuid,uuid,uuid,uuid,text,uuid[],boolean)') is null
 or to_regprocedure('public.oh_ag50_recipients(uuid,uuid[])') is null
 or to_regprocedure('public.oh_ag57_phone_lookup(uuid,text)') is null
 or to_regclass('public.oh_tucxa_appointment_entity_changes') is null
 or not exists(select from pg_trigger where tgrelid='public.oh_people'::regclass and tgname='ag63_guard_email' and tgenabled in ('O','A') and not tgisinternal)
 then raise exception 'AG65_REQUIRES_AG48_AG50_AG62_AG63_AG64';end if;
end$$;

create or replace function public.oh_ag65_first_entity(p_org uuid)
returns uuid language sql stable security invoker set search_path=public,pg_temp as $$
 select case when count(*)=1 then min(e.id::text)::uuid end
 from oh_spiritual_entities e join oh_organizations o on o.id=e.organization_id and o.slug='tucxa'
 where e.organization_id=p_org and e.active and e.appointment_enabled and oh_ag62_is_first(e.name,e.slug)
$$;

-- Candidatos conservadores: declaracao explicita, sem padrao, sem atendimento
-- em outra entidade ou classificacao corrigida, sem transferencia anterior.
create or replace function public.oh_ag65_backfill_candidates(p_org uuid)
returns table(person_id uuid) language sql stable security invoker set search_path=public,pg_temp as $$
 select pref.person_id from oh_tucxa_pilot_person_preferences pref
 join oh_people p on p.id=pref.person_id and p.organization_id=p_org and p.active
 join oh_organizations o on o.id=p_org and o.slug='tucxa'
 where pref.organization_id=p_org and pref.pilot_declared_first_time is true and pref.default_entity_id is null
 and not exists(select from oh_consulente_appointments a
  left join oh_spiritual_entities e on e.id=a.entity_id and e.organization_id=p_org
  where a.organization_id=p_org and a.person_id=pref.person_id
   and (not oh_ag62_is_first(e.name,e.slug) or coalesce(a.metadata->>'firstTimeClassificationCorrected','false')='true'
    or exists(select from oh_tucxa_appointment_entity_changes c where c.organization_id=p_org and c.appointment_id=a.id and c.previous_entity_id is distinct from c.new_entity_id)))
$$;

create or replace function public.oh_ag62_initial_visit(p_org uuid,p_id uuid,p_first boolean,p_entity uuid)
returns void language plpgsql security invoker set search_path=public,pg_temp as $$
declare first_id uuid;
begin
 if p_first is null or (p_first and p_entity is not null) or (not p_first and p_entity is null) then raise exception 'AG62_VISIT_REQUIRED'; end if;
 if not exists(select from oh_people p join oh_organizations o on o.id=p.organization_id and o.slug='tucxa' where p.id=p_id and p.organization_id=p_org and p.active) then raise exception 'AG62_PERSON';end if;
 if not p_first and not exists(select from oh_spiritual_entities e where e.organization_id=p_org and e.id=p_entity and e.active and e.appointment_enabled and not oh_ag62_is_first(e.name,e.slug)) then raise exception 'AG62_ENTITY';end if;
 if p_first then
  first_id:=public.oh_ag65_first_entity(p_org);
  if first_id is null then raise exception 'AG65_FIRST_CONFIG';end if;
  p_entity:=first_id;
 end if;
 -- Nao reclassifica pessoas nem reinicia a troca unica.
 insert into oh_tucxa_pilot_person_preferences(organization_id,person_id,pilot_declared_first_time,default_entity_id,allow_different_entity,ag62_visit_declared_at)
 values(p_org,p_id,p_first,p_entity,false,now());
end $$;

create or replace function public.oh_ag62_first_booking_guard()
returns trigger language plpgsql security invoker set search_path=public,pg_temp as $$
declare first_visit boolean; selected_first boolean; used_first boolean; default_id uuid; default_first boolean; declared_at timestamptz;
begin
 if new.person_id is null or not exists(select from oh_organizations where id=new.organization_id and slug='tucxa') then return new;end if;
 -- Serializa junto a preferencia; nao le estado anterior ao bloqueio.
 perform 1 from oh_people where id=new.person_id and organization_id=new.organization_id for update;
 select pref.pilot_declared_first_time,pref.default_entity_id,pref.ag62_visit_declared_at,
        oh_ag62_is_first(e.name,e.slug)
 into first_visit,default_id,declared_at,default_first
 from oh_tucxa_pilot_person_preferences pref
 left join oh_spiritual_entities e on e.id=pref.default_entity_id and e.organization_id=pref.organization_id
 where pref.organization_id=new.organization_id and pref.person_id=new.person_id
 for share of pref;
 if not found then return new;end if;
 if default_first and new.entity_id is distinct from default_id then raise exception 'AG65_FIRST_ONLY';end if;
 if declared_at is null and not default_first then return new;end if;
 select oh_ag62_is_first(e.name,e.slug) into selected_first from oh_spiritual_entities e where e.id=new.entity_id and e.organization_id=new.organization_id;
 if not found then return new;end if;
 select exists(
  select from oh_consulente_appointments a left join oh_spiritual_entities e on e.id=a.entity_id
  where a.organization_id=new.organization_id and a.person_id=new.person_id
   and coalesce(a.metadata->>'firstTimeClassificationCorrected','false')<>'true'
   and (oh_ag62_is_first(e.name,e.slug) or coalesce(a.metadata->>'firstTimeAppointment','false')='true'
    or exists(select from oh_tucxa_appointment_entity_changes c join oh_spiritual_entities prior on prior.id=c.previous_entity_id
     where c.organization_id=a.organization_id and c.appointment_id=a.id and oh_ag62_is_first(prior.name,prior.slug)))
 ) into used_first;
 if first_visit and not used_first and not selected_first then raise exception 'AG62_FIRST_BOOKING';end if;
 if selected_first and ((not coalesce(first_visit,false) and not default_first) or used_first) then raise exception 'AG62_FIRST_ALREADY';end if;
 return new;
end $$;

create or replace function public.oh_ag62_change_default(p_org uuid,p_id uuid,p_entity uuid)
returns text language plpgsql security invoker set search_path=public,pg_temp as $$
declare pref record; target_name text; changed timestamptz:=now();
begin
 if not exists(select from oh_people p join oh_organizations o on o.id=p.organization_id and o.slug='tucxa' where p.organization_id=p_org and p.id=p_id and p.active and p.auth_user_id is not null) then raise exception 'AG62_PERSON';end if;
 select * into pref from oh_tucxa_pilot_person_preferences where organization_id=p_org and person_id=p_id for update;
 if not found or pref.default_entity_id is null then raise exception 'AG62_NO_DEFAULT';end if;
 if exists(select from oh_spiritual_entities e where e.id=pref.default_entity_id and e.organization_id=p_org and oh_ag62_is_first(e.name,e.slug)) then raise exception 'AG65_PENDING_TRANSFER';end if;
 if pref.default_entity_changed_at is not null then raise exception 'AG62_CHANGE_USED';end if;
 if pref.default_entity_id=p_entity then raise exception 'AG62_SAME_ENTITY';end if;
 select name into target_name from oh_spiritual_entities where organization_id=p_org and id=p_entity and active and appointment_enabled and not oh_ag62_is_first(name,slug) for share;
 if not found then raise exception 'AG62_ENTITY';end if;
 update oh_tucxa_pilot_person_preferences set default_entity_id=p_entity,default_entity_changed_at=changed,default_entity_changed_by_person_id=p_id,updated_at=changed where organization_id=p_org and person_id=p_id;
 insert into oh_tucxa_default_entity_history(organization_id,person_id,previous_entity_id,new_entity_id,changed_by_person_id,changed_at)
 values(p_org,p_id,pref.default_entity_id,p_entity,p_id,changed);
 return target_name;
end $$;

-- A transferencia e a preferencia passam a ser uma unica transacao:
-- ambas as RPCs de troca gravam a tabela de historico apos alterar o agendamento.
create or replace function public.oh_ag65_transfer_default()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare person uuid; previous_default uuid; appt record; target record; source_first boolean;
begin
 if not exists(select from oh_organizations where id=new.organization_id and slug='tucxa') or new.previous_entity_id is not distinct from new.new_entity_id then return new;end if;
 select oh_ag62_is_first(name,slug) into source_first from oh_spiritual_entities where organization_id=new.organization_id and id=new.previous_entity_id;
 if not coalesce(source_first,false) then return new;end if;
 select a.person_id,a.entity_id,a.metadata into appt from oh_consulente_appointments a where a.organization_id=new.organization_id and a.id=new.appointment_id;
 if not found or appt.entity_id is distinct from new.new_entity_id then raise exception 'AG65_TRANSFER_CONTEXT';end if;
 person:=appt.person_id;
 if person is not null then
  perform 1 from oh_people where id=person and organization_id=new.organization_id for update;
  select default_entity_id into previous_default from oh_tucxa_pilot_person_preferences where organization_id=new.organization_id and person_id=person for update;
 end if;
 select e.id,e.name into target from oh_spiritual_entities e where e.organization_id=new.organization_id and e.id=new.new_entity_id
  and e.active and e.appointment_enabled and e.pilot_accepts_first_time_transfers is true and not oh_ag62_is_first(e.name,e.slug) for share;
 if not found then raise exception 'AG65_FIRST_DESTINATION';end if;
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
drop trigger if exists ag65_transfer_default on public.oh_tucxa_appointment_entity_changes;
create trigger ag65_transfer_default after insert on public.oh_tucxa_appointment_entity_changes for each row execute function public.oh_ag65_transfer_default();

-- Nao permitir mudar a entidade de uma reserva Primeira Vez por UPDATE
-- independente, sem a troca registrada na mesma transacao.
create or replace function public.oh_ag65_transfer_guard()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if old.entity_id is not distinct from new.entity_id or not exists(select from oh_organizations where id=old.organization_id and slug='tucxa') then return new;end if;
 if exists(select from oh_spiritual_entities where organization_id=old.organization_id and id=old.entity_id and oh_ag62_is_first(name,slug))
  then
  if not exists(select from oh_tucxa_appointment_entity_changes c where c.organization_id=old.organization_id
   and c.appointment_id=old.id and c.previous_entity_id=old.entity_id and c.new_entity_id=new.entity_id and c.changed_at>=transaction_timestamp())
  then raise exception 'AG65_PENDING_TRANSFER';end if;
 end if;
 return new;
end $$;
drop trigger if exists ag65_transfer_guard on public.oh_consulente_appointments;
create constraint trigger ag65_transfer_guard after update on public.oh_consulente_appointments deferrable initially deferred for each row when (old.entity_id is distinct from new.entity_id) execute function public.oh_ag65_transfer_guard();

-- Preserva a preferencia Primeira Vez ate a transferencia real. A AG61 nao
-- deve migrar automaticamente esses cadastros para Passe. Revisao explicita
-- de classificacao deve ser tratada separadamente.
create or replace function public.oh_ag65_default_guard()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if not exists(select from oh_organizations where id=new.organization_id and slug='tucxa') then return new;end if;
 if exists(select from oh_spiritual_entities where organization_id=new.organization_id and id=new.default_entity_id and oh_ag62_is_first(name,slug)) then new.allow_different_entity:=false;end if;
 if tg_op='INSERT' then return new;end if;
 if old.default_entity_id is not distinct from new.default_entity_id then return new;end if;
 if exists(select from oh_spiritual_entities where organization_id=old.organization_id and id=old.default_entity_id and oh_ag62_is_first(name,slug))
 and not exists(select from oh_tucxa_appointment_entity_changes c join oh_consulente_appointments a on a.id=c.appointment_id and a.organization_id=c.organization_id
  where c.organization_id=old.organization_id and a.person_id=old.person_id and c.previous_entity_id=old.default_entity_id
   and c.new_entity_id=new.default_entity_id and a.entity_id=new.default_entity_id and c.changed_at>=transaction_timestamp())
 then raise exception 'AG65_PENDING_TRANSFER';end if;
 return new;
end $$;
drop trigger if exists ag65_default_guard on public.oh_tucxa_pilot_person_preferences;
create trigger ag65_default_guard before insert or update of default_entity_id,allow_different_entity on public.oh_tucxa_pilot_person_preferences for each row execute function public.oh_ag65_default_guard();

-- Contatos diretos validos conforme AG50/AG57. Nunca usar nome ou parentes
-- de parentes. Uma relacao inversa inativa invalida o par.
create or replace function public.oh_ag65_contacts(p_org uuid,p_id uuid)
returns table(contact_id uuid) language sql stable security invoker set search_path=public,pg_temp as $$
 select distinct q.id from oh_tucxa_consulente_relationships r
 join oh_people q on q.id=r.owner_person_id and q.organization_id=p_org and q.active
 where r.organization_id=p_org and r.related_person_id=p_id and r.owner_person_id<>p_id
 and r.active and r.approval_status in ('approved','booking_only')
 and oh_ag50_phone(coalesce(nullif(q.whatsapp,''),q.normalized_whatsapp)) ~ '^[1-9][0-9]9[0-9]{8}$'
 and (select count(*) from oh_ag57_phone_lookup(p_org,oh_ag50_phone(coalesce(nullif(q.whatsapp,''),q.normalized_whatsapp))))=1
 and not exists(select from oh_tucxa_consulente_relationships x where x.organization_id=p_org and x.owner_person_id=p_id
  and x.related_person_id=q.id and (x.active is not true or coalesce(x.approval_status,'') not in ('approved','booking_only')))
$$;

-- p_actor preenchido pela RPC de desvinculacao, para reassociacao auditada
-- quando resta UM contato. Em outras operacoes, exigir escolha explicita
-- se o destinatario AG50 ja nao for valido.
create or replace function public.oh_ag65_check_unlink(p_org uuid,p_id uuid,p_removed uuid,p_actor uuid)
returns void language plpgsql security invoker set search_path=public,pg_temp as $$
declare own_phone text; removed_phone text; candidate uuid; amount integer; recipient uuid; configured uuid; has_config boolean;
begin
 if p_id is null or p_removed is null or p_id=p_removed or not exists(select from oh_organizations where id=p_org and slug='tucxa') then return;end if;
 select oh_ag50_phone(coalesce(nullif(whatsapp,''),normalized_whatsapp)) into own_phone from oh_people where id=p_id and organization_id=p_org and active;
 if not found or own_phone ~ '^[1-9][0-9]9[0-9]{8}$' then return;end if;
 select oh_ag50_phone(coalesce(nullif(whatsapp,''),normalized_whatsapp)) into removed_phone from oh_people where id=p_removed and organization_id=p_org and active;
 if not found or removed_phone !~ '^[1-9][0-9]9[0-9]{8}$' then return;end if;
 if exists(select from oh_ag65_contacts(p_org,p_id) c where c.contact_id=p_removed) then return;end if;
 select count(*),min(c.contact_id::text)::uuid into amount,candidate from oh_ag65_contacts(p_org,p_id) c;
 if amount=0 then raise exception 'AG65_LAST_CONTACT';end if;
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

-- Trava cedo tambem as operacoes legadas e diretas; valida o estado FINAL
-- via constraint trigger. Exclusao autorizada AG62 remove a pessoa e,
-- portanto, nao se confunde com desvincular uma pessoa que permanece ativa.
create or replace function public.oh_ag65_link_lost(old_r public.oh_tucxa_consulente_relationships,new_r public.oh_tucxa_consulente_relationships,deleted boolean)
returns boolean language sql immutable set search_path=public,pg_temp as $$
 select (old_r).active is true and (old_r).approval_status in ('approved','booking_only') and (old_r).related_person_id is not null
 and (deleted or (new_r).active is not true or coalesce((new_r).approval_status,'') not in ('approved','booking_only')
 or (old_r).organization_id is distinct from (new_r).organization_id or (old_r).owner_person_id is distinct from (new_r).owner_person_id or (old_r).related_person_id is distinct from (new_r).related_person_id)
$$;
create table if not exists public.oh_tucxa_ag65_link_revision(
 organization_id uuid primary key references public.oh_organizations(id),revision bigint not null default 0
);
alter table public.oh_tucxa_ag65_link_revision enable row level security;
revoke all on public.oh_tucxa_ag65_link_revision from public,anon,authenticated;
grant select,insert,update on public.oh_tucxa_ag65_link_revision to service_role;

create or replace function public.oh_ag65_link_lock()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if (case when tg_op='DELETE' then oh_ag65_link_lost(old,null::public.oh_tucxa_consulente_relationships,true) else oh_ag65_link_lost(old,new,false) end) and exists(select from oh_organizations where id=old.organization_id and slug='tucxa') then
  perform pg_advisory_xact_lock(hashtextextended('ag48:'||old.organization_id::text,0));
  insert into oh_tucxa_ag65_link_revision(organization_id,revision) values(old.organization_id,1)
  on conflict(organization_id) do update set revision=oh_tucxa_ag65_link_revision.revision+1;
 end if;
 if tg_op='DELETE' then return old;end if;return new;
end $$;
create or replace function public.oh_ag65_link_guard()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if (case when tg_op='DELETE' then oh_ag65_link_lost(old,null::public.oh_tucxa_consulente_relationships,true) else oh_ag65_link_lost(old,new,false) end) then
  perform oh_ag65_check_unlink(old.organization_id,old.owner_person_id,old.related_person_id,null);
  perform oh_ag65_check_unlink(old.organization_id,old.related_person_id,old.owner_person_id,null);
 end if;
 return null;
end $$;
drop trigger if exists ag65_link_lock on public.oh_tucxa_consulente_relationships;
create trigger ag65_link_lock before update or delete on public.oh_tucxa_consulente_relationships for each row execute function public.oh_ag65_link_lock();
drop trigger if exists ag65_link_guard on public.oh_tucxa_consulente_relationships;
create constraint trigger ag65_link_guard after update or delete on public.oh_tucxa_consulente_relationships deferrable initially deferred for each row execute function public.oh_ag65_link_guard();

create or replace function public.oh_tucxa_ag48_link(
 p_org uuid,p_actor uuid,p_owner uuid,p_target uuid,p_relation text,p_peers uuid[],p_active boolean
) returns void language plpgsql security invoker set search_path=public,pg_temp as $$
declare
 member uuid; src uuid; dst uuid; label text; display_name text; row_id uuid;
begin
 perform pg_advisory_xact_lock(hashtextextended('ag48:'||p_org::text,0));
 if p_target=p_owner or p_active is null or length(trim(coalesce(p_relation,''))) not between 1 and 80
 or not exists(select 1 from public.oh_people where organization_id=p_org and id=p_actor and active)
 then raise exception 'AG48_INVALID'; end if;
 foreach member in array array_prepend(p_owner,coalesce(p_peers,'{}'::uuid[])) loop
   if member is null or member=p_target or (member<>p_owner and not exists(
    select 1 from public.oh_tucxa_consulente_relationships where organization_id=p_org
      and owner_person_id=p_owner and related_person_id=member and active and approval_status in ('approved','booking_only')
   )) then raise exception 'AG48_STALE_LINK'; end if;
   if (select count(*) from public.oh_people where organization_id=p_org and id in (member,p_target) and active) <> 2
     then raise exception 'AG48_INACTIVE'; end if;
   foreach src in array array[member,p_target] loop
     dst:=case when src=member then p_target else member end;
     label:=case when src=p_owner then trim(p_relation) else 'Pessoa vinculada' end;
     select full_name into strict display_name from public.oh_people where id=dst and organization_id=p_org;
     select id into row_id from public.oh_tucxa_consulente_relationships
       where organization_id=p_org and owner_person_id=src and related_person_id=dst
       order by active desc,updated_at desc limit 1 for update;
     if not p_active then
       update public.oh_tucxa_consulente_relationships set active=false, updated_at=now()
         where organization_id=p_org and owner_person_id=src and related_person_id=dst;
     elsif row_id is not null then
       update public.oh_tucxa_consulente_relationships set active=true,
         approval_status=case when approval_status='approved' then 'approved' else 'booking_only' end,
         relationship=case when src=p_owner then label else relationship end,updated_at=now()
         where id=row_id;
     else
       -- Colisao com homonimo no indice legado: nunca substituir por nome.
       if exists(select 1 from public.oh_tucxa_consulente_relationships where organization_id=p_org and owner_person_id=src and related_name=display_name)
         then display_name:=display_name||' ['||dst::text||']'; end if;
       insert into public.oh_tucxa_consulente_relationships
         (organization_id,owner_person_id,related_person_id,related_name,relationship,created_by_person_id,active,approval_status)
         values(p_org,src,dst,display_name,label,p_actor,true,'booking_only');
     end if;
   end loop;
   insert into public.oh_tucxa_ag48_link_log(organization_id,actor_id,owner_id,target_id,active)
      values(p_org,p_actor,member,p_target,p_active);
 end loop;
 if not p_active and exists(select from oh_organizations where id=p_org and slug='tucxa') then
  -- Valida o conjunto completo, inclusive os pares adicionais.
  foreach member in array array_prepend(p_owner,coalesce(p_peers,'{}'::uuid[])) loop
   perform public.oh_ag65_check_unlink(p_org,member,p_target,p_actor);
   perform public.oh_ag65_check_unlink(p_org,p_target,member,p_actor);
  end loop;
 end if;
end $$;

revoke all on function public.oh_ag65_first_entity(uuid),
 public.oh_ag65_backfill_candidates(uuid),
 public.oh_ag65_transfer_default(),
 public.oh_ag65_transfer_guard(),
 public.oh_ag65_default_guard(),
 public.oh_ag65_contacts(uuid,uuid),
 public.oh_ag65_check_unlink(uuid,uuid,uuid,uuid),
 public.oh_ag65_link_lost(public.oh_tucxa_consulente_relationships,public.oh_tucxa_consulente_relationships,boolean),
 public.oh_ag65_link_lock(),
 public.oh_ag65_link_guard(),
 public.oh_ag62_initial_visit(uuid,uuid,boolean,uuid),
 public.oh_ag62_first_booking_guard(),
 public.oh_ag62_change_default(uuid,uuid,uuid),
 public.oh_tucxa_ag48_link(uuid,uuid,uuid,uuid,text,uuid[],boolean) from public,anon,authenticated;
grant execute on function public.oh_ag65_first_entity(uuid),
 public.oh_ag65_backfill_candidates(uuid),
 public.oh_ag65_transfer_default(),
 public.oh_ag65_transfer_guard(),
 public.oh_ag65_default_guard(),
 public.oh_ag65_contacts(uuid,uuid),
 public.oh_ag65_check_unlink(uuid,uuid,uuid,uuid),
 public.oh_ag65_link_lost(public.oh_tucxa_consulente_relationships,public.oh_tucxa_consulente_relationships,boolean),
 public.oh_ag65_link_lock(),
 public.oh_ag65_link_guard(),
 public.oh_ag62_initial_visit(uuid,uuid,boolean,uuid),
 public.oh_ag62_first_booking_guard(),
 public.oh_ag62_change_default(uuid,uuid,uuid),
 public.oh_tucxa_ag48_link(uuid,uuid,uuid,uuid,text,uuid[],boolean) to service_role;
commit;
