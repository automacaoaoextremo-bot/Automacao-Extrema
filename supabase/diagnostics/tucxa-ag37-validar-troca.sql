-- AG37: read-only diagnostic. No appointment/customer data.
SELECT e.name, e.active, e.appointment_enabled,
       e.pilot_accepts_first_time_transfers, e.pilot_allows_same_day_booking
FROM public.oh_spiritual_entities e
JOIN public.oh_organizations o ON o.id=e.organization_id
WHERE o.slug='tucxa' AND (e.name ILIKE '%flor%lotus%' OR e.name ILIKE '%flor%lótus%');

SELECT p.proname, pg_get_function_identity_arguments(p.oid) AS args,
       md5(btrim(replace(p.prosrc,chr(13),''),chr(32)||chr(9)||chr(10))) AS body_md5,
       has_function_privilege('service_role',p.oid,'EXECUTE') AS backend_execute,
       has_function_privilege('anon',p.oid,'EXECUTE') AS anon_execute,
       has_function_privilege('authenticated',p.oid,'EXECUTE') AS authenticated_execute
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.proname IN ('oh_tucxa_ag36b_change_entity','oh_tucxa_change_appointment_entity','tucxa_ag36b_approved_role','tucxa_ag24_prevent_duplicate_person_day')
ORDER BY p.proname,args;
