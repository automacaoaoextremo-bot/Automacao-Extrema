-- BS12B: configuração por evento + armazenamento privado. Sem alteração de catálogo ou vendas.
begin;
set local lock_timeout = '5s';
alter table public.bazar_events add column if not exists menu_poster jsonb;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('bazar-sementinha-cardapios', 'bazar-sementinha-cardapios', false, 3145728, array['image/webp']::text[])
on conflict (id) do nothing;
do $$
begin
  if not exists (select 1 from storage.buckets where id='bazar-sementinha-cardapios' and public=false and file_size_limit=3145728 and allowed_mime_types=array['image/webp']::text[]) then
    raise exception 'Bucket existente com configuração divergente. Revise manualmente; nenhuma alteração aplicada.';
  end if;
end $$;
commit;
-- Não criar políticas de upload público. A API usa service_role no servidor.
