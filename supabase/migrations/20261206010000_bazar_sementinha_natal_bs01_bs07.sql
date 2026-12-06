-- Additive only. No event is enabled or renamed automatically.
begin;
alter table public.bazar_events add column if not exists sector_config jsonb not null default '[]'::jsonb;
alter table public.bazar_order_items add column if not exists sector_key text;
alter table public.bazar_order_items add column if not exists sector_name text;
alter table public.bazar_order_items add column if not exists sector_unit text;
create table if not exists public.bazar_client_contact_permissions (
  client_id uuid primary key references public.bazar_clients(id) on delete cascade,
  phone text not null,
  status text not null check (status in ('authorized','refused','unknown')),
  evidence text not null check (length(evidence) <= 500),
  updated_at timestamptz not null default now()
);
alter table public.bazar_client_contact_permissions enable row level security;
revoke all on public.bazar_client_contact_permissions from anon, authenticated, public;
grant select, insert, update, delete on public.bazar_client_contact_permissions to service_role;
create or replace function public.bazar_bs_save_contact(p_id uuid,p_updated_at timestamptz,p_name text,p_normalized text,p_phone text,p_status text,p_evidence text)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  update public.bazar_clients set name=p_name, normalized_name=p_normalized, whatsapp=case when p_phone is null then null else substring(p_phone from 4) end, updated_at=now()
  where id=p_id and updated_at is not distinct from p_updated_at;
  if not found then raise exception 'Contact changed' using errcode='40001'; end if;
  if p_phone is null or p_status='unknown' then
    delete from public.bazar_client_contact_permissions where client_id=p_id;
  else
    insert into public.bazar_client_contact_permissions(client_id,phone,status,evidence,updated_at)
    values(p_id,p_phone,p_status,p_evidence,now())
    on conflict(client_id) do update set phone=excluded.phone,status=excluded.status,evidence=excluded.evidence,updated_at=now();
  end if;
end;
$$;
revoke all on function public.bazar_bs_save_contact(uuid,timestamptz,text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.bazar_bs_save_contact(uuid,timestamptz,text,text,text,text,text) to service_role;

create or replace function public.bazar_bs_replace_items(p_id uuid,p_event uuid,p_updated_at timestamptz,p_items jsonb,p_patch jsonb)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  v_order public.bazar_orders%rowtype;
  v_total numeric;
begin
  select * into v_order from public.bazar_orders where id=p_id and event_id=p_event for update;
  if not found or v_order.payment_status <> 'pendente' or v_order.status in ('cancelado','excluido') or v_order.updated_at is distinct from p_updated_at then
    raise exception 'Order changed' using errcode='40001';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items)=0 then raise exception 'Missing items'; end if;
  select sum(x.quantity*x.unit_price) into v_total from jsonb_to_recordset(p_items) as x(quantity integer,unit_price numeric);
  delete from public.bazar_order_items where order_id=p_id and event_id=p_event;
  insert into public.bazar_order_items(event_id,order_id,kind,source_id,name,category_path,sector_key,sector_name,sector_unit,quantity,unit_price,total_price)
  select p_event,p_id,x.kind,x.source_id,x.name,x.category_path,x.sector_key,x.sector_name,x.sector_unit,x.quantity,x.unit_price,x.quantity*x.unit_price
  from jsonb_to_recordset(p_items) as x(kind text,source_id uuid,name text,category_path text,sector_key text,sector_name text,sector_unit text,quantity integer,unit_price numeric);
  update public.bazar_orders set
    client_id=case when p_patch ? 'client_id' then (p_patch->>'client_id')::uuid else client_id end,
    notes=case when p_patch ? 'notes' then p_patch->>'notes' else notes end,
    status=case when p_patch ? 'status' then p_patch->>'status' else status end,
    payment_status=case when p_patch ? 'payment_status' then p_patch->>'payment_status' else payment_status end,
    dedupe_signature=p_patch->>'dedupe_signature',total_amount=v_total,updated_at=now()
  where id=p_id and event_id=p_event;
end;
$$;
revoke all on function public.bazar_bs_replace_items(uuid,uuid,timestamptz,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.bazar_bs_replace_items(uuid,uuid,timestamptz,jsonb,jsonb) to service_role;
notify pgrst, 'reload schema';
commit;
