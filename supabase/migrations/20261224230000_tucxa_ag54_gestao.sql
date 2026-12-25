-- AG54 experimental: aplicar apenas em banco de homologacao com backup.
begin;
create or replace function public.oh_ag54_new(p_org uuid,p_actor uuid,p_name text,p_email text)
returns uuid language plpgsql security invoker set search_path=public,pg_temp as $$
declare v_id uuid;
begin
 if not exists(select from oh_people p join oh_organizations o on o.id=p.organization_id where o.slug='tucxa' and o.id=p_org and p.id=p_actor and p.active) then raise exception 'AG54_ACTOR'; end if;
 insert into oh_people(organization_id,full_name,active,whatsapp,notification_email,notes) values(p_org,p_name,true,null,nullif(p_email,''),'Cadastro sem WhatsApp: responsavel Recepcao TUCXA.') returning id into v_id;
 insert into oh_tucxa_ag50_contacts(organization_id,person_id,contact_id,actor_id) values(p_org,v_id,null,p_actor);
 insert into oh_tucxa_ag50_events(organization_id,person_id,actor_id,event) values(p_org,v_id,p_actor,'ag54-new');
 return v_id;
end $$;
create or replace function public.oh_ag54_remove(p_org uuid,p_actor uuid,p_id uuid,p_mode text)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare p record; f record; n bigint; history boolean; mode text:='delete'; reason text:='Sem historico ou dependencias impeditivas.';
begin
 if p_mode not in ('check','delete','retire') then raise exception 'AG54_INVALID'; end if;
 perform pg_advisory_xact_lock(hashtextextended('ag48:'||p_org::text,0));
 if not exists(select from oh_people q join oh_organizations o on o.id=q.organization_id where o.slug='tucxa' and o.id=p_org and q.id=p_actor and q.active) then raise exception 'AG54_ACTOR'; end if;
 select * into strict p from oh_people where organization_id=p_org and id=p_id and active for update;
 if p_actor=p_id or p.auth_user_id is not null then mode:='blocked';reason:='Conta de acesso ou cadastro do operador: revisar na Base Unica.';
 elsif exists(select from oh_memberships m left join oh_roles r on r.id=m.role_id where m.person_id=p_id and (m.organization_id<>p_org or r.slug is distinct from 'consulente' or coalesce(r.is_admin_role,false))) then mode:='blocked';reason:='Possui perfil institucional diferente de Consulente.';
 elsif exists(select from oh_tucxa_ag50_contacts where contact_id=p_id or actor_id=p_id) or exists(select from oh_tucxa_consulente_relationships where (owner_person_id=p_id or related_person_id=p_id) and active) or exists(select from oh_tucxa_link_requests where requester_person_id=p_id and status='pending') then mode:='blocked';reason:='Possui vinculos, responsabilidade por terceiros ou solicitacoes pendentes.';
 elsif exists(select from oh_consulente_appointments where organization_id=p_org and (person_id=p_id or source_contact_person_id=p_id or scheduled_by_person_id=p_id) and appointment_date>= (now() at time zone 'America/Sao_Paulo')::date and status not in ('cancelado','concluido')) then mode:='blocked';reason:='Possui agendamentos futuros ou de hoje. Resolva antes.';
 else
  history:=exists(select from oh_consulente_appointments where person_id=p_id or source_contact_person_id=p_id or scheduled_by_person_id=p_id) or exists(select from oh_tucxa_ag41_moved_positions where person_id=p_id);
  if history then mode:='retire';reason:='Historico preservado; somente inativacao.'; end if;
  -- Qualquer FK desconhecida com registros impede exclusao ou inativacao.
  for f in select c.conrelid::regclass as tbl,a.attname as col,c.conname from pg_constraint c join pg_attribute a on a.attrelid=c.conrelid and a.attnum=c.conkey[1] join pg_attribute b on b.attrelid=c.confrelid and b.attnum=c.confkey[1] where c.contype='f' and c.confrelid='public.oh_people'::regclass and cardinality(c.conkey)=1 and b.attname='id' loop
   if (f.tbl::text in ('oh_memberships','public.oh_memberships') and f.col='person_id') or (f.tbl::text in ('oh_tucxa_ag50_contacts','public.oh_tucxa_ag50_contacts') and f.col='person_id') then continue; end if;
   if history and f.tbl::text in ('oh_consulente_appointments','public.oh_consulente_appointments','oh_tucxa_ag41_moved_positions','public.oh_tucxa_ag41_moved_positions') then continue; end if;
   execute format('select count(*) from %s where %I=$1',f.tbl,f.col) into n using p_id;
   if n>0 then mode:='blocked';reason:='Dependencia protegida: '||f.tbl::text||'.'||f.col;exit;end if;
  end loop;
  if exists(select from pg_constraint where contype='f' and confrelid='public.oh_people'::regclass and cardinality(conkey)<>1) then mode:='blocked';reason:='Chave estrangeira composta requer revisao.';end if;
 end if;
 if p_mode='check' then return jsonb_build_object('mode',mode,'reason',reason);end if;
 if mode<>p_mode then raise exception 'AG54_CHANGED';end if;
 if mode='delete' then
  delete from oh_tucxa_ag50_contacts where organization_id=p_org and person_id=p_id;
  delete from oh_memberships where organization_id=p_org and person_id=p_id;
  delete from oh_people where organization_id=p_org and id=p_id;
 elsif mode='retire' then update oh_people set active=false,updated_at=now() where organization_id=p_org and id=p_id;
 else raise exception 'AG54_CHANGED';end if;
 insert into oh_tucxa_ag50_events(organization_id,person_id,actor_id,event) values(p_org,p_id,p_actor,'ag54-'||mode);
 return jsonb_build_object('ok',true,'mode',mode);
end $$;
revoke execute on function public.oh_ag54_new(uuid,uuid,text,text),public.oh_ag54_remove(uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.oh_ag54_new(uuid,uuid,text,text),public.oh_ag54_remove(uuid,uuid,uuid,text) to service_role;
commit;
