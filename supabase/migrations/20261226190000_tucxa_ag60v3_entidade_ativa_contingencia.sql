-- AG60 V3 — entidade regular ativa no histórico; Passes como contingência.
-- Requer AG60 original. V2 é opcional. Nenhum cadastro é atualizado por esta migração.
begin;
set local lock_timeout='8s';
do $preflight$
begin
 if to_regclass('public.oh_tucxa_ag60_default_changes') is null
    or to_regprocedure('public.oh_ag60_entity_defaults(uuid)') is null
    or to_regprocedure('public.oh_ag60_defaults_fingerprint(uuid)') is null
    or to_regprocedure('public.oh_ag60_choose_default(jsonb,uuid)') is null
    or to_regprocedure('public.oh_ag60_entity_history(uuid)') is null then
  raise exception 'AG60 V3: instale a migração AG60 original antes desta.';
 end if;
 if (select count(*) from public.oh_organizations where slug='tucxa') <> 1 then
  raise exception 'AG60 V3: confira o projeto Supabase e a organização TUCXA.';
 end if;
end;
$preflight$;


create or replace function public.oh_ag60_choose_default_v3(
 p_candidates jsonb,p_current uuid,p_fallback uuid,p_current_unavailable boolean)
returns table(recommended_id uuid,recommended_count bigint,total_count bigint,tied_count bigint,last_date date)
language sql immutable security invoker set search_path=public,pg_temp as $$
 with historical as (
  select c.entity_id,c.kind,c.n,c.last_day
  from jsonb_to_recordset(coalesce(p_candidates,'[]'::jsonb)) as c(entity_id uuid,kind text,n bigint,last_day date)
  where c.n>0
 ), regular as (
  select c.* from historical c where c.entity_id is not null and c.kind='regular'
 ), passes_allowed as (
  select exists(select 1 from historical) and (
   exists(select 1 from historical where kind='regular_unavailable' and entity_id is not null)
   or coalesce(p_current_unavailable,false)
   or not exists(select 1 from historical r where coalesce(r.kind,'unknown') not in ('passes','passes_unavailable'))
  ) as allowed
 ), eligible as (
  select * from regular
  union all
  select c.* from historical c cross join passes_allowed a
  where c.entity_id is not null and c.kind='passes' and a.allowed and not exists(select 1 from regular)
 ), ranked as (
  select c.*,sum(c.n) over()::bigint as total,
    count(*) over(partition by c.n) as ties,
    row_number() over(order by c.n desc,(c.entity_id is not distinct from p_current) desc,c.last_day desc nulls last,c.entity_id) as rank
  from eligible c
 )
 select r.entity_id,r.n,r.total,r.ties,r.last_day from ranked r where r.rank=1
 union all
 select p_fallback,0::bigint,0::bigint,0::bigint,null::date
 from passes_allowed a
 where a.allowed and p_fallback is not null and not exists(select 1 from ranked)
$$;

-- Compatibilidade com consumidores da assinatura AG60; sem ID de Passes geral
-- não inventa um fallback. O relatório usa a função V3 com contexto da organização.
create or replace function public.oh_ag60_choose_default(p_candidates jsonb,p_current uuid)
returns table(recommended_id uuid,recommended_count bigint,total_count bigint,tied_count bigint,last_date date)
language sql immutable security invoker set search_path=public,pg_temp as $$
 select * from public.oh_ag60_choose_default_v3(p_candidates,p_current,null,false)
$$;

-- Preserva critérios de histórico AG60/V2; indisponíveis ficam visíveis, não recomendáveis.
create or replace function public.oh_ag60_entity_history(p_org uuid)
returns table(person_id uuid,entity_id uuid,entity_name text,kind text,
 valid_count bigint,attendance_count bigint,cancelled_count bigint,last_date date,dates jsonb)
language sql stable security invoker set search_path=public,pg_temp as $$
 with source as (
  select a.id,a.person_id,a.entity_id,a.appointment_date,a.created_at,
   coalesce(a.status::text,'') as status,coalesce(a.arrival_status::text,'') as arrival_status,a.cancelled_at,
   coalesce(e.name,'Entidade sem cadastro')::text as entity_name,
   case
    when e.id is null then 'unavailable'
    when replace(lower(coalesce(e.slug,'')||' '||coalesce(e.name,'')),'_','-') ~ '(^|[[:space:]-])primeira[[:space:]-]+vez($|[[:space:]-])' then 'first_time'
    when replace(lower(coalesce(e.slug,'')||' '||coalesce(e.name,'')),'_','-') ~ '(^|[[:space:]-])passes?($|[[:space:]-])'
      then case when e.active is true and e.appointment_enabled is true then 'passes' else 'passes_unavailable' end
    when e.active is not true or e.appointment_enabled is not true then 'regular_unavailable'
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
 fallback as (
  -- Passes geral, sem escolher arbitrariamente uma variante ou entidade indisponível.
  select case
    when count(*) filter(where lower(trim(e.slug))='passes')=1
      then (array_agg(e.id order by e.id) filter(where lower(trim(e.slug))='passes'))[1]
    when count(*) filter(where lower(trim(e.slug))='passes')=0
     and count(*) filter(where lower(trim(e.slug))='passe')=1
      then (array_agg(e.id order by e.id) filter(where lower(trim(e.slug))='passe'))[1]
    when count(*) filter(where lower(trim(e.slug)) in ('passe','passes'))=0
     and count(*) filter(where lower(trim(e.name)) in ('passe','passes'))=1
      then (array_agg(e.id order by e.id) filter(where lower(trim(e.name)) in ('passe','passes')))[1]
    else null end as id
  from oh_spiritual_entities e
  join oh_organizations o on o.id=e.organization_id and o.slug='tucxa'
  where e.organization_id=p_org and e.active is true and e.appointment_enabled is true
    and (lower(trim(e.slug)) in ('passes','passe') or lower(trim(e.name)) in ('passes','passe'))
 ),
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
 cross join fallback f
 left join lateral (
  select a.previous_entity_id,a.new_entity_id
  from oh_tucxa_ag60_default_changes a where a.organization_id=p_org and a.person_id=g.person_id
  order by a.applied_at desc,a.batch_id desc limit 1
 ) prior on prior.new_entity_id=pref.default_entity_id
 left join oh_spiritual_entities prev on prev.id=prior.previous_entity_id and prev.organization_id=p_org
 left join lateral oh_ag60_choose_default_v3(g.candidates,pref.default_entity_id,f.id,
   (cur.id is not null and (cur.active is not true or cur.appointment_enabled is not true)
   and replace(lower(coalesce(cur.slug,'')||' '||coalesce(cur.name,'')),'_','-') !~ '(^|[[:space:]-])primeira[[:space:]-]+vez($|[[:space:]-])'
   )
   or (prev.id is not null and (prev.active is not true or prev.appointment_enabled is not true)
       and replace(lower(coalesce(prev.slug,'')||' '||coalesce(prev.name,'')),'_','-') !~ '(^|[[:space:]-])primeira[[:space:]-]+vez($|[[:space:]-])'
       and replace(lower(coalesce(cur.slug,'')||' '||coalesce(cur.name,'')),'_','-') ~ '(^|[[:space:]-])passes?($|[[:space:]-])')
 ) r on true
 left join oh_spiritual_entities e on e.id=r.recommended_id and e.organization_id=p_org
 left join history c on c.person_id=g.person_id and c.entity_id=pref.default_entity_id
$$;


-- Testes executados dentro da transação, sem alterar dados reais.
do $test$
declare
 a uuid := '00000000-0000-0000-0000-000000000001';
 b uuid := '00000000-0000-0000-0000-000000000002';
 c uuid := '00000000-0000-0000-0000-000000000003';
 v jsonb;
 r record;
begin
 -- Regular ativa ganha mesmo com menos histórico que a inativa e Passes.
 v:=jsonb_build_array(jsonb_build_object('entity_id',a,'kind','regular_unavailable','n',9),
  jsonb_build_object('entity_id',b,'kind','regular','n',2),jsonb_build_object('entity_id',c,'kind','passes','n',10));
 select * into r from public.oh_ag60_choose_default_v3(v,a,c,true);
 if r.recommended_id is distinct from b or r.total_count is distinct from 2::bigint then raise exception 'AG60 V3: regular ativa falhou';end if;
 -- Regular indisponível + Passes ativo histórico.
 v:=jsonb_build_array(jsonb_build_object('entity_id',a,'kind','regular_unavailable','n',9),
  jsonb_build_object('entity_id',b,'kind','passes','n',1));
 select * into r from public.oh_ag60_choose_default_v3(v,a,c,true);
 if r.recommended_id is distinct from b or r.recommended_count is distinct from 1::bigint then raise exception 'AG60 V3: Passes histórico falhou';end if;
 -- Regular indisponível sem Passes no histórico: Passes geral ativo.
 v:=jsonb_build_array(jsonb_build_object('entity_id',a,'kind','regular_unavailable','n',5),
  jsonb_build_object('entity_id',b,'kind','regular','n',0));
 select * into r from public.oh_ag60_choose_default_v3(v,a,c,true);
 if r.recommended_id is distinct from c or r.recommended_count is distinct from 0::bigint then raise exception 'AG60 V3: contingência sem histórico falhou';end if;
 if exists(select 1 from public.oh_ag60_choose_default_v3(v,a,null,true)) then raise exception 'AG60 V3: Passes indisponível falhou';end if;
 -- Histórico só de Passes, variante desativada não é recomendada.
 v:=jsonb_build_array(jsonb_build_object('entity_id',a,'kind','passes_unavailable','n',5));
 select * into r from public.oh_ag60_choose_default_v3(v,a,c,false);
 if r.recommended_id is distinct from c then raise exception 'AG60 V3: variante indisponível falhou';end if;
 -- Passes exclusivo ativo.
 v:=jsonb_build_array(jsonb_build_object('entity_id',a,'kind','passes','n',5));
 select * into r from public.oh_ag60_choose_default_v3(v,null,c,false);
 if r.recommended_id is distinct from a then raise exception 'AG60 V3: Passes exclusivo falhou';end if;
 -- Primeira Vez não vira padrão; regra anterior de revisão preservada,
 -- exceto quando há padrão regular conhecido indisponível.
 v:=jsonb_build_array(jsonb_build_object('entity_id',a,'kind','first_time','n',1),
  jsonb_build_object('entity_id',b,'kind','passes','n',1));
 if exists(select 1 from public.oh_ag60_choose_default_v3(v,null,c,false)) then raise exception 'AG60 V3: revisão Primeira Vez falhou';end if;
 select * into r from public.oh_ag60_choose_default_v3(v,c,c,true);
 if r.recommended_id is distinct from b then raise exception 'AG60 V3: padrão indisponível conhecido falhou';end if;
 -- Desempate: preservar padrão atual entre regulares ativas.
 v:=jsonb_build_array(jsonb_build_object('entity_id',a,'kind','regular','n',2,'last_day','2026-12-15'),
  jsonb_build_object('entity_id',b,'kind','regular','n',2,'last_day','2026-10-01'));
 select * into r from public.oh_ag60_choose_default_v3(v,b,c,false);
 if r.recommended_id is distinct from b or r.tied_count is distinct from 2::bigint then raise exception 'AG60 V3: empate falhou';end if;
 if exists(select 1 from public.oh_ag60_choose_default_v3('[]'::jsonb,a,c,true)) then raise exception 'AG60 V3: histórico vazio falhou';end if;
end;
$test$;

revoke all on function public.oh_ag60_choose_default_v3(jsonb,uuid,uuid,boolean),public.oh_ag60_choose_default(jsonb,uuid),public.oh_ag60_entity_history(uuid),public.oh_ag60_entity_defaults(uuid) from public,anon,authenticated;
grant execute on function public.oh_ag60_choose_default_v3(jsonb,uuid,uuid,boolean),public.oh_ag60_choose_default(jsonb,uuid),public.oh_ag60_entity_history(uuid),public.oh_ag60_entity_defaults(uuid) to service_role;
notify pgrst, 'reload schema';
commit;
