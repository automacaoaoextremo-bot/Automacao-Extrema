-- AG63: e-mail exclusivo entre pessoas do TUCXA, inclusive inativas.
-- Nao altera registros legados nem credenciais Auth. Nao modifica outras organizacoes.
begin;
set local lock_timeout='10s';

create table if not exists public.oh_tucxa_ag63_email_guard (
  organization_id uuid primary key references public.oh_organizations(id) on delete cascade,
  revision bigint not null default 0
);
alter table public.oh_tucxa_ag63_email_guard enable row level security;
revoke all on public.oh_tucxa_ag63_email_guard from public, anon, authenticated;

create or replace function public.oh_ag63_normalize_email(p_value text)
returns text language sql immutable parallel safe
set search_path=pg_catalog,pg_temp
as $$ select nullif(lower(regexp_replace(coalesce(p_value,''), '^[[:space:]]+|[[:space:]]+$', '', 'g')), '') $$;

-- Indices nao exclusivos: duplicidades legadas devem ser diagnosticadas, nao apagadas.
create index if not exists oh_ag63_people_email_idx
  on public.oh_people (organization_id, public.oh_ag63_normalize_email(email));
create index if not exists oh_ag63_people_notification_email_idx
  on public.oh_people (organization_id, public.oh_ag63_normalize_email(notification_email));

-- Consultas privadas. p_person e resolvido do contexto autorizado pelo servidor,
-- nunca e aceito do cliente na consulta de novo cadastro.
create or replace function public.oh_ag63_email_available(p_org uuid,p_email text,p_person uuid default null)
returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
declare wanted text:=public.oh_ag63_normalize_email(p_email); own_auth uuid;
begin
 if not exists(select 1 from public.oh_organizations where id=p_org and slug='tucxa') then
   raise exception 'AG63_SCOPE';
 end if;
 if p_person is not null then
   select auth_user_id into own_auth from public.oh_people where id=p_person and organization_id=p_org;
   if not found then raise exception 'AG63_PERSON'; end if;
 end if;
 if wanted is null then return true; end if;
 return not exists (
   select 1 from public.oh_people p where p.organization_id=p_org
   and p.id is distinct from p_person
   and (public.oh_ag63_normalize_email(p.email)=wanted
     or public.oh_ag63_normalize_email(p.notification_email)=wanted)
 ) and not exists (
   select 1 from auth.users u where u.id is distinct from own_auth
   and public.oh_ag63_normalize_email(u.email)=wanted
 );
end $$;

-- Comparacao literal e sem curingas/interpolacao em filtros PostgREST.
-- Limita a dois IDs: suficiente para detectar ambiguidade sem selecionar o primeiro.
create or replace function public.oh_ag63_login_ids(p_org uuid,p_email text)
returns uuid[] language sql stable security definer set search_path=public,pg_temp as $$
 select coalesce(array_agg(q.id),array[]::uuid[]) from (
   select p.id from public.oh_people p
   join public.oh_organizations o on o.id=p.organization_id and o.slug='tucxa'
   where p.organization_id=p_org and p.active
     and public.oh_ag63_normalize_email(p_email) is not null
     and (public.oh_ag63_normalize_email(p.email)=public.oh_ag63_normalize_email(p_email)
       or public.oh_ag63_normalize_email(p.notification_email)=public.oh_ag63_normalize_email(p_email))
   order by p.id limit 2
 ) q
$$;

create or replace function public.oh_ag63_guard_email()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare wanted text; old_email text; old_notification text;
        next_email text:=public.oh_ag63_normalize_email(new.email);
        next_notification text:=public.oh_ag63_normalize_email(new.notification_email);
        scope_change boolean:=true; auth_change boolean:=true;
begin
 if not exists(select 1 from public.oh_organizations where id=new.organization_id and slug='tucxa') then return new; end if;
 if tg_op='UPDATE' then
   scope_change:=new.organization_id is distinct from old.organization_id;
   auth_change:=new.auth_user_id is distinct from old.auth_user_id and new.auth_user_id is not null;
   old_email:=public.oh_ag63_normalize_email(old.email);
   old_notification:=public.oh_ag63_normalize_email(old.notification_email);
   -- Permite editar nome, telefone, inativar ou retirar e-mail legado sem
   -- obrigar correcoes em massa. Nova atribuicao deve ser exclusiva.
   if not scope_change and not auth_change and
      (next_email is null or next_email is not distinct from old_email) and
      (next_notification is null or next_notification is not distinct from old_notification) then return new; end if;
 end if;
 if next_email is null and next_notification is null then return new; end if;

 -- Uma linha por organizacao serializa novas atribuicoes cruzadas. UPDATE
 -- real da linha tambem provoca erro de serializacao em snapshot antigo,
 -- em vez de permitir duas transacoes concorrentes com o mesmo e-mail.
 insert into public.oh_tucxa_ag63_email_guard(organization_id,revision) values(new.organization_id,1)
 on conflict(organization_id) do update set revision=oh_tucxa_ag63_email_guard.revision+1;

 for wanted in
   select distinct v.address from (values
     (next_email, scope_change or auth_change or next_email is distinct from old_email),
     (next_notification, scope_change or auth_change or next_notification is distinct from old_notification)
   ) v(address, changed) where v.changed and v.address is not null
 loop
   if exists(select 1 from public.oh_people p where p.organization_id=new.organization_id
     and p.id is distinct from new.id
     and (public.oh_ag63_normalize_email(p.email)=wanted or public.oh_ag63_normalize_email(p.notification_email)=wanted))
     or exists(select 1 from auth.users u where u.id is distinct from new.auth_user_id
       and public.oh_ag63_normalize_email(u.email)=wanted)
   then
     raise exception using errcode='23505',message='AG63_EMAIL_OCCUPIED';
   end if;
 end loop;
 return new;
end $$;

drop trigger if exists ag63_guard_email on public.oh_people;
create trigger ag63_guard_email before insert or update of email, notification_email, organization_id, auth_user_id
on public.oh_people for each row execute function public.oh_ag63_guard_email();

revoke all on function public.oh_ag63_email_available(uuid,text,uuid),
 public.oh_ag63_login_ids(uuid,text),public.oh_ag63_guard_email() from public,anon,authenticated;
grant execute on function public.oh_ag63_normalize_email(text) to public;
grant execute on function public.oh_ag63_email_available(uuid,text,uuid),
 public.oh_ag63_login_ids(uuid,text) to service_role;

commit;
