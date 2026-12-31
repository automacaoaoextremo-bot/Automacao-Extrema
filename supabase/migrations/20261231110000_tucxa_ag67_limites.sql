-- Executar uma vez em cada banco, depois de AG66. Sem dados de teste.
begin;
set local lock_timeout='8s';
set local search_path=public,pg_temp;
do $$begin
 if to_regprocedure('public.oh_ag66_is_passe(text,text)') is null or to_regclass('public.oh_tucxa_ag41_moved_positions') is null
 or not exists(select from pg_trigger where tgrelid='public.oh_tucxa_appointment_entity_changes'::regclass and tgname='ag65_transfer_default' and tgenabled in ('O','A'))
 then raise exception 'Revisar AG41, AG65 e AG66'; end if;
end$$;
alter table oh_consulente_appointments add column ag67_first_origin uuid;
create index ag67_origin on oh_consulente_appointments(organization_id,appointment_date,ag67_first_origin) where ag67_first_origin is not null;
update oh_consulente_appointments a set ag67_first_origin=e.id
from oh_spiritual_entities e join oh_organizations o on o.id=e.organization_id
where o.slug='tucxa' and a.organization_id=e.organization_id and a.appointment_date>=current_date
 and oh_ag62_is_first(e.name,e.slug) and coalesce(a.metadata->>'firstTimeClassificationCorrected','false')<>'true'
 and (a.entity_id=e.id or a.metadata->>'firstTimeOriginalEntityId'=e.id::text or exists
 (select from oh_tucxa_appointment_entity_changes c where c.organization_id=a.organization_id and c.appointment_id=a.id and c.previous_entity_id=e.id));
-- Uma reserva distinta por pessoa e padrao. A linha de preferencia serializa reservas simultaneas.
create table oh_ag67_choices(
 organization_id uuid not null,person_id uuid not null,default_id uuid not null,appointment_id uuid not null,
 primary key(organization_id,person_id,default_id,appointment_id));
alter table oh_ag67_choices enable row level security;
revoke all on oh_ag67_choices from public,anon,authenticated,service_role;
-- Guardar o estado anterior para conferencia e reversao.
create table oh_ag67_saved_functions as select proname,pg_get_functiondef(oid) definition from pg_proc
 where pronamespace='public'::regnamespace and proname in ('oh_tucxa_ag36b_change_entity','oh_tucxa_ag36b_reserve_appointment','oh_tucxa_ag36b_reschedule_appointment','tucxa_ag36b_check_excess');
alter table oh_ag67_saved_functions enable row level security;
revoke all on oh_ag67_saved_functions from public,anon,authenticated,service_role;
create table oh_ag67_previous as select p.organization_id,p.person_id,p.allow_different_entity
 from oh_tucxa_pilot_person_preferences p join oh_organizations o on o.id=p.organization_id where o.slug='tucxa';
alter table oh_ag67_previous enable row level security;
revoke all on oh_ag67_previous from public,anon,authenticated,service_role;
update oh_tucxa_pilot_person_preferences p set allow_different_entity=false
 from oh_organizations o where o.id=p.organization_id and o.slug='tucxa' and p.allow_different_entity is distinct from false;
create function oh_ag67_new_pref() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if exists(select from oh_organizations where id=new.organization_id and slug='tucxa') and not exists(select from oh_tucxa_pilot_person_preferences where organization_id=new.organization_id and person_id=new.person_id) then new.allow_different_entity:=false; end if;
 return new;
end$$;
create trigger ag67_new_pref before insert on oh_tucxa_pilot_person_preferences for each row execute function oh_ag67_new_pref();
create function oh_ag67_booking() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare pref record; n int; lim int; is_first boolean;
begin
 if not exists(select from oh_organizations where id=new.organization_id and slug='tucxa') then return new; end if;
 if tg_op='UPDATE' then
  new.ag67_first_origin:=old.ag67_first_origin;
  if old.entity_id is not distinct from new.entity_id and old.appointment_date=new.appointment_date
   and old.person_id is not distinct from new.person_id and old.status=new.status then return new;end if;
 else new.ag67_first_origin:=null;end if;
 if new.status not in ('solicitado','confirmado','aprovado','presente','concluido') or new.metadata ? 'ag38Exclusion' then return new;end if;
 select oh_ag62_is_first(name,slug) into is_first from oh_spiritual_entities where organization_id=new.organization_id and id=new.entity_id;
 if is_first then new.ag67_first_origin:=new.entity_id;end if;
 if new.ag67_first_origin is not null then
  perform pg_advisory_xact_lock(hashtextextended(concat_ws(':',new.organization_id::text,new.ag67_first_origin::text,new.appointment_date::text),0));
  return new;
 end if;
 if new.person_id is null or new.entity_id is null then return new;end if;
 if tg_op='UPDATE' and old.entity_id=new.entity_id and old.person_id=new.person_id and old.status in ('solicitado','confirmado','aprovado','presente','concluido') then return new;end if;
 select p.default_entity_id as d,p.allow_different_entity as unlimited,oh_ag66_is_passe(e.name,e.slug) as pass,oh_ag62_is_first(e.name,e.slug) as first_visit into pref
 from oh_tucxa_pilot_person_preferences p join oh_spiritual_entities e on e.id=p.default_entity_id and e.organization_id=p.organization_id
 where p.organization_id=new.organization_id and p.person_id=new.person_id for update of p;
 if not found or pref.d=new.entity_id or pref.first_visit then return new;end if;
 insert into oh_ag67_choices values(new.organization_id,new.person_id,pref.d,new.id) on conflict do nothing;
 if not found or pref.unlimited then return new;end if;
 lim:=case when pref.pass then 2 else 1 end;
 select count(*) into n from oh_ag67_choices where organization_id=new.organization_id and person_id=new.person_id and default_id=pref.d;
 if n>lim then raise exception 'AG67_LIMIT_%',lim;end if;
 return new;
end$$;
create trigger ag67_booking before insert or update of entity_id,appointment_date,person_id,status,ag67_first_origin on oh_consulente_appointments for each row execute function oh_ag67_booking();
-- Corrigir a quantidade ANTES da confirmacao e auditoria em cada RPC de excedente.
do $$
declare r record; src text; needle text; addition text;
begin
 for r in select * from (values
 ('oh_tucxa_ag36b_reserve_appointment','v_booked','p_entity_id','p_appointment_date'),
 ('oh_tucxa_ag36b_change_entity','v_existing','p_new_entity_id','v_date'),
 ('oh_tucxa_ag36b_reschedule_appointment','v_booked','p_target_entity_id','p_target_date')
 ) x(fn,cnt,ent,dt) loop
 select pg_get_functiondef(p.oid) into strict src from pg_proc p where pronamespace='public'::regnamespace and p.proname=r.fn;
 needle:='PERFORM public.tucxa_ag36b_check_excess(';
 if cardinality(string_to_array(src,needle))<>2 then raise exception 'RPC divergente %',r.fn;end if;
 addition:=format(' %1$s := %1$s + (select count(*) from public.oh_consulente_appointments a67 where a67.organization_id=p_organization_id and a67.ag67_first_origin=%2$s and a67.entity_id<>%2$s and a67.appointment_date=%3$s and a67.status in (''solicitado'',''confirmado'',''aprovado'',''presente'',''concluido'') and not (a67.metadata ? ''ag38Exclusion'')); ',r.cnt,r.ent,r.dt);
 -- AG66 recriou a troca sem reservar os numeros historicos da AG41.
 if r.fn='oh_tucxa_ag36b_change_entity' and position('oh_tucxa_ag41_last_moved_order' in src)=0 then
  if cardinality(string_to_array(src,'for v_row in'))<>2 then raise exception 'Revisar posicoes AG41';end if;
  src:=replace(src,'for v_row in','v_next_order := greatest(v_next_order,public.oh_tucxa_ag41_last_moved_order(p_organization_id,p_new_entity_id,v_date)+1); for v_row in');
 end if;
 execute replace(src,needle,addition||needle);
 end loop;
end$$;
CREATE OR REPLACE FUNCTION public.tucxa_ag36b_check_excess(p_role text,p_capacity integer,p_booked integer,p_moving integer,p_max_excess integer,p_entity uuid,p_date date,p_nonce text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $check$
DECLARE v_excess integer;
BEGIN
  IF p_role IS NULL OR p_role <> 'recepcao' THEN RAISE EXCEPTION 'AG36B_FORBIDDEN'; END IF;
  IF p_max_excess IS NULL OR p_max_excess<0 OR p_max_excess>1500 THEN RAISE EXCEPTION 'AG36B_INVALID_CONFIRMATION'; END IF;
  v_excess := greatest(0,p_moving-greatest(0,p_capacity-p_booked));
  IF v_excess>p_max_excess THEN
    RAISE EXCEPTION USING MESSAGE='AG36B_EXCESS_CONFIRMATION_REQUIRED',
      DETAIL=jsonb_build_object('required',v_excess,'capacity',p_capacity,'booked',p_booked,'moving',p_moving,'entityId',p_entity,'date',p_date,'role',p_role)::text;
  END IF;
  IF p_max_excess>0 THEN
    IF p_nonce IS NULL OR p_nonce !~ '^[a-f0-9]{64}$' THEN RAISE EXCEPTION 'AG36B_INVALID_CONFIRMATION'; END IF;
    INSERT INTO public.oh_tucxa_ag36b_consumed_confirmations(nonce) VALUES(p_nonce) ON CONFLICT DO NOTHING;
    IF NOT FOUND THEN RAISE EXCEPTION 'AG36B_CONFIRMATION_ALREADY_USED'; END IF;
  END IF;
END;
$check$;
REVOKE ALL ON FUNCTION public.tucxa_ag36b_check_excess(text,integer,integer,integer,integer,uuid,date,text) FROM PUBLIC,anon,authenticated,service_role;
-- Rotas comuns, inclusive reservas em grupo, nao podem reutilizar a vaga transferida.
create function oh_ag67_capacity() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare cap int; occupied int;
begin
 if new.ag67_first_origin is null or new.status not in ('solicitado','confirmado','aprovado','presente','concluido') then return new;end if;
 if tg_op='UPDATE' and old.ag67_first_origin=new.ag67_first_origin and old.appointment_date=new.appointment_date and old.status in ('solicitado','confirmado','aprovado','presente','concluido') then return new;end if;
 select coalesce((select v.capacity from oh_tucxa_pilot_entity_overrides v where v.organization_id=e.organization_id and v.entity_id=e.id and new.appointment_date between v.starts_on and v.ends_on order by created_at desc limit 1),
 s.default_capacity,e.daily_capacity,4) into cap from oh_spiritual_entities e
 left join oh_tucxa_pilot_entity_schedule s on s.organization_id=e.organization_id and s.entity_id=e.id and s.active
 and s.weekday=case extract(isodow from new.appointment_date) when 1 then 'segunda' when 2 then 'terca' end
 and s.month_occurrence=(extract(day from new.appointment_date)::int-1)/7+1
 where e.organization_id=new.organization_id and e.id=new.ag67_first_origin;
 select count(*) into occupied from oh_consulente_appointments a
 where a.organization_id=new.organization_id and a.appointment_date=new.appointment_date and a.ag67_first_origin=new.ag67_first_origin
 and a.status in ('solicitado','confirmado','aprovado','presente','concluido') and not (a.metadata ? 'ag38Exclusion');
 if occupied>cap and not exists(select from oh_tucxa_pilot_excess_authorizations x join oh_consulente_appointments a on a.id=x.appointment_id
 where x.organization_id=new.organization_id and x.appointment_id=new.id and x.entity_id=new.ag67_first_origin and x.appointment_date=new.appointment_date
 and x.actor_role='recepcao' and a.metadata#>>'{ag36bExcess,authorizationId}'=x.id::text) then raise exception 'AG67_FIRST_FULL';end if;
 return new;
end$$;
create constraint trigger ag67_capacity after insert or update on oh_consulente_appointments deferrable initially deferred for each row execute function oh_ag67_capacity();
revoke all on function oh_ag67_new_pref(),oh_ag67_booking(),oh_ag67_capacity() from public,anon,authenticated,service_role;
notify pgrst,'reload schema';
commit;
