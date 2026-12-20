-- Read-only aggregate diagnostic; no contact details and no dispatch.
WITH org AS (
 SELECT id FROM public.oh_organizations WHERE slug = 'tucxa'
), settings AS (
 SELECT settings FROM public.oh_module_settings WHERE organization_id IN (SELECT id FROM org)
 AND module_slug = 'atendimento-em-harmonia'
), p AS (
 SELECT p.* FROM public.oh_tucxa_pilot_person_preferences p
 WHERE p.organization_id IN (SELECT id FROM org)
), dispatch AS (
 SELECT event_type, channel, status, count(*) AS total
 FROM public.oh_tucxa_ag28_event_dispatches
 WHERE organization_id IN (SELECT id FROM org)
 AND created_at >= now() - interval '30 days'
 GROUP BY event_type,channel,status
)
SELECT
 (SELECT count(*) FROM org) AS tucxa_organizations,
 (SELECT max(settings->>'ag42ReceptionDefaultsApplied') FROM settings) AS ag42_defaults_applied,
 (SELECT count(*) FROM p) AS all_preferences,
 (SELECT count(*) FROM p WHERE 'whatsapp'=ANY(reception_summary_channels)) AS summary_whatsapp,
 (SELECT count(*) FROM p WHERE 'email'=ANY(reception_summary_channels)) AS summary_email,
 (SELECT count(*) FROM p WHERE 'whatsapp'=ANY(reception_new_booking_channels)) AS booking_whatsapp,
 (SELECT count(*) FROM p WHERE 'email'=ANY(reception_new_booking_channels)) AS booking_email,
 (SELECT count(*) FROM p WHERE 'whatsapp'=ANY(reception_entity_change_channels)) AS entity_change_whatsapp,
 (SELECT count(*) FROM p WHERE 'email'=ANY(reception_entity_change_channels)) AS entity_change_email,
 (SELECT count(*) FROM p WHERE 'whatsapp'=ANY(reception_reschedule_channels)) AS reschedule_whatsapp,
 (SELECT count(*) FROM p WHERE 'email'=ANY(reception_reschedule_channels)) AS reschedule_email,
 (SELECT count(*) FROM p WHERE 'whatsapp'=ANY(reception_cancellation_channels)) AS cancellation_whatsapp,
 (SELECT count(*) FROM p WHERE 'email'=ANY(reception_cancellation_channels)) AS cancellation_email,
 (SELECT count(*) FROM p WHERE 'whatsapp'=ANY(reception_link_request_channels)) AS link_whatsapp,
 (SELECT count(*) FROM p WHERE 'email'=ANY(reception_link_request_channels)) AS link_email,
 (SELECT count(*) FROM p WHERE reception_summary_view_mode='entity_day') AS summary_entity,
 EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.oh_tucxa_ag28_event_dispatches'::regclass
   AND contype='c' AND pg_get_constraintdef(oid) LIKE '%cancellation%') AS cancellation_event_allowed,
 COALESCE((SELECT jsonb_agg(to_jsonb(d) ORDER BY event_type,channel,status) FROM dispatch d),'[]'::jsonb) AS event_dispatches_last_30d;
