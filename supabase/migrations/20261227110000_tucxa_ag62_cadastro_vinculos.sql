-- AG62: instalacao aditiva. Nao exclui nem modifica cadastros existentes.
begin;
set local lock_timeout='8s';
do $$begin
 if to_regprocedure('public.oh_ag57_actor_is_reception(uuid,uuid)') is null
 or to_regprocedure('public.oh_ag59_create_dependent(uuid,uuid,text,text,text,uuid,text,text)') is null
 or to_regprocedure('public.oh_ag54_remove(uuid,uuid,uuid,text)') is null then
  raise exception 'AG62: AG54/AG57/AG59 ausentes.';
 end if;
end$$;

-- Somente novos cadastros. NULL continua significando cadastro anterior sem declaracao.
alter table public.oh_tucxa_pilot_person_preferences
 add column if not exists ag62_visit_declared_at timestamptz;

create or replace function public.oh_ag62_is_first(p_name text,p_slug text)
returns boolean language sql immutable set search_path=public,pg_temp as $$
 select replace(lower(coalesce(p_slug,'')||' '||coalesce(p_name,'')),'_','-') ~ '(^|[[:space:]-])primeira[[:space:]-]+vez($|[[:space:]-])'
$$;

create or replace function public.oh_ag62_initial_visit(p_org uuid,p_id uuid,p_first boolean,p_entity uuid)
returns void language plpgsql security invoker set search_path=public,pg_temp as $$
begin
 if p_first is null or (p_first and p_entity is not null) or (not p_first and p_entity is null) then raise exception 'AG62_VISIT_REQUIRED'; end if;
 if not exists(select from oh_people p join oh_organizations o on o.id=p.organization_id and o.slug='tucxa' where p.id=p_id and p.organization_id=p_org and p.active) then raise exception 'AG62_PERSON';end if;
 if not p_first and not exists(select from oh_spiritual_entities e where e.organization_id=p_org and e.id=p_entity and e.active and e.appointment_enabled and not oh_ag62_is_first(e.name,e.slug)) then raise exception 'AG62_ENTITY';end if;
 -- Nao reclassifica pessoas nem reinicia a troca unica.
 insert into oh_tucxa_pilot_person_preferences(organization_id,person_id,pilot_declared_first_time,default_entity_id,allow_different_entity,ag62_visit_declared_at)
 values(p_org,p_id,p_first,p_entity,false,now());
end $$;

create or replace function public.oh_ag62_create_own(p_org uuid,p_actor uuid,p_name text,p_phone text,p_email text,p_auth_email text,p_birth date,p_first boolean,p_entity uuid)
returns uuid language plpgsql security invoker set search_path=public,pg_temp as $$
declare pid uuid;
begin
 pid:=oh_ag57_create_own(p_org,p_actor,p_name,p_phone,p_email,p_auth_email,p_birth);
 perform oh_ag62_initial_visit(p_org,pid,p_first,p_entity);
 return pid;
end $$;
create or replace function public.oh_ag62_create_dependent(p_org uuid,p_actor uuid,p_name text,p_email text,p_mode text,p_contact uuid,p_phone text,p_relation text,p_first boolean,p_entity uuid)
returns uuid language plpgsql security invoker set search_path=public,pg_temp as $$
declare pid uuid;
begin
 pid:=oh_ag59_create_dependent(p_org,p_actor,p_name,p_email,p_mode,p_contact,p_phone,p_relation);
 perform oh_ag62_initial_visit(p_org,pid,p_first,p_entity);
 return pid;
end $$;

-- Cadastro publico: nova pessoa + declaracao atomicos, sem sobrescrever
-- identidade ocupada. O Auth continua sendo provisionado pela API existente.
create or replace function public.oh_ag62_create_public(p_org uuid,p_name text,p_phone text,p_email text,p_auth_email text,p_privacy_version text,p_opt_in boolean,p_first boolean,p_entity uuid)
returns uuid language plpgsql security invoker set search_path=public,pg_temp as $$
declare pid uuid;
begin
 if not exists(select from oh_organizations where id=p_org and slug='tucxa') or
 trim(coalesce(p_name,'')) !~ '[^[:space:]]+[[:space:]]+[^[:space:]]+' or length(p_name)>160 or p_name ~ '[[:digit:]]' or
 coalesce(p_phone,'') !~ '^[1-9][0-9]9[0-9]{8}$' or p_phone='19989045150' then raise exception 'AG62_CONTACT';end if;
 perform pg_advisory_xact_lock(hashtextextended('ag50:'||p_org::text||p_phone,0));
 if exists(select from oh_ag57_phone_lookup(p_org,p_phone)) or exists(select from oh_people where organization_id=p_org and lower(email)=lower(p_auth_email)) then raise exception 'AG57_PHONE_OCCUPIED';end if;
 insert into oh_people(organization_id,full_name,email,whatsapp,normalized_whatsapp,active,notification_email,
 privacy_notice_accepted_at,privacy_notice_version,privacy_notice_source,communications_opt_in,communications_opt_in_at,communications_opt_in_source,notes)
 values(p_org,trim(p_name),p_auth_email,p_phone,p_phone,true,nullif(p_email,''),now(),p_privacy_version,'cadastro-consulente-tucxa',
 coalesce(p_opt_in,false),case when p_opt_in then now() end,case when p_opt_in then 'cadastro-consulente-tucxa' end,'Cadastro de consulente criado pelo site do Tucxa.')
 returning id into pid;
 perform oh_ag62_initial_visit(p_org,pid,p_first,p_entity);
 return pid;
end $$;
revoke all on function public.oh_ag62_create_public(uuid,text,text,text,text,text,boolean,boolean,uuid) from public,anon,authenticated;
grant execute on function public.oh_ag62_create_public(uuid,text,text,text,text,text,boolean,boolean,uuid) to service_role;

-- Cadastro pelo diretorio de vinculos: responsavel validado, identidade e
-- preferencia na mesma transacao. Nenhum vinculo por coincidencia de nome.
create or replace function public.oh_ag62_create_linked(p_org uuid,p_actor uuid,p_owner uuid,p_name text,p_phone text,p_relation text,p_peers uuid[],p_first boolean,p_entity uuid)
returns uuid language plpgsql security invoker set search_path=public,pg_temp as $$
declare pid uuid; owner_phone text; owner_name text;
begin
 perform oh_ag57_actor_is_reception(p_org,p_actor);
 if trim(coalesce(p_name,'')) !~ '[^[:space:]]+[[:space:]]+[^[:space:]]+' or length(p_name)>160 or p_name ~ '[[:digit:]]' then raise exception 'AG62_NAME';end if;
 perform pg_advisory_xact_lock(hashtextextended('ag48:'||p_org::text,0));
 select oh_ag50_phone(coalesce(nullif(whatsapp,''),normalized_whatsapp)),full_name into owner_phone,owner_name from oh_people
 where id=p_owner and organization_id=p_org and active for share;
 if coalesce(p_phone,'')='' then
  if owner_phone is null or owner_phone !~ '^[1-9][0-9]9[0-9]{8}$' or (select count(*) from oh_ag57_phone_lookup(p_org,owner_phone))<>1 then raise exception 'AG62_CONTACT';end if;
 else
  if p_phone !~ '^[1-9][0-9]9[0-9]{8}$' or p_phone='19989045150' then raise exception 'AG62_CONTACT';end if;
  perform pg_advisory_xact_lock(hashtextextended('ag50:'||p_org::text||p_phone,0));
  if exists(select from oh_ag57_phone_lookup(p_org,p_phone)) then raise exception 'AG57_PHONE_OCCUPIED';end if;
 end if;
 if owner_name is null or lower(trim(owner_name))=lower(trim(p_name)) or exists(select from oh_tucxa_consulente_relationships r join oh_people p on p.id=r.related_person_id where r.organization_id=p_org and r.owner_person_id=p_owner and lower(trim(p.full_name))=lower(trim(p_name))) then raise exception 'AG57_NAME_REVIEW';end if;
 insert into oh_people(organization_id,full_name,whatsapp,active,registration_source,created_by_person_id,privacy_notice_accepted_at,privacy_notice_version,privacy_notice_source)
 values(p_org,trim(p_name),nullif(p_phone,''),true,'recepcao',p_actor,now(),'2026-07-20','recepcao') returning id into pid;
 perform oh_ag62_initial_visit(p_org,pid,p_first,p_entity);
 perform oh_tucxa_ag48_link(p_org,p_actor,p_owner,pid,p_relation,p_peers,true);
 if coalesce(p_phone,'')='' then
  insert into oh_tucxa_ag50_contacts(organization_id,person_id,contact_id,actor_id) values(p_org,pid,p_owner,p_actor);
 end if;
 insert into oh_tucxa_ag50_events(organization_id,person_id,actor_id,other_id,event) values(p_org,pid,p_actor,p_owner,'ag62-linked-new');
 return pid;
end $$;

-- Check nao altera dados. Retorna motivo especifico, inclusive a coluna de
-- qualquer dependencia nao prevista. A conta Auth nunca e excluida pela AG62.
create or replace function public.oh_ag62_removal_plan(p_org uuid,p_id uuid)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare p record; f record; n bigint; history boolean; own_contact uuid; mode text:='delete'; reason text; registration_links bigint:=0;
begin
 select q.* into p from oh_people q join oh_organizations o on o.id=q.organization_id and o.slug='tucxa'
 where q.organization_id=p_org and q.id=p_id and q.active;
 if not found then return jsonb_build_object('mode','blocked','reason','Cadastro ativo não encontrado no TUCXA.');end if;
 if oh_ag50_phone(coalesce(nullif(p.whatsapp,''),p.normalized_whatsapp))='19989045150' then return jsonb_build_object('mode','blocked','reason','Cadastro institucional da Recepção: não pode ser excluído.');end if;
 if p.auth_user_id is not null then return jsonb_build_object('mode','blocked','reason','Possui conta de acesso Supabase Auth. A exclusão exige revisão da conta e de outros acessos na Base Única; não apague a conta diretamente.');end if;
 if exists(select from oh_memberships m left join oh_roles r on r.id=m.role_id where m.person_id=p_id and (m.organization_id<>p_org or r.slug is distinct from 'consulente' or coalesce(r.is_admin_role,false))) then return jsonb_build_object('mode','blocked','reason','Possui perfil institucional ou vínculo com outra organização.');end if;
 if exists(select from oh_tucxa_pilot_person_preferences where person_id=p_id and organization_id<>p_org) or exists(select from oh_tucxa_ag50_contacts where person_id=p_id and organization_id<>p_org) then return jsonb_build_object('mode','blocked','reason','Possui preferências ou contatos de outra organização.');end if;
 select contact_id into own_contact from oh_tucxa_ag50_contacts where organization_id=p_org and person_id=p_id;
 if exists(select from oh_tucxa_ag50_contacts where contact_id=p_id and person_id<>p_id) then return jsonb_build_object('mode','blocked','reason','É o contato de WhatsApp de outro consulente. Altere o responsável dos terceiros antes de excluir.');end if;
 if exists(select from oh_tucxa_ag50_contacts where actor_id=p_id and person_id<>p_id) then return jsonb_build_object('mode','blocked','reason','Este cadastro é o operador responsável por configurações de contato de terceiros. Revise as dependências de auditoria.');end if;
 if exists(select from oh_tucxa_link_requests where requester_person_id=p_id and status='pending') then return jsonb_build_object('mode','blocked','reason','Possui solicitação de vínculo pendente. Resolva a solicitação antes de excluir.');end if;
 if exists(select from oh_consulente_appointments where organization_id=p_org and (person_id=p_id or source_contact_person_id=p_id or scheduled_by_person_id=p_id) and appointment_date >= (now() at time zone 'America/Sao_Paulo')::date and status not in ('cancelado','concluido')) then return jsonb_build_object('mode','blocked','reason','Possui agendamentos de hoje ou futuros (inclusive como responsável). Resolva-os primeiro.');end if;
 history:=exists(select from oh_consulente_appointments where person_id=p_id or source_contact_person_id=p_id or scheduled_by_person_id=p_id) or exists(select from oh_tucxa_ag41_moved_positions where person_id=p_id);
 -- O par booking_only do próprio responsável, criado no cadastro sem WhatsApp,
 -- não equivale a responsabilidade por terceiros. Só pode ser removido quando
 -- não há histórico e é exatamente o par identificado no contato AG50.
 if exists(select from oh_tucxa_consulente_relationships r where (r.owner_person_id=p_id or r.related_person_id=p_id)
 and (r.organization_id<>p_org or (r.active and not coalesce(not history and r.approval_status='booking_only' and
 ((r.owner_person_id=p_id and r.related_person_id=own_contact) or (r.related_person_id=p_id and r.owner_person_id=own_contact)),false)))) then
  return jsonb_build_object('mode','blocked','reason','Possui vínculo ativo além do responsável exclusivo do cadastro. Abra Vincular/Desvincular e regularize os vínculos primeiro.');
 end if;
 if history then mode:='retire'; reason:='Possui histórico de agendamento. Somente inativação é permitida; histórico preservado.';end if;
 -- Verifica FKs de todos os schemas; somente as colunas explicitamente
 -- classificadas são excepcionadas. Chaves compostas desconhecidas bloqueiam
 -- se efetivamente apontarem para a pessoa, não por mera existência.
 for f in select c.conrelid::regclass tbl,c.conname,cardinality(c.conkey) arity,
   (select a.attname from pg_attribute a where a.attrelid=c.conrelid and a.attnum=c.conkey[1]) col,
   (select string_agg(format('r.%I = p.%I',a.attname,b.attname),' and ' order by k.ord)
    from unnest(c.conkey,c.confkey) with ordinality k(src,dst,ord)
    join pg_attribute a on a.attrelid=c.conrelid and a.attnum=k.src
    join pg_attribute b on b.attrelid=c.confrelid and b.attnum=k.dst) predicate
   from pg_constraint c where c.contype='f' and c.confrelid='public.oh_people'::regclass loop
  if f.arity=1 and ((f.tbl='public.oh_memberships'::regclass and f.col='person_id')
    or (f.tbl='public.oh_tucxa_ag50_contacts'::regclass and f.col='person_id')
    or (f.tbl='public.oh_tucxa_pilot_person_preferences'::regclass and f.col='person_id')
    or (f.tbl='public.oh_tucxa_consulente_relationships'::regclass and f.col in ('owner_person_id','related_person_id'))
    or (history and f.tbl in ('public.oh_consulente_appointments'::regclass,'public.oh_tucxa_ag41_moved_positions'::regclass) and f.col in ('person_id','source_contact_person_id','scheduled_by_person_id'))) then continue;end if;
  execute format('select count(*) from %s r join public.oh_people p on %s where p.id=$1',f.tbl,f.predicate) into n using p_id;
  if n>0 then return jsonb_build_object('mode','blocked','reason','Dependência protegida em '||case when f.tbl::text like '%acervo%' then 'Acervo Vivo' when f.tbl::text like '%corrente%' then 'Corrente em Dia' when f.tbl::text like '%escuta%' then 'Escuta em Harmonia' when f.tbl::text like '%agenda%' then 'Agenda/Atendimento' else 'outro cadastro ou módulo' end||': '||f.tbl::text||'.'||f.col||' ('||n||' registro(s)). Revise o módulo correspondente.');end if;
 end loop;
 if mode='delete' then
  select count(*) into registration_links from oh_tucxa_consulente_relationships where organization_id=p_org and (owner_person_id=p_id or related_person_id=p_id);
  reason:='Nenhum agendamento, conta de acesso ou dependência impeditiva localizada. A exclusão é definitiva; se necessário, será preciso cadastrar a pessoa novamente.'
   ||case when registration_links>0 then ' Serão removidos somente os vínculos inativos e/ou o vínculo de contato exclusivo do próprio cadastro ('||registration_links||').' else '' end;
 end if;
 return jsonb_build_object('mode',mode,'reason',reason,'registrationLinks',registration_links);
end $$;

create or replace function public.oh_ag54_remove(p_org uuid,p_actor uuid,p_id uuid,p_mode text)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare plan jsonb; reception boolean;
begin
 if p_mode is null or p_mode not in ('check','delete','retire') then raise exception 'AG54_INVALID';end if;
 reception:=oh_ag57_actor_is_reception(p_org,p_actor);
 if p_actor=p_id then return jsonb_build_object('mode','blocked','reason','Não é permitido excluir o próprio cadastro.');end if;
 perform pg_advisory_xact_lock(hashtextextended('ag48:'||p_org::text,0));
 perform 1 from oh_people where id=p_id and organization_id=p_org and active for update;
 plan:=oh_ag62_removal_plan(p_org,p_id);
 if p_mode='check' then
  if not reception and plan->>'mode' in ('delete','retire') then return jsonb_build_object('mode','blocked','reason','Somente quem possui a função Recepção pode executar esta operação.');end if;
  return plan;
 end if;
 if not reception then raise exception 'AG62_ROLE';end if;
 if plan->>'mode'<>p_mode then return plan;end if;
 if p_mode='delete' then
  delete from oh_tucxa_consulente_relationships where organization_id=p_org and (owner_person_id=p_id or related_person_id=p_id);
  delete from oh_tucxa_ag50_contacts where organization_id=p_org and person_id=p_id;
  delete from oh_tucxa_pilot_person_preferences where organization_id=p_org and person_id=p_id;
  delete from oh_memberships where organization_id=p_org and person_id=p_id;
  delete from oh_people where organization_id=p_org and id=p_id;
  if not found then raise exception 'AG54_CHANGED';end if;
 else
  update oh_people set active=false,updated_at=now() where organization_id=p_org and id=p_id;
 end if;
 insert into oh_tucxa_ag50_events(organization_id,person_id,actor_id,event) values(p_org,p_id,p_actor,'ag62-'||p_mode);
 return jsonb_build_object('ok',true,'mode',p_mode);
end $$;

-- A regra se aplica aos novos cadastros AG62, inclusive reservas legadas e
-- grupos. Movimentacao posterior da recepcao continua sendo UPDATE, nao INSERT.
create or replace function public.oh_ag62_first_booking_guard()
returns trigger language plpgsql security invoker set search_path=public,pg_temp as $$
declare first_visit boolean; selected_first boolean; used_first boolean;
begin
 if new.person_id is null then return new;end if;
 select pref.pilot_declared_first_time into first_visit
 from oh_tucxa_pilot_person_preferences pref
 where pref.organization_id=new.organization_id and pref.person_id=new.person_id and pref.ag62_visit_declared_at is not null;
 if not found then return new;end if;
 perform 1 from oh_people where id=new.person_id and organization_id=new.organization_id for update;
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
 if selected_first and (not first_visit or used_first) then raise exception 'AG62_FIRST_ALREADY';end if;
 return new;
end $$;
drop trigger if exists ag62_first_booking_guard on public.oh_consulente_appointments;
create trigger ag62_first_booking_guard before insert on public.oh_consulente_appointments for each row execute function public.oh_ag62_first_booking_guard();

-- Troca voluntaria da entidade padrao: trava a preferencia e registra uma unica
-- alteracao. AG60/AG61 continuam podendo corrigir entidade inativa sem consumir a troca.
create or replace function public.oh_ag62_change_default(p_org uuid,p_id uuid,p_entity uuid)
returns text language plpgsql security invoker set search_path=public,pg_temp as $$
declare pref record; target_name text; changed timestamptz:=now();
begin
 if not exists(select from oh_people p join oh_organizations o on o.id=p.organization_id and o.slug='tucxa' where p.organization_id=p_org and p.id=p_id and p.active and p.auth_user_id is not null) then raise exception 'AG62_PERSON';end if;
 select * into pref from oh_tucxa_pilot_person_preferences where organization_id=p_org and person_id=p_id for update;
 if not found or pref.default_entity_id is null then raise exception 'AG62_NO_DEFAULT';end if;
 if pref.default_entity_changed_at is not null then raise exception 'AG62_CHANGE_USED';end if;
 if pref.default_entity_id=p_entity then raise exception 'AG62_SAME_ENTITY';end if;
 select name into target_name from oh_spiritual_entities where organization_id=p_org and id=p_entity and active and appointment_enabled and not oh_ag62_is_first(name,slug) for share;
 if not found then raise exception 'AG62_ENTITY';end if;
 update oh_tucxa_pilot_person_preferences set default_entity_id=p_entity,default_entity_changed_at=changed,default_entity_changed_by_person_id=p_id,updated_at=changed where organization_id=p_org and person_id=p_id;
 insert into oh_tucxa_default_entity_history(organization_id,person_id,previous_entity_id,new_entity_id,changed_by_person_id,changed_at)
 values(p_org,p_id,pref.default_entity_id,p_entity,p_id,changed);
 return target_name;
end $$;
revoke all on function public.oh_ag62_first_booking_guard(),public.oh_ag62_change_default(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.oh_ag62_first_booking_guard(),public.oh_ag62_change_default(uuid,uuid,uuid) to service_role;
revoke all on function public.oh_ag62_is_first(text,text),public.oh_ag62_initial_visit(uuid,uuid,boolean,uuid),public.oh_ag62_create_own(uuid,uuid,text,text,text,text,date,boolean,uuid),public.oh_ag62_create_dependent(uuid,uuid,text,text,text,uuid,text,text,boolean,uuid),public.oh_ag62_create_linked(uuid,uuid,uuid,text,text,text,uuid[],boolean,uuid),public.oh_ag62_removal_plan(uuid,uuid),public.oh_ag54_remove(uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.oh_ag62_is_first(text,text),public.oh_ag62_initial_visit(uuid,uuid,boolean,uuid),public.oh_ag62_create_own(uuid,uuid,text,text,text,text,date,boolean,uuid),public.oh_ag62_create_dependent(uuid,uuid,text,text,text,uuid,text,text,boolean,uuid),public.oh_ag62_create_linked(uuid,uuid,uuid,text,text,text,uuid[],boolean,uuid),public.oh_ag62_removal_plan(uuid,uuid),public.oh_ag54_remove(uuid,uuid,uuid,text) to service_role;
commit;
