-- AG36A: impede nova exceção de capacidade em data regular. Preserva registros anteriores.
BEGIN;
CREATE OR REPLACE FUNCTION public.tucxa_ag36a_guard_extraordinary_date()
RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
DECLARE v_weekday text; v_occurrence integer;
BEGIN
  IF NOT NEW.available OR NEW.capacity IS NULL OR NEW.starts_on <> NEW.ends_on THEN RETURN NEW; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.oh_organizations WHERE id=NEW.organization_id AND slug='tucxa') THEN RETURN NEW; END IF;
  v_weekday := CASE EXTRACT(ISODOW FROM NEW.starts_on) WHEN 1 THEN 'segunda' WHEN 2 THEN 'terca' ELSE '' END;
  v_occurrence := (EXTRACT(DAY FROM NEW.starts_on)::integer-1)/7+1;
  PERFORM pg_advisory_xact_lock(hashtextextended(concat_ws(':','ag36a',NEW.organization_id::text,NEW.entity_id::text,NEW.starts_on::text),0));
  IF v_weekday='' OR v_occurrence>4 OR EXISTS (
    SELECT 1 FROM public.oh_tucxa_pilot_entity_schedule s WHERE s.organization_id=NEW.organization_id
    AND s.entity_id=NEW.entity_id AND s.active AND s.weekday=v_weekday AND s.month_occurrence=v_occurrence
  ) OR EXISTS (
    SELECT 1 FROM public.oh_tucxa_pilot_entity_overrides o WHERE o.organization_id=NEW.organization_id
    AND o.entity_id=NEW.entity_id AND o.id IS DISTINCT FROM NEW.id AND NEW.starts_on BETWEEN o.starts_on AND o.ends_on
  ) THEN RAISE EXCEPTION 'AG36_EXTRAORDINARY_DATE_NOT_ALLOWED'; END IF;
  RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS trg_tucxa_ag36a_guard_extraordinary_date ON public.oh_tucxa_pilot_entity_overrides;
CREATE TRIGGER trg_tucxa_ag36a_guard_extraordinary_date BEFORE INSERT OR UPDATE OF organization_id,entity_id,starts_on,ends_on,available,capacity
ON public.oh_tucxa_pilot_entity_overrides FOR EACH ROW EXECUTE FUNCTION public.tucxa_ag36a_guard_extraordinary_date();
COMMIT;
