-- TUCXA AG50. Aplicar depois da AG49. Sem disparos nem exclusao de historico.
begin;
set local lock_timeout='8s';
do $$begin
 if to_regprocedure('public.oh_tucxa_ag49_links(uuid,uuid,uuid,jsonb,uuid[],boolean)') is null then
  raise exception 'Aplique a AG49 antes da AG50'; end if;
end$$;

-- Uma posicao de origem depende sempre da reserva, mesmo depois de mudar de data.
create or replace view public.oh_tucxa_ag50_positions with (security_invoker=true) as
select h.* from public.oh_tucxa_ag41_moved_positions h
join public.oh_consulente_appointments a on a.organization_id=h.organization_id and a.id=h.appointment_id
where nullif(a.metadata->'ag38Exclusion'->>'at','') is null;
revoke all on public.oh_tucxa_ag50_positions from public,anon,authenticated;
grant select on public.oh_tucxa_ag50_positions to service_role;

create table if not exists public.oh_tucxa_ag50_contacts(
 organization_id uuid not null references public.oh_organizations(id),
 person_id uuid not null references public.oh_people(id),
 contact_id uuid references public.oh_people(id), -- null = Recepcao escolhida explicitamente
 actor_id uuid not null references public.oh_people(id),
 updated_at timestamptz not null default now(),
 primary key(organization_id,person_id),check(contact_id is distinct from person_id)
);
create table if not exists public.oh_tucxa_ag50_events(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,person_id uuid not null,
 actor_id uuid,other_id uuid,event text not null,created_at timestamptz default now()
);
alter table public.oh_tucxa_ag50_contacts enable row level security;
alter table public.oh_tucxa_ag50_events enable row level security;
revoke all on public.oh_tucxa_ag50_contacts,public.oh_tucxa_ag50_events from public,anon,authenticated;
grant select,insert,update,delete on public.oh_tucxa_ag50_contacts to service_role;
grant select,insert on public.oh_tucxa_ag50_events to service_role;

create or replace function public.oh_ag50_phone(v text) returns text language sql immutable as $$
 select regexp_replace(regexp_replace(coalesce(v,''),'[^0-9]','','g'),'^55(?=[0-9]{11}$)','')
$$;
-- Nao deduzir genero pelo nome. O par explicitamente informado foi conferido por UUID.
create or replace function public.oh_ag50_reverse(org uuid,src uuid,dst uuid,label text,actor uuid)
returns void language plpgsql security invoker set search_path=public,pg_temp as $$
declare display text; inverse text; prior record;
begin
 if src is null or dst is null or src=dst or not exists(select from public.oh_organizations where id=org and slug='tucxa') then return;end if;
 select full_name into display from public.oh_people where organization_id=org and id=src and active;
 if display is null or not exists(select from public.oh_people where organization_id=org and id=dst and active) then return; end if;
 inverse:=case
 when src='17f18519-2aa3-4229-b943-7a134b08301e' and dst='e8e9329c-cd39-4268-a87e-c3897ed4878b' and lower(trim(label)) in ('mãe','mae') then 'Filha'
 when lower(trim(label)) in ('mãe','mae','pai') then 'Filho(a)'
 when lower(trim(label)) in ('filha','filho') then 'Pai/Mãe'
 when lower(trim(label)) in ('irmão','irmã','irma','irmao') then 'Irmão(ã)'
 when lower(trim(label)) in ('tio','tia') then 'Sobrinho(a)'
 when lower(trim(label)) in ('sobrinho','sobrinha') then 'Tio(a)'
 when lower(trim(label)) in ('primo','prima') then 'Primo(a)'
 when lower(trim(label)) in ('marido','esposa') then 'Cônjuge' else 'Pessoa vinculada' end;
 if exists(select from public.oh_tucxa_consulente_relationships where organization_id=org
  and ((owner_person_id=dst and related_person_id=src) or (owner_person_id=src and related_person_id=dst))
  and (active is not true or coalesce(approval_status,'') not in ('approved','booking_only'))) then return; end if;
 select id,relationship into prior from public.oh_tucxa_consulente_relationships
 where organization_id=org and owner_person_id=dst and related_person_id=src order by updated_at desc limit 1;
 if found then
  if prior.relationship in ('Pessoa vinculada','Filho(a)','Pai/Mãe','Irmão(ã)','Tio(a)','Sobrinho(a)','Primo(a)','Cônjuge')
    and inverse<>'Pessoa vinculada' and prior.relationship<>inverse then
   update public.oh_tucxa_consulente_relationships set relationship=inverse,updated_at=now() where id=prior.id;
  end if;
  return;
 end if;
 if exists(select from public.oh_tucxa_ag48_link_log where organization_id=org and
  ((owner_id=src and target_id=dst) or (owner_id=dst and target_id=src)) and not active) then return; end if;
 if exists(select from public.oh_tucxa_consulente_relationships where organization_id=org and owner_person_id=dst and related_name=display)
 then display:=display||' ['||src::text||']';end if;
 insert into public.oh_tucxa_consulente_relationships(organization_id,owner_person_id,related_person_id,related_name,relationship,active,approval_status,created_by_person_id)
 values(org,dst,src,display,inverse,true,'booking_only',actor);
 insert into public.oh_tucxa_ag50_events(organization_id,person_id,other_id,event) values(org,dst,src,'reciprocal');
end $$;

create or replace function public.oh_ag50_mirror() returns trigger language plpgsql security invoker set search_path=public,pg_temp as $$
begin
 if pg_trigger_depth()>1 then return new;end if;
 if new.active and new.approval_status in ('approved','booking_only') then
  perform public.oh_ag50_reverse(new.organization_id,new.owner_person_id,new.related_person_id,new.relationship,new.created_by_person_id);
 end if;
 return new;
end $$;
drop trigger if exists ag50_mirror on public.oh_tucxa_consulente_relationships;
create trigger ag50_mirror after insert or update of active,approval_status,relationship,related_person_id
 on public.oh_tucxa_consulente_relationships for each row execute function public.oh_ag50_mirror();

do $$declare r record;
begin
 for r in select a.* from public.oh_tucxa_consulente_relationships a join public.oh_organizations o on o.id=a.organization_id
 where o.slug='tucxa' and a.active and a.approval_status in ('approved','booking_only') and a.related_person_id is not null
 loop perform public.oh_ag50_reverse(r.organization_id,r.owner_person_id,r.related_person_id,r.relationship,r.created_by_person_id);end loop;
end$$;

-- Resolve contatos atuais sem gravar o celular de terceiros como identidade.
create or replace function public.oh_ag50_recipients(p_org uuid,p_ids uuid[])
returns table(person_id uuid,recipient_id uuid,recipient_name text,phone text,origin text)
language sql stable security invoker set search_path=public,pg_temp as $$
with people as (
 select p.id,p.full_name,oh_ag50_phone(coalesce(nullif(p.whatsapp,''),p.normalized_whatsapp)) own_phone from oh_people p
 join oh_organizations o on o.id=p.organization_id and o.slug='tucxa'
 where p.organization_id=p_org and p.active and p.id=any(p_ids)
), links as (
 select distinct r.related_person_id target,q.id,q.full_name,oh_ag50_phone(coalesce(nullif(q.whatsapp,''),q.normalized_whatsapp)) tel
 from oh_tucxa_consulente_relationships r join oh_people q on q.id=r.owner_person_id and q.organization_id=p_org and q.active
 where r.organization_id=p_org and r.active and r.approval_status in ('approved','booking_only')
 and r.related_person_id=any(p_ids) and r.owner_person_id<>r.related_person_id and length(oh_ag50_phone(coalesce(nullif(q.whatsapp,''),q.normalized_whatsapp)))=11
 and not exists(select from oh_tucxa_consulente_relationships x where x.organization_id=p_org
 and x.owner_person_id=r.related_person_id and x.related_person_id=r.owner_person_id
 and (not x.active or x.approval_status not in ('approved','booking_only')))
), hist as (
 select a.person_id target,count(distinct a.source_contact_person_id) total,min(a.source_contact_person_id::text)::uuid candidate
 from oh_consulente_appointments a where a.organization_id=p_org and a.person_id=any(p_ids)
 and a.notification_contact_type='alternate' and a.source_contact_person_id<>a.person_id
 and a.status in ('solicitado','confirmado','aprovado','presente','concluido','cancelado')
 and nullif(a.metadata->'ag38Exclusion'->>'at','') is null group by a.person_id
), sole as (select target,min(id::text)::uuid candidate from links group by target having count(*)=1)
select p.id,
 case when length(p.own_phone)=11 then p.id else l.id end,
 case when length(p.own_phone)=11 then p.full_name else coalesce(l.full_name,'Recepção TUCXA') end,
 case when length(p.own_phone)=11 then p.own_phone else coalesce(l.tel,'19989045150') end,
 case when length(p.own_phone)=11 then 'proprio' when l.id is null then 'recepcao'
 when c.person_id is not null then 'escolhido' when h.total=1 then 'historico' else 'vinculo' end
from people p left join oh_tucxa_ag50_contacts c on c.organization_id=p_org and c.person_id=p.id
left join hist h on h.target=p.id left join sole s on s.target=p.id
left join links l on l.target=p.id and l.id=case when c.person_id is not null then c.contact_id
 when h.total=1 then h.candidate when h.total is null then s.candidate end
$$;

create or replace function public.oh_ag50_edit(p_org uuid,p_actor uuid,p_id uuid,p_op text,p_values jsonb)
returns void language plpgsql security invoker set search_path=public,pg_temp as $$
declare row_person record; mobile text:=oh_ag50_phone(p_values->>'whatsapp'); ref text:=coalesce(p_values->>'contact','auto');
begin
 perform pg_advisory_xact_lock(hashtextextended('ag48:'||p_org::text,0));
 if not exists(select from oh_people p join oh_organizations o on o.id=p.organization_id where o.slug='tucxa' and o.id=p_org and p.id=p_actor and p.active)
 then raise exception 'AG50_ACTOR';end if;
 select * into strict row_person from oh_people where organization_id=p_org and id=p_id and active for update;
 if p_op='retire' then
  if p_actor=p_id or row_person.auth_user_id is not null
    or exists(select from oh_memberships where organization_id=p_org and person_id=p_id)
    or exists(select from oh_consulente_appointments where organization_id=p_org and (person_id=p_id or source_contact_person_id=p_id or scheduled_by_person_id=p_id))
    or exists(select from oh_tucxa_ag41_moved_positions where organization_id=p_org and person_id=p_id)
    or exists(select from oh_tucxa_consulente_relationships where organization_id=p_org and (owner_person_id=p_id or related_person_id=p_id) and active)
    or exists(select from oh_tucxa_link_requests where organization_id=p_org and requester_person_id=p_id and status='pending')
    or exists(select from oh_tucxa_ag50_contacts where organization_id=p_org and contact_id=p_id)
    then raise exception 'AG50_PROTECTED';end if;
  update oh_people set active=false,updated_at=now() where organization_id=p_org and id=p_id;
 elsif p_op='edit' then
  if trim(coalesce(p_values->>'name',''))='' or (mobile<>'' and length(mobile)<>11) then raise exception 'AG50_INVALID';end if;
  if mobile<>'' then
   perform pg_advisory_xact_lock(hashtextextended('ag50:'||p_org::text||mobile,0));
   if exists(select from oh_people where organization_id=p_org and id<>p_id and active and
    (oh_ag50_phone(whatsapp)=mobile or oh_ag50_phone(normalized_whatsapp)=mobile)) then raise exception 'AG50_DUPLICATE';end if;
  end if;
  if mobile='' and coalesce(row_person.whatsapp,'')<>'' and row_person.auth_user_id is not null then raise exception 'AG50_LOGIN';end if;
  if mobile<>'' or ref='auto' then
   delete from oh_tucxa_ag50_contacts where organization_id=p_org and person_id=p_id;
  else
   if ref<>'recepcao' then
    if not exists(select from oh_tucxa_consulente_relationships r join oh_people q on q.id=r.owner_person_id and q.organization_id=p_org
      where r.organization_id=p_org and r.owner_person_id=ref::uuid and r.related_person_id=p_id and r.active
      and r.approval_status in ('approved','booking_only') and q.active and length(oh_ag50_phone(coalesce(nullif(q.whatsapp,''),q.normalized_whatsapp)))=11)
    then raise exception 'AG50_LINK';end if;
   end if;
   insert into oh_tucxa_ag50_contacts(organization_id,person_id,contact_id,actor_id)
   values(p_org,p_id,nullif(ref,'recepcao')::uuid,p_actor)
   on conflict(organization_id,person_id) do update set contact_id=excluded.contact_id,actor_id=excluded.actor_id,updated_at=now();
  end if;
  update oh_people set full_name=trim(p_values->>'name'),whatsapp=nullif(mobile,''),notification_email=nullif(p_values->>'email',''),updated_at=now()
   where organization_id=p_org and id=p_id;
  if exists(select from oh_people where id=p_id and oh_ag50_phone(normalized_whatsapp)<>mobile) then
   if exists(select from information_schema.columns where table_schema='public' and table_name='oh_people' and column_name='normalized_whatsapp' and is_generated='NEVER') then
    update oh_people set normalized_whatsapp=nullif(mobile,'') where id=p_id and organization_id=p_org;
   end if;
  end if;
 else raise exception 'AG50_INVALID'; end if;
 insert into oh_tucxa_ag50_events(organization_id,person_id,actor_id,event) values(p_org,p_id,p_actor,p_op);
end $$;
revoke execute on function public.oh_ag50_phone(text),public.oh_ag50_reverse(uuid,uuid,uuid,text,uuid),public.oh_ag50_mirror(),public.oh_ag50_recipients(uuid,uuid[]),public.oh_ag50_edit(uuid,uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.oh_ag50_phone(text),public.oh_ag50_reverse(uuid,uuid,uuid,text,uuid),public.oh_ag50_mirror(),public.oh_ag50_recipients(uuid,uuid[]),public.oh_ag50_edit(uuid,uuid,uuid,text,jsonb) to service_role;
commit;
