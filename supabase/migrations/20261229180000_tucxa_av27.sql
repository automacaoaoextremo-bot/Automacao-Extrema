begin;
create table public.av27_config (
 org uuid primary key, options integer[] not null default '{24,8}', enabled boolean not null default false,
 actor uuid not null, changed timestamptz not null default now(),
 check(cardinality(options) between 1 and 8 and 1 <= all(options) and 168 >= all(options))
);
create table public.av27_members (
 org uuid not null, person uuid not null, grp smallint not null check(grp in (0,1,2)),
 accepted boolean not null default false, leads integer[] not null default '{}',
 contact text, actor uuid not null, changed timestamptz not null default now(),
 primary key(org,person),
 check ((accepted and grp>0 and contact is not null and cardinality(leads) between 1 and 8
 and 1 <= all(leads) and 168 >= all(leads)) or (not accepted and cardinality(leads)=0 and contact is null))
);
create table public.av27_log (
 org uuid not null, person uuid not null, day date not null, lead integer not null,
 state text not null default 'reserved', created timestamptz not null default now(),
 primary key(org,person,day,lead)
);
create table public.av27_audit (
 org uuid not null, actor uuid not null, person uuid, action text not null, detail jsonb not null,
 created timestamptz not null default now()
);
create function public.av27_record() returns trigger language plpgsql set search_path = '' as $$
begin
 new.changed := clock_timestamp();
 insert into public.av27_audit(org,actor,person,action,detail)
 values(new.org,new.actor,(to_jsonb(new)->>'person')::uuid,tg_table_name,to_jsonb(new)-'contact');
 return new;
end $$;
create trigger av27_config_history before insert or update on public.av27_config for each row execute function public.av27_record();
create trigger av27_members_history before insert or update on public.av27_members for each row execute function public.av27_record();
-- Uma opção retirada não pode reativar autorizações antigas se voltar ao catálogo.
create function public.av27_prune() returns trigger language plpgsql set search_path='' as $$
begin
 update public.av27_members m set
   leads=array(select h from unnest(m.leads) h where h=any(new.options)),
   accepted=m.leads && new.options,
   contact=case when m.leads && new.options then m.contact else null end,
   actor=new.actor
 where m.org=new.org and m.accepted and not (m.leads <@ new.options);
 return new;
end $$;
create trigger av27_prune_options after insert or update of options on public.av27_config
 for each row execute function public.av27_prune();
alter table public.av27_config enable row level security;
alter table public.av27_members enable row level security;
alter table public.av27_log enable row level security;
alter table public.av27_audit enable row level security;
create view public.av27_roster with (security_invoker=true) as
 select p.organization_id org,p.id person,p.auth_user_id uid,p.full_name,p.whatsapp,
 m.agenda_viva_profile profile,m.can_receive_notifications as notification_ok,
 coalesce(v.grp,0) grp,coalesce(v.accepted,false) accepted,v.leads,v.contact,v.changed
 from public.oh_people p join public.oh_memberships m on p.id=m.person_id and p.organization_id=m.organization_id
 join public.oh_roles r on m.role_id=r.id and m.organization_id=r.organization_id
 left join public.av27_members v on v.org=p.organization_id and v.person=p.id
 where r.slug='filho-da-corrente' and r.active and p.active and m.active and m.status='ativo';
revoke all on public.av27_config,public.av27_members,public.av27_log,public.av27_audit,public.av27_roster from public, anon, authenticated;
grant select,insert,update on public.av27_config,public.av27_members,public.av27_log to service_role;
grant select,insert on public.av27_audit to service_role;
grant select on public.av27_roster to service_role;
commit;
