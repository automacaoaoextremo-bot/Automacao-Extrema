-- AG48. Executar primeiro no projeto isolado de homologacao.
begin;
alter table public.oh_tucxa_pilot_person_preferences
  add column if not exists reception_show_views boolean not null default true,
  add column if not exists reception_show_letters boolean not null default true,
  add column if not exists reception_paginate_links boolean not null default true;

create table if not exists public.oh_tucxa_ag48_link_log(
 id uuid primary key default gen_random_uuid(), organization_id uuid not null,
 actor_id uuid not null, owner_id uuid not null, target_id uuid not null,
 active boolean not null, created_at timestamptz not null default now()
);
alter table public.oh_tucxa_ag48_link_log enable row level security;
revoke all on public.oh_tucxa_ag48_link_log from public, anon, authenticated;
grant insert,select on public.oh_tucxa_ag48_link_log to service_role;

-- Cada par exige autorizacao explicita. Nunca percorre parentes de parentes.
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
         then display_name:=display_name||' ['||left(dst::text,8)||']'; end if;
       insert into public.oh_tucxa_consulente_relationships
         (organization_id,owner_person_id,related_person_id,related_name,relationship,created_by_person_id,active,approval_status)
         values(p_org,src,dst,display_name,label,p_actor,true,'booking_only');
     end if;
   end loop;
   insert into public.oh_tucxa_ag48_link_log(organization_id,actor_id,owner_id,target_id,active)
      values(p_org,p_actor,member,p_target,p_active);
 end loop;
end $$;
revoke all on function public.oh_tucxa_ag48_link(uuid,uuid,uuid,uuid,text,uuid[],boolean) from public,anon,authenticated;
grant execute on function public.oh_tucxa_ag48_link(uuid,uuid,uuid,uuid,text,uuid[],boolean) to service_role;

-- Mesma RPC de reserva comum em uma transacao. Um erro reverte todo o lote.
create or replace function public.oh_tucxa_ag48_batch(p_org uuid,p_actor uuid,p_owner uuid,p_day date,p_items jsonb)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare
 item jsonb; pid uuid; answer jsonb:='[]'; reserved record;
begin
 if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items)<2
 or (select count(distinct x->>'p_person_id') from jsonb_array_elements(p_items) x)<>jsonb_array_length(p_items)
 then raise exception 'AG48_INVALID_BATCH'; end if;
 perform pg_advisory_xact_lock(hashtextextended('ag48:'||p_org::text,0));
 if not exists(select 1 from public.oh_people where organization_id=p_org and id=p_owner and active
   and length(regexp_replace(coalesce(nullif(normalized_whatsapp,''),whatsapp,''),'[^0-9]','','g')) in (11,13))
   then raise exception 'AG48_OWNER'; end if;
 for item in select value from jsonb_array_elements(p_items) loop
   pid:=(item->>'p_person_id')::uuid;
   if not exists(select 1 from public.oh_people where organization_id=p_org and id=pid and active)
    then raise exception 'AG48_INACTIVE'; end if;
   if pid<>p_owner then
     perform 1 from public.oh_tucxa_consulente_relationships where organization_id=p_org and owner_person_id=p_owner
       and related_person_id=pid and active and approval_status in ('approved','booking_only') for share;
     if not found then raise exception 'AG48_STALE_LINK'; end if;
   end if;
   select * into strict reserved from public.oh_tucxa_pilot_reserve_appointment(
     p_org,pid,(item->>'p_entity_id')::uuid,p_day,p_actor,'recepcao_piloto',
     item->>'p_consulente_name',item->>'p_whatsapp',item->>'p_email',item->>'p_notes',
     item->>'p_confirmation_token_hash',(item->>'p_confirmation_expires_at')::timestamptz,item->>'p_appointment_time');
   if reserved.appointment_id is null then raise exception 'AG48_RESERVATION'; end if;
   update public.oh_consulente_appointments set source_contact_person_id=p_owner,
     notification_contact_type=item->>'contact_type',notification_contact_name=item->>'contact_name',
     notification_contact_relationship=item->>'contact_relation',notification_contact_whatsapp=item->>'p_whatsapp'
     where id=reserved.appointment_id and organization_id=p_org;
   if not found then raise exception 'AG48_RESERVATION'; end if;
   answer:=answer||jsonb_build_array(to_jsonb(reserved));
 end loop;
 return answer;
end $$;
revoke all on function public.oh_tucxa_ag48_batch(uuid,uuid,uuid,date,jsonb) from public,anon,authenticated;
grant execute on function public.oh_tucxa_ag48_batch(uuid,uuid,uuid,date,jsonb) to service_role;
commit;
