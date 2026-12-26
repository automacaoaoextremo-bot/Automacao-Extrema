-- AG57AC: somente novas operacoes assistidas. Nao altera cadastros anteriores.
begin;
set local lock_timeout='8s';
do $$begin
 if to_regprocedure('public.oh_ag50_recipients(uuid,uuid[])') is null
 or to_regprocedure('public.oh_tucxa_ag48_link(uuid,uuid,uuid,uuid,text,uuid[],boolean)') is null
 or to_regprocedure('public.oh_ag50_phone(text)') is null then
  raise exception 'AG57: AG48/AG50 ausentes. Nao prossiga.';
 end if;
end$$;

-- Busca exata, incluindo inativos para que um numero ocupado nunca seja recriado.
-- Identidade nao e inferida pelo nome.
create or replace function public.oh_ag57_phone_lookup(p_org uuid,p_phone text)
returns table(id uuid,full_name text,phone text,active boolean)
language sql stable security invoker set search_path=public,pg_temp as $$
 select p.id,p.full_name,oh_ag50_phone(coalesce(nullif(p.whatsapp,''),p.normalized_whatsapp)),p.active
 from oh_people p join oh_organizations o on o.id=p.organization_id and o.slug='tucxa'
 where p.organization_id=p_org and p_phone ~ '^[1-9][0-9]9[0-9]{8}$'
 and (oh_ag50_phone(p.whatsapp)=p_phone or oh_ag50_phone(p.normalized_whatsapp)=p_phone)
 order by p.id limit 2
$$;

-- Role estrita: mesma regra de funcao aprovada da AG36B, sem atribuir Recepcao por suporte.
create or replace function public.oh_ag57_actor_is_reception(p_org uuid,p_actor uuid)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
declare profile jsonb; member_status text;
begin
 select m.agenda_viva_profile,m.status into profile,member_status
 from oh_memberships m join oh_people p on p.id=m.person_id and p.organization_id=m.organization_id
 join oh_organizations o on o.id=m.organization_id and o.slug='tucxa'
 where m.organization_id=p_org and m.person_id=p_actor and m.active and p.active and p.auth_user_id is not null
 order by m.updated_at desc,m.id desc limit 1 for share of m,p;
 if not found or lower(trim(coalesce(member_status,'')))<>'ativo' then raise exception 'AG57_ACTOR'; end if;
 return exists(select from oh_roles r where r.organization_id=p_org and r.active and r.slug='recepcao'
 and ((case when jsonb_typeof(profile->'functionSlugs')='array' then profile->'functionSlugs' else '[]'::jsonb end) ? r.slug
 or exists(select from jsonb_array_elements(case when jsonb_typeof(profile->'selectedFunctions')='array' then profile->'selectedFunctions' else '[]'::jsonb end) f where f->>'slug'=r.slug)));
end $$;

-- Novo cadastro com WhatsApp proprio: reserva de identidade atomica; a API existente
-- continua a provisionar Auth/membership. Sem alteracao de contas preexistentes.
create or replace function public.oh_ag57_create_own(p_org uuid,p_actor uuid,p_name text,p_phone text,p_email text,p_auth_email text,p_birth date)
returns uuid language plpgsql security invoker set search_path=public,pg_temp as $$
declare person uuid;
begin
 perform oh_ag57_actor_is_reception(p_org,p_actor);
 if p_name is null or length(trim(p_name)) not between 3 and 160 or trim(p_name) !~ '[^[:space:]]+[[:space:]]+[^[:space:]]+' or p_name ~ '[[:digit:]]'
 or p_phone is null or p_phone !~ '^[1-9][0-9]9[0-9]{8}$' or p_phone='19989045150' then raise exception 'AG57_INVALID';end if;
 perform pg_advisory_xact_lock(hashtextextended('ag50:'||p_org::text||p_phone,0));
 if exists(select from oh_ag57_phone_lookup(p_org,p_phone)) then raise exception 'AG57_PHONE_OCCUPIED';end if;
 if exists(select from oh_people where organization_id=p_org and lower(email)=lower(p_auth_email)) then raise exception 'AG57_EMAIL_OCCUPIED';end if;
 insert into oh_people(organization_id,full_name,birth_date,whatsapp,normalized_whatsapp,email,notification_email,active,
 privacy_notice_accepted_at,privacy_notice_version,privacy_notice_source,registration_source,created_by_person_id)
 values(p_org,trim(p_name),p_birth,p_phone,p_phone,p_auth_email,nullif(p_email,''),true,now(),'2026-07-20','recepcao','recepcao',p_actor)
 returning id into person;
 return person;
end $$;

-- Cadastro sem numero proprio: pessoa, relacao, contato e auditoria numa transacao.
-- UUID do contato confirmado e telefone atual devem coincidir.
create or replace function public.oh_ag57_create_dependent(p_org uuid,p_actor uuid,p_name text,p_email text,p_mode text,p_contact uuid,p_phone text,p_relation text)
returns uuid language plpgsql security invoker set search_path=public,pg_temp as $$
declare person uuid; owner_id uuid; owner_name text; phone text; reception boolean; matches integer; recipient record;
begin
 reception:=oh_ag57_actor_is_reception(p_org,p_actor);
 if p_name is null or length(trim(p_name)) not between 3 and 160 or trim(p_name) !~ '[^[:space:]]+[[:space:]]+[^[:space:]]+' or p_name ~ '[[:digit:]]'
 or p_mode is null or p_mode not in ('responsible','reception','self') then raise exception 'AG57_INVALID';end if;
 if (reception and p_mode='self') or (not reception and p_mode<>'self') then raise exception 'AG57_ROLE';end if;
 owner_id:=case when p_mode='self' then p_actor else p_contact end;
 if owner_id is null then raise exception 'AG57_CONTACT';end if;
 perform pg_advisory_xact_lock(hashtextextended('ag48:'||p_org::text,0));
 select p.full_name,oh_ag50_phone(coalesce(nullif(p.whatsapp,''),p.normalized_whatsapp))
 into owner_name,phone from oh_people p where p.id=owner_id and p.organization_id=p_org and p.active for share;
 if not found or phone !~ '^[1-9][0-9]9[0-9]{8}$' then raise exception 'AG57_CONTACT';end if;
 if (p_mode='reception' and phone<>'19989045150') or (p_mode<>'reception' and phone='19989045150') then raise exception 'AG57_ROLE';end if;
 if p_mode='reception' and regexp_replace(translate(lower(trim(owner_name)),'çã','ca'),'[[:space:]]+',' ','g') not in ('recepcao do tucxa','recepcao tucxa') then raise exception 'AG57_CONTACT_CHANGED';end if;
 if p_mode<>'self' and phone is distinct from p_phone then raise exception 'AG57_CONTACT_CHANGED';end if;
 select count(*) into matches from oh_ag57_phone_lookup(p_org,phone);
 if matches<>1 then raise exception 'AG57_PHONE_OCCUPIED';end if;
 if length(trim(coalesce(p_relation,''))) not between 1 and 80 then raise exception 'AG57_RELATION';end if;
 -- Repeticao no mesmo responsavel exige revisao, nunca funde homonimos.
 if exists(select from oh_tucxa_consulente_relationships r join oh_people p on p.id=r.related_person_id and p.organization_id=p_org
 where r.organization_id=p_org and r.owner_person_id=owner_id and lower(trim(p.full_name))=lower(trim(p_name))) then raise exception 'AG57_NAME_REVIEW';end if;
 if lower(trim(owner_name))=lower(trim(p_name)) then raise exception 'AG57_NAME_REVIEW';end if;
 insert into oh_people(organization_id,full_name,whatsapp,notification_email,active,registration_source,created_by_person_id,
 privacy_notice_accepted_at,privacy_notice_version,privacy_notice_source,notes)
 values(p_org,trim(p_name),null,nullif(p_email,''),true,'recepcao',p_actor,now(),'2026-07-20','recepcao','Cadastro assistido AG57 sem WhatsApp proprio.')
 returning id into person;
 perform oh_tucxa_ag48_link(p_org,p_actor,owner_id,person,trim(p_relation),'{}'::uuid[],true);
 insert into oh_tucxa_ag50_contacts(organization_id,person_id,contact_id,actor_id)
 values(p_org,person,owner_id,p_actor);
 insert into oh_tucxa_ag50_events(organization_id,person_id,actor_id,other_id,event)
 values(p_org,person,p_actor,owner_id,'ag57-assisted-'||p_mode);
 select r.* into recipient from oh_ag50_recipients(p_org,array[person]) r;
 if recipient.recipient_id is distinct from owner_id or recipient.phone is distinct from phone then raise exception 'AG57_CONTACT_CHANGED';end if;
 return person;
end $$;

revoke all on function public.oh_ag57_phone_lookup(uuid,text),public.oh_ag57_actor_is_reception(uuid,uuid),public.oh_ag57_create_own(uuid,uuid,text,text,text,text,date),public.oh_ag57_create_dependent(uuid,uuid,text,text,text,uuid,text,text) from public,anon,authenticated;
grant execute on function public.oh_ag57_phone_lookup(uuid,text),public.oh_ag57_actor_is_reception(uuid,uuid),public.oh_ag57_create_own(uuid,uuid,text,text,text,text,date),public.oh_ag57_create_dependent(uuid,uuid,text,text,text,uuid,text,text) to service_role;
commit;
