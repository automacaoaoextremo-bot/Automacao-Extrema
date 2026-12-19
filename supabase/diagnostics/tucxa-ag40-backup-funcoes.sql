-- Run BEFORE migration. Export result as CSV/text; keep private. Definitions only.
WITH required(signature) AS (VALUES
 ('public.oh_tucxa_pilot_reserve_appointment(uuid,uuid,uuid,date,uuid,text,text,text,text,text,text,timestamptz,text)'),
 ('public.oh_tucxa_ag36b_reserve_appointment(uuid,uuid,uuid,date,uuid,text,text,text,text,text,text,timestamptz,text,integer,text)'),
 ('public.oh_tucxa_pilot_reschedule_appointment(uuid,uuid,uuid,uuid,date,text,timestamptz)'),
 ('public.oh_tucxa_ag36b_reschedule_appointment(uuid,uuid,uuid,uuid,date,text,timestamptz,integer,text)'),
 ('public.oh_tucxa_change_appointment_entity(uuid,uuid[],uuid,uuid,text,text,text,text,text)'),
 ('public.oh_tucxa_ag36b_change_entity(uuid,uuid[],uuid,uuid,text,text,text,text,text,integer,text)')
) SELECT signature, pg_get_functiondef(to_regprocedure(signature)) AS original_definition FROM required;
