-- Read only; no personal records.
WITH required(signature) AS (VALUES
 ('public.oh_tucxa_pilot_reserve_appointment(uuid,uuid,uuid,date,uuid,text,text,text,text,text,text,timestamptz,text)'),
 ('public.oh_tucxa_ag36b_reserve_appointment(uuid,uuid,uuid,date,uuid,text,text,text,text,text,text,timestamptz,text,integer,text)'),
 ('public.oh_tucxa_pilot_reschedule_appointment(uuid,uuid,uuid,uuid,date,text,timestamptz)'),
 ('public.oh_tucxa_ag36b_reschedule_appointment(uuid,uuid,uuid,uuid,date,text,timestamptz,integer,text)'),
 ('public.oh_tucxa_change_appointment_entity(uuid,uuid[],uuid,uuid,text,text,text,text,text)'),
 ('public.oh_tucxa_ag36b_change_entity(uuid,uuid[],uuid,uuid,text,text,text,text,text,integer,text)'),
 ('public.oh_tucxa_ag40_forwarding_arrival(uuid,uuid,uuid,text)')
), resolved AS (SELECT signature,to_regprocedure(signature) AS oid FROM required)
SELECT signature, oid IS NOT NULL AS rpc_exists,
  coalesce(position('ag38Exclusion' in pg_get_functiondef(oid))>0,false) AS archive_guard,
  coalesce(has_function_privilege('service_role',oid,'EXECUTE'),false) AS service_can_execute,
  coalesce(has_function_privilege('authenticated',oid,'EXECUTE'),false) AS authenticated_can_execute,
  coalesce(has_function_privilege('anon',oid,'EXECUTE'),false) AS anon_can_execute
FROM resolved;
