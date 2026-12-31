-- O cadastro principal já usa agv_events.metadata. Esta coluna atende a gestão multianual.
begin;
alter table if exists public.tucxa_annual_events_2027
  add column if not exists calendar_hex text
    check (calendar_hex is null or calendar_hex ~ '^#[0-9A-Fa-f]{6}$');
notify pgrst, 'reload schema';
commit;
