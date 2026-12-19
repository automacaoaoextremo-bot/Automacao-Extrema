-- AG40-v2: preserve deployed function definitions/ACLs and change only order allocation.
-- Normalize line endings on BOTH sides (including Windows SQL Editor paste).
-- No existing appointment is updated. All six functions must match expected query or transaction aborts.
BEGIN;
DO $ag40$
DECLARE
  r record; v_oid regprocedure; v_def text; v_old text; v_new text;
  v_old_count integer; v_new_count integer;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('public.oh_tucxa_pilot_reserve_appointment(uuid,uuid,uuid,date,uuid,text,text,text,text,text,text,timestamptz,text)',
      $old$select coalesce(max(
    case
      when coalesce(appointment.metadata->>'order', '') ~ '^[0-9]+$'
        then (appointment.metadata->>'order')::integer
      else 0
    end
  ), 0) + 1
    into v_order
  from public.oh_consulente_appointments appointment
  where appointment.organization_id = p_organization_id
    and appointment.entity_id = p_entity_id
    and appointment.appointment_date = p_appointment_date;$old$,
      $new$select coalesce(max(
    case
      when coalesce(appointment.metadata->>'order', '') ~ '^[0-9]+$'
        then (appointment.metadata->>'order')::integer
      else 0
    end
  ), 0) + 1
    into v_order
  from public.oh_consulente_appointments appointment
  where appointment.organization_id = p_organization_id
    and appointment.entity_id = p_entity_id
    and appointment.appointment_date = p_appointment_date
    AND NOT (coalesce(appointment.metadata, '{}'::jsonb) ? 'ag38Exclusion');$new$),
    ('public.oh_tucxa_ag36b_reserve_appointment(uuid,uuid,uuid,date,uuid,text,text,text,text,text,text,timestamptz,text,integer,text)',
      $old$select coalesce(max(
    case
      when coalesce(appointment.metadata->>'order', '') ~ '^[0-9]+$'
        then (appointment.metadata->>'order')::integer
      else 0
    end
  ), 0) + 1
    into v_order
  from public.oh_consulente_appointments appointment
  where appointment.organization_id = p_organization_id
    and appointment.entity_id = p_entity_id
    and appointment.appointment_date = p_appointment_date;$old$,
      $new$select coalesce(max(
    case
      when coalesce(appointment.metadata->>'order', '') ~ '^[0-9]+$'
        then (appointment.metadata->>'order')::integer
      else 0
    end
  ), 0) + 1
    into v_order
  from public.oh_consulente_appointments appointment
  where appointment.organization_id = p_organization_id
    and appointment.entity_id = p_entity_id
    and appointment.appointment_date = p_appointment_date
    AND NOT (coalesce(appointment.metadata, '{}'::jsonb) ? 'ag38Exclusion');$new$),
    ('public.oh_tucxa_pilot_reschedule_appointment(uuid,uuid,uuid,uuid,date,text,timestamptz)',
      $old$SELECT COALESCE(MAX(CASE WHEN COALESCE(x.metadata->>'order','')~'^[0-9]+$'
       THEN (x.metadata->>'order')::integer ELSE 0 END),0)+1 INTO v_order
  FROM public.oh_consulente_appointments x
  WHERE x.organization_id=p_organization_id AND x.entity_id=p_target_entity_id
    AND x.appointment_date=p_target_date AND x.id<>p_appointment_id;$old$,
      $new$SELECT COALESCE(MAX(CASE WHEN COALESCE(x.metadata->>'order','')~'^[0-9]+$'
       THEN (x.metadata->>'order')::integer ELSE 0 END),0)+1 INTO v_order
  FROM public.oh_consulente_appointments x
  WHERE x.organization_id=p_organization_id AND x.entity_id=p_target_entity_id
    AND x.appointment_date=p_target_date AND x.id<>p_appointment_id
    AND NOT (coalesce(x.metadata, '{}'::jsonb) ? 'ag38Exclusion');$new$),
    ('public.oh_tucxa_ag36b_reschedule_appointment(uuid,uuid,uuid,uuid,date,text,timestamptz,integer,text)',
      $old$SELECT COALESCE(MAX(CASE WHEN COALESCE(x.metadata->>'order','')~'^[0-9]+$'
       THEN (x.metadata->>'order')::integer ELSE 0 END),0)+1 INTO v_order
  FROM public.oh_consulente_appointments x
  WHERE x.organization_id=p_organization_id AND x.entity_id=p_target_entity_id
    AND x.appointment_date=p_target_date AND x.id<>p_appointment_id;$old$,
      $new$SELECT COALESCE(MAX(CASE WHEN COALESCE(x.metadata->>'order','')~'^[0-9]+$'
       THEN (x.metadata->>'order')::integer ELSE 0 END),0)+1 INTO v_order
  FROM public.oh_consulente_appointments x
  WHERE x.organization_id=p_organization_id AND x.entity_id=p_target_entity_id
    AND x.appointment_date=p_target_date AND x.id<>p_appointment_id
    AND NOT (coalesce(x.metadata, '{}'::jsonb) ? 'ag38Exclusion');$new$),
    ('public.oh_tucxa_change_appointment_entity(uuid,uuid[],uuid,uuid,text,text,text,text,text)',
      $old$select coalesce(max(
    case
      when coalesce(a.metadata->>'order', '') ~ '^[0-9]+$'
        then (a.metadata->>'order')::integer
      else 0
    end
  ), 0) + 1
    into v_next_order
  from public.oh_consulente_appointments a
  where a.organization_id = p_organization_id
    and a.entity_id = p_new_entity_id
    and a.appointment_date = v_date
    and a.status in ('solicitado', 'confirmado', 'aprovado', 'presente', 'concluido')
    and not (a.id = any(p_appointment_ids));$old$,
      $new$select coalesce(max(
    case
      when coalesce(a.metadata->>'order', '') ~ '^[0-9]+$'
        then (a.metadata->>'order')::integer
      else 0
    end
  ), 0) + 1
    into v_next_order
  from public.oh_consulente_appointments a
  where a.organization_id = p_organization_id
    and a.entity_id = p_new_entity_id
    and a.appointment_date = v_date
    and a.status in ('solicitado', 'confirmado', 'aprovado', 'presente', 'concluido')
    and not (a.id = any(p_appointment_ids))
    AND NOT (coalesce(a.metadata, '{}'::jsonb) ? 'ag38Exclusion');$new$),
    ('public.oh_tucxa_ag36b_change_entity(uuid,uuid[],uuid,uuid,text,text,text,text,text,integer,text)',
      $old$select coalesce(max(
    case
      when coalesce(a.metadata->>'order', '') ~ '^[0-9]+$'
        then (a.metadata->>'order')::integer
      else 0
    end
  ), 0) + 1
    into v_next_order
  from public.oh_consulente_appointments a
  where a.organization_id = p_organization_id
    and a.entity_id = p_new_entity_id
    and a.appointment_date = v_date
    and a.status in ('solicitado', 'confirmado', 'aprovado', 'presente', 'concluido')
    and not (a.id = any(p_appointment_ids));$old$,
      $new$select coalesce(max(
    case
      when coalesce(a.metadata->>'order', '') ~ '^[0-9]+$'
        then (a.metadata->>'order')::integer
      else 0
    end
  ), 0) + 1
    into v_next_order
  from public.oh_consulente_appointments a
  where a.organization_id = p_organization_id
    and a.entity_id = p_new_entity_id
    and a.appointment_date = v_date
    and a.status in ('solicitado', 'confirmado', 'aprovado', 'presente', 'concluido')
    and not (a.id = any(p_appointment_ids))
    AND NOT (coalesce(a.metadata, '{}'::jsonb) ? 'ag38Exclusion');$new$)
  ) AS q(signature, old_sql, new_sql)
  LOOP
    v_oid := to_regprocedure(r.signature);
    IF v_oid IS NULL THEN RAISE EXCEPTION 'AG40: missing function %', r.signature; END IF;
    -- Use chr() rather than escape sequences to tolerate different SQL editors.
    SELECT replace(replace(pg_get_functiondef(v_oid), chr(13)||chr(10), chr(10)), chr(13), chr(10)) INTO v_def;
    v_old := replace(replace(r.old_sql, chr(13)||chr(10), chr(10)), chr(13), chr(10));
    v_new := replace(replace(r.new_sql, chr(13)||chr(10), chr(10)), chr(13), chr(10));
    v_old_count := (length(v_def)-length(replace(v_def,v_old,'')))/length(v_old);
    v_new_count := (length(v_def)-length(replace(v_def,v_new,'')))/length(v_new);
    IF v_new_count=1 AND v_old_count=0 THEN
      RAISE NOTICE 'AG40 already applied: %', r.signature;
      CONTINUE;
    END IF;
    IF v_old_count IS DISTINCT FROM 1 OR v_new_count IS DISTINCT FROM 0 THEN
      RAISE EXCEPTION 'AG40-v2: unexpected SQL in %, old matches %, new matches %, no changes committed', r.signature, v_old_count, v_new_count;
    END IF;
    EXECUTE replace(v_def,v_old,v_new);
    RAISE NOTICE 'AG40 updated: %', r.signature;
  END LOOP;
END;
$ag40$;

-- Atomic pending-only status registration from Forwarding: preserve AG34 person/day linkage,
-- but never overwrite an already recorded arrival/absence (including concurrent requests).
CREATE OR REPLACE FUNCTION public.oh_tucxa_ag40_forwarding_arrival(
 p_organization_id uuid,p_appointment_id uuid,p_actor_person_id uuid,p_arrival_status text
) RETURNS TABLE(appointment_id uuid,confirmed_arrival_status text,confirmed_arrival_order integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE
 v_person uuid; v_date date; v_row record; v_result record; v_found boolean:=false;
BEGIN
 IF p_arrival_status IS NULL OR p_arrival_status NOT IN ('arrived','absent') THEN RAISE EXCEPTION 'INVALID_ARRIVAL_STATUS'; END IF;
 SELECT a.person_id,a.appointment_date INTO v_person,v_date FROM public.oh_consulente_appointments a
 WHERE a.organization_id=p_organization_id AND a.id=p_appointment_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'APPOINTMENT_NOT_FOUND'; END IF;
 IF v_person IS NOT NULL THEN
  PERFORM pg_advisory_xact_lock(hashtextextended(concat_ws(':','ag24',p_organization_id::text,v_person::text,v_date::text),0));
 END IF;
 -- Lock target and eligible linked appointments in stable order. Rollback all if target is invalid.
 FOR v_row IN SELECT a.id,a.status,a.arrival_status,a.forwarded_at,a.metadata FROM public.oh_consulente_appointments a
 WHERE a.organization_id=p_organization_id AND a.appointment_date=v_date
 AND (a.id=p_appointment_id OR (p_arrival_status='arrived' AND v_person IS NOT NULL AND a.person_id=v_person AND a.status IN ('solicitado','confirmado','aprovado','presente')))
 AND (a.id<>p_appointment_id OR a.person_id IS NOT DISTINCT FROM v_person)
 ORDER BY a.entity_id,a.id FOR UPDATE
 LOOP
  IF v_row.id=p_appointment_id THEN
   v_found:=true;
   IF coalesce(v_row.arrival_status,'pending') <> 'pending' THEN RAISE EXCEPTION 'AG40_ARRIVAL_ALREADY_REGISTERED'; END IF;
   IF v_row.status NOT IN ('solicitado','confirmado','aprovado','presente') OR v_row.forwarded_at IS NOT NULL
      OR coalesce(v_row.metadata,'{}'::jsonb) ? 'ag38Exclusion' THEN
    RAISE EXCEPTION 'AG40_ARRIVAL_NOT_ALLOWED';
   END IF;
  END IF;
  IF v_row.forwarded_at IS NOT NULL OR coalesce(v_row.arrival_status,'pending') <> 'pending'
     OR v_row.status NOT IN ('solicitado','confirmado','aprovado','presente')
     OR coalesce(v_row.metadata,'{}'::jsonb) ? 'ag38Exclusion' THEN CONTINUE; END IF;
  SELECT * INTO v_result FROM public.oh_tucxa_pilot_mark_arrival(p_organization_id,v_row.id,p_actor_person_id,p_arrival_status);
  IF v_row.id=p_appointment_id THEN
   appointment_id:=v_result.appointment_id; confirmed_arrival_status:=v_result.confirmed_arrival_status; confirmed_arrival_order:=v_result.confirmed_arrival_order;
  END IF;
 END LOOP;
 IF NOT v_found THEN RAISE EXCEPTION 'AG40_ARRIVAL_NOT_ALLOWED'; END IF;
 RETURN NEXT;
END; $$;
REVOKE ALL ON FUNCTION public.oh_tucxa_ag40_forwarding_arrival(uuid,uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.oh_tucxa_ag40_forwarding_arrival(uuid,uuid,uuid,text) TO service_role;
COMMIT;
