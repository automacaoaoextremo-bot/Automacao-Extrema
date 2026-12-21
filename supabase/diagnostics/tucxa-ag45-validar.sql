-- AG45: read-only. No IDs, contacts, provider payloads or sends.
BEGIN READ ONLY;
WITH org AS (
  SELECT id FROM public.oh_organizations WHERE slug = 'tucxa'
), p AS (
  SELECT reception_entity_change_channels
  FROM public.oh_tucxa_pilot_person_preferences
  WHERE organization_id IN (SELECT id FROM org)
)
SELECT count(*) AS preferences_total,
       count(*) FILTER (WHERE 'whatsapp' = ANY(reception_entity_change_channels)) AS opted_whatsapp,
       count(*) FILTER (WHERE 'email' = ANY(reception_entity_change_channels)) AS opted_email
FROM p;

WITH org AS (
  SELECT id FROM public.oh_organizations WHERE slug = 'tucxa'
), d AS (
  SELECT channel, status,
         CASE WHEN error ~ '^AG45_[A-Z0-9_]+$' THEN error
              WHEN status = 'error' THEN 'LEGACY_OR_GENERIC'
              ELSE NULL END AS reason_code,
         (created_at AT TIME ZONE 'America/Sao_Paulo')::date AS event_day
  FROM public.oh_tucxa_ag28_event_dispatches
  WHERE organization_id IN (SELECT id FROM org)
    AND event_type = 'entity_change' AND created_at >= now() - interval '30 days'
)
SELECT event_day, channel, status, reason_code, count(*) AS total
FROM d GROUP BY 1,2,3,4 ORDER BY 1 DESC,2,3,4;

WITH org AS (
  SELECT id FROM public.oh_organizations WHERE slug = 'tucxa'
), latest AS (
  SELECT event_id FROM public.oh_tucxa_ag28_event_dispatches
  WHERE organization_id IN (SELECT id FROM org) AND event_type='entity_change'
  ORDER BY created_at DESC, id DESC LIMIT 1
)
SELECT channel, status,
       CASE WHEN error ~ '^AG45_[A-Z0-9_]+$' THEN error
            WHEN status='error' THEN 'LEGACY_OR_GENERIC' ELSE NULL END AS reason_code,
       count(*) AS total
FROM public.oh_tucxa_ag28_event_dispatches
WHERE organization_id IN (SELECT id FROM org) AND event_type='entity_change'
  AND event_id IN (SELECT event_id FROM latest)
GROUP BY 1,2,3 ORDER BY 1,2,3;
COMMIT;
