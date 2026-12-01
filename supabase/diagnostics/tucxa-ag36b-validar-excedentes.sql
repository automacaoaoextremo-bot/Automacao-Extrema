-- Read only. Expected: all functions and audit table present, service role allowed, anon/authenticated denied.
SELECT to_regclass('public.oh_tucxa_pilot_excess_authorizations') IS NOT NULL AS audit_table,
       to_regprocedure('public.oh_tucxa_ag36b_reserve_appointment(uuid,uuid,uuid,date,uuid,text,text,text,text,text,text,timestamptz,text,integer,text)') IS NOT NULL AS reserve_rpc,
       to_regprocedure('public.oh_tucxa_ag36b_change_entity(uuid,uuid[],uuid,uuid,text,text,text,text,text,integer,text)') IS NOT NULL AS transfer_rpc,
       to_regprocedure('public.oh_tucxa_ag36b_reschedule_appointment(uuid,uuid,uuid,uuid,date,text,timestamptz,integer,text)') IS NOT NULL AS reschedule_rpc;
SELECT p.proname, has_function_privilege('anon',p.oid,'EXECUTE') AS anon_execute,
       has_function_privilege('authenticated',p.oid,'EXECUTE') AS authenticated_execute,
       has_function_privilege('service_role',p.oid,'EXECUTE') AS backend_execute
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.proname LIKE 'oh_tucxa_ag36b_%' ORDER BY p.proname;
SELECT EXISTS(SELECT 1 FROM pg_trigger t WHERE t.tgname='trg_tucxa_ag36b_clear_old_marker' AND t.tgenabled IN ('O','A')) AS marker_trigger_active;
-- Historical regular-date exceptions are NOT removed automatically. Review manually.
SELECT e.name, ov.starts_on, ov.ends_on, ov.capacity, s.default_capacity AS regular_capacity
FROM public.oh_tucxa_pilot_entity_overrides ov JOIN public.oh_spiritual_entities e ON e.id=ov.entity_id AND e.organization_id=ov.organization_id
JOIN public.oh_tucxa_pilot_entity_schedule s ON s.entity_id=e.id AND s.organization_id=e.organization_id AND s.active
JOIN public.oh_organizations o ON o.id=e.organization_id AND o.slug='tucxa'
WHERE ov.available AND ov.capacity IS NOT NULL AND ov.starts_on=ov.ends_on
  AND s.weekday=CASE EXTRACT(ISODOW FROM ov.starts_on) WHEN 1 THEN 'segunda' WHEN 2 THEN 'terca' ELSE '' END
  AND s.month_occurrence=(EXTRACT(DAY FROM ov.starts_on)::integer-1)/7+1
ORDER BY ov.starts_on,e.name;

-- Run after the functional tests in an isolated database. Expected: no unmatched current markers.
SELECT count(*) AS unmatched_current_markers
FROM public.oh_consulente_appointments a
WHERE a.metadata ? 'ag36bExcess' AND NOT EXISTS (
  SELECT 1 FROM public.oh_tucxa_pilot_excess_authorizations h
  WHERE h.id::text=a.metadata->'ag36bExcess'->>'authorizationId' AND h.appointment_id=a.id
    AND h.organization_id=a.organization_id AND h.entity_id=a.entity_id AND h.appointment_date=a.appointment_date
    AND h.actor_role=a.metadata->'ag36bExcess'->>'role'
);
SELECT operation,actor_role,count(*) AS authorized_appointments FROM public.oh_tucxa_pilot_excess_authorizations GROUP BY operation,actor_role ORDER BY operation,actor_role;
