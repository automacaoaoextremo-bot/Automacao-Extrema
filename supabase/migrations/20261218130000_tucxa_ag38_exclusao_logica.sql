BEGIN;
DO $$ BEGIN
  IF to_regprocedure('public.tucxa_ag36b_approved_role(uuid,uuid)') IS NULL THEN
    RAISE EXCEPTION 'AG36B_REQUERIDA';
  END IF;
END $$;
-- Exclusive server RPC. Never deletes rows; releases the slot using existing cancellation semantics.
CREATE OR REPLACE FUNCTION public.oh_tucxa_ag38_archive_appointment(
  p_organization_id uuid, p_appointment_id uuid, p_actor_person_id uuid, p_reason text
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_row public.oh_consulente_appointments%ROWTYPE;
  v_date date;
BEGIN
  IF p_actor_person_id IS NULL OR nullif(btrim(p_reason),'') IS NULL OR length(p_reason)>500 THEN
    RAISE EXCEPTION 'AG38_BLOCKED';
  END IF;
  IF public.tucxa_ag36b_approved_role(p_organization_id,p_actor_person_id) IS DISTINCT FROM 'recepcao' THEN
    RAISE EXCEPTION 'AG38_FORBIDDEN';
  END IF;
  SELECT appointment_date INTO v_date FROM public.oh_consulente_appointments
    WHERE organization_id=p_organization_id AND id=p_appointment_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'AG38_NOT_FOUND'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_organization_id::text || ':' || v_date::text || ':stage-93',0));
  SELECT * INTO v_row FROM public.oh_consulente_appointments
    WHERE organization_id=p_organization_id AND id=p_appointment_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'AG38_NOT_FOUND'; END IF;
  IF v_row.appointment_date IS DISTINCT FROM v_date OR v_row.metadata ? 'ag38Exclusion'
     OR v_row.arrival_status='arrived' OR v_row.forwarded_at IS NOT NULL
     OR v_row.status NOT IN ('solicitado','confirmado','aprovado','cancelado')
     OR EXISTS (SELECT 1 FROM public.oh_tucxa_pilot_day_closures WHERE organization_id=p_organization_id AND appointment_date=v_date)
  THEN RAISE EXCEPTION 'AG38_BLOCKED'; END IF;
  UPDATE public.oh_consulente_appointments SET
    metadata=coalesce(metadata,'{}'::jsonb) || jsonb_build_object('ag38Exclusion',jsonb_build_object(
      'at',now(),'by',p_actor_person_id,'reason',btrim(p_reason),'previousStatus',v_row.status,
      'previousConfirmationStatus',v_row.confirmation_status,'previousCancellationReason',v_row.cancellation_reason)),
    status='cancelado', confirmation_status='declined',
    cancelled_at=coalesce(cancelled_at,now()),
    cancelled_by_person_id=coalesce(cancelled_by_person_id,p_actor_person_id),
    cancellation_reason=coalesce(cancellation_reason,btrim(p_reason)),
    updated_at=now()
  WHERE organization_id=p_organization_id AND id=p_appointment_id;
END;
$$;
REVOKE ALL ON FUNCTION public.oh_tucxa_ag38_archive_appointment(uuid,uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.oh_tucxa_ag38_archive_appointment(uuid,uuid,uuid,text) TO service_role;

-- Do not allow existing confirmation/edit flows to reactivate archived records or erase their audit marker.
CREATE OR REPLACE FUNCTION public.oh_tucxa_ag38_protect_archive()
RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
  IF OLD.metadata ? 'ag38Exclusion' AND (
    NEW.status IS DISTINCT FROM 'cancelado'
    OR NEW.metadata->'ag38Exclusion' IS DISTINCT FROM OLD.metadata->'ag38Exclusion'
    OR NEW.appointment_date IS DISTINCT FROM OLD.appointment_date
    OR NEW.entity_id IS DISTINCT FROM OLD.entity_id
    OR NEW.arrival_status IS DISTINCT FROM OLD.arrival_status
    OR NEW.forwarded_at IS DISTINCT FROM OLD.forwarded_at
  ) THEN RAISE EXCEPTION 'AG38_ARCHIVED'; END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_oh_tucxa_ag38_protect_archive ON public.oh_consulente_appointments;
CREATE TRIGGER trg_oh_tucxa_ag38_protect_archive BEFORE UPDATE ON public.oh_consulente_appointments
FOR EACH ROW EXECUTE FUNCTION public.oh_tucxa_ag38_protect_archive();
COMMIT;
