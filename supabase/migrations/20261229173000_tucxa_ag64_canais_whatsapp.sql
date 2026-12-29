-- AG64: WhatsApp explicito, independentemente da existencia de e-mail.
-- Mantem AG57/59/62 e a unicidade de e-mail AG63; nao altera dados existentes.
begin;
set local lock_timeout = '5s';
do $$
begin
 if to_regprocedure('public.oh_ag59_create_dependent(uuid,uuid,text,text,text,uuid,text,text)') is null
 or to_regprocedure('public.oh_ag62_create_dependent(uuid,uuid,text,text,text,uuid,text,text,boolean,uuid)') is null
 or not exists(select 1 from pg_trigger where tgrelid='public.oh_people'::regclass and tgname='ag63_guard_email' and tgenabled in ('O','A') and not tgisinternal)
 then raise exception 'AG64_REQUIRES_AG59_AG62_AG63'; end if;
end $$;

create or replace function public.oh_ag59_create_dependent(p_org uuid,p_actor uuid,p_name text,p_email text,p_mode text,p_contact uuid,p_phone text,p_relation text)
returns uuid language plpgsql security invoker set search_path=public,pg_temp as $$
declare person uuid; owner_id uuid; owner_name text; phone text; reception boolean; matches integer; recipient record;
begin
 reception:=oh_ag57_actor_is_reception(p_org,p_actor);
 if p_name is null or length(trim(p_name)) not between 3 and 160 or trim(p_name) !~ '[^[:space:]]+[[:space:]]+[^[:space:]]+' or p_name ~ '[[:digit:]]'
 or p_mode is null or p_mode not in ('responsible','reception','self') then raise exception 'AG57_INVALID';end if;
 if not reception and p_mode<>'self' then raise exception 'AG57_ROLE';end if;
 if nullif(trim(p_email),'') is not null and (length(trim(p_email))>254 or lower(trim(p_email)) like '%@organizacao-em-harmonia.local' or trim(p_email) !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$') then raise exception 'AG57_INVALID';end if;
 owner_id:=case when p_mode='self' then p_actor else p_contact end;
 if owner_id is null then raise exception 'AG57_CONTACT';end if;
 perform pg_advisory_xact_lock(hashtextextended('ag48:'||p_org::text,0));
 select p.full_name,oh_ag50_phone(coalesce(nullif(p.whatsapp,''),p.normalized_whatsapp))
 into owner_name,phone from oh_people p where p.id=owner_id and p.organization_id=p_org and p.active for share;
 if not found or phone !~ '^[1-9][0-9]9[0-9]{8}$' then raise exception 'AG57_CONTACT';end if;
 if (p_mode='reception' and phone<>'19989045150') or (p_mode<>'reception' and phone='19989045150' and not (p_mode='self' and reception)) then raise exception 'AG57_ROLE';end if;
 if phone='19989045150' and regexp_replace(translate(lower(trim(owner_name)),'çã','ca'),'[[:space:]]+',' ','g') not in ('recepcao do tucxa','recepcao tucxa') then raise exception 'AG57_CONTACT_CHANGED';end if;
 if phone is distinct from p_phone then raise exception 'AG57_CONTACT_CHANGED';end if;
 select count(*) into matches from oh_ag57_phone_lookup(p_org,phone);
 if matches<>1 then raise exception 'AG57_PHONE_OCCUPIED';end if;
 if length(trim(coalesce(p_relation,''))) not between 1 and 80 then raise exception 'AG57_RELATION';end if;
 -- Repeticao no mesmo responsavel exige revisao, nunca funde homonimos.
 if exists(select from oh_tucxa_consulente_relationships r join oh_people p on p.id=r.related_person_id and p.organization_id=p_org
 where r.organization_id=p_org and r.owner_person_id=owner_id and lower(trim(p.full_name))=lower(trim(p_name))) then raise exception 'AG57_NAME_REVIEW';end if;
 if lower(trim(owner_name))=lower(trim(p_name)) then raise exception 'AG57_NAME_REVIEW';end if;
 insert into oh_people(organization_id,full_name,whatsapp,notification_email,active,registration_source,created_by_person_id,
 privacy_notice_accepted_at,privacy_notice_version,privacy_notice_source,notes)
 values(p_org,trim(p_name),null,nullif(p_email,''),true,'recepcao',p_actor,now(),'2026-07-20','recepcao','Cadastro assistido AG59 sem WhatsApp proprio.')
 returning id into person;
 perform oh_tucxa_ag48_link(p_org,p_actor,owner_id,person,trim(p_relation),'{}'::uuid[],true);
 insert into oh_tucxa_ag50_contacts(organization_id,person_id,contact_id,actor_id)
 values(p_org,person,owner_id,p_actor);
 insert into oh_tucxa_ag50_events(organization_id,person_id,actor_id,other_id,event)
 values(p_org,person,p_actor,owner_id,'ag59-assisted-'||p_mode);
 select r.* into recipient from oh_ag50_recipients(p_org,array[person]) r;
 if recipient.recipient_id is distinct from owner_id or recipient.phone is distinct from phone then raise exception 'AG57_CONTACT_CHANGED';end if;
 return person;
end $$;

revoke all on function public.oh_ag59_create_dependent(uuid,uuid,text,text,text,uuid,text,text) from public,anon,authenticated;
grant execute on function public.oh_ag59_create_dependent(uuid,uuid,text,text,text,uuid,text,text) to service_role;
commit;
