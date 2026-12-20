-- Catalog and aggregate integrity only, no personal data.
WITH f AS (
 SELECT p.proname, pg_get_functiondef(p.oid) AS definition
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname='public' AND p.prokind='f'
 AND p.proname IN ('oh_tucxa_pilot_reserve_appointment','oh_tucxa_ag36b_reserve_appointment',
 'oh_tucxa_change_appointment_entity','oh_tucxa_ag36b_change_entity',
 'oh_tucxa_pilot_reschedule_appointment','oh_tucxa_ag36b_reschedule_appointment')
), conflicts AS (
 SELECT count(*) AS total FROM public.oh_tucxa_ag41_moved_positions h
 JOIN public.oh_consulente_appointments a
 ON a.organization_id=h.organization_id AND a.entity_id=h.entity_id AND a.appointment_date=h.appointment_date
 AND CASE WHEN coalesce(a.metadata->>'order','') ~ '^[0-9]+$' THEN (a.metadata->>'order')::integer END=h.booking_order
 WHERE NOT (coalesce(a.metadata,'{}'::jsonb) ? 'ag38Exclusion')
)
SELECT (SELECT count(*) FROM f WHERE definition LIKE '%oh_tucxa_ag41_last_moved_order%') AS alocadores_ajustados,
 (SELECT count(*) FROM pg_trigger WHERE tgrelid='public.oh_consulente_appointments'::regclass
  AND tgname IN ('trg_oh_tucxa_ag41_guard_position','trg_oh_tucxa_ag41_capture_movement') AND tgenabled IN ('O','A')) AS triggers_ativos,
 (SELECT relrowsecurity FROM pg_class WHERE oid='public.oh_tucxa_ag41_moved_positions'::regclass) AS historico_rls,
 NOT has_table_privilege('anon','public.oh_tucxa_ag41_moved_positions','SELECT') AND
 NOT has_table_privilege('authenticated','public.oh_tucxa_ag41_moved_positions','SELECT') AS historico_privado,
 (SELECT total FROM conflicts) AS conflitos_historico,
 EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.oh_tucxa_ag28_event_dispatches'::regclass AND pg_get_constraintdef(oid) LIKE '%cancellation%') AS cancelamento_avisos,
 position('AG41: TUCXA numbers' in pg_get_functiondef('public.oh_tucxa_resequence_appointment_orders(uuid,date,uuid)'::regprocedure))>0 AS sem_renumeracao_tucxa,
 (SELECT count(*) FROM public.oh_tucxa_ag41_moved_positions) AS movimentos_registrados;
