begin;
create table if not exists public.av28_visibility (
 org uuid primary key references public.oh_organizations(id),
 visible boolean not null default false,
 actor uuid not null,
 changed timestamptz not null default now()
);
alter table public.av28_visibility enable row level security;
revoke all on public.av28_visibility from public, anon, authenticated;
grant select,insert,update on public.av28_visibility to service_role;

create or replace function public.av28_record() returns trigger language plpgsql set search_path='' as $$
begin
 new.changed := clock_timestamp();
 return new;
end $$;
create or replace function public.av28_history() returns trigger language plpgsql set search_path='' as $$
begin
 insert into public.av27_audit(org,actor,action,detail)
 values(new.org,new.actor,'av28_visibility',jsonb_build_object('visible',new.visible));
 return new;
end $$;
drop trigger if exists av28_clock on public.av28_visibility;
create trigger av28_clock before insert or update on public.av28_visibility
 for each row execute function public.av28_record();
drop trigger if exists av28_audit on public.av28_visibility;
create trigger av28_audit after insert or update on public.av28_visibility
 for each row execute function public.av28_history();

-- Impede adesões durante a transição de versões e permite cancelar e reduzir horários.
create or replace function public.av28_guard() returns trigger language plpgsql set search_path='' as $$
begin
 if not new.accepted then return new; end if;
 if tg_op='UPDATE' then
   if old.accepted and new.grp=old.grp and new.contact is not distinct from old.contact
     and new.leads <@ old.leads then return new; end if;
 end if;
 perform 1 from public.av28_visibility where org=new.org and visible for share;
 if not found then raise exception 'AV28: adesoes fechadas'; end if;
 return new;
end $$;
drop trigger if exists av28_guard on public.av27_members;
create trigger av28_guard before insert or update on public.av27_members
 for each row execute function public.av28_guard();
notify pgrst, 'reload schema';
commit;
