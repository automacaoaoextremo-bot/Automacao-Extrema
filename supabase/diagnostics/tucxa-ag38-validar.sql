-- Somente leitura, após aplicar a migration AG38.
SELECT
  to_regprocedure('public.oh_tucxa_ag38_archive_appointment(uuid,uuid,uuid,text)') IS NOT NULL AS rpc_exists,
  has_function_privilege('service_role','public.oh_tucxa_ag38_archive_appointment(uuid,uuid,uuid,text)','EXECUTE') AS service_can_execute,
  has_function_privilege('authenticated','public.oh_tucxa_ag38_archive_appointment(uuid,uuid,uuid,text)','EXECUTE') AS authenticated_can_execute,
  has_function_privilege('anon','public.oh_tucxa_ag38_archive_appointment(uuid,uuid,uuid,text)','EXECUTE') AS anon_can_execute;
SELECT tgname, tgenabled FROM pg_trigger WHERE tgrelid='public.oh_consulente_appointments'::regclass
  AND tgname='trg_oh_tucxa_ag38_protect_archive' AND NOT tgisinternal;
SELECT count(*) AS total, min(a.appointment_date) AS primeira_data, max(a.appointment_date) AS ultima_data,
  count(*) FILTER (WHERE a.metadata ? 'ag38Exclusion') AS excluidos_logicamente,
  count(*) FILTER (WHERE a.metadata ? 'ag38Exclusion' AND a.status <> 'cancelado') AS inconsistencias
FROM public.oh_consulente_appointments a JOIN public.oh_organizations o ON o.id=a.organization_id
WHERE o.slug='tucxa';
