-- AG59: funções aditivas. Não altera dados existentes.
begin;
set local lock_timeout='8s';
create or replace function public.oh_ag59_contact_name_lookup(p_org uuid,p_query text)
returns table(id uuid,full_name text,phone text,selectable boolean)
language sql stable security invoker set search_path=public,pg_temp as $$
 select p.id,p.full_name,n.phone,
 coalesce(p.active and n.phone ~ '^[1-9][0-9]9[0-9]{8}$' and n.phone<>'19989045150'
 and (select count(*) from oh_ag57_phone_lookup(p_org,n.phone))=1,false)
 from oh_people p join oh_organizations o on o.id=p.organization_id and o.slug='tucxa'
 cross join lateral (select oh_ag50_phone(coalesce(nullif(p.whatsapp,''),p.normalized_whatsapp)) as phone) n
 where p.organization_id=p_org and length(trim(p_query)) between 3 and 160
 and strpos(translate(lower(p.full_name),'áàâãäéèêëíìîïóòôõöúùûüç','aaaaaeeeeiiiiooooouuuuc'),
 translate(lower(trim(p_query)),'áàâãäéèêëíìîïóòôõöúùûüç','aaaaaeeeeiiiiooooouuuuc'))>0
 order by lower(p.full_name),p.id limit 26
$$;
create or replace function public.oh_ag59_create_dependent(p_org uuid,p_actor uuid,p_name text,p_email text,p_mode text,p_contact uuid,p_phone text,p_relation text)
returns uuid language plpgsql security invoker set search_path=public,pg_temp as $$
declare person uuid; owner_id uuid; owner_name text; phone text; reception boolean; matches integer; recipient record;
begin
 reception:=oh_ag57_actor_is_reception(p_org,p_actor);
 if p_name is null or length(trim(p_name)) not between 3 and 160 or trim(p_name) !~ '[^[:space:]]+[[:space:]]+[^[:space:]]+' or p_name ~ '[[:digit:]]'
 or p_mode is null or p_mode not in ('responsible','reception','self') then raise exception 'AG57_INVALID';end if;
 if not reception and p_mode<>'self' then raise exception 'AG57_ROLE';end if;
 if nullif(trim(p_email),'') is not null and (length(trim(p_email))>254 or lower(trim(p_email)) like '%@organizacao-em-harmonia.local' or trim(p_email) !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' or p_mode<>(case when reception then 'reception' else 'self' end)) then raise exception 'AG57_INVALID';end if;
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

-- Histórico canônico: UUID da pessoa atendida, nunca titular ou nome.
create or replace function public.oh_ag59_entity_defaults(p_org uuid)
returns table(person_id uuid,full_name text,current_id uuid,current_name text,recommended_id uuid,recommended_name text,
 current_count bigint,recommended_count bigint,total_count bigint,tied_count bigint,last_date date,status text)
language sql stable security invoker set search_path=public,pg_temp as $$
 with history as (
  select a.person_id,a.entity_id,a.appointment_date,a.created_at,a.status,a.cancelled_at,a.metadata
  from oh_consulente_appointments a
  join oh_people p on p.id=a.person_id and p.organization_id=a.organization_id and p.active
  join oh_organizations o on o.id=a.organization_id and o.slug='tucxa'
  where a.organization_id=p_org and a.id <> 'ea788ddd-005c-40c9-86f5-6c8a53d7a4f5'::uuid and a.appointment_date <= (now() at time zone 'America/Sao_Paulo')::date
  and not (coalesce(a.notification_contact_type,'')='alternate' and a.source_contact_person_id is not distinct from a.person_id)
  and coalesce(oh_ag50_phone(coalesce(nullif(p.whatsapp,''),p.normalized_whatsapp)),'')<>'19989045150'
 ), people as (select distinct h.person_id from history h), counts as (
  select h.person_id,h.entity_id,count(*) as n,max(h.appointment_date) as last_day
  from history h join oh_spiritual_entities e on e.id=h.entity_id and e.organization_id=p_org
  where h.status in ('solicitado','confirmado','aprovado','presente','concluido','ausente')
  and h.cancelled_at is null and not (coalesce(h.metadata,'{}'::jsonb) ? 'ag38Exclusion')
  and not exists (select from unnest(array['isTest','test','testBooking']) k(key) where lower(coalesce(h.metadata->>k.key,'false')) in ('true','1','yes','sim'))
  and e.active and e.appointment_enabled
  and replace(lower(coalesce(e.slug,'')||' '||coalesce(e.name,'')),'_','-') !~ '(^|[[:space:]-])(primeira[[:space:]-]+vez|passes?)($|[[:space:]-])'
  group by h.person_id,h.entity_id
 ), ranked as (
  select c.*,sum(c.n) over(partition by c.person_id)::bigint as total,
    count(*) over(partition by c.person_id,c.n) as ties,
    row_number() over(partition by c.person_id order by c.n desc,
      (c.entity_id is not distinct from pref.default_entity_id) desc,c.last_day desc,c.entity_id) as rank
  from counts c left join oh_tucxa_pilot_person_preferences pref on pref.organization_id=p_org and pref.person_id=c.person_id
 )
 select h.person_id,p.full_name,pref.default_entity_id,cur.name,r.entity_id,e.name,
 coalesce(c.n,0),coalesce(r.n,0),coalesce(r.total,0),coalesce(r.ties,0),r.last_day,
 case when r.entity_id is null then 'Sem histórico elegível'
 when pref.default_entity_id is null then 'Sem padrão'
 when pref.default_entity_id = r.entity_id then 'Correto' else 'Divergente' end
 from people h join oh_people p on p.id=h.person_id and p.organization_id=p_org
 left join oh_tucxa_pilot_person_preferences pref on pref.organization_id=p_org and pref.person_id=h.person_id
 left join oh_spiritual_entities cur on cur.id=pref.default_entity_id and cur.organization_id=p_org
 left join ranked r on r.person_id=h.person_id and r.rank=1
 left join oh_spiritual_entities e on e.id=r.entity_id and e.organization_id=p_org
 left join counts c on c.person_id=h.person_id and c.entity_id=pref.default_entity_id
$$;

create or replace function public.oh_ag59_defaults_fingerprint(p_org uuid)
returns table(quantity bigint,fingerprint text)
language sql stable security invoker set search_path=public,pg_temp as $$
 select count(*),md5(coalesce(string_agg(jsonb_build_array(d.person_id,d.current_id,d.recommended_id,d.current_count,d.recommended_count,d.total_count,d.tied_count,d.last_date)::text,'|' order by d.person_id),''))
 from oh_ag59_entity_defaults(p_org) d where d.recommended_id is not null and d.current_id is distinct from d.recommended_id
$$;

create table if not exists public.oh_tucxa_ag59_default_changes (
 batch_id uuid not null, organization_id uuid not null, person_id uuid not null,
 previous_preference_existed boolean not null, previous_entity_id uuid, new_entity_id uuid not null,
 previous_updated_at timestamptz, applied_at timestamptz not null default now(),
 primary key(batch_id,person_id)
);
alter table public.oh_tucxa_ag59_default_changes enable row level security;
revoke all on public.oh_tucxa_ag59_default_changes from public,anon,authenticated;
grant select on public.oh_tucxa_ag59_default_changes to service_role;
revoke all on function public.oh_ag59_contact_name_lookup(uuid,text),public.oh_ag59_create_dependent(uuid,uuid,text,text,text,uuid,text,text),public.oh_ag59_entity_defaults(uuid),public.oh_ag59_defaults_fingerprint(uuid) from public,anon,authenticated;
grant execute on function public.oh_ag59_contact_name_lookup(uuid,text),public.oh_ag59_create_dependent(uuid,uuid,text,text,text,uuid,text,text),public.oh_ag59_entity_defaults(uuid),public.oh_ag59_defaults_fingerprint(uuid) to service_role;
commit;
