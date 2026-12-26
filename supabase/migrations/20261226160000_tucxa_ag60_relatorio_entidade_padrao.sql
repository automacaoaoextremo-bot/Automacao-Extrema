-- AG60: relatório por entidade e regra de Passes. Migração aditiva, sem UPDATE em cadastros.
begin;
set local lock_timeout='8s';

-- Escolha única usada no relatório, simulação e regularização.
-- Passes participa somente quando não existe entidade regular elegível.
-- Em empate, preserva padrão atual; depois data mais recente; enfim UUID.
create or replace function public.oh_ag60_choose_default(p_candidates jsonb,p_current uuid)
returns table(recommended_id uuid,recommended_count bigint,total_count bigint,tied_count bigint,last_date date)
language sql immutable security invoker set search_path=public,pg_temp as $$
 with candidates as (
  select c.entity_id,c.kind,c.n,c.last_day
  from jsonb_to_recordset(coalesce(p_candidates,'[]'::jsonb)) as c(entity_id uuid,kind text,n bigint,last_day date)
  where c.entity_id is not null and c.n>0 and c.kind in ('regular','passes')
 ), eligible as (
  select c.* from candidates c
  where c.kind='regular' or not exists(select 1 from candidates r where r.kind='regular')
 ), ranked as (
  select c.*,sum(c.n) over()::bigint as total,
    count(*) over(partition by c.n) as ties,
    row_number() over(order by c.n desc,(c.entity_id is not distinct from p_current) desc,c.last_day desc nulls last,c.entity_id) as rank
  from eligible c
 )
 select r.entity_id,r.n,r.total,r.ties,r.last_day from ranked r where r.rank=1
$$;

-- Apenas registros canônicos atribuídos à pessoa atendida, nunca ao titular por engano.
-- Datas até hoje (São Paulo). Cancelamentos ficam visíveis, mas não entram na frequência.
-- Histórico de entidades desativadas/Primeira Vez permanece visível, sem recomendar essas entidades.
create or replace function public.oh_ag60_entity_history(p_org uuid)
returns table(person_id uuid,entity_id uuid,entity_name text,kind text,
 valid_count bigint,attendance_count bigint,cancelled_count bigint,last_date date,dates jsonb)
language sql stable security invoker set search_path=public,pg_temp as $$
 with source as (
  select a.id,a.person_id,a.entity_id,a.appointment_date,a.created_at,
   coalesce(a.status::text,'') as status,coalesce(a.arrival_status::text,'') as arrival_status,a.cancelled_at,
   coalesce(e.name,'Entidade sem cadastro')::text as entity_name,
   case
    when e.id is null or e.active is not true or e.appointment_enabled is not true then 'unavailable'
    when replace(lower(coalesce(e.slug,'')||' '||coalesce(e.name,'')),'_','-') ~ '(^|[[:space:]-])primeira[[:space:]-]+vez($|[[:space:]-])' then 'first_time'
    when replace(lower(coalesce(e.slug,'')||' '||coalesce(e.name,'')),'_','-') ~ '(^|[[:space:]-])passes?($|[[:space:]-])' then 'passes'
    else 'regular' end as kind
  from oh_consulente_appointments a
  join oh_people p on p.id=a.person_id and p.organization_id=a.organization_id and p.active
  join oh_organizations o on o.id=a.organization_id and o.slug='tucxa'
  left join oh_spiritual_entities e on e.id=a.entity_id and e.organization_id=a.organization_id
  where a.organization_id=p_org
    and a.id <> 'ea788ddd-005c-40c9-86f5-6c8a53d7a4f5'::uuid
    and a.appointment_date <= (now() at time zone 'America/Sao_Paulo')::date
    and not (coalesce(a.notification_contact_type,'')='alternate' and a.source_contact_person_id is not distinct from a.person_id)
    and coalesce(oh_ag50_phone(coalesce(nullif(p.whatsapp,''),p.normalized_whatsapp)),'')<>'19989045150'
    and not (coalesce(a.metadata,'{}'::jsonb) ? 'ag38Exclusion')
    and not exists (select 1 from unnest(array['isTest','test','testBooking']) k(key) where lower(coalesce(a.metadata->>k.key,'false')) in ('true','1','yes','sim'))
 ), classified as (
  select s.*,
   (s.status in ('solicitado','confirmado','aprovado','presente','concluido','ausente') and s.cancelled_at is null) as valid,
   (s.status in ('cancelado','cancelamento_solicitado') or s.cancelled_at is not null) as cancelled,
   (s.status<>'ausente' and s.arrival_status<>'absent' and (s.status in ('presente','concluido') or s.arrival_status='arrived')) as attended
  from source s
 )
 select c.person_id,c.entity_id,c.entity_name,c.kind,
   count(*) filter(where c.valid),
   count(*) filter(where c.valid and c.attended),
   count(*) filter(where c.cancelled),
   max(c.appointment_date) filter(where c.valid),
   jsonb_agg(jsonb_build_object('date',c.appointment_date,'status',
    case when c.status='cancelamento_solicitado' then 'Cancelamento solicitado'
    when c.cancelled then 'Cancelado'
    when c.valid and c.attended then case when c.status='concluido' then 'Concluído' else 'Compareceu' end
    when c.status='ausente' or c.arrival_status='absent' then 'Falta'
    when c.valid then 'Sem presença registrada'
    else 'Não elegível ('||coalesce(nullif(c.status,''),'sem situação')||')' end)
    order by c.appointment_date,c.created_at,c.id)
 from classified c group by c.person_id,c.entity_id,c.entity_name,c.kind
$$;

create or replace function public.oh_ag60_entity_defaults(p_org uuid)
returns table(person_id uuid,full_name text,current_id uuid,current_name text,recommended_id uuid,recommended_name text,
 current_count bigint,recommended_count bigint,total_count bigint,tied_count bigint,last_date date,status text)
language sql stable security invoker set search_path=public,pg_temp as $$
 with history as materialized (select * from oh_ag60_entity_history(p_org)),
 grouped as (
  select h.person_id,jsonb_agg(jsonb_build_object('entity_id',h.entity_id,'kind',h.kind,'n',h.valid_count,'last_day',h.last_date)) as candidates
  from history h group by h.person_id
 )
 select g.person_id,p.full_name::text,pref.default_entity_id,cur.name::text,r.recommended_id,e.name::text,
 coalesce(c.valid_count,0),coalesce(r.recommended_count,0),coalesce(r.total_count,0),coalesce(r.tied_count,0),r.last_date,
 case when r.recommended_id is null then 'Sem histórico elegível'
 when pref.default_entity_id is null then 'Sem padrão'
 when pref.default_entity_id = r.recommended_id then 'Correto' else 'Divergente' end
 from grouped g
 join oh_people p on p.id=g.person_id and p.organization_id=p_org
 left join oh_tucxa_pilot_person_preferences pref on pref.organization_id=p_org and pref.person_id=g.person_id
 left join oh_spiritual_entities cur on cur.id=pref.default_entity_id and cur.organization_id=p_org
 left join lateral oh_ag60_choose_default(g.candidates,pref.default_entity_id) r on true
 left join oh_spiritual_entities e on e.id=r.recommended_id and e.organization_id=p_org
 left join history c on c.person_id=g.person_id and c.entity_id=pref.default_entity_id
$$;

create or replace function public.oh_ag60_entity_report(p_org uuid)
returns table(person_id uuid,full_name text,current_id uuid,current_name text,recommended_id uuid,recommended_name text,
 current_count bigint,recommended_count bigint,total_count bigint,tied_count bigint,last_date date,status text,
 entity_id uuid,entity_name text,kind text,valid_count bigint,attendance_count bigint,cancelled_count bigint,dates jsonb)
language sql stable security invoker set search_path=public,pg_temp as $$
 select d.person_id,d.full_name,d.current_id,d.current_name,d.recommended_id,d.recommended_name,
 d.current_count,d.recommended_count,d.total_count,d.tied_count,d.last_date,d.status,
 h.entity_id,h.entity_name,h.kind,h.valid_count,h.attendance_count,h.cancelled_count,h.dates
 from oh_ag60_entity_defaults(p_org) d join oh_ag60_entity_history(p_org) h on h.person_id=d.person_id
$$;

-- Uma única consulta/snapshot de todos os detalhes filtrados. JSONB escalar
-- evita o limite de 1000 linhas do PostgREST e inconsistência entre páginas.
create or replace function public.oh_ag60_report_snapshot(p_org uuid,p_person text,p_status text)
returns jsonb language plpgsql stable security invoker set search_path=public,pg_temp as $$
declare result jsonb;
begin
 select coalesce(jsonb_agg(to_jsonb(r) order by r.person_id,r.entity_id),'[]'::jsonb) into result
 from (
  select * from oh_ag60_entity_report(p_org) d
  where (coalesce(p_person,'')='' or strpos(lower(d.full_name),lower(p_person))>0)
    and (coalesce(p_status,'') in ('','all') or d.status=p_status)
  limit 50001
 ) r;
 if jsonb_array_length(result)>50000 then raise exception 'AG60_REPORT_LIMIT: refine a consulta por nome ou situacao.';end if;
 return result;
end;
$$;

create or replace function public.oh_ag60_defaults_fingerprint(p_org uuid)
returns table(quantity bigint,fingerprint text)
language sql stable security invoker set search_path=public,pg_temp as $$
 select count(*),md5(coalesce(string_agg(jsonb_build_array(d.person_id,d.current_id,d.recommended_id,d.current_count,d.recommended_count,d.total_count,d.tied_count,d.last_date)::text,'|' order by d.person_id),''))
 from oh_ag60_entity_defaults(p_org) d where d.recommended_id is not null and d.current_id is distinct from d.recommended_id
$$;

create table if not exists public.oh_tucxa_ag60_default_changes (
 batch_id uuid not null, organization_id uuid not null, person_id uuid not null,
 previous_preference_existed boolean not null, previous_entity_id uuid, new_entity_id uuid not null,
 previous_updated_at timestamptz, applied_at timestamptz not null default now(),
 primary key(batch_id,person_id)
);
alter table public.oh_tucxa_ag60_default_changes enable row level security;
revoke all on public.oh_tucxa_ag60_default_changes from public,anon,authenticated;
grant select on public.oh_tucxa_ag60_default_changes to service_role;

revoke all on function public.oh_ag60_choose_default(jsonb,uuid),public.oh_ag60_entity_history(uuid),public.oh_ag60_entity_defaults(uuid),public.oh_ag60_entity_report(uuid),public.oh_ag60_report_snapshot(uuid,text,text),public.oh_ag60_defaults_fingerprint(uuid) from public,anon,authenticated;
grant execute on function public.oh_ag60_choose_default(jsonb,uuid),public.oh_ag60_entity_history(uuid),public.oh_ag60_entity_defaults(uuid),public.oh_ag60_entity_report(uuid),public.oh_ag60_report_snapshot(uuid,text,text),public.oh_ag60_defaults_fingerprint(uuid) to service_role;
commit;
