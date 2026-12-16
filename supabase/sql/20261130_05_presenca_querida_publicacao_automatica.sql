-- Pacote 05. Execute antes do deploy. Aditivo, sem alterar tokens ou fotos existentes.
begin;
alter table public.pq_event_photo_settings
  add column if not exists auto_publish boolean not null default false;
comment on column public.pq_event_photo_settings.auto_publish is
  'Publicar novas fotos com consentimento explícito para álbum; não retroativo.';
commit;
-- A ativação por evento é feita na área autenticada Memórias, após homologação.
