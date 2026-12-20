-- AG42: apply the agreed defaults once; no appointment rows changed.
BEGIN;
DO $ag42$
DECLARE
  v_org uuid;
  v_settings jsonb;
BEGIN
  SELECT id INTO STRICT v_org FROM public.oh_organizations WHERE slug = 'tucxa';
  SELECT settings INTO STRICT v_settings FROM public.oh_module_settings
  WHERE organization_id = v_org AND module_slug = 'atendimento-em-harmonia' FOR UPDATE;
  IF coalesce(v_settings->>'ag42ReceptionDefaultsApplied','false') = 'true' THEN RETURN; END IF;
  UPDATE public.oh_tucxa_pilot_person_preferences p
  SET reception_entity_order_mode = 'custom'
  WHERE p.organization_id = v_org
    AND p.reception_entity_order_mode IS DISTINCT FROM 'custom'
    AND EXISTS (
      SELECT 1 FROM public.oh_memberships m
      WHERE m.organization_id = v_org AND m.person_id = p.person_id
        AND m.active = true AND lower(trim(m.status)) = 'ativo'
        AND (
          EXISTS (SELECT 1 FROM public.oh_roles r
            WHERE r.id = m.role_id AND r.organization_id = v_org
              AND r.active = true AND lower(r.slug) IN ('recepcao','recepcionista'))
          OR m.agenda_viva_profile->>'supportsReception' = 'true'
          OR m.agenda_viva_profile->>'isReception' = 'true'
          OR lower(m.agenda_viva_profile->>'pilotAccessKind') = 'recepcao'
          OR EXISTS (
            SELECT 1 FROM jsonb_array_elements(
              CASE WHEN jsonb_typeof(m.agenda_viva_profile->'functionSlugs') = 'array'
                THEN m.agenda_viva_profile->'functionSlugs' ELSE '[]'::jsonb END
              || CASE WHEN jsonb_typeof(m.agenda_viva_profile->'selectedFunctions') = 'array'
                THEN m.agenda_viva_profile->'selectedFunctions' ELSE '[]'::jsonb END
              || CASE WHEN jsonb_typeof(m.agenda_viva_profile->'functions') = 'array'
                THEN m.agenda_viva_profile->'functions' ELSE '[]'::jsonb END
            ) f(value)
            WHERE lower(translate(coalesce(f.value->>'slug', f.value->>'label', f.value->>'name', f.value #>> '{}'), 'çãÇÃ', 'caCA')) IN ('recepcao','recepcionista')
          )
        )
    );
  UPDATE public.oh_module_settings
  SET settings = coalesce(settings,'{}'::jsonb) || jsonb_build_object(
    'pilotServiceOrderMode','booking','pilotTriageDisplayOrder','booking','ag42ReceptionDefaultsApplied',true)
  WHERE organization_id = v_org AND module_slug = 'atendimento-em-harmonia';
END;
$ag42$;
COMMIT;
