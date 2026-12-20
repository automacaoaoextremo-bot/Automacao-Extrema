-- AG42: only aggregate counts; no personal data or mutations.
WITH org AS (
  SELECT id FROM public.oh_organizations WHERE slug = 'tucxa'
), prefs AS (
  SELECT p.* FROM public.oh_tucxa_pilot_person_preferences p
  WHERE p.organization_id IN (SELECT id FROM org)
), events AS (
  SELECT channel, status, count(*) AS quantity
  FROM public.oh_tucxa_ag28_event_dispatches
  WHERE organization_id IN (SELECT id FROM org)
    AND event_type = 'cancellation'
    AND created_at >= now() - interval '24 hours'
  GROUP BY channel,status
)
SELECT
  settings->>'ag42ReceptionDefaultsApplied' AS defaults_applied,
  settings->>'pilotServiceOrderMode' AS service_order,
  settings->>'pilotTriageDisplayOrder' AS triage_order,
  (SELECT count(*) FROM prefs WHERE reception_entity_order_mode = 'custom') AS custom_preferences_all_people,
  (SELECT count(*) FROM prefs WHERE 'email' = ANY(reception_new_booking_channels)) AS individual_email_opt_in,
  (SELECT count(*) FROM prefs WHERE 'whatsapp' = ANY(reception_new_booking_channels)) AS individual_whatsapp_opt_in,
  COALESCE((SELECT jsonb_agg(to_jsonb(e) ORDER BY channel,status) FROM events e),'[]'::jsonb) AS cancellation_reception_last_24h
FROM public.oh_module_settings
WHERE organization_id IN (SELECT id FROM org) AND module_slug = 'atendimento-em-harmonia';
