-- AG68 | Aplicar antes da nova interface. Compatível com a versão AG67.
begin;
set local lock_timeout='5s';
do $check$
begin
 if to_regprocedure('public.oh_tucxa_ag40_forwarding_arrival(uuid,uuid,uuid,text)') is null
 then raise exception 'Falta a função de chegada AG40'; end if;
end $check$;

alter table public.oh_tucxa_pilot_person_preferences
 add column if not exists reception_show_forwarding_letters boolean not null default true;

create or replace function public.oh_tucxa_ag68_arrive_forward(
 p_organization_id uuid, p_appointment_id uuid, p_actor_person_id uuid,
 p_arrival_status text, p_expected_date date
) returns table(appointment_id uuid,confirmed_arrival_status text,confirmed_arrival_order integer)
language plpgsql security invoker set search_path=pg_catalog,public as $ag68$
declare v_result record;
begin
 if p_arrival_status is distinct from 'arrived' or p_actor_person_id is null or p_expected_date is null then
   raise exception 'AG68_STATE_CHANGED';
 end if;
 -- AG40 bloqueia em ordem estável e registra chegada nos vínculos elegíveis.
 -- Só o atendimento escolhido recebe o encaminhamento. Falha reverte ambos.
 select * into strict v_result from public.oh_tucxa_ag40_forwarding_arrival(
   p_organization_id,p_appointment_id,p_actor_person_id,p_arrival_status);
 if v_result.appointment_id is distinct from p_appointment_id or v_result.confirmed_arrival_status is distinct from 'arrived' then
   raise exception 'AG68_STATE_CHANGED';
 end if;
 update public.oh_consulente_appointments a
 set forwarded_at=now(), forwarded_by_person_id=p_actor_person_id, updated_at=now()
 where a.organization_id=p_organization_id and a.id=p_appointment_id
   and a.appointment_date=p_expected_date and a.forwarded_at is null
   and a.arrival_status='arrived' and a.status<>'cancelado'
   and (a.priority_order>0 or btrim(a.metadata->>'order') ~ '^0*[1-9][0-9]*$'
        or btrim(a.metadata->>'confirmed_order') ~ '^0*[1-9][0-9]*$')
   and not exists(select 1 from public.oh_tucxa_pilot_day_closures c
     where c.organization_id=p_organization_id and c.appointment_date=p_expected_date
       and c.stage in ('triage','forwarding'));
 if not found then raise exception 'AG68_STATE_CHANGED'; end if;
 appointment_id:=p_appointment_id;
 confirmed_arrival_status:='arrived';
 confirmed_arrival_order:=v_result.confirmed_arrival_order;
 return next;
end;
$ag68$;
revoke all on function public.oh_tucxa_ag68_arrive_forward(uuid,uuid,uuid,text,date) from public,anon,authenticated;
grant execute on function public.oh_tucxa_ag68_arrive_forward(uuid,uuid,uuid,text,date) to service_role;
notify pgrst, 'reload schema';
commit;
