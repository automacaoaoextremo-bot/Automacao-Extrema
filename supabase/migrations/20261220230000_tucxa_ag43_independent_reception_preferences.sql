-- AG43: defaults for future preference rows only; keep existing opt-ins.
BEGIN;
ALTER TABLE public.oh_tucxa_pilot_person_preferences
  ADD COLUMN IF NOT EXISTS reception_cancellation_channels text[] NOT NULL DEFAULT '{}'::text[],
  ALTER COLUMN reception_summary_channels SET DEFAULT ARRAY['whatsapp']::text[],
  ALTER COLUMN reception_summary_view_mode SET DEFAULT 'entity_day';
COMMIT;
