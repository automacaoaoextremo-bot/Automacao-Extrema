import { ag63Error, ag63Email, ag63ValidEmail, AG63_EMAIL_INVALID } from "@/lib/organizacao-em-harmonia/tucxa-ag63";
import { assertAg63EmailAvailable } from "@/lib/organizacao-em-harmonia/tucxa-ag63-server";
import { ag62Visit, AG62_VISIT_ERROR, ag62Message, ag66FirstDestination, AG66_FIRST_BOOKING, AG66_FIRST_DESTINATION } from "@/lib/organizacao-em-harmonia/tucxa-ag62";
import { Ag61Conflict, ag61Apply, ag61ResultMessage } from "@/lib/organizacao-em-harmonia/tucxa-ag61-server";
import { sendAg59Email } from "@/lib/organizacao-em-harmonia/tucxa-ag59-email";
import { ag59Modes, ag59ValidEmail } from "@/lib/organizacao-em-harmonia/tucxa-ag59";
import { AG57_RECEPTION_PHONE, ag57InstitutionalQuery, ag57Modes, ag57Name, ag57Phone } from "@/lib/organizacao-em-harmonia/tucxa-ag57";
import {resolveRecipients,recipientFor} from "@/lib/organizacao-em-harmonia/tucxa-ag50-server";
import {conflict,validSize} from "@/lib/organizacao-em-harmonia/tucxa-ag49";
import { transferEmail } from "@/lib/organizacao-em-harmonia/tucxa-ag48";
import { AG41_MOVEMENT_SELECT, movementDescription } from "@/lib/organizacao-em-harmonia/tucxa-ag41-history";
import { bookingOrder, communicationOrder, serviceOrder } from "@/lib/organizacao-em-harmonia/tucxa-ag39-order";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-admin";
import {
  confirmationDeadlineIso,
  confirmationTokenHash,
  createConfirmationToken,
  currentPilotReception,
  expirePastPilotConfirmations,
  closePreviousPilotFirstTimeIndicators,
  ensurePilotDefaultEntityFromFirstAppointment,
  isPilotFirstTimeEntity,
  loadPilotAppointments,
  loadPilotConsulenteEligibilityIndex,
  loadPilotDates,
  loadPilotDay,
  loadPilotExtraordinaryDateOptions,
  loadPilotPersonPreferences,
  loadPilotSettings,
  markPilotFirstTimeAppointment,
  personHasUsedPilotFirstTimeEntity,
  pilotConsulenteEligibilityReason,
  resolvePilotConsulenteBookingRule,
  monthOccurrence,
  normalizeBrazilPhone,
  PILOT_ACTIVE_STATUSES,
  pilotReservationError,
  pilotWeekday,
  savePilotPersonPreferences,
  todayInSaoPaulo,
} from "@/lib/organizacao-em-harmonia/tucxa-appointment-pilot";
import { sendTucxaAppointmentWhatsapp, sendTucxaEntityChangeWhatsapp } from "@/lib/botconversa";
import { sendTucxaAppointmentAuditEmail } from "@/lib/organizacao-em-harmonia/tucxa-appointment-audit-email";
import { appointmentBeneficentPizzaMessage, appointmentChristmasBasketMessage, appointmentConfirmationMessage, appointmentReminderMessage, TUCXA_INDIVIDUAL_NOTICE } from "@/lib/organizacao-em-harmonia/tucxa-appointment-messages";
import { firstTwoPersonNames } from "@/lib/organizacao-em-harmonia/person-display";
import { buildTucxaConfirmationUrl } from "@/lib/organizacao-em-harmonia/tucxa-confirmation-link";
import { sendNewBookingReceptionNotices } from "@/lib/organizacao-em-harmonia/tucxa-new-booking-notice";
import { sendTucxaReceptionEventNotice, sendTucxaCancellationReceptionNotice, sendTucxaAppointmentEventEmail } from "@/lib/organizacao-em-harmonia/tucxa-reception-event-notice";

export const dynamic = "force-dynamic";

function asText(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

type ExcessActor = { organizationId: string; personId: string; excessRole: "recepcao" | "coordenacao" | null };

// Challenge issued only after the database rejects an unconfirmed excess. The secret stays server-side.
function ag36bChallengeSignature(actor: ExcessActor, body: Record<string, unknown>, maximum: number, appointmentIds: string[], expiresAt: number) {
  const clean = { ...body };
  delete clean.maxConfirmedExcess;
  delete clean.excessAppointmentIds;
  delete clean.excessChallenge;
  const requestHash = createHash("sha256").update(JSON.stringify(clean)).digest("hex");
  const scope = JSON.stringify(["tucxa-ag36b-v1", actor.organizationId, actor.personId, actor.excessRole, requestHash, maximum, [...appointmentIds].sort(), expiresAt]);
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw new Error("AG36B signing key unavailable");
  return createHmac("sha256", secret).update(scope).digest("hex");
}

function ag36bChallengeValid(actor: ExcessActor, body: Record<string, unknown>, maximum: number) {
  const token = asText(body.excessChallenge);
  const parts = token.split(".");
  if (parts.length !== 2 || !/^\d{13}$/.test(parts[0]) || !/^[a-f0-9]{64}$/.test(parts[1])) return false;
  const expiresAt = Number(parts[0]);
  if (!Number.isSafeInteger(expiresAt) || expiresAt < Date.now() || expiresAt > Date.now() + 300000) return false;
  const ids = Array.isArray(body.excessAppointmentIds) ? body.excessAppointmentIds.map(asText).filter(Boolean) : [];
  const expected = ag36bChallengeSignature(actor, body, maximum, ids, expiresAt);
  return timingSafeEqual(Buffer.from(parts[1], "hex"), Buffer.from(expected, "hex"));
}

function ag36bConfirmationResponse(error: unknown, code: string, actor: ExcessActor, body: Record<string, unknown>, appointmentIds: string[] = []) {
  const info = asRecord(error);
  if (asText(info.message).includes("AG36B_FORBIDDEN")) return NextResponse.json({ error: "A autorização de excedentes requer função ativa de Recepção ou Coordenação.", requestId: code }, { status: 403 });
  if (asText(info.message).includes("AG36B_CONFIRMATION_ALREADY_USED")) return NextResponse.json({ error: "Esta confirmação já foi utilizada. Atualize a tela antes de tentar novamente.", requestId: code }, { status: 409 });
  if (!asText(info.message).includes("AG36B_EXCESS_CONFIRMATION_REQUIRED")) return null;
  try {
    const detail = asRecord(JSON.parse(asText(info.details)));
    const required = Number(detail.required), capacity = Number(detail.capacity), booked = Number(detail.booked), moving = Number(detail.moving);
    if (![required, capacity, booked, moving].every(Number.isSafeInteger) || required < 1 || required > 1500 || capacity < 1 || booked < 0 || moving < 1) return null;
    if (!actor.excessRole || detail.role !== actor.excessRole) return NextResponse.json({ error: "Sua função mudou. Atualize a sessão antes de autorizar.", requestId: code }, { status: 403 });
    const expiresAt = Date.now() + 300000;
    const challenge = `${expiresAt}.${ag36bChallengeSignature(actor, body, required, appointmentIds, expiresAt)}`;
    return NextResponse.json({ error: "O limite de atendimentos será ultrapassado. Confirme a autorização excepcional.",
      requestId: code, excessConfirmation: { required, capacity, booked, moving, entityId: asText(detail.entityId), date: asText(detail.date), role: asText(detail.role), appointmentIds, challenge } }, { status: 409 });
  } catch { return null; }
}

function asBoolean(value: unknown, fallback = false) {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") return ["true", "1", "sim", "yes"].includes(value.toLowerCase());
  return fallback;
}

function normalizeSearchText(value: unknown) {
  return asText(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function receptionConsulentePerson(person: Record<string, unknown>) {
  const email = asText(person.notification_email)
    || (asText(person.email).endsWith("@organizacao-em-harmonia.local") ? "" : asText(person.email));

  return {
    id: asText(person.id),
    fullName: asText(person.full_name),
    whatsapp: normalizeBrazilPhone(person.normalized_whatsapp || person.whatsapp),
    email,
  };
}

async function loadReceptionConsulentes(organizationId: string) {
  const pageOfPeople = (offset:number) => supabaseAdmin.from("oh_people")
    .select("id,full_name,whatsapp,email,notification_email,active,normalized_whatsapp,registration_source")
    .eq("organization_id",organizationId).eq("active",true).order("id").range(offset,offset+199);
  const people: NonNullable<Awaited<ReturnType<typeof pageOfPeople>>["data"]> = [];
  const memberships: Array<{person_id:string;agenda_viva_profile:unknown}> = [];
  for (;;) {
    const {data,error}=await pageOfPeople(people.length);
    if(error) throw error;
    if(!data?.length) break;
    people.push(...data);
    for(let offset=0;;offset+=200) {
      const batch=await supabaseAdmin.from("oh_memberships").select("id,person_id,active,status,agenda_viva_profile")
        .eq("organization_id",organizationId).eq("active",true).in("person_id",data.map(p=>p.id))
        .order("id").range(offset,offset+199);
      if(batch.error) throw batch.error;
      memberships.push(...(batch.data||[]));
      if((batch.data?.length||0)<200) break;
    }
    if(data.length<200) break;
  }
  const membershipMap = new Map<string, Array<Record<string, unknown>>>();
  for (const membership of memberships ?? []) {
    const personId = asText(membership.person_id);
    if (!personId) continue;
    const current = membershipMap.get(personId) ?? [];
    current.push(membership as Record<string, unknown>);
    membershipMap.set(personId, current);
  }

  const eligibilityIndex = await loadPilotConsulenteEligibilityIndex(organizationId);

  return (people ?? [])
    .filter((person) => {
      const personId = asText(person.id);
      const eligibilityReason = pilotConsulenteEligibilityReason(
        eligibilityIndex,
        personId,
        person.normalized_whatsapp || person.whatsapp,
      );
      if (eligibilityReason) return false;

      const personMemberships = membershipMap.get(personId) ?? [];
      if (!personMemberships.length) return true;
      if (normalizeSearchText(person.registration_source).includes("recepcao")) return true;

      return personMemberships.some((membership) => {
        const profileText = normalizeSearchText(JSON.stringify(asRecord(membership.agenda_viva_profile)));
        return profileText.includes("consulente")
          || profileText.includes("filho-de-fora")
          || profileText.includes("filho de fora");
      });
    })
    .sort((left, right) => asText(left.full_name).localeCompare(asText(right.full_name), "pt-BR"));
}


// AG66: the institutional contact must be linkable by Recepção even if it
// is intentionally ineligible for its own appointments. Never change booking eligibility.
async function loadAg66LinkDirectory(organizationId: string, reception: boolean) {
  const people = (await loadReceptionConsulentes(organizationId)).map(person => {
    const { id, fullName, whatsapp } = receptionConsulentePerson(person);
    return { id, fullName, whatsapp };
  });
  if (!reception) return people;
  const { data, error } = await supabaseAdmin.rpc("oh_ag57_phone_lookup", {
    p_org: organizationId, p_phone: AG57_RECEPTION_PHONE,
  });
  if (error) throw error;
  const matches = Array.isArray(data) ? data : [];
  const contact = matches[0];
  const directory = people.filter(p => p.whatsapp !== AG57_RECEPTION_PHONE);
  if (matches.length === 1 && contact?.active && contact.phone === AG57_RECEPTION_PHONE &&
      ag57InstitutionalQuery(asText(contact.full_name))) {
    const id = asText(contact.id);
    if (id && !directory.some(p => p.id === id)) {
      directory.push({ id, fullName: asText(contact.full_name), whatsapp: AG57_RECEPTION_PHONE });
    }
  }
  return directory.sort((a,b) => a.fullName.localeCompare(b.fullName,"pt-BR"));
}

async function loadRelatedConsulentes(organizationId: string, ownerPersonId: string, directory = false) {
  const [{ data: relationships, error: relationshipError }, { data: appointments, error: appointmentError }] = await Promise.all([
    supabaseAdmin
      .from("oh_tucxa_consulente_relationships")
      .select("id,related_person_id,related_name,relationship,default_entity_id,allow_different_entity,active,approval_status,updated_at")
      .eq("organization_id", organizationId)
      .eq("owner_person_id", ownerPersonId)
      .order("updated_at", { ascending: false }),
    supabaseAdmin
      .from("oh_consulente_appointments")
      .select("id,person_id,entity_id,consulente_name,notification_contact_relationship,appointment_date,created_at")
      .eq("organization_id", organizationId)
      .eq("source_contact_person_id", ownerPersonId)
      .eq("notification_contact_type", "alternate")
      .order("appointment_date", { ascending: true })
      .order("created_at", { ascending: true })
      .order("id", { ascending: true }),
  ]);
  if (relationshipError) throw relationshipError;
  if (appointmentError) throw appointmentError;

  const relatedPersonIds = Array.from(new Set([
    ...(relationships ?? []).map((item) => asText(item.related_person_id)),
    ...(appointments ?? []).map((item) => asText(item.person_id)),
  ].filter(Boolean)));

  const [{ data: relatedPeople, error: peopleError }, { data: relatedPreferences, error: preferenceError }] = await Promise.all([
    relatedPersonIds.length
      ? supabaseAdmin
          .from("oh_people")
          .select("id,full_name,whatsapp,normalized_whatsapp,active")
          .eq("organization_id", organizationId)
          .in("id", relatedPersonIds)
      : Promise.resolve({ data: [], error: null }),
    relatedPersonIds.length
      ? supabaseAdmin
          .from("oh_tucxa_pilot_person_preferences")
          .select("person_id,default_entity_id,allow_different_entity")
          .eq("organization_id", organizationId)
          .in("person_id", relatedPersonIds)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (peopleError) throw peopleError;
  if (preferenceError) throw preferenceError;

  const preferenceMap = new Map<string, { defaultEntityId: string; allowDifferentEntity: boolean }>((relatedPreferences ?? []).map((item) => [
    asText(item.person_id),
    {
      defaultEntityId: asText(item.default_entity_id),
      allowDifferentEntity: item.allow_different_entity !== false,
    },
  ]));

  const entityIds = Array.from(new Set([
    ...(relationships ?? []).map((item) => asText(item.default_entity_id)),
    ...(appointments ?? []).map((item) => asText(item.entity_id)),
    ...(relatedPreferences ?? []).map((item) => asText(item.default_entity_id)),
  ].filter(Boolean)));

  const { data: entities, error: entityError } = entityIds.length
    ? await supabaseAdmin
        .from("oh_spiritual_entities")
        .select("id,name,slug")
        .eq("organization_id", organizationId)
        .in("id", entityIds)
    : { data: [], error: null };
  if (entityError) throw entityError;

  const peopleMap = new Map<string, { name: string; whatsapp: string; active: boolean }>((relatedPeople ?? []).map((item) => [
    asText(item.id),
    {
      name: asText(item.full_name),
      whatsapp: normalizeBrazilPhone(item.normalized_whatsapp || item.whatsapp),
      active: item.active !== false,
    },
  ]));
  const entityMap = new Map<string, string>((entities ?? []).map((item) => [asText(item.id), asText(item.name)]));
  const eligibilityIndex = await loadPilotConsulenteEligibilityIndex(organizationId);

  type RelatedOption = {
    active: boolean;
    whatsapp: string;
    relationshipId: string;
    historyAppointmentId: string;
    relatedPersonId: string;
    fullName: string;
    relationship: string;
    defaultEntityId: string;
    defaultEntityName: string;
    allowDifferentEntity: boolean;
    source: "relationship" | "history";
  };

  const options: RelatedOption[] = [];
  const indexByKey = new Map<string, number>();

  function keyFor(personId: string, name: string, relationship: string) {
    if (personId) return `person:${personId}`;
    return `snapshot:${normalizeSearchText(name)}|relationship:${normalizeSearchText(relationship)}`;
  }

  function addOption(option: RelatedOption) {
    if (!option.fullName) return;
    const key = keyFor(option.relatedPersonId, option.fullName, option.relationship);
    const existingIndex = indexByKey.get(key);
    if (existingIndex === undefined) {
      indexByKey.set(key, options.length);
      options.push(option);
      return;
    }

    const current = options[existingIndex];
    options[existingIndex] = {
      ...current,
      relationshipId: current.relationshipId || option.relationshipId,
      whatsapp: current.whatsapp || option.whatsapp,
      active: current.source === "relationship" ? current.active : option.active,
      historyAppointmentId: current.historyAppointmentId || option.historyAppointmentId,
      relatedPersonId: current.relatedPersonId || option.relatedPersonId,
      fullName: option.relatedPersonId && peopleMap.get(option.relatedPersonId)?.name
        ? peopleMap.get(option.relatedPersonId)!.name
        : current.fullName || option.fullName,
      relationship: current.relationship || option.relationship,
      defaultEntityId: current.defaultEntityId || option.defaultEntityId,
      defaultEntityName: current.defaultEntityName || option.defaultEntityName,
      allowDifferentEntity: current.source === "relationship"
        ? current.allowDifferentEntity
        : option.allowDifferentEntity,
      source: current.source === "relationship" ? current.source : option.source,
    };
  }

  for (const item of relationships ?? []) {
    const relatedPersonId = asText(item.related_person_id);
    const currentPerson = relatedPersonId ? peopleMap.get(relatedPersonId) : null;
    if (relatedPersonId && currentPerson?.active === false) continue;
    if (
      !directory && relatedPersonId
      && pilotConsulenteEligibilityReason(eligibilityIndex, relatedPersonId, currentPerson?.whatsapp)
    ) continue;

    const personPreference = relatedPersonId ? preferenceMap.get(relatedPersonId) : null;
    const defaultEntityId = personPreference ? personPreference.defaultEntityId : asText(item.default_entity_id);
    const allowDifferentEntity = !isPilotFirstTimeEntity((entities ?? []).find(e=>asText(e.id)===defaultEntityId)) && (personPreference
      ? personPreference.allowDifferentEntity
      : item.allow_different_entity !== false);

    addOption({
      active: item.active !== false && ["approved","booking_only"].includes(asText(item.approval_status)), whatsapp: currentPerson?.whatsapp || "",
      relationshipId: asText(item.id),
      historyAppointmentId: "",
      relatedPersonId,
      fullName: currentPerson?.name || asText(item.related_name),
      relationship: asText(item.relationship),
      defaultEntityId,
      defaultEntityName: entityMap.get(defaultEntityId) || "",
      allowDifferentEntity,
      source: "relationship",
    });
  }

  const inactiveIds = new Set((relationships ?? []).filter((item) => item.active === false).map((item) => asText(item.related_person_id)).filter(Boolean));
  for (const item of appointments ?? []) {
    const relatedPersonId = asText(item.person_id);
    if (inactiveIds.has(relatedPersonId)) continue;
    const currentPerson = relatedPersonId ? peopleMap.get(relatedPersonId) : null;
    if (relatedPersonId && currentPerson?.active === false) continue;
    if (
      relatedPersonId
      && pilotConsulenteEligibilityReason(eligibilityIndex, relatedPersonId, currentPerson?.whatsapp)
    ) continue;

    const personPreference = relatedPersonId ? preferenceMap.get(relatedPersonId) : null;
    const defaultEntityId = personPreference ? personPreference.defaultEntityId : asText(item.entity_id);

    addOption({
      active: true, whatsapp: currentPerson?.whatsapp || "",
      relationshipId: "",
      historyAppointmentId: asText(item.id),
      relatedPersonId,
      fullName: currentPerson?.name || asText(item.consulente_name),
      relationship: asText(item.notification_contact_relationship),
      defaultEntityId,
      defaultEntityName: entityMap.get(defaultEntityId) || "",
      allowDifferentEntity: !isPilotFirstTimeEntity((entities ?? []).find(e=>asText(e.id)===defaultEntityId)) && personPreference?.allowDifferentEntity !== false,
      source: "history",
    });
  }

  return options.sort((left, right) => left.fullName.localeCompare(right.fullName, "pt-BR", { sensitivity: "base" }));
}

async function loadPilotExtraSettings(organizationId: string) {
  const { data, error } = await supabaseAdmin.from("oh_module_settings").select("settings").eq("organization_id", organizationId).eq("module_slug", "atendimento-em-harmonia").maybeSingle();
  if (error) throw error;
  const raw = asRecord(data?.settings);
  return {
    enforceArrivalWindow: asBoolean(raw.pilotEnforceArrivalWindow, true),
    cavalinhoDailyWhatsappEnabled: asBoolean(raw.pilotCavalinhoDailyWhatsappEnabled, false),
    cavalinhoDailyWhatsappTime: asText(raw.pilotCavalinhoDailyWhatsappTime) || "12:00",
    receptionDailyWhatsappEnabled: asBoolean(raw.pilotReceptionDailyWhatsappEnabled, false),
    receptionDailyWhatsappTime: asText(raw.pilotReceptionDailyWhatsappTime) || "12:00",
    automaticDispatchWeekdays: Array.isArray(raw.pilotAutomaticDispatchWeekdays)
      ? Array.from(new Set(raw.pilotAutomaticDispatchWeekdays.map(Number).filter((item) => Number.isInteger(item) && item >= 0 && item <= 6))).sort((a, b) => a - b)
      : [1, 2],
  };
}

function hourList(value: unknown) {
  const source = Array.isArray(value) ? value : asText(value).split(/[;,\s]+/);
  const parsed = source
    .map((item) => Number(item))
    .filter((item) => Number.isFinite(item) && item > 0 && item <= 720)
    .map((item) => Math.round(item));
  return Array.from(new Set(parsed)).sort((a, b) => b - a).slice(0, 8);
}

function occurrenceList(value: unknown) {
  if (!Array.isArray(value)) return [] as number[];
  return Array.from(
    new Set(
      value
        .map((item) => Number(item))
        .filter((item) => Number.isInteger(item) && item >= 1 && item <= 4),
    ),
  ).sort((a, b) => a - b);
}

function slugify(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "entidade";
}

function requestId() {
  return crypto.randomUUID().slice(0, 8);
}

function currentSaoPauloMinutes() {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "America/Sao_Paulo",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());
  const map = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return Number(map.hour || 0) * 60 + Number(map.minute || 0);
}


const MANUAL_DISPATCH_OFFSET = -1;
const MANUAL_REMINDER_TYPE = "manual_reminder";
const MANUAL_CONFIRMATION_LINK_TYPE = "manual_confirmation_link";
const MANUAL_PIZZA_TYPE = "manual_pizza";
const MANUAL_CHRISTMAS_BASKET_TYPE = "manual_christmas_basket";
const AUTOMATIC_DAY_REMINDER_TYPE = "day_reminder";

function manualDispatchDateAllowed(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && value >= todayInSaoPaulo();
}

async function loadManualDispatchAppointments(organizationId: string, appointmentDate: string) {
  const { data: appointments, error: appointmentError } = await supabaseAdmin
    .from("oh_consulente_appointments")
    .select("id,person_id,entity_id,appointment_date,consulente_name,whatsapp,notification_contact_name,notification_contact_whatsapp,status,confirmation_status,metadata")
    .eq("organization_id", organizationId)
    .eq("appointment_date", appointmentDate)
    .in("status", ["solicitado", "confirmado"])
    .order("created_at", { ascending: true });
  if (appointmentError) throw appointmentError;

  const rows = appointments ?? [];
  await resolveRecipients(organizationId,rows);
  const appointmentIds = rows.map((item) => asText(item.id)).filter(Boolean);
  const entityIds = Array.from(new Set(rows.map((item) => asText(item.entity_id)).filter(Boolean)));

  const [{ data: entities, error: entityError }, { data: logs, error: logsError }] = await Promise.all([
    entityIds.length
      ? supabaseAdmin
          .from("oh_spiritual_entities")
          .select("id,name")
          .eq("organization_id", organizationId)
          .in("id", entityIds)
      : Promise.resolve({ data: [], error: null }),
    appointmentIds.length
      ? supabaseAdmin
          .from("oh_tucxa_pilot_notification_log")
          .select("appointment_id,notification_type,status,sent_at")
          .eq("organization_id", organizationId)
          .eq("channel", "whatsapp")
          .in("appointment_id", appointmentIds)
          .in("notification_type", [MANUAL_REMINDER_TYPE, MANUAL_CONFIRMATION_LINK_TYPE, MANUAL_PIZZA_TYPE, MANUAL_CHRISTMAS_BASKET_TYPE, AUTOMATIC_DAY_REMINDER_TYPE])
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (entityError) throw entityError;
  if (logsError) throw logsError;

  const entityMap = new Map((entities ?? []).map((entity) => [asText(entity.id), asText(entity.name)]));
  const sentMap = new Map<string, Record<string, string>>();
  for (const log of logs ?? []) {
    if (asText(log.status) !== "sent") continue;
    const appointmentId = asText(log.appointment_id);
    const type = asText(log.notification_type);
    if (!appointmentId || !type) continue;
    const current = sentMap.get(appointmentId) ?? {};
    current[type] = asText(log.sent_at);
    sentMap.set(appointmentId, current);
  }

  // Um telefone pode servir a vários consulentes. Para evitar disparos repetidos,
  // selecionar como destinatário principal o agendamento cujo nome corresponde
  // ao responsável declarado; na ausência dele, o primeiro registro estável.
  const primaryByPhone = new Map<string, string>();
  const rankedRows = [...rows].sort((a, b) => {
    const aPhone = normalizeBrazilPhone(a.notification_contact_whatsapp || a.whatsapp);
    const bPhone = normalizeBrazilPhone(b.notification_contact_whatsapp || b.whatsapp);
    const aOwner = asText(a.notification_contact_name).trim().toLocaleLowerCase("pt-BR") === asText(a.consulente_name).trim().toLocaleLowerCase("pt-BR");
    const bOwner = asText(b.notification_contact_name).trim().toLocaleLowerCase("pt-BR") === asText(b.consulente_name).trim().toLocaleLowerCase("pt-BR");
    if (aPhone === bPhone && aOwner !== bOwner) return aOwner ? -1 : 1;
    return asText(a.id).localeCompare(asText(b.id));
  });
  for (const appointment of rankedRows) {
    const phone = normalizeBrazilPhone(appointment.notification_contact_whatsapp || appointment.whatsapp);
    if (phone && !primaryByPhone.has(phone)) primaryByPhone.set(phone, asText(appointment.id));
  }
  return rows.map((appointment) => {
    const status = asText(appointment.status);
    const confirmationStatus = asText(appointment.confirmation_status);
    const confirmed = status === "confirmado" || confirmationStatus === "confirmed";
    const sent = sentMap.get(asText(appointment.id)) ?? {};
    const whatsapp = normalizeBrazilPhone(appointment.notification_contact_whatsapp || appointment.whatsapp);
    const primaryId = primaryByPhone.get(whatsapp);
    const dispatchBlockedReason = !whatsapp
      ? "Sem WhatsApp válido para envio."
      : primaryId && primaryId !== asText(appointment.id)
        ? "WhatsApp compartilhado: envio concentrado no responsável, sem mensagem duplicada para este número."
        : "";
    const dispatchComplete = Boolean(
      (sent[MANUAL_REMINDER_TYPE] || sent[AUTOMATIC_DAY_REMINDER_TYPE]) &&
      (confirmed || sent[MANUAL_CONFIRMATION_LINK_TYPE] || sent[AUTOMATIC_DAY_REMINDER_TYPE]) &&
      sent[MANUAL_PIZZA_TYPE]
    );
    return {
      id: asText(appointment.id),
      personId: asText(appointment.person_id),
      entityId: asText(appointment.entity_id),
      entityName: entityMap.get(asText(appointment.entity_id)) || "Entidade",
      consulenteName: asText(appointment.consulente_name) || "Consulente",
      whatsapp,
      dispatchBlockedReason,
      dispatchComplete,
      recipientName: asText(appointment.notification_contact_name) || asText(appointment.consulente_name) || "Consulente",
      appointmentDate: asText(appointment.appointment_date),
      status,
      confirmationStatus,
      category: confirmed ? "confirmed" : "requested",
      order: bookingOrder(appointment.metadata),
      reminderSentAt: asText(sent[MANUAL_REMINDER_TYPE] || sent[AUTOMATIC_DAY_REMINDER_TYPE]),
      confirmationLinkSentAt: asText(sent[MANUAL_CONFIRMATION_LINK_TYPE] || (!confirmed ? sent[AUTOMATIC_DAY_REMINDER_TYPE] : "")),
      pizzaSentAt: asText(sent[MANUAL_PIZZA_TYPE]),
      christmasBasketSentAt: asText(sent[MANUAL_CHRISTMAS_BASKET_TYPE]),
    };
  });
}

async function upsertManualDispatchLog(input: {
  organizationId: string;
  appointmentId: string;
  personId: string;
  notificationType: string;
  sent: boolean;
  provider: string;
  subscriberId?: string;
  error?: string;
  scheduledOffsetHours?: number;
}) {
  const now = new Date().toISOString();
  const { error } = await supabaseAdmin
    .from("oh_tucxa_pilot_notification_log")
    .upsert({
      organization_id: input.organizationId,
      appointment_id: input.appointmentId,
      person_id: input.personId || null,
      channel: "whatsapp",
      notification_type: input.notificationType,
      scheduled_offset_hours: input.scheduledOffsetHours ?? MANUAL_DISPATCH_OFFSET,
      status: input.sent ? "sent" : "failed",
      provider: input.provider,
      provider_message_id: input.subscriberId || null,
      error: input.error || null,
      sent_at: input.sent ? now : null,
      updated_at: now,
    }, {
      onConflict: "appointment_id,channel,notification_type,scheduled_offset_hours",
    });
  if (error) throw error;
}

function whatsappUrl(phone: string, message = "") {
  const digits = normalizeBrazilPhone(phone);
  if (!digits) return "";
  const international = digits.startsWith("55") ? digits : `55${digits}`;
  return `https://wa.me/${international}${message ? `?text=${encodeURIComponent(message)}` : ""}`;
}

async function loadEntityContacts(organizationId: string, entityIds: string[]) {
  if (!entityIds.length) return new Map<string, { personId: string; name: string; whatsapp: string }[]>();
  const { data: links, error: linkError } = await supabaseAdmin
    .from("oh_person_entity_links")
    .select("entity_id, person_id, active")
    .eq("organization_id", organizationId)
    .eq("relationship_type", "recebe")
    .eq("active", true)
    .in("entity_id", entityIds);
  if (linkError) throw linkError;
  const personIds = Array.from(new Set((links ?? []).map((item) => asText(item.person_id)).filter(Boolean)));
  const { data: people, error: peopleError } = personIds.length
    ? await supabaseAdmin
        .from("oh_people")
        .select("id, full_name, whatsapp")
        .eq("organization_id", organizationId)
        .in("id", personIds)
    : { data: [], error: null };
  if (peopleError) throw peopleError;
  const peopleMap = new Map<string, { personId: string; name: string; whatsapp: string }>(
    (people ?? []).map((person) => [
      asText(person.id),
      { personId: asText(person.id), name: asText(person.full_name), whatsapp: asText(person.whatsapp) },
    ]),
  );
  const output = new Map<string, { personId: string; name: string; whatsapp: string }[]>();
  for (const link of links ?? []) {
    const entityId = asText(link.entity_id);
    const person = peopleMap.get(asText(link.person_id));
    if (!entityId || !person) continue;
    const current = output.get(entityId) ?? [];
    current.push(person);
    output.set(entityId, current);
  }
  return output;
}

type EntityAvailableDate = {
  date: string;
  label: string;
  available: number;
  capacity: number;
};

async function loadEntityAvailableDatesIndex(
  organizationId: string,
  daysAhead: number,
  confirmationCutoff: string,
  includeFull = false,
) {
  const dates = await loadPilotDates(organizationId, daysAhead);
  const result = new Map<string, EntityAvailableDate[]>();
  if (!dates.length) return result;

  const startDate = dates[0].date;
  const endDate = dates[dates.length - 1].date;

  const [scheduleResult, entityResult, overrideResult, appointmentResult] = await Promise.all([
    supabaseAdmin
      .from("oh_tucxa_pilot_entity_schedule")
      .select("entity_id,weekday,month_occurrence,default_capacity,active")
      .eq("organization_id", organizationId)
      .eq("active", true),
    supabaseAdmin
      .from("oh_spiritual_entities")
      .select("id,name,daily_capacity,active,appointment_enabled")
      .eq("organization_id", organizationId)
      .eq("active", true)
      .eq("appointment_enabled", true),
    supabaseAdmin
      .from("oh_tucxa_pilot_entity_overrides")
      .select("entity_id,starts_on,ends_on,available,capacity,reason,created_at")
      .eq("organization_id", organizationId)
      .lte("starts_on", endDate)
      .gte("ends_on", startDate)
      .order("created_at", { ascending: false }),
    supabaseAdmin
      .from("oh_consulente_appointments")
      .select("entity_id,appointment_date,status")
      .eq("organization_id", organizationId)
      .gte("appointment_date", startDate)
      .lte("appointment_date", endDate)
      .in("status", PILOT_ACTIVE_STATUSES),
  ]);

  if (scheduleResult.error) throw scheduleResult.error;
  if (entityResult.error) throw entityResult.error;
  if (overrideResult.error) throw overrideResult.error;
  if (appointmentResult.error) throw appointmentResult.error;

  const entityMap = new Map<string, Record<string, unknown>>(
    (entityResult.data ?? []).map((entity) => [asText(entity.id), asRecord(entity)]),
  );
  const schedulesByKey = new Map<string, Array<{ entityId: string; defaultCapacity: number }>>();
  for (const row of scheduleResult.data ?? []) {
    const entityId = asText(row.entity_id);
    const weekday = asText(row.weekday);
    const occurrence = Number(row.month_occurrence);
    if (!entityId || !weekday || !Number.isInteger(occurrence)) continue;
    const key = `${weekday}:${occurrence}`;
    const current = schedulesByKey.get(key) ?? [];
    current.push({
      entityId,
      defaultCapacity: Math.max(1, Number(row.default_capacity ?? 4) || 4),
    });
    schedulesByKey.set(key, current);
  }

  const overridesByEntity = new Map<string, Array<Record<string, unknown>>>();
  for (const row of overrideResult.data ?? []) {
    const entityId = asText(row.entity_id);
    if (!entityId) continue;
    const current = overridesByEntity.get(entityId) ?? [];
    current.push(asRecord(row));
    overridesByEntity.set(entityId, current);
  }

  const bookedByEntityDate = new Map<string, number>();
  for (const row of appointmentResult.data ?? []) {
    const entityId = asText(row.entity_id);
    const appointmentDate = asText(row.appointment_date);
    if (!entityId || !appointmentDate) continue;
    const key = `${entityId}:${appointmentDate}`;
    bookedByEntityDate.set(key, (bookedByEntityDate.get(key) ?? 0) + 1);
  }

  for (const date of dates) {
    // A Recepção pode criar novos agendamentos mesmo depois do horário limite
    // de confirmação. O cutoff vale para a resposta do Consulente, não para
    // ocultar vagas da operação interna.
    void confirmationCutoff;
    const weekday = pilotWeekday(date.date);
    const occurrence = monthOccurrence(date.date);
    if (!weekday || occurrence < 1 || occurrence > 4) continue;

    const regularSchedules = schedulesByKey.get(`${weekday}:${occurrence}`) ?? [];
    const schedules = [...regularSchedules];
    const scheduledIds = new Set(schedules.map((item) => item.entityId));
    for (const [id, extraRows] of overridesByEntity) {
      if (scheduledIds.has(id)) continue;
      const extra = extraRows.find((item) => item.available === true &&
        asText(item.starts_on) <= date.date && asText(item.ends_on) >= date.date);
      if (!extra) continue;
      scheduledIds.add(id);
      schedules.push({ entityId: id, defaultCapacity: Math.max(1, Number(extra.capacity ?? entityMap.get(id)?.["daily_capacity"] ?? 4) || 4) });
    }
    for (const schedule of schedules) {
      const entity = entityMap.get(schedule.entityId);
      if (!entity) continue;

      const override = (overridesByEntity.get(schedule.entityId) ?? []).find((item) => {
        const startsOn = asText(item.starts_on);
        const endsOn = asText(item.ends_on);
        return startsOn <= date.date && endsOn >= date.date;
      });

      if (override && override.available === false) continue;

      const capacity = Math.max(
        1,
        Number(override?.capacity ?? schedule.defaultCapacity ?? entity["daily_capacity"] ?? 4) || 4,
      );
      const booked = bookedByEntityDate.get(`${schedule.entityId}:${date.date}`) ?? 0;
      const available = Math.max(capacity - booked, 0);
      if (available < 1 && !includeFull) continue;

      const current = result.get(schedule.entityId) ?? [];
      current.push({
        date: date.date,
        label: date.label,
        available,
        capacity,
      });
      result.set(schedule.entityId, current);
    }
  }

  return result;
}

type ReceptionSummary = {
  mode: "date" | "future" | "period" | "before";
  date: string;
  fromDate: string;
  scheduled: number;
  confirmed: number;
  unconfirmed: number;
  arrived: number;
};

function summarizeAppointments(appointments: Array<{ status?: string; confirmationStatus?: string; arrivalStatus?: string }>, mode: ReceptionSummary["mode"], date: string, fromDate: string): ReceptionSummary {
  const active = appointments.filter((item) => asText(item.status) !== "cancelado");
  return { mode, date, fromDate, scheduled: active.length, confirmed: active.filter((item) => asText(item.confirmationStatus) === "confirmed").length, unconfirmed: active.filter((item) => asText(item.confirmationStatus) !== "confirmed").length, arrived: active.filter((item) => asText(item.arrivalStatus) === "arrived").length };
}

async function loadReceptionSummary(organizationId: string, mode: ReceptionSummary["mode"], requestedDate?: string, requestedDateTo?: string): Promise<ReceptionSummary> {
  const today = todayInSaoPaulo();
  const date = asText(requestedDate) || today;
  const dateTo = asText(requestedDateTo);
  let query = supabaseAdmin.from("oh_consulente_appointments").select("status,confirmation_status,arrival_status").eq("organization_id", organizationId);

  if (mode === "future") query = query.gte("appointment_date", today);
  else if (mode === "period") {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{4}-\d{2}-\d{2}$/.test(dateTo) || dateTo < date) throw new Error("Informe um período válido no formato dd/mm/aaaa.");
    query = query.gte("appointment_date", date).lte("appointment_date", dateTo);
  } else if (mode === "before") {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateTo)) throw new Error("Informe a data limite no formato dd/mm/aaaa.");
    query = query.lt("appointment_date", dateTo);
  } else {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("Informe uma data válida no formato dd/mm/aaaa.");
    query = query.eq("appointment_date", date);
  }

  const { data, error } = await query;
  if (error) throw error;
  const appointments = (data ?? []).map((item) => ({ status: asText(item.status), confirmationStatus: asText(item.confirmation_status), arrivalStatus: asText(item.arrival_status) }));
  return summarizeAppointments(appointments, mode, mode === "before" ? dateTo : date, mode === "future" ? today : date);
}

async function buildPayload(organizationId: string, receptionPersonId: string, selectedDate?: string) {
  await expirePastPilotConfirmations(organizationId);
  const settings = await loadPilotSettings(organizationId);
  const extraSettings = await loadPilotExtraSettings(organizationId);
  const dates = await loadPilotDates(organizationId, settings.daysAhead);
  const selected = dates.some((item) => item.date === selectedDate) ? selectedDate! : dates[0]?.date || todayInSaoPaulo();

  const [entities, appointments, receptionPreferences, catalogRows, scheduleRows, membershipsRows] = await Promise.all([
    loadPilotDay(organizationId, selected),
    loadPilotAppointments(organizationId, selected, selected),
    loadPilotPersonPreferences(organizationId, receptionPersonId),
    supabaseAdmin
      .from("oh_spiritual_entities")
      .select("id,name,slug,line,daily_capacity,pilot_display_order,pilot_display_order_monday,pilot_display_order_tuesday,active,appointment_enabled,appointment_notes,notes,pilot_cavalinho_whatsapp_enabled,pilot_accepts_first_time_transfers,pilot_allows_nondefault_booking,pilot_allows_same_day_booking")
      .eq("organization_id", organizationId)
      .order("name"),
    supabaseAdmin
      .from("oh_tucxa_pilot_entity_schedule")
      .select("entity_id,weekday,month_occurrence,default_capacity,active")
      .eq("organization_id", organizationId),
    supabaseAdmin
      .from("oh_memberships")
      .select("person_id,agenda_viva_profile,active")
      .eq("organization_id", organizationId)
      .eq("active", true),
  ]);

  if (catalogRows.error) throw catalogRows.error;
  if (scheduleRows.error) throw scheduleRows.error;
  if (membershipsRows.error) throw membershipsRows.error;

  const catalogEntityIds = (catalogRows.data ?? []).map((item) => asText(item.id)).filter(Boolean);
  const contacts = await loadEntityContacts(organizationId, catalogEntityIds);
  const scheduleMap = new Map<string, { mondayOccurrences: number[]; tuesdayOccurrences: number[] }>();
  for (const row of scheduleRows.data ?? []) {
    const entityId = asText(row.entity_id);
    if (!entityId) continue;
    const current = scheduleMap.get(entityId) ?? { mondayOccurrences: [], tuesdayOccurrences: [] };
    const occurrence = Number(row.month_occurrence);
    if (row.weekday === "segunda" && occurrence >= 1 && occurrence <= 4) current.mondayOccurrences.push(occurrence);
    if (row.weekday === "terca" && occurrence >= 1 && occurrence <= 4) current.tuesdayOccurrences.push(occurrence);
    scheduleMap.set(entityId, current);
  }

  const entityCatalog = (catalogRows.data ?? []).map((entity) => {
    const schedule = scheduleMap.get(asText(entity.id)) ?? { mondayOccurrences: [], tuesdayOccurrences: [] };
    return {
      id: asText(entity.id),
      name: asText(entity.name),
      line: asText(entity.line),
      displayOrder: Number(entity.pilot_display_order ?? 1000),
      displayOrderMonday: Number(entity.pilot_display_order_monday ?? entity.pilot_display_order ?? 1000),
      displayOrderTuesday: Number(entity.pilot_display_order_tuesday ?? entity.pilot_display_order ?? 1000),
      slug: asText(entity.slug),
      description: asText(entity.appointment_notes) || asText(entity.notes),
      capacity: Math.max(1, Number(entity.daily_capacity ?? 4) || 4),
      active: entity.active !== false,
      appointmentEnabled: entity.appointment_enabled !== false,
      cavalinhoWhatsappEnabled: entity.pilot_cavalinho_whatsapp_enabled === true,
      acceptsFirstTimeTransfers: entity.pilot_accepts_first_time_transfers === true,
      allowsNondefaultBooking: entity.pilot_allows_nondefault_booking === true,
      allowsSameDayBooking: entity.pilot_allows_same_day_booking === true,
      mondayOccurrences: Array.from(new Set(schedule.mondayOccurrences)).sort((a, b) => a - b),
      tuesdayOccurrences: Array.from(new Set(schedule.tuesdayOccurrences)).sort((a, b) => a - b),
      mediums: (contacts.get(asText(entity.id)) ?? []).map((item) => ({ ...item, whatsappUrl: whatsappUrl(item.whatsapp) })),
    };
  });

  const cavalinhoIds = Array.from(new Set(
    (membershipsRows.data ?? [])
      .filter((membership) => {
        const profile = asRecord(membership.agenda_viva_profile);
        const kind = asText(profile.pilotAccessKind).toLowerCase();
        const supports = profile.supportsCavalinho === true || profile.isCavalinho === true;
        const functions = Array.isArray(profile.functions)
          ? profile.functions.map((item) => asText(asRecord(item).slug || item).toLowerCase())
          : [];
        return kind === "cavalinho" || supports || functions.some((item) => item.includes("cavalinho"));
      })
      .map((membership) => asText(membership.person_id))
      .filter(Boolean),
  ));
  const { data: cavalinhoPeople, error: cavalinhoError } = cavalinhoIds.length
    ? await supabaseAdmin.from("oh_people").select("id,full_name,whatsapp,active").eq("organization_id", organizationId).eq("active", true).in("id", cavalinhoIds).order("full_name")
    : { data: [], error: null };
  if (cavalinhoError) throw cavalinhoError;
  const cavalinhos = (cavalinhoPeople ?? []).map((person) => ({
    id: asText(person.id),
    name: asText(person.full_name),
    whatsapp: asText(person.whatsapp),
  }));

  const { data: history, error: historyError } = await supabaseAdmin
    .from("oh_tucxa_ag50_positions").select(AG41_MOVEMENT_SELECT)
    .eq("organization_id", organizationId).eq("appointment_date", selected).order("id");
  if (historyError) throw historyError;
  const catalogNames = new Map(entityCatalog.map(e => [e.id, e.name]));
  const historicalPositions = (history ?? []).map(row => ({
    id: `ag41-history-${row.id}`, personId: asText(row.person_id),
    entityId: asText(row.entity_id), entityName: catalogNames.get(asText(row.entity_id)) || "Entidade",
    consulenteName: asText(row.consulente_name), whatsapp: "",
    appointmentDate: asText(row.appointment_date), appointmentTime: asText(row.appointment_time),
    status: "cancelado", bookingChannel: "", confirmationStatus: "declined",
    confirmationExpiresAt: "", confirmationSentAt: "", confirmationChannel: "", confirmedAt: "",
    arrivalStatus: "pending", arrivedAt: "", arrivalOrder: null, forwardedAt: "", forwardedByPersonId: "",
    cancelledAt: asText(row.moved_at), cancellationReason: movementDescription(row, catalogNames.get(asText(row.target_entity_id)) || "Entidade de destino"),
    previousEntityId: "", previousEntityName: "", entityChangeReason: "", entityChangeMode: "", entityChangedAt: "",
    notes: "", createdAt: asText(row.moved_at), order: Number(row.booking_order) || null,
    archived: false, isFirstTimeAppointment: false, firstTimeIndicatorActive: false, excessAuthorizationLabel: "",
    priorityFirstService: false, servicePriority: null, firstTimeOriginalEntityId: "", firstTimeOriginalEntityName: "",
    historicalMovement: asText(row.movement),
    targetEntityName: catalogNames.get(asText(row.target_entity_id)) || "Entidade de destino",
  }));
  const summary = summarizeAppointments(
    appointments.filter((item) => !item.archived),
    "date",
    selected,
    selected,
  );

  const { data: closureRows, error: closureError } = await supabaseAdmin
    .from("oh_tucxa_pilot_day_closures")
    .select("stage,finalized_at,finalized_by_person_id")
    .eq("organization_id", organizationId)
    .eq("appointment_date", selected);
  if (closureError) throw closureError;

  return {
    dayClosures: (closureRows ?? []).map((item) => ({ stage: asText(item.stage), finalizedAt: asText(item.finalized_at) })),
    settings: { ...settings, ...extraSettings },
    dates,
    selectedDate: selected,
    summary,
    entities: entities.map((entity) => ({
      ...entity,
      mediums: (contacts.get(entity.id) ?? []).map((item) => ({ ...item, whatsappUrl: whatsappUrl(item.whatsapp) })),
    })),
    entityCatalog,
    cavalinhos,
    appointments: [...appointments.filter((item) => !item.archived), ...historicalPositions],
    receptionPreferences,
  };
}

export async function GET(request: Request) {
  const code = requestId();
  try {
    const context = await currentPilotReception(request);
    if (!context) {
      return NextResponse.json({ error: "Seu acesso não possui permissão de Recepção para este piloto.", requestId: code }, { status: 403 });
    }
    const url = new URL(request.url);
    const date = asText(url.searchParams.get("date"));
    const payload = await buildPayload(context.organizationId, context.personId, date);
    return NextResponse.json({
      ok: true,
      profile: { fullName: context.fullName, whatsapp: context.whatsapp, canManage: context.canManage, excessRole: context.excessRole },
      ...payload,
    });
  } catch (error) {
    console.error("[TUCXA piloto recepcao GET]", { requestId: code, error });
    return NextResponse.json({ error: "Não foi possível carregar o piloto de agendamentos.", requestId: code }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const code = requestId();
  // AG32: registra a etapa do erro sem expor nomes, telefones ou tokens ao cliente.
  let diagnosticAction = "initializing";
  let bookingStep = "not-started";
  let bookedAppointmentId = "";
  try {
    const context = await currentPilotReception(request);
    if (!context?.canManage) {
      return NextResponse.json({ error: "Seu acesso não possui permissão para gerir o piloto.", requestId: code }, { status: 403 });
    }
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const action = asText(body.action);
    diagnosticAction = action;
    const canAuthorizeExcess = context.excessRole !== null;
    const requestedMaxExcess = body.maxConfirmedExcess === undefined ? 0 : body.maxConfirmedExcess;
    if (typeof requestedMaxExcess !== "number" || !Number.isSafeInteger(requestedMaxExcess) || requestedMaxExcess < 0 || requestedMaxExcess > 1500) {
      return NextResponse.json({ error: "Confirmação de excedente inválida.", requestId: code }, { status: 400 });
    }
    if (requestedMaxExcess > 0 && !canAuthorizeExcess) return NextResponse.json({ error: "Seu perfil não pode autorizar excedentes.", requestId: code }, { status: 403 });
    if (requestedMaxExcess > 0 && !ag36bChallengeValid(context, body, requestedMaxExcess)) {
      return NextResponse.json({ error: "Confirmação excepcional inválida ou expirada. Reabra a operação para confirmar novamente.", requestId: code }, { status: 409 });
    }
    const excessArgs = canAuthorizeExcess ? { p_max_excess: requestedMaxExcess, p_confirmation_nonce: requestedMaxExcess > 0 ? createHash("sha256").update(asText(body.excessChallenge)).digest("hex") : null } : {};
    // AG63: only an authenticated manager can preflight a new registration.
    // No personId from the client: do not exempt the currently logged-in user.
    if (action === "ag63-check-email") {
      const email = ag63Email(body.email);
      if (typeof body.email !== "string" || !ag63ValidEmail(email)) {
        return NextResponse.json({ error: AG63_EMAIL_INVALID }, { status: 400 });
      }
      await assertAg63EmailAvailable(context.organizationId, email);
      return NextResponse.json({ ok: true, available: true });
    }
    const settings = await loadPilotSettings(context.organizationId);

    if (action === "set-service-priority") {
      const appointmentId = asText(body.appointmentId);
      const requestedPriority = Number(body.priority ?? 0);
      if (!/^[a-f0-9-]{36}$/i.test(appointmentId) || !Number.isSafeInteger(requestedPriority) || requestedPriority < 0 || requestedPriority > 999) {
        return NextResponse.json({ error: "Informe uma prioridade inteira entre 0 e 999 (0 remove a prioridade)." }, { status: 400 });
      }
      const { data, error } = await supabaseAdmin.rpc("oh_tucxa_pilot_set_service_priority", {
        p_organization_id: context.organizationId,
        p_appointment_id: appointmentId,
        p_actor_person_id: context.personId,
        p_priority: requestedPriority,
      });
      if (error) {
        const detail = String(error.message || "");
        if (detail.includes("PRIORITY_IN_USE")) return NextResponse.json({ error: "Esta prioridade já pertence a outro agendamento da mesma Entidade nesta data." }, { status: 409 });
        if (detail.includes("FORWARDING_FINALIZED")) return NextResponse.json({ error: "Encaminhamento finalizado: prioridade não pode ser alterada." }, { status: 409 });
        if (detail.includes("PRIORITY_ALREADY_FORWARDED")) return NextResponse.json({ error: "Desfaça o encaminhamento antes de alterar a prioridade." }, { status: 409 });
        throw error;
      }
      return NextResponse.json({ ok: true, priority: data, message: requestedPriority ? `Prioridade ${requestedPriority} atribuída.` : "Prioridade removida." });
    }

    if (action === "summary") {
      const requestedMode = asText(body.mode);
      const mode: ReceptionSummary["mode"] = ["future", "period", "before"].includes(requestedMode) ? requestedMode as ReceptionSummary["mode"] : "date";
      const date = asText(body.date);
      const dateTo = asText(body.dateTo);
      const summary = await loadReceptionSummary(context.organizationId, mode, date, dateTo);
      return NextResponse.json({ ok: true, summary });
    }

    if (action === "management-dispatch-dates") {
      // A agenda (inclusive zero reservas) e a fonte de verdade; excluir feriados.
      const scheduled = await loadPilotDates(context.organizationId, 180);
      return NextResponse.json({ ok: true, dates: scheduled.map((item) => item.date) });
    }

    if (action === "management-dispatch-list") {
      const appointmentDate = asText(body.date);
      if (!manualDispatchDateAllowed(appointmentDate)) {
        return NextResponse.json({ error: "Informe uma data de hoje ou futura válida.", requestId: code }, { status: 400 });
      }
      const appointments = await loadManualDispatchAppointments(context.organizationId, appointmentDate);
      return NextResponse.json({
        ok: true,
        date: appointmentDate,
        appointments,
        flowReadiness: {
          requestedReminder: Boolean(process.env.BOTCONVERSA_TUCXA_REMINDER_FLOW_ID || process.env.BOTCONVERSA_TUCXA_REMINDER_FLOW),
          confirmedReminder: Boolean(process.env.BOTCONVERSA_TUCXA_CONFIRMED_REMINDER_FLOW_ID || process.env.BOTCONVERSA_TUCXA_CONFIRMED_REMINDER_FLOW),
          pizza: Boolean(process.env.BOTCONVERSA_TUCXA_PIZZA_FLOW_ID || process.env.BOTCONVERSA_TUCXA_PIZZA_FLOW),
          christmasBasket: Boolean(process.env.BOTCONVERSA_TUCXA_CESTA_NATAL_FLOW_ID || process.env.BOTCONVERSA_TUCXA_CESTA_NATAL_FLOW),
        },
      });
    }

    if (action === "management-dispatch-send") {
      const appointmentDate = asText(body.date);
      if (!manualDispatchDateAllowed(appointmentDate)) {
        return NextResponse.json({ error: "Informe uma data de hoje ou futura válida.", requestId: code }, { status: 400 });
      }

      const allowedDispatchTypes = ["reminder", "confirmation", "pizza", "christmas_basket"] as const;
      const dispatchTypes = Array.isArray(body.dispatchTypes)
        ? Array.from(new Set(body.dispatchTypes.filter((value: unknown): value is (typeof allowedDispatchTypes)[number] =>
            typeof value === "string" && allowedDispatchTypes.some((allowed) => allowed === value))))
        : [];
      if (!dispatchTypes.length) {
        return NextResponse.json({ error: "Selecione pelo menos um tipo de mensagem antes de enviar.", requestId: code }, { status: 400 });
      }
      if (dispatchTypes.includes("christmas_basket") && body.promotionConfirmed !== true) {
        return NextResponse.json({ error: "Confirme que a divulgação da Cesta de Natal foi autorizada antes de enviar.", requestId: code }, { status: 400 });
      }
      if (dispatchTypes.includes("christmas_basket") && !(process.env.BOTCONVERSA_TUCXA_CESTA_NATAL_FLOW_ID || process.env.BOTCONVERSA_TUCXA_CESTA_NATAL_FLOW)) {
        return NextResponse.json({ error: "O fluxo BotConversa da Cesta de Natal ainda não está configurado.", requestId: code }, { status: 409 });
      }

      const appointmentIds = Array.isArray(body.appointmentIds)
        ? Array.from(new Set(body.appointmentIds.map((item) => asText(item)).filter(Boolean))).slice(0, 100)
        : [];
      if (!appointmentIds.length) {
        return NextResponse.json({ error: "Selecione pelo menos um agendamento.", requestId: code }, { status: 400 });
      }

      const availableRows = await loadManualDispatchAppointments(context.organizationId, appointmentDate);
      const selectedRows = availableRows.filter((item) => appointmentIds.includes(item.id) && !item.dispatchBlockedReason && (
        (dispatchTypes.includes("reminder") && !item.reminderSentAt) ||
        (dispatchTypes.includes("confirmation") && item.category === "requested" && !item.confirmationLinkSentAt) ||
        (dispatchTypes.includes("pizza") && !item.pizzaSentAt) ||
        (dispatchTypes.includes("christmas_basket") && !item.christmasBasketSentAt)
      ));
      if (!selectedRows.length) {
        return NextResponse.json({ error: "Nenhum agendamento elegível foi encontrado para a data selecionada.", requestId: code }, { status: 404 });
      }

      const results: Array<{
        appointmentId: string;
        consulenteName: string;
        reminder: "sent" | "skipped" | "failed";
        confirmationLink: "sent" | "skipped" | "failed" | "not_applicable";
        pizza: "sent" | "skipped" | "failed";
        christmasBasket: "sent" | "skipped" | "failed";
        errors: string[];
      }> = [];

      for (const appointment of selectedRows) {
        const errors: string[] = [];
        let reminder: "sent" | "skipped" | "failed" = appointment.reminderSentAt ? "skipped" : "failed";
        let confirmationLink: "sent" | "skipped" | "failed" | "not_applicable" = appointment.category === "confirmed"
          ? "not_applicable"
          : appointment.confirmationLinkSentAt ? "skipped" : "failed";
        let pizza: "sent" | "skipped" | "failed" = appointment.pizzaSentAt ? "skipped" : "failed";
        let christmasBasket: "sent" | "skipped" | "failed" = appointment.christmasBasketSentAt ? "skipped" : "failed";

        if (!appointment.whatsapp) {
          errors.push("WhatsApp do contato não informado.");
          results.push({ appointmentId: appointment.id, consulenteName: appointment.consulenteName, reminder, confirmationLink, pizza, christmasBasket, errors });
          continue;
        }

        const sendReminder = dispatchTypes.includes("reminder") && !appointment.reminderSentAt;
        const sendConfirmation = dispatchTypes.includes("confirmation") && appointment.category === "requested" && !appointment.confirmationLinkSentAt;
        // Um lembrete de solicitante já inclui o link de confirmação; enviar uma só mensagem.
        if (sendReminder || sendConfirmation) {
          let link = "";
          if (appointment.category === "requested") {
            const token = createConfirmationToken();
            const tokenHash = confirmationTokenHash(token);
            const deadline = confirmationDeadlineIso(appointment.appointmentDate, settings.confirmationCutoff);
            const now = new Date().toISOString();
            const { error: tokenError } = await supabaseAdmin
              .from("oh_consulente_appointments")
              .update({
                confirmation_token_hash: tokenHash,
                confirmation_expires_at: deadline,
                confirmation_status: "pending",
                confirmation_sent_at: now,
                confirmation_channel: "whatsapp",
                updated_at: now,
              })
              .eq("organization_id", context.organizationId)
              .eq("id", appointment.id);
            if (tokenError) throw tokenError;
            link = buildTucxaConfirmationUrl(token);
          }

          const reminderDispatch = await sendTucxaAppointmentWhatsapp({
            kind: appointment.category === "confirmed" ? "confirmed_reminder" : "reminder",
            fullName: firstTwoPersonNames(appointment.consulenteName),
            recipientName: appointment.recipientName,
            whatsapp: appointment.whatsapp,
            appointmentDate: appointment.appointmentDate,
            entityName: appointment.entityName,
            confirmationUrl: link || undefined,
            appointmentOrder: communicationOrder(settings.serviceOrderMode, appointment.order),
            individualNotice: appointment.category === "confirmed"
              ? TUCXA_INDIVIDUAL_NOTICE
              : `Sua presença ainda não foi confirmada. Confirme pelo link para ajudar a Recepção a organizar as vagas. ${TUCXA_INDIVIDUAL_NOTICE}`,
          });

          if (sendReminder) await upsertManualDispatchLog({
            organizationId: context.organizationId,
            appointmentId: appointment.id,
            personId: appointment.personId,
            notificationType: MANUAL_REMINDER_TYPE,
            sent: reminderDispatch.sent,
            provider: reminderDispatch.provider,
            subscriberId: reminderDispatch.subscriberId,
            error: reminderDispatch.error,
          });
          if (sendReminder) reminder = reminderDispatch.sent ? "sent" : "failed";

          if (sendReminder && reminderDispatch.sent) {
            await upsertManualDispatchLog({
              organizationId: context.organizationId,
              appointmentId: appointment.id,
              personId: appointment.personId,
              notificationType: AUTOMATIC_DAY_REMINDER_TYPE,
              sent: true,
              provider: reminderDispatch.provider,
              subscriberId: reminderDispatch.subscriberId,
              scheduledOffsetHours: 0,
            });
          }

          if (appointment.category === "requested" && (sendConfirmation || sendReminder)) {
            await upsertManualDispatchLog({
              organizationId: context.organizationId,
              appointmentId: appointment.id,
              personId: appointment.personId,
              notificationType: MANUAL_CONFIRMATION_LINK_TYPE,
              sent: reminderDispatch.sent,
              provider: reminderDispatch.provider,
              subscriberId: reminderDispatch.subscriberId,
              error: reminderDispatch.error,
            });
            confirmationLink = reminderDispatch.sent ? "sent" : "failed";
          }

          if (!reminderDispatch.sent) {
            errors.push(reminderDispatch.error || "Falha ao enviar o lembrete.");
          } else {
            const message = appointmentReminderMessage({
              fullName: appointment.consulenteName,
              appointmentDate: appointment.appointmentDate,
              entityName: appointment.entityName,
              order: communicationOrder(settings.serviceOrderMode, appointment.order),
              confirmed: appointment.category === "confirmed",
              confirmationUrl: link || undefined,
            });
            void sendTucxaAppointmentAuditEmail({
              event: appointment.category === "confirmed"
                ? "Lembrete manual de presença confirmada enviado"
                : "Lembrete manual com link de confirmação enviado",
              consulenteName: appointment.consulenteName,
              appointmentDate: appointment.appointmentDate,
              entityName: appointment.entityName,
              message,
            });
          }
        }

        if (dispatchTypes.includes("pizza") && !appointment.pizzaSentAt) {
          const pizzaDispatch = await sendTucxaAppointmentWhatsapp({
            kind: "pizza",
            fullName: firstTwoPersonNames(appointment.consulenteName),
            recipientName: appointment.recipientName,
            whatsapp: appointment.whatsapp,
            appointmentDate: appointment.appointmentDate,
            entityName: appointment.entityName,
            appointmentOrder: communicationOrder(settings.serviceOrderMode, appointment.order),
          });
          await upsertManualDispatchLog({
            organizationId: context.organizationId,
            appointmentId: appointment.id,
            personId: appointment.personId,
            notificationType: MANUAL_PIZZA_TYPE,
            sent: pizzaDispatch.sent,
            provider: pizzaDispatch.provider,
            subscriberId: pizzaDispatch.subscriberId,
            error: pizzaDispatch.error,
          });
          pizza = pizzaDispatch.sent ? "sent" : "failed";
          if (!pizzaDispatch.sent) {
            errors.push(pizzaDispatch.error || "Falha ao enviar a mensagem beneficente das pizzas.");
          } else {
            void sendTucxaAppointmentAuditEmail({
              event: "Mensagem beneficente das pizzas enviada",
              consulenteName: appointment.consulenteName,
              appointmentDate: appointment.appointmentDate,
              entityName: appointment.entityName,
              message: appointmentBeneficentPizzaMessage({ appointmentDate: appointment.appointmentDate }),
            });
          }
        }

        if (dispatchTypes.includes("christmas_basket") && !appointment.christmasBasketSentAt) {
          const basketDispatch = await sendTucxaAppointmentWhatsapp({
            kind: "christmas_basket",
            fullName: firstTwoPersonNames(appointment.consulenteName),
            recipientName: appointment.recipientName,
            whatsapp: appointment.whatsapp,
            appointmentDate: appointment.appointmentDate,
            entityName: appointment.entityName,
            appointmentOrder: communicationOrder(settings.serviceOrderMode, appointment.order),
          });
          await upsertManualDispatchLog({
            organizationId: context.organizationId,
            appointmentId: appointment.id,
            personId: appointment.personId,
            notificationType: MANUAL_CHRISTMAS_BASKET_TYPE,
            sent: basketDispatch.sent,
            provider: basketDispatch.provider,
            subscriberId: basketDispatch.subscriberId,
            error: basketDispatch.error,
          });
          christmasBasket = basketDispatch.sent ? "sent" : "failed";
          if (!basketDispatch.sent) {
            errors.push(basketDispatch.error || "Falha ao enviar a mensagem da Cesta de Natal.");
          } else {
            void sendTucxaAppointmentAuditEmail({
              event: "Divulgação da Cesta de Natal enviada",
              consulenteName: appointment.consulenteName,
              appointmentDate: appointment.appointmentDate,
              entityName: appointment.entityName,
              message: appointmentChristmasBasketMessage({ appointmentDate: appointment.appointmentDate }),
            });
          }
        }

        results.push({
          appointmentId: appointment.id,
          consulenteName: appointment.consulenteName,
          reminder,
          confirmationLink,
          pizza,
          christmasBasket,
          errors,
        });
      }

      const appointments = await loadManualDispatchAppointments(context.organizationId, appointmentDate);
      return NextResponse.json({ ok: true, date: appointmentDate, results, appointments });
    }

    if (action === "entity-overview") {
      const availability = await loadEntityAvailableDatesIndex(
        context.organizationId,
        settings.daysAhead,
        settings.confirmationCutoff,
        canAuthorizeExcess,
      );
      const { data: entities, error: entityError } = await supabaseAdmin
        .from("oh_spiritual_entities")
        .select("id,name")
        .eq("organization_id", context.organizationId)
        .eq("active", true)
        .eq("appointment_enabled", true)
        .order("name");
      if (entityError) throw entityError;

      return NextResponse.json({
        ok: true,
        entities: (entities ?? []).map((entity) => {
          const entityId = asText(entity.id);
          const next = availability.get(entityId)?.[0] ?? null;
          return {
            entityId,
            name: asText(entity.name),
            nextDate: next?.date ?? "",
            nextLabel: next?.label ?? "",
            available: next?.available ?? 0,
            capacity: next?.capacity ?? 0,
          };
        }),
      });
    }

    if (action === "entity-available-dates") {
      const entityId = asText(body.entityId);
      if (!entityId) {
        return NextResponse.json({ error: "Informe a Entidade.", requestId: code }, { status: 400 });
      }
      const availability = await loadEntityAvailableDatesIndex(
        context.organizationId,
        settings.daysAhead,
        settings.confirmationCutoff,
        canAuthorizeExcess,
      );
      return NextResponse.json({
        ok: true,
        entityId,
        dates: availability.get(entityId) ?? [],
      });
    }

    if (action === "next-available-date") {
      const entityId = asText(body.entityId);
      if (!entityId) {
        return NextResponse.json({ error: "Informe a Entidade.", requestId: code }, { status: 400 });
      }

      const dates = await loadPilotDates(context.organizationId, settings.daysAhead);
      for (const date of dates) {
        const dayEntities = await loadPilotDay(context.organizationId, date.date);
        const entity = dayEntities.find((item) => item.id === entityId);
        if (!entity || !entity.isAvailable || (!canAuthorizeExcess && entity.available < 1)) continue;
        return NextResponse.json({
          ok: true,
          date: date.date,
          label: date.label,
          entity: {
            id: entity.id,
            name: entity.name,
            available: entity.available,
            capacity: entity.capacity,
          },
        });
      }

      return NextResponse.json({ error: "Não encontramos uma próxima data com vaga para esta Entidade no período disponível.", requestId: code }, { status: 404 });
    }

    if (action === "list-link-requests") {
      const { data: requests, error: requestError } = await supabaseAdmin.from("oh_tucxa_link_requests")
        .select("id,requester_person_id,requested_name,requested_whatsapp,relationship,first_time,usual_entity,status,created_at")
        .eq("organization_id", context.organizationId).eq("status", "pending")
        .order("created_at", { ascending: true }).limit(50);
      if (requestError) throw requestError;
      return NextResponse.json({ ok: true, requests: requests || [] });
    }
    if (action === "resolve-link-request") {
      const id = asText(body.requestId);
      const status = asText(body.status);
      if (!/^[0-9a-f-]{36}$/i.test(id) || !["reviewed", "resolved", "rejected"].includes(status))
        return NextResponse.json({ error: "Pedido ou situação inválidos." }, { status: 400 });
      const { data: updated, error: updateError } = await supabaseAdmin.from("oh_tucxa_link_requests")
        .update({ status, updated_at: new Date().toISOString() }).eq("organization_id", context.organizationId)
        .eq("id", id).eq("status", "pending").select("id").maybeSingle();
      if (updateError) throw updateError;
      if (!updated?.id) return NextResponse.json({ error: "Solicitação pendente não localizada." }, { status: 404 });
      return NextResponse.json({ ok: true });
    }
    // AG28: somente a Recepção pode administrar vínculos. Não gera login em nome de terceiros.
    if (action === "lookup-linked-whatsapp") {
      const phone = normalizeBrazilPhone(body.whatsapp);
      if (!/^\d{11}$/.test(phone)) return NextResponse.json({ error: "Informe o WhatsApp com DDD (11 digitos)." }, { status: 400 });
      const variants = [phone, `55${phone}`];
      const [{ data: direct, error: directError }, { data: normalized, error: normalizedError }] = await Promise.all([
        supabaseAdmin.from("oh_people").select("id,full_name,whatsapp,normalized_whatsapp,active").eq("organization_id", context.organizationId).eq("active", true).in("whatsapp", variants).limit(10),
        supabaseAdmin.from("oh_people").select("id,full_name,whatsapp,normalized_whatsapp,active").eq("organization_id", context.organizationId).eq("active", true).in("normalized_whatsapp", variants).limit(10),
      ]);
      if (directError || normalizedError) throw directError || normalizedError;
      const matches = [...new Map([...(direct ?? []), ...(normalized ?? [])]
        .filter((person) => normalizeBrazilPhone(person.normalized_whatsapp || person.whatsapp) === phone)
        .map((person) => [person.id, person])).values()];
      if (matches.length > 1) return NextResponse.json({ error: "Existem cadastros duplicados para esse WhatsApp. Solicite conciliacao antes de vincular." }, { status: 409 });
      const person = matches[0];
      if (!person) return NextResponse.json({ ok: true, found: false, whatsapp: phone });
      const preferences = await loadPilotPersonPreferences(context.organizationId, person.id);
      const { data: usual, error: usualError } = preferences.defaultEntityId
        ? await supabaseAdmin.from("oh_spiritual_entities").select("name").eq("organization_id", context.organizationId).eq("id", preferences.defaultEntityId).maybeSingle()
        : { data: null, error: null };
      if (usualError) throw usualError;
      return NextResponse.json({ ok: true, found: true, person: {
        id: person.id, fullName: person.full_name, whatsapp: phone,
        defaultEntityId: preferences.defaultEntityId, defaultEntityName: usual?.name || "",
        declaredFirstTime: preferences.declaredFirstTime,
      } });
    }
    async function checkDay(org:string,id:string,date:string,entityIds:string[]){
      const rows=await supabaseAdmin.from("oh_consulente_appointments").select("entity_id")
        .eq("organization_id",org).eq("person_id",id).eq("appointment_date",date)
        .in("status",["solicitado","confirmado","aprovado","presente","concluido"]);
      if(rows.error)throw rows.error;
      const ids=[...new Set([...entityIds,...rows.data.map(r=>asText(r.entity_id))].filter(Boolean))];
      const all=await supabaseAdmin.from("oh_spiritual_entities").select("id,name,pilot_allows_same_day_booking")
        .eq("organization_id",org).in("id",ids);
      if(all.error)throw all.error;
      const rule=(key:string)=>{
        const e=all.data.find(item=>item.id===key);
        return {id:key,name:asText(e?.name)||"entidade anterior",allows:e?.pilot_allows_same_day_booking===true};
      };
      return {prior:rows.data.map(r=>rule(asText(r.entity_id))),rule};
    }
    if(action==="ag49-options"){
      const owner=asText(body.owner), id=asText(body.personId), date=asText(body.date);
      const link=(await loadRelatedConsulentes(context.organizationId,owner)).find(p=>p.active && p.relationshipId && p.relatedPersonId===id);
      if(!link || !(await loadPilotDates(context.organizationId,settings.daysAhead)).some(d=>d.date===date))
        return NextResponse.json({error:"Confira o vínculo e a data selecionada."},{status:409});
      const bookingRule=await resolvePilotConsulenteBookingRule(context.organizationId,id);
      const day=(await loadPilotDay(context.organizationId,date)).filter(e=>e.isAvailable && (bookingRule.mode!=="first_time_only"||(isPilotFirstTimeEntity(e) && (!bookingRule.defaultEntityId || e.id===bookingRule.defaultEntityId))));
      if(!day.length)return NextResponse.json({entities:[],prior:[]});
      const {prior,rule}=await checkDay(context.organizationId,id,date,day.map(e=>e.id));
      return NextResponse.json({prior,entities:day.map(e=>({...rule(e.id),available:e.available}))});
    }
    if(action==="ag49-links"){
      const owner=asText(body.owner), targets=Array.isArray(body.targets)?body.targets.map(asRecord):[];
      const peers=Array.isArray(body.peers)?[...new Set(body.peers.map(asText))]:[];
      const eligible=new Set((await loadAg66LinkDirectory(context.organizationId,context.excessRole === "recepcao")).map(p=>p.id));
      if(!eligible.has(owner)||!targets.length||targets.some(t=>!eligible.has(asText(t.id))||!asText(t.label)||asText(t.label).length>80))
        return NextResponse.json({error:"Confira as pessoas e indique o vínculo de cada uma."},{status:400});
      const {error}=await supabaseAdmin.rpc("oh_tucxa_ag49_links",{p_org:context.organizationId,p_actor:context.personId,p_owner:owner,p_targets:targets,p_peers:peers,p_mutual:body.mutual===true});
      if(error)return NextResponse.json({error:"Vínculos não gravados. Atualize os cadastros e confira as autorizações."},{status:409});
      return NextResponse.json({ok:true});
    }
    if (action === "ag48-views") {
      const size=body.linkPageSize??10;
      if(!validSize(size))return NextResponse.json({error:"Informe de 1 a 100 pessoas por página."},{status:400});
      await savePilotPersonPreferences(context.organizationId,context.personId,{
        linkPageSize:size, showViews: body.showViews === true, showLetters: body.showLetters === true, paginateLinks: body.paginateLinks !== false,
      });
      return NextResponse.json({ok:true});
    }
    if (action === "ag48-directory") {
      const people = await loadAg66LinkDirectory(context.organizationId,context.excessRole === "recepcao");
      return NextResponse.json({ok:true,people});
    }
    if (action === "ag48-links") {
      const people = await loadRelatedConsulentes(context.organizationId,asText(body.ownerPersonId),true);
      return NextResponse.json({ok:true,links:people.filter(p=>p.active && p.relationshipId && p.relatedPersonId)
        .map(p=>({id:p.relatedPersonId,fullName:p.fullName,whatsapp:p.whatsapp,relationship:p.relationship}))});
    }
    if (action === "manage-linked-person") {
      const ownerId = asText(body.ownerPersonId);
      const relationshipId = asText(body.relationshipId);
      const operation = asText(body.operation) || "save";
      if (!/^[0-9a-f-]{36}$/i.test(ownerId)) return NextResponse.json({ error: "Contato responsável inválido." }, { status: 400 });
      const { data: owner, error: ownerError } = await supabaseAdmin.from("oh_people")
        .select("id,whatsapp,active").eq("organization_id", context.organizationId).eq("id", ownerId).maybeSingle();
      if (ownerError) throw ownerError;
      if (!owner?.id || owner.active === false) return NextResponse.json({ error: "Responsável não localizado." }, { status: 404 });
      if (operation === "delete") {
        if (!/^[0-9a-f-]{36}$/i.test(relationshipId)) return NextResponse.json({ error: "Selecione o vínculo a excluir." }, { status: 400 });
        // AG29: exclusao efetiva e reciproca em uma transacao do banco.
        const { data: deletedCount, error: deleteError } = await supabaseAdmin.rpc("oh_tucxa_ag29_delete_relationship", {
          p_organization_id: context.organizationId, p_owner_person_id: ownerId, p_relationship_id: relationshipId,
        });
        if (deleteError) { const message=ag62Message(deleteError.message, deleteError.details); if(message)return NextResponse.json({error:message},{status:409}); throw deleteError; }
        if (!deletedCount) return NextResponse.json({ error: "Vínculo não encontrado." }, { status: 404 });
        return NextResponse.json({ ok: true, relatedConsulentes: await loadRelatedConsulentes(context.organizationId, ownerId) });
      }
      if (operation === "set-active") {
        if (!relationshipId) return NextResponse.json({ error: "Escolha vínculo cadastrado." }, { status: 400 });
        if (body.active !== true) {
          const { data: link, error: lookupError } = await supabaseAdmin.from("oh_tucxa_consulente_relationships")
            .select("id,related_person_id").eq("organization_id",context.organizationId).eq("owner_person_id",ownerId).eq("id",relationshipId).maybeSingle();
          if (lookupError) throw lookupError;
          if (!link?.id) return NextResponse.json({error:"Vínculo não encontrado."},{status:404});
          if (link.related_person_id) {
            const { error: unlinkError }=await supabaseAdmin.rpc("oh_tucxa_ag48_link", {
              p_org:context.organizationId,p_actor:context.personId,p_owner:ownerId,p_target:link.related_person_id,
              p_relation:"Desvincular",p_peers:[],p_active:false,
            });
            if(unlinkError)return NextResponse.json({error:ag62Message(unlinkError.message, unlinkError.details)||"Não foi possível desvincular. Atualize a lista."},{status:409});
            return NextResponse.json({ok:true,relatedConsulentes:await loadRelatedConsulentes(context.organizationId,ownerId)});
          }
        }
        const { data: updated, error: updateError } = await supabaseAdmin.from("oh_tucxa_consulente_relationships")
          .update({ active: body.active === true, updated_at: new Date().toISOString() })
          .eq("organization_id", context.organizationId).eq("owner_person_id", ownerId).eq("id", relationshipId)
          .select("id").maybeSingle();
        if (updateError) { const message=ag62Message(updateError.message, updateError.details); if(message)return NextResponse.json({error:message},{status:409}); throw updateError; }
        if (!updated?.id) return NextResponse.json({ error: "Vínculo não encontrado." }, { status: 404 });
        const { data: original, error: originalError } = await supabaseAdmin.from("oh_tucxa_consulente_relationships")
          .select("related_person_id").eq("organization_id", context.organizationId).eq("id", relationshipId).maybeSingle();
        if (originalError) throw originalError;
        if (original?.related_person_id) {
          // Ação recíproca: não deixar o outro lado ativo após inativação/exclusão.
          const { error: mirrorError } = await supabaseAdmin.from("oh_tucxa_consulente_relationships")
            .update({ active: body.active === true, updated_at: new Date().toISOString() })
            .eq("organization_id", context.organizationId).eq("owner_person_id", original.related_person_id)
            .eq("related_person_id", ownerId);
          if (mirrorError) console.error("[TUCXA AG28 vínculo recíproco]", mirrorError);
        }
        return NextResponse.json({ ok: true, relatedConsulentes: await loadRelatedConsulentes(context.organizationId, ownerId) });
      }
      const requestedName = asText(body.fullName).replace(/\s+/g, " ");
      const relationship = asText(body.relationship);
      const phoneRaw = asText(body.whatsapp);
      const phone = phoneRaw ? normalizeBrazilPhone(phoneRaw) : "";
      if (!relationship || relationship.length > 80 || (phoneRaw && !/^\d{11}$/.test(phone)))
        return NextResponse.json({ error: "Informe relação e WhatsApp válido com DDD, quando houver." }, { status: 400 });
      const personIdInput = asText(body.relatedPersonId);
      let targetId = personIdInput;
      let targetName = requestedName;
      if (relationshipId) {
        const { data: existing, error: linkLookupError } = await supabaseAdmin.from("oh_tucxa_consulente_relationships")
          .select("id,related_person_id,related_name").eq("organization_id", context.organizationId)
          .eq("owner_person_id", ownerId).eq("id", relationshipId).maybeSingle();
        if (linkLookupError) throw linkLookupError;
        if (!existing?.id) return NextResponse.json({ error: "Vínculo não encontrado." }, { status: 404 });
        targetId = asText(existing.related_person_id);
      }
      if (!targetId && phone) {
        const variants = [phone, `55${phone}`];
        const [{ data: a, error: ea }, { data: b, error: eb }] = await Promise.all([
          supabaseAdmin.from("oh_people").select("id,full_name,whatsapp,normalized_whatsapp").eq("organization_id", context.organizationId).eq("active", true).in("whatsapp", variants).limit(5),
          supabaseAdmin.from("oh_people").select("id,full_name,whatsapp,normalized_whatsapp").eq("organization_id", context.organizationId).eq("active", true).in("normalized_whatsapp", variants).limit(5),
        ]);
        if (ea || eb) throw ea || eb;
        const matches = [...new Map([...(a || []), ...(b || [])].filter((p) => normalizeBrazilPhone(p.whatsapp || p.normalized_whatsapp) === phone)
          .map((p) => [asText(p.id), p])).values()];
        if (matches.length > 1) return NextResponse.json({ error: "Número corresponde a cadastros duplicados. Concilie primeiro." }, { status: 409 });
        if (matches.length) { targetId = asText(matches[0].id); targetName = asText(matches[0].full_name); }
      }
      if (targetId === ownerId) return NextResponse.json({ error: "Não é possível vincular o próprio cadastro." }, { status: 409 });
      if (!targetId && (requestedName.length < 3 || requestedName.length > 160 || /\p{N}/u.test(requestedName)))
        return NextResponse.json({ error: "Informe o nome completo da pessoa." }, { status: 400 });
      if(operation==="ag48-unlink" && !targetId) return NextResponse.json({error:"Pessoa obrigatória."},{status:400});
      if(operation==="ag48-link" && !personIdInput && targetId) return NextResponse.json({error:"Celular já cadastrado. Localize e selecione a pessoa."},{status:409});
      if(operation==="ag48-link" && !targetId && !/^\S+\s+\S+/.test(requestedName)) return NextResponse.json({error:"Informe nome e sobrenome."},{status:400});
      if (!targetId) {
        const visit=ag62Visit(body);
        if(!visit)return NextResponse.json({error:AG62_VISIT_ERROR},{status:400});
        if(body.privacyAccepted!==true)return NextResponse.json({error:"Confirme a ciência do Aviso de Privacidade da pessoa antes de cadastrar."},{status:400});
        const peers=Array.isArray(body.peers)?[...new Set(body.peers.map(asText))]:[];
        const {data,error}=await supabaseAdmin.rpc("oh_ag62_create_linked",{
          p_org:context.organizationId,p_actor:context.personId,p_owner:ownerId,p_name:targetName,p_phone:phone,
          p_relation:relationship,p_peers:peers,p_first:visit.firstTime,p_entity:visit.defaultEntityId
        });
        if(error)return NextResponse.json({error:ag62Message(error.message)||(error.message.includes("AG57_PHONE_OCCUPIED")?"WhatsApp já cadastrado. Localize a pessoa.":error.message.includes("AG57_NAME_REVIEW")?"Já existe pessoa com este nome neste vínculo. Revise antes de cadastrar.":"Não foi possível cadastrar e vincular. Confira os dados e atualize a lista.")},{status:409});
        return NextResponse.json({ok:true,personId:data,relatedConsulentes:await loadRelatedConsulentes(context.organizationId,ownerId)});
      }
      const { data: person, error: personError } = await supabaseAdmin.from("oh_people")
        .select("id,full_name,whatsapp,active").eq("organization_id", context.organizationId).eq("id", targetId).maybeSingle();
      if (personError) throw personError;
      if (!person?.id || person.active === false) return NextResponse.json({ error: "Pessoa vinculada não está ativa." }, { status: 409 });
      if (phone && normalizeBrazilPhone(person.whatsapp) !== phone) {
        return NextResponse.json({ error: "WhatsApp informado nao corresponde a pessoa selecionada." }, { status: 409 });
      }
      targetName = asText(person.full_name);
      if (operation === "ag48-link" || operation === "ag48-unlink") {
        const peers = Array.isArray(body.peers) ? [...new Set(body.peers.map(asText))] : [];
        const {error: linkError}=await supabaseAdmin.rpc("oh_tucxa_ag48_link",{
          p_org:context.organizationId,p_actor:context.personId,p_owner:ownerId,p_target:targetId,
          p_relation:relationship,p_peers:peers,p_active:operation==="ag48-link",
        });
        if(linkError) return NextResponse.json({error:ag62Message(linkError.message, linkError.details || targetName) || "Não foi possível atualizar os vínculos. Atualize a lista antes de repetir. Se cadastrou uma pessoa, procure-a pelo nome."},{status:409});
        return NextResponse.json({ok:true});
      }
      const updatePayload = { related_person_id: targetId, related_name: targetName, relationship,
        active: true, approval_status: "booking_only", updated_at: new Date().toISOString() };
      const { data: persisted, error: persistError } = relationshipId
        ? await supabaseAdmin.from("oh_tucxa_consulente_relationships").update(updatePayload)
            .eq("organization_id", context.organizationId).eq("owner_person_id", ownerId).eq("id", relationshipId).select("id").maybeSingle()
        : await supabaseAdmin.from("oh_tucxa_consulente_relationships").insert({ ...updatePayload,
            organization_id: context.organizationId, owner_person_id: ownerId,
            created_by_person_id: context.personId }).select("id").maybeSingle();
      if (persistError || !persisted?.id) {
        return NextResponse.json({ error: ag62Message(persistError?.message || "") || "Não foi possível salvar o vínculo. Confirme se já existe um vínculo com esse nome." }, { status: 409 });
      }
      return NextResponse.json({ ok: true, relatedConsulentes: await loadRelatedConsulentes(context.organizationId, ownerId) });
    }

    // Ajuste 84: cria identidade individual sem WhatsApp proprio, usando o
    // contato existente exclusivamente para notificacoes. O nome nao e chave.
    // A Recepcao confirma a criacao separadamente antes de reservar a vaga.
    if (action === "register-dependent") {
      return NextResponse.json({error:"Utilize o cadastro assistido ou Vincular/Desvincular para informar a primeira visita e o responsável."},{status:409});
    }

    if (action === "book" || action === "ag48-batch") {
      const batch = action === "ag48-batch";
      type Result = {appointment_id?:string;confirmed_order?:number;confirmed_capacity?:number;confirmed_status?:string};
      const prepare = async (body:Record<string,unknown>) => {
      bookingStep = "validacao-pre-reserva";
      const targetPersonId = asText(body.targetPersonId);
      const entityId = asText(body.entityId);
      const appointmentDate = asText(body.appointmentDate);
      const notes = asText(body.notes);
      if (!targetPersonId || !entityId || !appointmentDate) {
        return NextResponse.json({ error: "Informe a pessoa, a data e a Entidade.", requestId: code }, { status: 400 });
      }

      // O cutoff limita a confirmação do Consulente, não a criação pela Recepção.
      // Se a Recepção agendar após o horário, a reserva continua válida e pendente;
      // a política de cancelamento automático é controlada separadamente.
      const deadline = confirmationDeadlineIso(appointmentDate, settings.confirmationCutoff);

      const { data: person, error: personError } = await supabaseAdmin
        .from("oh_people")
        .select("id, full_name, whatsapp, email, notification_email, active")
        .eq("organization_id", context.organizationId)
        .eq("id", targetPersonId)
        .eq("active", true)
        .maybeSingle();
      if (personError) throw personError;
      if (!person?.id) return NextResponse.json({ error: "Cadastro do Filho de Fora/Consulente não localizado.", requestId: code }, { status: 404 });

      const contactMode = asText(body.contactMode) === "alternate" ? "alternate" : "consulente";
      const eligibilityIndex = await loadPilotConsulenteEligibilityIndex(context.organizationId);
      if (contactMode !== "alternate") {
        const eligibilityReason = pilotConsulenteEligibilityReason(
          eligibilityIndex,
          asText(person.id),
          person.whatsapp,
        );
        if (eligibilityReason) {
          return NextResponse.json({ error: eligibilityReason, requestId: code }, { status: 409 });
        }
      }

      const requestedRelatedPersonId = contactMode === "alternate" ? asText(body.relatedPersonId) : "";
      const requestedRelationshipId = contactMode === "alternate" ? asText(body.relatedRelationshipId) : "";
      const requestedHistoryAppointmentId = contactMode === "alternate" ? asText(body.relatedHistoryAppointmentId) : "";
      let selectedRelatedOption: Awaited<ReturnType<typeof loadRelatedConsulentes>>[number] | null = null;
      let relatedPerson: { id: string; full_name: string; whatsapp: string; email: string } | null = null;

      if (requestedRelatedPersonId || requestedRelationshipId || requestedHistoryAppointmentId) {
        const relatedOptions = await loadRelatedConsulentes(context.organizationId, person.id);
        const allowedRelated = relatedOptions.find((item) => (
          (requestedRelationshipId && item.relationshipId === requestedRelationshipId)
          || (requestedHistoryAppointmentId && item.historyAppointmentId === requestedHistoryAppointmentId)
          || (
            !requestedRelationshipId
            && !requestedHistoryAppointmentId
            && requestedRelatedPersonId
            && item.relatedPersonId === requestedRelatedPersonId
          )
        ));
        if (!allowedRelated?.active || (requestedRelatedPersonId && allowedRelated.relatedPersonId !== requestedRelatedPersonId)) {
          return NextResponse.json({ error: "A pessoa escolhida não está vinculada a este contato responsável.", requestId: code }, { status: 409 });
        }

        selectedRelatedOption = allowedRelated;
        if (allowedRelated.relatedPersonId) {
          const { data: relatedRow, error: relatedError } = await supabaseAdmin
            .from("oh_people")
            .select("id,full_name,whatsapp,normalized_whatsapp,notification_email")
            .eq("organization_id", context.organizationId)
            .eq("id", allowedRelated.relatedPersonId)
            .eq("active", true)
            .maybeSingle();
          if (relatedError) throw relatedError;
          if (!relatedRow?.id) {
            return NextResponse.json({ error: "O cadastro da pessoa vinculada não está mais ativo.", requestId: code }, { status: 409 });
          }
          const relatedEligibilityReason = pilotConsulenteEligibilityReason(
            eligibilityIndex,
            asText(relatedRow.id),
            relatedRow.normalized_whatsapp || relatedRow.whatsapp,
          );
          if (relatedEligibilityReason) {
            return NextResponse.json({ error: relatedEligibilityReason, requestId: code }, { status: 409 });
          }
          relatedPerson = {
            id: asText(relatedRow.id),
            full_name: asText(relatedRow.full_name),
            whatsapp: normalizeBrazilPhone(relatedRow.normalized_whatsapp || relatedRow.whatsapp),
            email: asText(relatedRow.notification_email),
          };
        }
      }

      const attendedPersonId = contactMode === "alternate" ? (relatedPerson?.id || "") : person.id;
      const attendedPersonName = contactMode === "alternate"
        ? (asText(relatedPerson?.full_name) || selectedRelatedOption?.fullName || asText(body.contactName) || "Esta pessoa")
        : (asText(person.full_name) || "Este Consulente");
      if(attendedPersonId){
        const {prior,rule}=await checkDay(context.organizationId,attendedPersonId,appointmentDate,[entityId]);
        const reason=conflict(attendedPersonName,appointmentDate,prior,entityId,rule(entityId).allows);
        if(reason)return NextResponse.json({error:reason},{status:409});
      }
      const personBookingRule = attendedPersonId
        ? await resolvePilotConsulenteBookingRule(context.organizationId, attendedPersonId)
        : null;
      const personPreferences = await loadPilotPersonPreferences(context.organizationId, person.id);
      const dayEntities = await loadPilotDay(context.organizationId, appointmentDate);
      if(personBookingRule?.mode==="first_time_only" && (!isPilotFirstTimeEntity(dayEntities.find(e=>e.id===entityId)) || (!!personBookingRule.defaultEntityId && entityId!==personBookingRule.defaultEntityId)))return NextResponse.json({error:AG66_FIRST_BOOKING},{status:409});

      if (contactMode !== "alternate" && personBookingRule?.mode === "default_entity" && !personPreferences.allowDifferentEntity) {
        const requiredEntity = dayEntities.find((item) => item.id === personBookingRule.defaultEntityId);
        const { data: defaultEntityRow, error: defaultEntityError } = await supabaseAdmin
          .from("oh_spiritual_entities")
          .select("id,name")
          .eq("organization_id", context.organizationId)
          .eq("id", personBookingRule.defaultEntityId)
          .maybeSingle();
        if (defaultEntityError) throw defaultEntityError;

        const defaultEntityName = asText(defaultEntityRow?.name) || "a Entidade padrão cadastrada";
        const selectedEntity = dayEntities.find((item) => item.id === entityId);
        const selectedIsPasse = /passe/i.test(asText(selectedEntity?.name));
        const defaultUnavailable = !requiredEntity || !requiredEntity.isAvailable || requiredEntity.available < 1;

        if (defaultUnavailable && !selectedIsPasse && !(canAuthorizeExcess && requiredEntity?.isAvailable && entityId === personBookingRule.defaultEntityId)) {
          return NextResponse.json(
            {
              error: `${asText(person.full_name) || "Este Consulente"} possui ${defaultEntityName} como Entidade padrão, mas ela não atende ou não possui vaga nesta data. Se houver vaga, a Recepção pode selecionar Passe.`,
              requestId: code,
            },
            { status: 409 },
          );
        }

        if (!defaultUnavailable && entityId !== personBookingRule.defaultEntityId) {
          return NextResponse.json(
            {
              error: `${asText(person.full_name) || "Este Consulente"} possui ${defaultEntityName} como Entidade padrão e não está autorizado a escolher outra Entidade.`,
              requestId: code,
            },
            { status: 409 },
          );
        }
      }

      if (
        contactMode === "alternate"
        && personBookingRule?.mode !== "first_time_only"
        && selectedRelatedOption?.defaultEntityId
        && selectedRelatedOption.allowDifferentEntity === false
      ) {
        const requiredEntity = dayEntities.find((item) => item.id === selectedRelatedOption!.defaultEntityId);
        const selectedEntity = dayEntities.find((item) => item.id === entityId);
        const selectedIsPasse = /passe/i.test(asText(selectedEntity?.name));
        const defaultUnavailable = !requiredEntity || !requiredEntity.isAvailable || requiredEntity.available < 1;
        const defaultEntityName = selectedRelatedOption.defaultEntityName || "a Entidade padrão cadastrada";

        if (defaultUnavailable && !selectedIsPasse && !(canAuthorizeExcess && requiredEntity?.isAvailable && entityId === selectedRelatedOption.defaultEntityId)) {
          return NextResponse.json(
            {
              error: `${selectedRelatedOption.fullName} possui ${defaultEntityName} como Entidade padrão, mas ela não atende ou não possui vaga nesta data. Se houver vaga, a Recepção pode selecionar Passe.`,
              requestId: code,
            },
            { status: 409 },
          );
        }

        if (!defaultUnavailable && entityId !== selectedRelatedOption.defaultEntityId) {
          return NextResponse.json(
            {
              error: `${selectedRelatedOption.fullName} possui ${defaultEntityName} como Entidade padrão e não está autorizado(a) a escolher outra Entidade.`,
              requestId: code,
            },
            { status: 409 },
          );
        }
      }

      const entity = dayEntities.find((item) => item.id === entityId);
      if (!entity) return NextResponse.json({ error: "A Entidade escolhida não está prevista para esta data.", requestId: code }, { status: 409 });
      if (!entity.isAvailable) return NextResponse.json({ error: entity.suspendedReason || "Atendimento suspenso para esta Entidade.", requestId: code }, { status: 409 });
      if (entity.available < 1 && !canAuthorizeExcess) return NextResponse.json({ error: "Não há vagas disponíveis para esta Entidade nesta data.", requestId: code }, { status: 409 });

      const firstTimeBooking = isPilotFirstTimeEntity(entity);
      if (firstTimeBooking && contactMode === "alternate" && !relatedPerson?.id) {
        return NextResponse.json({
          error: "Para Primeira Vez, selecione um dependente com cadastro individual, mesmo que não tenha WhatsApp próprio. O WhatsApp pode ser o do responsável; o cadastro individual evita repetir o atendimento. Cadastre e vincule a pessoa antes de agendar.",
          requestId: code,
        }, { status: 409 });
      }
      if (
        firstTimeBooking
        && attendedPersonId
        && await personHasUsedPilotFirstTimeEntity(context.organizationId, attendedPersonId)
      ) {
        return NextResponse.json({
          error: `${attendedPersonName} já possui um atendimento de Primeira Vez registrado e não pode ser agendado novamente nesta Entidade.`,
          requestId: code,
        }, { status: 409 });
      }

      const token = createConfirmationToken();
      const tokenHash = confirmationTokenHash(token);
      const actualEmail = asText(person.notification_email) || (asText(person.email).endsWith("@organizacao-em-harmonia.local") ? "" : asText(person.email));
      const ownPhone = normalizeBrazilPhone(person.whatsapp);
      const alternateContactName = selectedRelatedOption?.fullName || asText(body.contactName);
      const alternateContactRelationship = selectedRelatedOption?.relationship || asText(body.contactRelationship);
      if (contactMode === "alternate" && (!alternateContactName || /\p{N}/u.test(alternateContactName) || !alternateContactRelationship)) {
        return NextResponse.json({ error: "Informe o nome e o parentesco/vínculo da pessoa para quem o agendamento será realizado.", requestId: code }, { status: 400 });
      }

      if (contactMode === "alternate" && !selectedRelatedOption && alternateContactName) {
        const knownRelated = await loadRelatedConsulentes(context.organizationId, person.id);
        const duplicatedSnapshot = knownRelated.find((item) => (
          normalizeSearchText(item.fullName) === normalizeSearchText(alternateContactName)
        ));
        if (duplicatedSnapshot) {
          return NextResponse.json({
            error: `${firstTwoPersonNames(duplicatedSnapshot.fullName)} já está vinculada a este contato. Escolha a pessoa na lista em vez de cadastrá-la novamente pelo nome.`,
            requestId: code,
          }, { status: 409 });
        }
      }

      if (contactMode==="alternate" && ownPhone.length !== 11) {
        return NextResponse.json({ error: "O Consulente já cadastrado precisa possuir um WhatsApp válido para receber as informações do agendamento.", requestId: code }, { status: 400 });
      }

      const appointmentPersonName = contactMode === "alternate"
        ? (asText(relatedPerson?.full_name) || alternateContactName)
        : (asText(person.full_name) || "Consulente");
      const recipient=attendedPersonId ? await recipientFor(context.organizationId,attendedPersonId) : null;
      const notificationPhone=recipient?.phone || ownPhone;
      const notificationName=recipient?.recipient_name || asText(person.full_name) || "Consulente";
      const notificationType=recipient?.origin==="proprio"?"consulente":"alternate";
      // Esta RPC e a unica fonte de verdade transacional para a regra AG31.
      bookingStep = "rpc-reserva";
      const args = {
        ...excessArgs,
        p_organization_id: context.organizationId,
        // Quando a pessoa atendida já possui cadastro próprio e está vinculada
        // ao contato responsável, preservamos person_id. Para vínculos apenas
        // históricos (sem cadastro próprio), person_id permanece nulo.
        p_person_id: contactMode === "alternate" ? (relatedPerson?.id || null) : person.id,
        p_entity_id: entityId,
        p_appointment_date: appointmentDate,
        p_scheduled_by_person_id: context.personId,
        p_booking_channel: "recepcao_piloto",
        p_consulente_name: appointmentPersonName || "Filho de Fora/Consulente",
        p_whatsapp: notificationPhone || null,
        p_email: (contactMode === "alternate" && relatedPerson?.email ? relatedPerson.email : actualEmail) || null,
        p_notes: notes || null,
        p_confirmation_token_hash: tokenHash,
        p_confirmation_expires_at: deadline,
        p_appointment_time: settings.appointmentTime,
      };
      if(batch && (!attendedPersonId || (contactMode==="alternate" && !selectedRelatedOption?.relationshipId))) {
        return NextResponse.json({error:"Confirme o vínculo ativo antes de reservar em grupo."},{status:409});
      }
      const finish = async (reservation:Result) => {
      if (!reservation?.appointment_id) throw new Error("Reserva criada sem identificador.");
      // A partir daqui, a reserva ja pode existir mesmo que outro processamento falhe.
      bookedAppointmentId = reservation.appointment_id;
      bookingStep = "apos-reserva-atualizar-contato";

      if (!batch) {
      const { error: contactUpdateError } = await supabaseAdmin
        .from("oh_consulente_appointments")
        .update({
          source_contact_person_id: contactMode === "alternate" ? person.id : (recipient?.recipient_id || person.id),
          notification_contact_type: notificationType,
          notification_contact_name: notificationName,
          notification_contact_relationship: contactMode === "alternate" ? (alternateContactRelationship || null) : (notificationType === "alternate" ? "Responsável" : null),
          notification_contact_whatsapp: notificationPhone || null,
          updated_at: new Date().toISOString(),
        })
        .eq("organization_id", context.organizationId)
        .eq("id", reservation.appointment_id);
      if (contactUpdateError) throw contactUpdateError;
      }
      bookingStep = "apos-reserva-preferencias-e-vinculos";

      if (contactMode !== "alternate" && !firstTimeBooking) {
        // Ajuste 77: quando a Recepção registra uma pessoa sem Entidade padrão
        // e escolhe uma Entidade efetiva (não "Primeira Vez"), essa Entidade
        // passa a ser a padrão. Preferências válidas já existentes são preservadas.
        await ensurePilotDefaultEntityFromFirstAppointment(
          context.organizationId,
          person.id,
        );
      }

      if (attendedPersonId) {
        if (firstTimeBooking) {
          await markPilotFirstTimeAppointment(context.organizationId, reservation.appointment_id, {
            id: entity.id,
            name: entity.name.replace(/\s*\([^)]*\)\s*$/, "").trim() || "Primeira Vez",
          });
        } else {
          await closePreviousPilotFirstTimeIndicators(context.organizationId, attendedPersonId, reservation.appointment_id);
        }
      }

      if (contactMode === "alternate") {
        let effectiveDefaultEntityId = selectedRelatedOption?.defaultEntityId || (firstTimeBooking ? "" : entityId);
        const effectiveAllowDifferentEntity = selectedRelatedOption?.allowDifferentEntity !== false;
        const effectiveRelatedPersonId = relatedPerson?.id || selectedRelatedOption?.relatedPersonId || "";

        if (effectiveRelatedPersonId) {
          const relatedPreferences = await loadPilotPersonPreferences(
            context.organizationId,
            effectiveRelatedPersonId,
          );

          if (!relatedPreferences.defaultEntityId) {
            if (firstTimeBooking) {
              // Primeira Vez é acolhimento/triagem. Não cria uma nova Entidade
              // padrão, mas também não apaga um vínculo histórico já definido.
              effectiveDefaultEntityId = selectedRelatedOption?.defaultEntityId || "";
            } else if (selectedRelatedOption?.defaultEntityId) {
              // O histórico de pessoa vinculada é carregado em ordem crescente;
              // portanto este valor representa o primeiro agendamento conhecido.
              await savePilotPersonPreferences(context.organizationId, effectiveRelatedPersonId, {
                defaultEntityId: selectedRelatedOption.defaultEntityId,
                allowDifferentEntity: effectiveAllowDifferentEntity,
              });
              effectiveDefaultEntityId = selectedRelatedOption.defaultEntityId;
            } else {
              const derivedDefaultEntityId = await ensurePilotDefaultEntityFromFirstAppointment(
                context.organizationId,
                effectiveRelatedPersonId,
              );

              if (derivedDefaultEntityId) {
                effectiveDefaultEntityId = derivedDefaultEntityId;
              } else {
                await savePilotPersonPreferences(context.organizationId, effectiveRelatedPersonId, {
                  defaultEntityId: entityId,
                  allowDifferentEntity: effectiveAllowDifferentEntity,
                });
                effectiveDefaultEntityId = entityId;
              }
            }
          } else {
            effectiveDefaultEntityId = relatedPreferences.defaultEntityId;
          }
        }

        if(!batch) {
        const relationshipPayload = {
          related_person_id: effectiveRelatedPersonId || null,
          related_name: appointmentPersonName,
          relationship: alternateContactRelationship,
          default_entity_id: effectiveDefaultEntityId || null,
          allow_different_entity: effectiveAllowDifferentEntity,
          updated_at: new Date().toISOString(),
        };

        const relationshipResult = selectedRelatedOption?.relationshipId
          ? await supabaseAdmin
              .from("oh_tucxa_consulente_relationships")
              .update({default_entity_id:relationshipPayload.default_entity_id,allow_different_entity:relationshipPayload.allow_different_entity,updated_at:relationshipPayload.updated_at})
              .eq("organization_id", context.organizationId)
              .eq("owner_person_id", person.id)
              .eq("id", selectedRelatedOption.relationshipId)
          : await supabaseAdmin
              .from("oh_tucxa_consulente_relationships")
              .upsert({
                organization_id: context.organizationId,
                owner_person_id: person.id,
                ...relationshipPayload,
                created_by_person_id: context.personId,
              }, { onConflict: "organization_id,owner_person_id,related_name" });

        if (relationshipResult.error) console.error("[TUCXA vínculo de terceiro]", relationshipResult.error);
      }

      }
      const link = buildTucxaConfirmationUrl(token);
      bookingStep = "apos-reserva-avisos";
      // AG32: falha em aviso nao desfaz a reserva ja confirmada pelo banco.
      try {
        await sendNewBookingReceptionNotices({ organizationId: context.organizationId,
          appointmentId: reservation.appointment_id, fullName: appointmentPersonName,
          appointmentDate, entityName: entity.name, confirmationUrl: link, appointmentOrder: Number(reservation.confirmed_order) });
      } catch (noticeError) {
        const notice = asRecord(noticeError);
        console.error("[TUCXA AG32 aviso recepcao falhou apos reserva]", {
          requestId: code, appointmentId: reservation.appointment_id,
          code: asText(notice.code),
        });
      }
      bookingStep = "apos-reserva-whatsapp";
      const whatsappDispatch = notificationPhone
        ? await sendTucxaAppointmentWhatsapp({
            kind: "confirmation",
            fullName: firstTwoPersonNames(appointmentPersonName),
            recipientName: notificationName,
            whatsapp: notificationPhone,
            appointmentDate,
            entityName: entity.name,
            confirmationUrl: link,
            appointmentOrder: communicationOrder(settings.serviceOrderMode, reservation.confirmed_order),
            individualNotice: TUCXA_INDIVIDUAL_NOTICE,
          }).catch((dispatchError: unknown) => {
            const info = asRecord(dispatchError);
            console.error("[TUCXA AG32 WhatsApp falhou apos reserva]", {
              requestId: code, appointmentId: reservation.appointment_id,
              code: asText(info.code),
            });
            return { sent: false, provider: "disabled" as const, error: "Falha no envio automatico; utilize o link manual." };
          })
        : { sent: false, provider: "disabled" as const, error: "Telefone não informado." };

      if (!whatsappDispatch.sent) {
        console.warn("[TUCXA piloto BotConversa envio] confirmação automática não enviada", {
          appointmentId: reservation.appointment_id,
          provider: whatsappDispatch.provider,
          error: whatsappDispatch.error,
          steps: "steps" in whatsappDispatch ? whatsappDispatch.steps : undefined,
        });
      }

      if (whatsappDispatch.sent) {
        const { error: sentUpdateError } = await supabaseAdmin
          .from("oh_consulente_appointments")
          .update({ confirmation_sent_at: new Date().toISOString(), confirmation_channel: "whatsapp_botconversa", updated_at: new Date().toISOString() })
          .eq("organization_id", context.organizationId)
          .eq("id", reservation.appointment_id);
        if (sentUpdateError) console.error("[TUCXA piloto BotConversa status]", sentUpdateError);
      }

      if (whatsappDispatch.sent) {
        const message = appointmentConfirmationMessage({
          fullName: appointmentPersonName,
          appointmentDate,
          entityName: entity.name,
          order: communicationOrder(settings.serviceOrderMode, reservation.confirmed_order),
          confirmationUrl: link,
        });
        void sendTucxaAppointmentAuditEmail({
          event: "WhatsApp de confirmação enviado",
          consulenteName: appointmentPersonName,
          appointmentDate,
          entityName: entity.name,
          message,
        });
      }

      const emailSent = await sendAg59Email(context.organizationId, attendedPersonId, "confirmation", appointmentConfirmationMessage({
        fullName: appointmentPersonName, appointmentDate, entityName: entity.name,
        order: communicationOrder(settings.serviceOrderMode, reservation.confirmed_order), confirmationUrl: link,
      })).catch(() => false);

      return NextResponse.json({
        ok: true,
        appointment: {
          id: reservation.appointment_id,
          personName: appointmentPersonName,
          appointmentDate,
          appointmentTime: settings.appointmentTime,
          entityName: entity.name,
          order: Number(reservation.confirmed_order ?? 0) || null,
          capacity: Number(reservation.confirmed_capacity ?? entity.capacity),
          status: reservation.confirmed_status || "solicitado",
          confirmationDeadline: deadline,
        },
        confirmation: { url: link, whatsapp: whatsappDispatch, emailSent }, notificationPhone, notificationName,
      });
      };
      return {args,finish,contact_type: notificationType,
        contact_name:notificationName,contact_relation:contactMode==="alternate" ? alternateContactRelationship : null};
      };
      if(!batch) {
        const result=await prepare(body);
        if(result instanceof Response) return result;
        const {data,error}=await supabaseAdmin.rpc(canAuthorizeExcess ? "oh_tucxa_ag36b_reserve_appointment" : "oh_tucxa_pilot_reserve_appointment",result.args);
        if(error) {
          const confirmation=ag36bConfirmationResponse(error,code,context,body);
          if(confirmation) return confirmation;
          throw error;
        }
        return await result.finish(Array.isArray(data)?data[0]:data);
      }
      const owner=asText(body.targetPersonId), day=asText(body.appointmentDate);
      const items=Array.isArray(body.items)?body.items.map(asRecord):[];
      if(!owner || items.length<2 || new Set(items.map(i=>asText(i.personId))).size!==items.length ||
         !items.every(i=>asText(i.personId)) || !(await loadPilotDates(context.organizationId,settings.daysAhead)).some(d=>d.date===day))
        return NextResponse.json({error:"Confira data e pessoas do resumo."},{status:400});
      const allowedDays=new Set((await loadPilotDates(context.organizationId,settings.daysAhead)).map(d=>d.date));
      const prepared=[];
      for(const item of items) {
        const id=asText(item.personId);
        const itemDay=asText(item.date)||day;
        if(!allowedDays.has(itemDay))return NextResponse.json({error:"Data de atendimento indisponível."},{status:409});
        const result=await prepare({targetPersonId:owner,appointmentDate:itemDay,entityId:item.entityId,notes:body.notes,
          contactMode:id===owner?"consulente":"alternate",relatedPersonId:id===owner?"":id});
        if(result instanceof Response) return result;
        prepared.push(result);
      }
      const {data,error}=await supabaseAdmin.rpc("oh_tucxa_ag49_batch",{p_org:context.organizationId,p_actor:context.personId,
        p_owner:owner,p_day:day,p_items:prepared.map(p=>({...p.args,contact_type:p.contact_type,contact_name:p.contact_name,contact_relation:p.contact_relation}))});
      if(error && /PILOT_(DUPLICATE|MAX_TWO)/.test(error.message)){
        for(const {args} of prepared){
          const {prior,rule}=await checkDay(context.organizationId,args.p_person_id,args.p_appointment_date,[args.p_entity_id]);
          const reason=conflict(args.p_consulente_name,args.p_appointment_date,prior,args.p_entity_id,rule(args.p_entity_id).allows);
          if(reason)return NextResponse.json({error:reason},{status:409});
        }
      }
      if(error) return NextResponse.json({error:"Confira a Triagem antes de repetir. Verifique vínculos, duplicidades e vagas. Excedentes exigem agendamento individual."},{status:409});
      const results=[];
      for(const [index,plan] of prepared.entries()) {
        try {
          const result=await (await plan.finish(data[index])).json();
          results.push({name:plan.args.p_consulente_name,order:result.appointment.order,notified:result.confirmation.whatsapp.sent});
        } catch {
          results.push({name:plan.args.p_consulente_name,order:data?.[index]?.confirmed_order,notified:false,warning:true});
        }
      }
      return NextResponse.json({ok:true,results});
    }

    if (action === "send-confirmation-reminder") {
      const appointmentId = asText(body.appointmentId);
      if (!appointmentId) return NextResponse.json({ error: "Agendamento não informado.", requestId: code }, { status: 400 });

      const { data: appointment, error: appointmentError } = await supabaseAdmin
        .from("oh_consulente_appointments")
        .select("id,person_id,entity_id,appointment_date,consulente_name,whatsapp,notification_contact_name,notification_contact_whatsapp,status,confirmation_status,metadata")
        .eq("organization_id", context.organizationId)
        .eq("id", appointmentId)
        .maybeSingle();
      if (appointmentError) throw appointmentError;
      if (!appointment?.id || asText(appointment.status) === "cancelado") return NextResponse.json({ error: "Agendamento não localizado ou cancelado.", requestId: code }, { status: 404 });
      if (asText(appointment.confirmation_status) === "confirmed") return NextResponse.json({ error: "Este agendamento já foi confirmado.", requestId: code }, { status: 409 });

      const { data: entity, error: entityError } = await supabaseAdmin
        .from("oh_spiritual_entities").select("id,name").eq("organization_id", context.organizationId).eq("id", appointment.entity_id).maybeSingle();
      if (entityError) throw entityError;

      const token = createConfirmationToken();
      await resolveRecipients(context.organizationId,[appointment]);
      const tokenHash = confirmationTokenHash(token);
      const deadline = confirmationDeadlineIso(asText(appointment.appointment_date), settings.confirmationCutoff);
      const { error: tokenError } = await supabaseAdmin.from("oh_consulente_appointments").update({
        confirmation_token_hash: tokenHash,
        confirmation_expires_at: deadline,
        confirmation_status: "pending",
        updated_at: new Date().toISOString(),
      }).eq("organization_id", context.organizationId).eq("id", appointmentId);
      if (tokenError) throw tokenError;

      const phone = normalizeBrazilPhone(appointment.notification_contact_whatsapp || appointment.whatsapp);
      if (!phone) return NextResponse.json({ error: "O contato deste agendamento não possui WhatsApp válido.", requestId: code }, { status: 409 });
      const link = buildTucxaConfirmationUrl(token);
      const order = communicationOrder(settings.serviceOrderMode, bookingOrder(appointment.metadata));
      const fullName = asText(appointment.consulente_name) || "Consulente";
      const entityName = asText(entity?.name) || "Entidade";
      const dispatch = await sendTucxaAppointmentWhatsapp({
        kind: "reminder",
        fullName: firstTwoPersonNames(fullName),
        recipientName: asText(appointment.notification_contact_name) || fullName,
        whatsapp: phone,
        appointmentDate: asText(appointment.appointment_date),
        entityName,
        confirmationUrl: link,
        appointmentOrder: order,
        individualNotice: `Sua presença ainda não foi confirmada. Confirme pelo link para ajudar a Recepção a organizar as vagas. ${TUCXA_INDIVIDUAL_NOTICE}`,
      });
      const message = appointmentReminderMessage({ fullName, appointmentDate: asText(appointment.appointment_date), entityName, order, confirmed: false, confirmationUrl: link });
      const emailSent = await sendAg59Email(context.organizationId, appointment.person_id, "reminder", message).catch(() => false);
      if (!dispatch.sent && !emailSent) return NextResponse.json({ error: dispatch.error || "Não foi possível enviar o lembrete.", requestId: code }, { status: 502 });

      void sendTucxaAppointmentAuditEmail({ event: "Lembrete manual de confirmação enviado", consulenteName: fullName, appointmentDate: asText(appointment.appointment_date), entityName, message });
      return NextResponse.json({ ok: true, message: `Lembrete de confirmação enviado para ${firstTwoPersonNames(fullName)} (${[dispatch.sent ? "WhatsApp" : "", emailSent ? "e-mail" : ""].filter(Boolean).join(" e ")}).` });
    }

    if (action === "list-extraordinary-dates" || action === "save-extraordinary-date" || action === "delete-extraordinary-date") {
      const entityId = asText(body.entityId);
      if (!entityId) return NextResponse.json({ error: "Entidade obrigatória.", requestId: code }, { status: 400 });
      const { data: entity, error: entityError } = await supabaseAdmin.from("oh_spiritual_entities")
        .select("id,active,appointment_enabled")
        .eq("organization_id", context.organizationId).eq("id", entityId).maybeSingle();
      if (entityError) throw entityError;
      if (!entity?.id) return NextResponse.json({ error: "Entidade não localizada.", requestId: code }, { status: 404 });
      if (action === "list-extraordinary-dates") {
        const { data, error } = await supabaseAdmin.from("oh_tucxa_pilot_entity_overrides")
          .select("id,starts_on,ends_on,reason,capacity")
          .eq("organization_id", context.organizationId).eq("entity_id", entityId)
          .eq("available", true).order("starts_on", { ascending: true });
        if (error) throw error;
        const eligibleDates = entity.active && entity.appointment_enabled
          ? await loadPilotExtraordinaryDateOptions(context.organizationId, entityId, settings.daysAhead) : [];
        return NextResponse.json({ ok: true, dates: (data ?? []).filter((item) => item.starts_on === item.ends_on), eligibleDates });
      }
      const date = asText(body.date);
      const parsed = new Date(`${date}T12:00:00Z`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(parsed.getTime()) ||
          parsed.toISOString().slice(0,10) !== date || date < todayInSaoPaulo() ||
          ![1,2].includes(parsed.getUTCDay())) {
        return NextResponse.json({ error: "Escolha uma segunda ou terça-feira futura válida.", requestId: code }, { status: 400 });
      }
      if (action === "delete-extraordinary-date") {
        const { count, error: countError } = await supabaseAdmin.from("oh_consulente_appointments")
          .select("id", { count: "exact", head: true }).eq("organization_id", context.organizationId)
          .eq("entity_id", entityId).eq("appointment_date", date).in("status", PILOT_ACTIVE_STATUSES);
        if (countError) throw countError;
        if ((count ?? 0) > 0) return NextResponse.json({ error: "Existem agendamentos; realoque-os antes de excluir a data extraordinária.", requestId: code }, { status: 409 });
        const { error } = await supabaseAdmin.from("oh_tucxa_pilot_entity_overrides").delete()
          .eq("organization_id", context.organizationId).eq("entity_id", entityId)
          .eq("starts_on", date).eq("ends_on", date).eq("available", true);
        if (error) throw error;
        return NextResponse.json({ ok: true });
      }
      if (!entity.active || !entity.appointment_enabled) return NextResponse.json({ error: "Entidade não está ativa para agendamentos.", requestId: code }, { status: 409 });
      const eligibleDates = await loadPilotExtraordinaryDateOptions(context.organizationId, entityId, settings.daysAhead);
      if (!eligibleDates.some((item) => item.date === date)) {
        return NextResponse.json({ error: "Data indisponível para inclusão extraordinária: escala regular, exceção existente ou calendário fechado.", requestId: code }, { status: 409 });
      }
      const capacity = Number(body.capacity);
      if (!Number.isInteger(capacity) || capacity < 1 || capacity > 200) return NextResponse.json({ error: "Capacidade deve ser entre 1 e 200.", requestId: code }, { status: 400 });
      const payload = { available: true, capacity, reason: asText(body.reason) || "Atendimento extraordinário", updated_at: new Date().toISOString() };
      const { error } = await supabaseAdmin.from("oh_tucxa_pilot_entity_overrides").insert({ ...payload, organization_id: context.organizationId, entity_id: entityId, starts_on: date, ends_on: date, created_by_person_id: context.personId });
      if (error && error.message.includes("AG36_EXTRAORDINARY")) return NextResponse.json({ error: "Data já prevista ou indisponível para inclusão extraordinária. Atualize a lista.", requestId: code }, { status: 409 });
      if (error) throw error;
      return NextResponse.json({ ok: true });
    }

    if (action === "list-entity-exceptions" || action === "save-entity-exception" || action === "delete-entity-exception") {
      const entityId = asText(body.entityId);
      if (!entityId) return NextResponse.json({ error: "Entidade não informada.", requestId: code }, { status: 400 });
      const { data: entity, error: entityError } = await supabaseAdmin
        .from("oh_spiritual_entities").select("id")
        .eq("organization_id", context.organizationId).eq("id", entityId).maybeSingle();
      if (entityError) throw entityError;
      if (!entity?.id) return NextResponse.json({ error: "Entidade não localizada.", requestId: code }, { status: 404 });
      if (action === "list-entity-exceptions") {
        const { data, error } = await supabaseAdmin.from("oh_tucxa_pilot_entity_overrides")
          .select("id,starts_on,ends_on,reason,available,created_at")
          .eq("organization_id", context.organizationId).eq("entity_id", entityId)
          .eq("available", false).order("created_at", { ascending: false });
        if (error) throw error;
        const seen = new Set<string>();
        const exceptions = (data ?? []).filter((row) => {
          const date = asText(row.starts_on);
          if (seen.has(date)) return false;
          seen.add(date);
          return date === asText(row.ends_on);
        }).map((row) => ({ id: row.id, date: row.starts_on, reason: row.reason || "" }));
        return NextResponse.json({ ok: true, exceptions });
      }
      if (action === "delete-entity-exception") {
        const exceptionId = asText(body.exceptionId);
        if (!exceptionId) return NextResponse.json({ error: "Exceção não informada.", requestId: code }, { status: 400 });
        const { data: existing, error: lookupError } = await supabaseAdmin.from("oh_tucxa_pilot_entity_overrides")
          .select("id,starts_on,ends_on").eq("organization_id", context.organizationId)
          .eq("entity_id", entityId).eq("id", exceptionId).eq("available", false).maybeSingle();
        if (lookupError) throw lookupError;
        if (!existing?.id || asText(existing.starts_on) < todayInSaoPaulo() || existing.starts_on !== existing.ends_on) {
          return NextResponse.json({ error: "Somente exceções individuais futuras podem ser excluídas.", requestId: code }, { status: 409 });
        }
        const { error } = await supabaseAdmin.from("oh_tucxa_pilot_entity_overrides").delete()
          .eq("organization_id", context.organizationId).eq("entity_id", entityId)
          .eq("starts_on", asText(existing.starts_on)).eq("ends_on", asText(existing.ends_on)).eq("available", false);
        if (error) throw error;
        return NextResponse.json({ ok: true });
      }
      const date = asText(body.date);
      const reason = asText(body.reason);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < todayInSaoPaulo() || !reason) {
        return NextResponse.json({ error: "Escolha uma data futura válida e informe o motivo.", requestId: code }, { status: 400 });
      }
      const dateObj = new Date(`${date}T12:00:00Z`);
      if (Number.isNaN(dateObj.getTime()) || dateObj.toISOString().slice(0, 10) !== date) {
        return NextResponse.json({ error: "Data inválida.", requestId: code }, { status: 400 });
      }
      const day = dateObj.getUTCDay();
      const occurrence = Math.floor((dateObj.getUTCDate() - 1) / 7) + 1;
      const weekday = day === 1 ? "segunda" : day === 2 ? "terca" : "";
      if (!weekday) return NextResponse.json({ error: "A data não é segunda ou terça-feira.", requestId: code }, { status: 400 });
      const { data: schedule, error: scheduleError } = await supabaseAdmin
        .from("oh_tucxa_pilot_entity_schedule").select("entity_id")
        .eq("organization_id", context.organizationId).eq("entity_id", entityId)
        .eq("weekday", weekday).eq("month_occurrence", occurrence).eq("active", true).maybeSingle();
      if (scheduleError) throw scheduleError;
      if (!schedule?.entity_id) return NextResponse.json({ error: "Esta data não pertence ao calendário desta Entidade.", requestId: code }, { status: 409 });
      const { data: existing, error: lookupError } = await supabaseAdmin.from("oh_tucxa_pilot_entity_overrides")
        .select("id").eq("organization_id", context.organizationId).eq("entity_id", entityId)
        .eq("starts_on", date).eq("ends_on", date).eq("available", false)
        .order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (lookupError) throw lookupError;
      if (!existing?.id) {
        // Nao suspender uma Entidade com agendamentos ativos. A Recepcao deve
        // realoca-los usando a troca em massa, com aprovacao e notificacao.
        const { count: pendingCount, error: pendingError } = await supabaseAdmin
          .from("oh_consulente_appointments")
          .select("id", { count: "exact", head: true })
          .eq("organization_id", context.organizationId).eq("entity_id", entityId)
          .eq("appointment_date", date).in("status", PILOT_ACTIVE_STATUSES);
        if (pendingError) throw pendingError;
        if ((pendingCount ?? 0) > 0) {
          return NextResponse.json({
            error: `Existem ${pendingCount} agendamento(s) nesta Entidade e data. Antes de bloquear, use a troca de Entidade em massa na Recepcao, confirme o destino e notifique os envolvidos. O bloqueio nao foi salvo.`,
            requestId: code, affectedAppointments: pendingCount, requiresRelocation: true,
          }, { status: 409 });
        }
      }
      const query = existing?.id
        ? supabaseAdmin.from("oh_tucxa_pilot_entity_overrides").update({ reason, updated_at: new Date().toISOString() }).eq("organization_id", context.organizationId).eq("entity_id", entityId).eq("id", existing.id)
        : supabaseAdmin.from("oh_tucxa_pilot_entity_overrides").insert({ organization_id: context.organizationId, entity_id: entityId, starts_on: date, ends_on: date, available: false, reason, created_by_person_id: context.personId });
      const { error } = await query;
      if (error) throw error;
      return NextResponse.json({ ok: true, message: "Indisponibilidade registrada somente para esta Entidade." });
    }

    if (action === "set-availability") {
      const entityId = asText(body.entityId);
      const startsOn = asText(body.startsOn);
      const endsOn = asText(body.endsOn) || startsOn;
      const available = asBoolean(body.available, true);
      const capacityValue = Number(body.capacity ?? 0);
      const capacity = Number.isInteger(capacityValue) && capacityValue > 0 ? capacityValue : null;
      const reason = asText(body.reason);
      if (!entityId || !startsOn || !endsOn) {
        return NextResponse.json({ error: "Informe Entidade, data inicial e data final.", requestId: code }, { status: 400 });
      }
      if (endsOn < startsOn) return NextResponse.json({ error: "A data final não pode ser anterior à data inicial.", requestId: code }, { status: 400 });
      const { error } = await supabaseAdmin.from("oh_tucxa_pilot_entity_overrides").insert({
        organization_id: context.organizationId,
        entity_id: entityId,
        starts_on: startsOn,
        ends_on: endsOn,
        available,
        capacity,
        reason: reason || null,
        created_by_person_id: context.personId,
      });
      if (error) throw error;
      return NextResponse.json({ ok: true, message: available ? "Disponibilidade atualizada." : "Atendimento suspenso para o período informado." });
    }

    if (action === "save-settings") {
      const serviceOrderMode = asText(body.serviceOrderMode) === "arrival" ? "arrival" : "booking";
      const triageDisplayOrder = asText(body.triageDisplayOrder) === "alphabetical" ? "alphabetical" : "booking";
      const reminderOffsets = hourList(body.confirmationReminderOffsetsHours);
      const confirmationCutoff = asText(body.confirmationCutoff);
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(confirmationCutoff)) {
        return NextResponse.json({ error: "Informe o prazo de confirmação no formato HH:MM.", requestId: code }, { status: 400 });
      }
      const autoCancelExpiredConfirmations = asBoolean(body.autoCancelExpiredConfirmations, false);
      const enforceArrivalWindow = asBoolean(body.enforceArrivalWindow, true);
      const triageEntityPaginationEnabled = asBoolean(body.triageEntityPaginationEnabled, true);
      const triageConsulentePaginationEnabled = asBoolean(body.triageConsulentePaginationEnabled, true);
      const triageCadernoPaginationEnabled = asBoolean(body.triageCadernoPaginationEnabled, false);
      const forwardingPaginationEnabled = asBoolean(body.forwardingPaginationEnabled, true);
      const cavalinhoDailyWhatsappEnabled = asBoolean(body.cavalinhoDailyWhatsappEnabled, false);
      const cavalinhoDailyWhatsappTime = asText(body.cavalinhoDailyWhatsappTime) || "12:00";
      const receptionDailyWhatsappEnabled = asBoolean(body.receptionDailyWhatsappEnabled, false);
      const receptionDailyWhatsappTime = asText(body.receptionDailyWhatsappTime) || "12:00";
      const automaticDispatchWeekdays = Array.isArray(body.automaticDispatchWeekdays)
        ? Array.from(new Set(body.automaticDispatchWeekdays.map(Number).filter((item) => Number.isInteger(item) && item >= 0 && item <= 6))).sort((a, b) => a - b)
        : [1, 2];
      if (!automaticDispatchWeekdays.length) {
        return NextResponse.json({ error: "Selecione pelo menos um dia da semana para os envios automáticos.", requestId: code }, { status: 400 });
      }
      if (![cavalinhoDailyWhatsappTime, receptionDailyWhatsappTime].every((value) => /^([01]\d|2[0-3]):[0-5]\d$/.test(value))) {
        return NextResponse.json({ error: "Informe horários válidos no formato HH:MM para os avisos do dia.", requestId: code }, { status: 400 });
      }
      const { data: row, error: selectError } = await supabaseAdmin
        .from("oh_module_settings")
        .select("settings")
        .eq("organization_id", context.organizationId)
        .eq("module_slug", "atendimento-em-harmonia")
        .maybeSingle();
      if (selectError) throw selectError;
      const nextSettings = {
        ...asRecord(row?.settings),
        pilotSelfServiceViewMode: "both",
        pilotUseDefaultEntity: true,
        pilotAllowDifferentEntity: false,
        pilotSmsEnabled: false,
        pilotServiceOrderMode: serviceOrderMode,
        pilotTriageDisplayOrder: triageDisplayOrder,
        pilotConfirmationCutoff: confirmationCutoff,
        pilotAutoCancelExpiredConfirmations: autoCancelExpiredConfirmations,
        pilotEnforceArrivalWindow: enforceArrivalWindow,
        pilotTriageEntityPaginationEnabled: triageEntityPaginationEnabled,
        pilotTriageConsulentePaginationEnabled: triageConsulentePaginationEnabled,
        pilotTriageCadernoPaginationEnabled: triageCadernoPaginationEnabled,
        pilotForwardingPaginationEnabled: forwardingPaginationEnabled,
        pilotConfirmationReminderOffsetsHours: reminderOffsets.length ? reminderOffsets : [24, 4],
        pilotCavalinhoDailyWhatsappEnabled: cavalinhoDailyWhatsappEnabled,
        pilotCavalinhoDailyWhatsappTime: cavalinhoDailyWhatsappTime,
        pilotReceptionDailyWhatsappEnabled: receptionDailyWhatsappEnabled,
        pilotReceptionDailyWhatsappTime: receptionDailyWhatsappTime,
        pilotAutomaticDispatchWeekdays: automaticDispatchWeekdays,
      };
      const { error: updateError } = await supabaseAdmin
        .from("oh_module_settings")
        .update({ settings: nextSettings, updated_at: new Date().toISOString() })
        .eq("organization_id", context.organizationId)
        .eq("module_slug", "atendimento-em-harmonia");
      if (updateError) throw updateError;

      const cavalinhoNoticeEntityIds = Array.isArray(body.cavalinhoNoticeEntityIds)
        ? Array.from(new Set(body.cavalinhoNoticeEntityIds.map(asText).filter(Boolean)))
        : [];
      if (cavalinhoDailyWhatsappEnabled && cavalinhoNoticeEntityIds.length === 0) {
        return NextResponse.json({ error: "Selecione pelo menos uma Entidade/Cavalinho para ativar o envio automático.", requestId: code }, { status: 400 });
      }
      const { error: disableNoticeError } = await supabaseAdmin
        .from("oh_spiritual_entities")
        .update({ pilot_cavalinho_whatsapp_enabled: false, updated_at: new Date().toISOString() })
        .eq("organization_id", context.organizationId);
      if (disableNoticeError) throw disableNoticeError;
      if (cavalinhoNoticeEntityIds.length) {
        const { error: enableNoticeError } = await supabaseAdmin
          .from("oh_spiritual_entities")
          .update({ pilot_cavalinho_whatsapp_enabled: true, updated_at: new Date().toISOString() })
          .eq("organization_id", context.organizationId)
          .in("id", cavalinhoNoticeEntityIds);
        if (enableNoticeError) throw enableNoticeError;
      }

      return NextResponse.json({ ok: true, message: "Configurações do piloto atualizadas." });
    }

    if (action === "save-reception-preferences") {
      const channels = Array.isArray(body.channels) ? body.channels.map(asText).filter((item) => item === "email" || item === "whatsapp") : [];
      const newBookingChannels = Array.isArray(body.newBookingChannels)
        ? body.newBookingChannels.map(asText).filter((item) => item === "email" || item === "whatsapp") : [];
      const parseChannels = (raw: unknown) => Array.isArray(raw)
        ? raw.map(asText).filter((value) => value === "email" || value === "whatsapp") : [];
      const mode = asText(body.viewMode) === "day_entity" ? "day_entity" : "entity_day";
      await savePilotPersonPreferences(context.organizationId, context.personId, {
        receptionSummaryChannels: channels,
        receptionNewBookingChannels: newBookingChannels,
        receptionLinkRequestChannels: parseChannels(body.linkRequestChannels),
        receptionEntityChangeChannels: parseChannels(body.entityChangeChannels),
        receptionRescheduleChannels: parseChannels(body.rescheduleChannels),
        receptionCancellationChannels: Array.isArray(body.cancellationChannels) ? parseChannels(body.cancellationChannels) : undefined,
        receptionSummaryViewMode: mode,
        receptionEntityOrderMode: asText(body.entityOrderMode) === "custom" ? "custom" : "alphabetical",
        receptionOpenAcolhimentoOnLogin: asBoolean(body.openAcolhimentoOnLogin, true),
      });
      return NextResponse.json({ ok: true, message: "Preferências da Recepção atualizadas." });
    }

    if (action === "reschedule-options" || action === "reschedule-appointment") {
      const appointmentId = asText(body.appointmentId);
      if (!/^[0-9a-f-]{36}$/i.test(appointmentId)) {
        return NextResponse.json({ error: "Agendamento inválido.", requestId: code }, { status: 400 });
      }
      const { data: current, error: lookupError } = await supabaseAdmin
        .from("oh_consulente_appointments")
        .select("id,person_id,entity_id,appointment_date,consulente_name,whatsapp,email,notification_contact_type,notification_contact_whatsapp,status,arrival_status,forwarded_at,metadata")
        .eq("organization_id", context.organizationId)
        .eq("id", appointmentId)
        .maybeSingle();
      if (lookupError) throw lookupError;
      if (!current?.id) return NextResponse.json({ error: "Agendamento não encontrado.", requestId: code }, { status: 404 });
      if (!["solicitado", "confirmado", "aprovado"].includes(asText(current.status))
        || asText(current.arrival_status) === "arrived" || current.forwarded_at) {
        return NextResponse.json({ error: "O agendamento já teve chegada ou não permite reagendamento nesta fase.", requestId: code }, { status: 409 });
      }
      const personId = asText(current.person_id);
      // Outra Entidade somente quando o cadastro individual permite explicitamente.
      const preferences = personId ? await loadPilotPersonPreferences(context.organizationId, personId) : null;
      const bookingRule = personId ? await resolvePilotConsulenteBookingRule(context.organizationId, personId) : null;
      const otherEntityAllowed = Boolean(personId && preferences?.allowDifferentEntity === true
        && bookingRule?.mode !== "first_time_only");
      const availability = await loadEntityAvailableDatesIndex(
        context.organizationId, settings.daysAhead, settings.confirmationCutoff, canAuthorizeExcess,
      );
      const { data: catalog, error: catalogError } = await supabaseAdmin
        .from("oh_spiritual_entities")
        .select("id,name,slug,line,active,appointment_enabled,pilot_accepts_first_time_transfers")
        .eq("organization_id", context.organizationId)
        .eq("active", true)
        .eq("appointment_enabled", true)
        .order("name");
      if (catalogError) throw catalogError;
      const currentMetadata = asRecord(current.metadata);
      const firstTimeSource = currentMetadata.firstTimeClassificationCorrected !== true &&
        (currentMetadata.firstTimeAppointment === true || currentMetadata.firstTimeIndicatorActive === true || isPilotFirstTimeEntity((catalog ?? []).find((entity) => asText(entity.id) === asText(current.entity_id))));
      const availableOptions = (catalog ?? [])
        .filter((entity) => asText(entity.id) === asText(current.entity_id) || (otherEntityAllowed && (!firstTimeSource || entity.pilot_accepts_first_time_transfers === true)))
        .map((entity) => ({
          entityId: asText(entity.id),
          name: asText(entity.name),
          line: asText(entity.line),
          dates: (availability.get(asText(entity.id)) ?? []).filter((date) => (date.available > 0 || canAuthorizeExcess) && new Date(confirmationDeadlineIso(date.date, settings.confirmationCutoff)).getTime() > Date.now())
            .map((date) => ({ date: date.date, label: date.label, available: date.available })),
        }))
        .filter((entity) => entity.dates.length > 0);
      if (action === "reschedule-options") {
        return NextResponse.json({ ok: true, appointmentId, appointmentDate: asText(current.appointment_date),
          currentEntityId: asText(current.entity_id), otherEntityAllowed, options: availableOptions });
      }
      const targetEntityId = asText(body.entityId);
      const targetDate = asText(body.appointmentDate);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) {
        return NextResponse.json({ error: "Informe uma data válida.", requestId: code }, { status: 400 });
      }
      if (targetEntityId !== asText(current.entity_id) && !otherEntityAllowed) {
        return NextResponse.json({ error: "O cadastro do Consulente não autoriza escolher outra Entidade.", requestId: code }, { status: 403 });
      }
      const option = availableOptions.find((entity) => entity.entityId === targetEntityId);
      if (!option?.dates.some((date) => date.date === targetDate)) {
        return NextResponse.json({ error: "Esta Entidade não possui vaga na data escolhida.", requestId: code }, { status: 409 });
      }
      if (targetEntityId === asText(current.entity_id) && targetDate === asText(current.appointment_date)) {
        return NextResponse.json({ error: "Selecione uma data ou Entidade diferente da atual.", requestId: code }, { status: 400 });
      }
      if (asText(body.confirmation) !== "REAGENDAR") {
        return NextResponse.json({ error: "Confirme REAGENDAR para atualizar o agendamento.", requestId: code }, { status: 400 });
      }
      const token = createConfirmationToken();
      const { data: changed, error: changeError } = await supabaseAdmin.rpc(canAuthorizeExcess ? "oh_tucxa_ag36b_reschedule_appointment" : "oh_tucxa_pilot_reschedule_appointment", {
        ...excessArgs,
        p_organization_id: context.organizationId,
        p_appointment_id: appointmentId,
        p_actor_person_id: context.personId,
        p_target_entity_id: targetEntityId,
        p_target_date: targetDate,
        p_confirmation_token_hash: confirmationTokenHash(token),
        p_confirmation_expires_at: confirmationDeadlineIso(targetDate, settings.confirmationCutoff),
      });
      if (changeError) {
        const confirmation = ag36bConfirmationResponse(changeError, code, context, body);
        if (confirmation) return confirmation;
        return NextResponse.json({ error: changeError.message, requestId: code }, { status: 409 });
      }
      const confirmed = Array.isArray(changed) ? changed[0] : changed;
      const confirmationUrl = buildTucxaConfirmationUrl(token);
      // Envio somente apos persistir o reagendamento; nunca no Preview.
      // O fluxo usa os mesmos campos individuais de nome/data/Entidade/link.
      let notification: { sent: boolean; status: string; error?: string } = {
        sent: false, status: "disabled", error: "Envio automatico ainda desabilitado."
      };
      if (process.env.VERCEL_ENV === "production" && process.env.TUCXA_AG30_RESCHEDULE_WHATSAPP_ENABLED === "true") {
        await resolveRecipients(context.organizationId,[current]).catch(()=>{current.whatsapp="";current.notification_contact_whatsapp="";});
        const recipient = normalizeBrazilPhone(current.notification_contact_whatsapp || current.whatsapp);
        if (recipient.length === 11) {
          const { data: targetEntity, error: targetEntityError } = await supabaseAdmin.from("oh_spiritual_entities")
            .select("name").eq("organization_id", context.organizationId).eq("id", targetEntityId).maybeSingle();
          if (targetEntityError) console.error("[AG30 reagendamento entidade]", targetEntityError);
          const sent = await sendTucxaAppointmentWhatsapp({ kind: "reschedule", fullName: asText(current.consulente_name),
            whatsapp: recipient, appointmentDate: targetDate, entityName: asText(targetEntity?.name) || "TUCXA",
            confirmationUrl, appointmentOrder: communicationOrder(settings.serviceOrderMode, confirmed?.confirmed_order) });
          notification = { sent: sent.sent, status: sent.sent ? "sent" : "failed", error: sent.error };
        } else notification = { sent: false, status: "missing_whatsapp", error: "Nao ha WhatsApp de contato valido." };
      }
      let emailSent = false;
      if (process.env.VERCEL_ENV === "production") {
        try {
          let email = asText(current.email);
          if (!email && personId && current.notification_contact_type !== "alternate") {
            const { data: contact, error: contactError } = await supabaseAdmin.from("oh_people")
              .select("notification_email,email").eq("organization_id", context.organizationId)
              .eq("id", personId).eq("active", true).maybeSingle();
            if (!contactError) email = asText(contact?.notification_email || contact?.email);
          }
          if (email) emailSent = await sendTucxaAppointmentEventEmail(email, "reschedule", [
            "TUCXA — Reagendamento", `Consulente: ${asText(current.consulente_name)}`,
            `Data anterior: ${asText(current.appointment_date)}`, `Nova data: ${targetDate}`,
            `Entidade: ${catalog?.find(e => asText(e.id) === targetEntityId)?.name || "TUCXA"}`,
            `Confirmação: ${confirmationUrl}`
          ].join("\n"));
        } catch { console.error("[AG43 reagendamento] falha no aviso por e-mail"); }
      }
      console.info("[AG43 reagendamento] canais", { whatsappSent: notification.sent, emailSent });
      await sendTucxaReceptionEventNotice({ organizationId: context.organizationId,
        eventId: crypto.randomUUID(), kind: "reschedule", details: [
          "TUCXA — REAGENDAMENTO", `Consulente: ${asText(current.consulente_name)}`,
          `Data anterior: ${asText(current.appointment_date)}`, `Nova data: ${targetDate}`,
          `Entidade anterior: ${catalog?.find(e => asText(e.id) === asText(current.entity_id))?.name || "Entidade anterior"} · ordem ${bookingOrder(current.metadata) ?? "não informada"}`,
          `Nova Entidade: ${catalog?.find(e => asText(e.id) === targetEntityId)?.name || "Entidade"} · ordem ${confirmed?.confirmed_order ?? "não informada"}`].join("\n") });
      return NextResponse.json({ ok: true, appointmentId, appointmentDate: targetDate,
        entityId: targetEntityId, order: confirmed?.confirmed_order ?? null,
        confirmationUrl, notification, emailSent,
        message: notification.sent
          ? "Reagendamento salvo. Fluxo do BotConversa acionado; confira a entrega nos registros do provedor."
          : "Reagendamento salvo. Aviso automatico nao confirmado; use o link individual para contato manual." });
    }

    if (action === "finalize-operational-stage") {
      if (settings.serviceOrderMode === "booking") return NextResponse.json({ error: "A finalização manual não se aplica à ordem de agendamento.", requestId: code }, { status: 409 });
      const stage = asText(body.stage);
      const date = asText(body.appointmentDate);
      if (!["triage", "forwarding"].includes(stage) || !/^\d{4}-\d{2}-\d{2}$/.test(date)
        || asText(body.confirmation) !== "FINALIZAR") {
        return NextResponse.json({ error: "Confirme o dia, a etapa e a palavra FINALIZAR.", requestId: code }, { status: 400 });
      }
      const { error: finishError } = await supabaseAdmin.rpc("oh_tucxa_pilot_finalize_day_stage", {
        p_organization_id: context.organizationId,
        p_appointment_date: date,
        p_actor_person_id: context.personId,
        p_stage: stage,
      });
      if (finishError) return NextResponse.json({ error: finishError.message, requestId: code }, { status: 409 });
      return NextResponse.json({ ok: true, message: stage === "triage" ? "Triagem finalizada. Ordens não podem mais ser alteradas." : "Encaminhamento finalizado." });
    }

    if (action === "mark-arrival" || action === "mark-forwarding-arrival") {
      const fromForwarding = action === "mark-forwarding-arrival";
      const appointmentId = asText(body.appointmentId);
      const arrivalStatus = asText(body.arrivalStatus);
      if (!appointmentId || !["arrived", "absent", "pending"].includes(arrivalStatus)) {
        return NextResponse.json({ error: "Informe o agendamento e a situação de chegada.", requestId: code }, { status: 400 });
      }

      if (fromForwarding && (settings.serviceOrderMode !== "booking" || arrivalStatus === "pending")) {
        return NextResponse.json({ error: "Esta ação só permite registrar chegada ou ausência no modo de agendamento.", requestId: code }, { status: 409 });
      }
      const { data: appointment, error: appointmentError } = await supabaseAdmin
        .from("oh_consulente_appointments")
        .select("id,person_id,entity_id,appointment_date,status,metadata")
        .eq("organization_id", context.organizationId)
        .eq("id", appointmentId)
        .maybeSingle();
      if (appointmentError) throw appointmentError;
      if (!appointment?.id) {
        return NextResponse.json({ error: "Agendamento não localizado.", requestId: code }, { status: 404 });
      }

      if (arrivalStatus === "arrived") {
        const extraSettings = await loadPilotExtraSettings(context.organizationId);
        const appointmentDate = asText(appointment.appointment_date);
        const today = todayInSaoPaulo();
        const minutes = currentSaoPauloMinutes();
        const arrivalStart = 18 * 60;
        const arrivalEnd = 20 * 60;

        if (extraSettings.enforceArrivalWindow && (appointmentDate !== today || minutes < arrivalStart || minutes > arrivalEnd)) {
          return NextResponse.json(
            {
              error: "A chegada só pode ser registrada no dia do atendimento, entre 18:00 e 20:00.",
              requestId: code,
            },
            { status: 409 },
          );
        }
      }

      const { data, error } = await supabaseAdmin.rpc(fromForwarding ? "oh_tucxa_ag40_forwarding_arrival" : arrivalStatus === "arrived" ? "oh_tucxa_pilot_mark_arrival_ag34" : "oh_tucxa_pilot_mark_arrival", {
        p_organization_id: context.organizationId,
        p_appointment_id: appointmentId,
        p_actor_person_id: context.personId,
        p_arrival_status: arrivalStatus,
      });
      if (error && fromForwarding && ["AG40_ARRIVAL_ALREADY_REGISTERED", "AG40_ARRIVAL_NOT_ALLOWED", "TRIAGE_FINALIZED", "FORWARDING_FINALIZED"].some(message => error.message.includes(message))) {
        return NextResponse.json({ error: "A chegada já foi registrada ou a etapa foi finalizada. Atualize a tela.", requestId: code }, { status: 409 });
      }
      if (error) throw error;

      if (arrivalStatus === "arrived") {
        const personId = asText(appointment.person_id);
        if (personId) {
          // Fallback de segurança do Ajuste 65: se um cadastro antigo ainda
          // chegar sem Entidade padrão, resolvemos pelo primeiro agendamento
          // histórico, sem trocar uma preferência já existente.
          await ensurePilotDefaultEntityFromFirstAppointment(
            context.organizationId,
            personId,
          );
        }
      }

      const arrival = (Array.isArray(data) ? data[0] : data) as { confirmed_arrival_order?: number | null } | null;
      const confirmedArrivalOrder = Number(arrival?.confirmed_arrival_order ?? 0) || null;
      return NextResponse.json({
        ok: true,
        arrival,
        message: arrivalStatus === "arrived"
          ? confirmedArrivalOrder
            ? `Chegada registrada na ordem ${confirmedArrivalOrder} desta Entidade. Outros atendimentos elegíveis da pessoa nesta data também foram atualizados.`
            : "Chegada registrada."
          : arrivalStatus === "absent"
            ? "Ausência registrada."
            : "Situação de chegada redefinida.",
      });
    }

    if (action === "set-caderno-arrival") {
      if (settings.serviceOrderMode === "booking") return NextResponse.json({ error: "A ordem de agendamento é automática. Registre Chegou quando o consulente estiver presente.", requestId: code }, { status: 409 });
      const appointmentId = asText(body.appointmentId);
      const orderInput = typeof body.arrivalOrder === "number" ? String(body.arrivalOrder) : asText(body.arrivalOrder);
      if (!appointmentId) {
        return NextResponse.json({ error: "Informe o agendamento.", requestId: code }, { status: 400 });
      }
      // Ajuste 93: apagar a ordem no Caderno desfaz a chegada, mas nunca
      // permite apagar um registro que já foi encaminhado.
      if (orderInput === "" || orderInput === "0") {
        const { data: current, error: currentError } = await supabaseAdmin
          .from("oh_consulente_appointments")
          .select("id,forwarded_at")
          .eq("organization_id", context.organizationId)
          .eq("id", appointmentId)
          .maybeSingle();
        if (currentError) throw currentError;
        if (!current?.id) return NextResponse.json({ error: "Agendamento não localizado.", requestId: code }, { status: 404 });
        if (current.forwarded_at) {
          return NextResponse.json({ error: "Desfaça o encaminhamento antes de limpar a chegada.", requestId: code }, { status: 409 });
        }
        const { error: resetError } = await supabaseAdmin.rpc("oh_tucxa_pilot_mark_arrival", {
          p_organization_id: context.organizationId,
          p_appointment_id: appointmentId,
          p_actor_person_id: context.personId,
          p_arrival_status: "pending",
        });
        if (resetError) throw resetError;
        return NextResponse.json({ ok: true, message: "Chegada removida do Caderno." });
      }
      const arrivalOrder = Number(orderInput);
      if (!Number.isInteger(arrivalOrder) || arrivalOrder < 1) {
        return NextResponse.json({ error: "Informe uma ordem de chegada válida.", requestId: code }, { status: 400 });
      }

      const { data, error } = await supabaseAdmin.rpc("oh_tucxa_pilot_set_arrival_order", {
        p_organization_id: context.organizationId,
        p_appointment_id: appointmentId,
        p_actor_person_id: context.personId,
        p_arrival_order: arrivalOrder,
      });
      if (error) {
        if (String(error.message || "").includes("ARRIVAL_ORDER_IN_USE")) {
          return NextResponse.json({ error: "Esta ordem de chegada já está sendo usada para esta Entidade nesta data.", requestId: code }, { status: 409 });
        }
        throw error;
      }
      return NextResponse.json({ ok: true, arrival: Array.isArray(data) ? data[0] : data, message: `Chegada registrada na ordem ${arrivalOrder}.` });
    }

    if (action === "mark-forwarded") {
      const appointmentId = asText(body.appointmentId);
      const forwarded = body.forwarded !== false;
      if (!appointmentId) {
        return NextResponse.json({ error: "Informe o agendamento.", requestId: code }, { status: 400 });
      }
      const { data: appointment, error: appointmentError } = await supabaseAdmin
        .from("oh_consulente_appointments")
        .select("id,arrival_status,arrival_order,priority_order,status,metadata")
        .eq("organization_id", context.organizationId)
        .eq("id", appointmentId)
        .maybeSingle();
      if (appointmentError) throw appointmentError;
      if (!appointment?.id) return NextResponse.json({ error: "Agendamento não localizado.", requestId: code }, { status: 404 });
      if (forwarded && (asText(appointment.status) === "cancelado" || asText(appointment.arrival_status) !== "arrived" || (!serviceOrder(settings.serviceOrderMode, { order: bookingOrder(appointment.metadata), arrivalOrder: Number(appointment.arrival_order ?? 0) }) && Number(appointment.priority_order ?? 0) < 1))) {
        return NextResponse.json({ error: "Registre primeiro a chegada do Consulente antes de encaminhar.", requestId: code }, { status: 409 });
      }
      const { error } = await supabaseAdmin
        .from("oh_consulente_appointments")
        .update({
          forwarded_at: forwarded ? new Date().toISOString() : null,
          forwarded_by_person_id: forwarded ? context.personId : null,
          updated_at: new Date().toISOString(),
        })
        .eq("organization_id", context.organizationId)
        .eq("id", appointmentId);
      if (error) throw error;
      return NextResponse.json({ ok: true, message: forwarded ? "Consulente marcado como encaminhado." : "Encaminhamento desfeito." });
    }

    if (action === "entity-change-options") {
      const mode = asText(body.mode) === "bulk" ? "bulk" : "individual";
      const appointmentId = asText(body.appointmentId);
      const sourceEntityId = asText(body.sourceEntityId);
      const requestedDate = asText(body.appointmentDate);
      if (mode === "individual" && !/^[0-9a-f-]{36}$/i.test(appointmentId)) {
        return NextResponse.json({ error: "Agendamento inválido.", requestId: code }, { status: 400 });
      }
      if (mode === "bulk" && (!/^[0-9a-f-]{36}$/i.test(sourceEntityId) || !/^\d{4}-\d{2}-\d{2}$/.test(requestedDate))) {
        return NextResponse.json({ error: "Informe Entidade e data válidas para a troca em massa.", requestId: code }, { status: 400 });
      }
      const query = supabaseAdmin.from("oh_consulente_appointments")
        .select("id,entity_id,appointment_date,status,metadata")
        .eq("organization_id", context.organizationId);
      const { data: currentAppointments, error: currentError } = mode === "bulk"
        ? await query.eq("entity_id", sourceEntityId).eq("appointment_date", requestedDate).neq("status", "cancelado")
        : await query.eq("id", appointmentId);
      if (currentError) throw currentError;
      const rows = (currentAppointments ?? []).filter((row) => asText(row.status) !== "cancelado");
      if (!rows.length) {
        return NextResponse.json({ error: "Não há agendamentos ativos para esta troca.", requestId: code }, { status: 409 });
      }
      const dates = Array.from(new Set(rows.map((row) => asText(row.appointment_date))));
      const sources = Array.from(new Set(rows.map((row) => asText(row.entity_id))));
      if (dates.length !== 1 || sources.length !== 1) {
        return NextResponse.json({ error: "A troca deve ocorrer em uma única data e Entidade de origem.", requestId: code }, { status: 409 });
      }
      const date = dates[0];
      const sourceId = sources[0];
      const { data: sourceEntity, error: sourceError } = await supabaseAdmin.from("oh_spiritual_entities")
        .select("id,name,slug").eq("organization_id", context.organizationId).eq("id", sourceId).maybeSingle();
      if (sourceError) throw sourceError;
      const firstTimeCount = rows.filter((row) => {
        const metadata = asRecord(row.metadata);
        return isPilotFirstTimeEntity(sourceEntity) || (metadata.firstTimeClassificationCorrected !== true &&
          (metadata.firstTimeAppointment === true || metadata.firstTimeIndicatorActive === true));
      }).length;
      const { data: catalog, error: catalogError } = await supabaseAdmin.from("oh_spiritual_entities")
        .select("id,name,slug,pilot_accepts_first_time_transfers")
        .eq("organization_id", context.organizationId).eq("active", true).eq("appointment_enabled", true);
      if (catalogError) throw catalogError;
      const permittedIds = new Set((catalog ?? [])
        .filter((entity) => asText(entity.id) !== sourceId &&
          (firstTimeCount === 0 || ag66FirstDestination(entity, context.excessRole)))
        .map((entity) => asText(entity.id)));
      const dayEntities = await loadPilotDay(context.organizationId, date);
      const scheduled = dayEntities.filter((entity) => permittedIds.has(entity.id) && entity.isAvailable);
      const withCapacity = scheduled.filter((entity) => canAuthorizeExcess || entity.available >= rows.length);
      return NextResponse.json({ ok: true, options: {
        appointmentDate: date,
        firstTimeCount,
        authorizedCount: permittedIds.size,
        scheduledCount: scheduled.length,
        availableCount: withCapacity.length,
        requiredCapacity: rows.length,
        entities: withCapacity.map((entity) => ({ ...entity, mediums: [] })),
      } });
    }

    if (action === "change-entity" || action === "change-entity-bulk") {
      const entityId = asText(body.entityId);
      const reason = asText(body.reason) || "Troca realizada pela Recepção.";
      const notify = asBoolean(body.notify, true);
      const attachmentName = asText(body.attachmentName);
      const attachmentType = asText(body.attachmentType).toLowerCase();
      const attachmentBase64 = asText(body.attachmentBase64);

      let appointmentIds = action === "change-entity-bulk"
        ? (Array.isArray(body.appointmentIds) ? body.appointmentIds.map(asText).filter(Boolean) : [])
        : [asText(body.appointmentId)].filter(Boolean);

      if (action === "change-entity-bulk") {
        const sourceEntityId = asText(body.sourceEntityId);
        const appointmentDate = asText(body.appointmentDate);
        if (!sourceEntityId || !appointmentDate) {
          return NextResponse.json({ error: "Informe a Entidade de origem e a data da troca em massa.", requestId: code }, { status: 400 });
        }
        const { data: bulkRows, error: bulkError } = await supabaseAdmin
          .from("oh_consulente_appointments")
          .select("id")
          .eq("organization_id", context.organizationId)
          .eq("appointment_date", appointmentDate)
          .eq("entity_id", sourceEntityId)
          .neq("status", "cancelado");
        if (bulkError) throw bulkError;
        appointmentIds = (bulkRows ?? []).map((item) => asText(item.id)).filter(Boolean);
      }

      if (!appointmentIds.length || !entityId) {
        return NextResponse.json({ error: "Informe o(s) agendamento(s) e a nova Entidade.", requestId: code }, { status: 400 });
      }
      const { data: appointments, error: appointmentError } = await supabaseAdmin
        .from("oh_consulente_appointments")
        .select("id,person_id,source_contact_person_id,appointment_date,entity_id,consulente_name,whatsapp,status,notification_contact_name,notification_contact_whatsapp,metadata")
        .eq("organization_id", context.organizationId)
        .in("id", appointmentIds);
      if (appointmentError) throw appointmentError;
      if (!appointments?.length || appointments.length !== appointmentIds.length) {
        return NextResponse.json({ error: "Um ou mais agendamentos não foram localizados.", requestId: code }, { status: 404 });
      }
      if (appointments.some((item) => asText(item.status) === "cancelado")) {
        return NextResponse.json({ error: "Agendamentos cancelados não podem trocar de Entidade.", requestId: code }, { status: 409 });
      }

      if (requestedMaxExcess > 0 && action === "change-entity-bulk") {
        const confirmedIds = Array.isArray(body.excessAppointmentIds) ? body.excessAppointmentIds.map(asText).filter(Boolean) : [];
        if (JSON.stringify([...confirmedIds].sort()) !== JSON.stringify([...appointmentIds].sort())) {
          return NextResponse.json({ error: "Os agendamentos da troca em massa mudaram. Reabra a troca e confirme novamente.", requestId: code }, { status: 409 });
        }
      }
      // Check the calendar, suspensions and active destination before any side effects.
      const datesToMove = new Set(appointments.map((item) => asText(item.appointment_date)));
      if (datesToMove.size !== 1) return NextResponse.json({ error: "A troca deve conter agendamentos da mesma data.", requestId: code }, { status: 409 });
      const targetDay = (await loadPilotDay(context.organizationId, asText(appointments[0].appointment_date))).find((item) => item.id === entityId);
      if (!targetDay?.isAvailable) return NextResponse.json({ error: "A Entidade de destino não atende nesta data ou está suspensa.", requestId: code }, { status: 409 });
      const sourceEntityIds = Array.from(new Set(appointments.map((item) => asText(item.entity_id)).filter(Boolean)));
      if (action === "change-entity-bulk" && sourceEntityIds.length !== 1) {
        return NextResponse.json({ error: "A troca em massa deve partir de uma única Entidade.", requestId: code }, { status: 400 });
      }
      if (sourceEntityIds.includes(entityId)) {
        return NextResponse.json({ error: "Escolha uma Entidade diferente da atual.", requestId: code }, { status: 400 });
      }

      const entityIds = Array.from(new Set([...sourceEntityIds, entityId]));
      const { data: entityRows, error: entityError } = await supabaseAdmin
        .from("oh_spiritual_entities")
        .select("id,name,slug,pilot_accepts_first_time_transfers")
        .eq("organization_id", context.organizationId)
        .in("id", entityIds);
      if (entityError) throw entityError;
      const entityNames = new Map((entityRows ?? []).map((item) => [asText(item.id), asText(item.name) || "Entidade"]));
      const entityRowsById = new Map((entityRows ?? []).map((item) => [asText(item.id), item]));
      const newEntityName = entityNames.get(entityId);
      if (!newEntityName) {
        return NextResponse.json({ error: "Nova Entidade não localizada.", requestId: code }, { status: 404 });
      }

      // Segurança: validar o destino no servidor, também para trocas em massa e requisições diretas.
      // A marca de Primeira Vez persiste no metadata mesmo após realocações anteriores.
      const transferringFirstTime = appointments.some((appointment) => {
        const metadata = asRecord(appointment.metadata);
        const origin = entityRowsById.get(asText(appointment.entity_id));
        return isPilotFirstTimeEntity(origin) || (metadata.firstTimeClassificationCorrected !== true &&
          (metadata.firstTimeAppointment === true || metadata.firstTimeIndicatorActive === true));
      });
      const targetEntity = entityRowsById.get(entityId);
      if (transferringFirstTime && !ag66FirstDestination(targetEntity, context.excessRole)) {
        return NextResponse.json({
          error: AG66_FIRST_DESTINATION,
          requestId: code,
        }, { status: 409 });
      }

      // AG65: o historico e o padrao sao gravados na transacao da troca.
      const firstTimeAppointmentIds = new Set<string>();
      for (const appointment of appointments) {
        const sourceEntity = entityRowsById.get(asText(appointment.entity_id));
        const metadata = asRecord(appointment.metadata);
        const wasFirstTime = isPilotFirstTimeEntity(sourceEntity) || (metadata.firstTimeClassificationCorrected !== true &&
          (metadata.firstTimeAppointment === true || metadata.firstTimeIndicatorActive === true));
        if (!wasFirstTime) continue;

        const appointmentId = asText(appointment.id);
        firstTimeAppointmentIds.add(appointmentId);

      }

      let attachmentPath: string | null = null;
      if (attachmentBase64) {
        const allowedType = attachmentType.startsWith("image/") || attachmentType === "application/pdf";
        if (!allowedType) {
          return NextResponse.json({ error: "O anexo deve ser uma imagem ou arquivo PDF.", requestId: code }, { status: 400 });
        }
        const bytes = Buffer.from(attachmentBase64, "base64");
        if (!bytes.length || bytes.length > 5 * 1024 * 1024) {
          return NextResponse.json({ error: "O anexo deve ter no máximo 5 MB.", requestId: code }, { status: 400 });
        }
        const safeName = (attachmentName || "anexo").replace(/[^a-zA-Z0-9._-]+/g, "-").slice(-120);
        attachmentPath = `${context.organizationId}/${appointments[0].appointment_date}/${Date.now()}-${safeName}`;
        const { error: uploadError } = await supabaseAdmin.storage
          .from("tucxa-agendamento-trocas-entidade")
          .upload(attachmentPath, bytes, { contentType: attachmentType || "application/octet-stream", upsert: false });
        if (uploadError) {
          console.error("[TUCXA troca entidade upload]", { requestId: code, error: uploadError });
          return NextResponse.json({
            error: "Não foi possível salvar o anexo da troca. Tente novamente sem o anexo ou verifique o Storage do Supabase.",
            requestId: code,
          }, { status: 500 });
        }
      }

      const { data: changedRows, error: changeError } = await supabaseAdmin.rpc(canAuthorizeExcess ? "oh_tucxa_ag36b_change_entity" : "oh_tucxa_change_appointment_entity", {
        ...excessArgs,
        p_organization_id: context.organizationId,
        p_appointment_ids: appointmentIds,
        p_new_entity_id: entityId,
        p_changed_by_person_id: context.personId,
        p_reason: reason,
        p_change_mode: action === "change-entity-bulk" ? "bulk" : "individual",
        p_attachment_path: attachmentPath,
        p_attachment_name: attachmentPath ? attachmentName || "anexo" : null,
        p_attachment_type: attachmentPath ? attachmentType : null,
      });
      if (changeError) {
        if (attachmentPath) await supabaseAdmin.storage.from("tucxa-agendamento-trocas-entidade").remove([attachmentPath]);
        const confirmation = ag36bConfirmationResponse(changeError, code, context, body, appointmentIds);
        if (confirmation) return confirmation;
        const message = asText(changeError.message);
        if (message.includes("AG36B_FIRST_TIME_DESTINATION_FORBIDDEN")) return NextResponse.json({ error: AG66_FIRST_DESTINATION, requestId: code }, { status: 409 });
        if (message.includes("PILOT_NO_AVAILABILITY")) {
          return NextResponse.json({ error: "A Entidade de destino não possui vagas suficientes para esta troca.", requestId: code }, { status: 409 });
        }
        if (message.includes("PILOT_ENTITY_NOT_SCHEDULED")) {
          return NextResponse.json({ error: "A Entidade de destino não atende nesta data.", requestId: code }, { status: 409 });
        }
        if (message.includes("PILOT_ENTITY_SUSPENDED")) {
          return NextResponse.json({ error: "A Entidade de destino está suspensa nesta data.", requestId: code }, { status: 409 });
        }
        if (message.includes("APPOINTMENT_NOT_FOUND")) {
          return NextResponse.json({ error: "Um ou mais agendamentos deixaram de estar disponíveis para a troca. Atualize o Acolhimento e tente novamente.", requestId: code }, { status: 409 });
        }
        if (message.includes("MULTIPLE_DATES_NOT_ALLOWED")) {
          return NextResponse.json({ error: "A troca em massa deve conter agendamentos de uma única data.", requestId: code }, { status: 400 });
        }
        if (message.includes("SAME_ENTITY_NOT_ALLOWED")) {
          return NextResponse.json({ error: "Escolha uma Entidade diferente da atual.", requestId: code }, { status: 400 });
        }
        // AG37: preserve database rules and report known conflicts instead of HTTP 500.
        const friendlyChangeError = pilotReservationError(changeError);
        if (friendlyChangeError.status < 500) {
          return NextResponse.json({ error: friendlyChangeError.message, requestId: code }, { status: friendlyChangeError.status });
        }
        if (message.includes("AG36B_INVALID_CONFIRMATION")) {
          return NextResponse.json({ error: "Confirmação excepcional inválida. Reabra a troca e confirme novamente.", requestId: code }, { status: 409 });
        }
        console.error("[TUCXA troca entidade RPC]", {
          requestId: code,
          action,
          appointmentCount: appointmentIds.length,
          sourceEntityIds,
          destinationEntityId: entityId,
          error: changeError,
        });
        return NextResponse.json({
          error: friendlyChangeError.status === 503 ? friendlyChangeError.message : "Não foi possível concluir a troca de Entidade no banco de dados. Confira a triagem antes de repetir a operação.",
          requestId: code,
        }, { status: friendlyChangeError.status });
      }

      // AG37: the RPC has committed. Ancillary failures must not look like a failed transfer.
      const postChangeWarnings: string[] = [];
      // AG65: a RPC grava a troca e o padrao juntos pelo gatilho do historico.
      // Nunca sobrescrever uma preferencia por uma chamada posterior separada.

      const { data: reorderedAppointments, error: reorderedAppointmentsError } = await supabaseAdmin
        .from("oh_consulente_appointments")
        .select("id,metadata")
        .eq("organization_id", context.organizationId)
        .in("id", appointmentIds);
      if (reorderedAppointmentsError) {
        console.error("[TUCXA AG37 troca pos-RPC ordem]", { requestId: code, dbCode: asText(reorderedAppointmentsError.code) });
        postChangeWarnings.push("Não foi possível consultar a nova ordem. Confira a triagem antes de enviar avisos manualmente.");
      }
      const changedOrderByAppointmentId = new Map(
        (reorderedAppointments ?? []).map((item) => [
          asText(item.id),
          Number(asRecord(item.metadata).order ?? 0) || null,
        ]),
      );

      let sent = 0;
      const failures: string[] = [];
      if (notify && !reorderedAppointmentsError) {
        await resolveRecipients(context.organizationId,appointments).catch(()=>{
          for(const r of appointments){r.whatsapp="";r.notification_contact_whatsapp="";}
        });
        for (const appointment of appointments) {
          await sendAg59Email(context.organizationId, appointment.person_id, "entity_change", [
            "TUCXA — Troca de Entidade", `Consulente: ${asText(appointment.consulente_name)}`,
            `Data: ${asText(appointment.appointment_date)}`, `Entidade anterior: ${entityNames.get(asText(appointment.entity_id)) || "Anterior"}`,
            `Nova Entidade: ${newEntityName}`,
          ].join("\n")).catch(() => false);
          const phone = normalizeBrazilPhone(appointment.notification_contact_whatsapp || appointment.whatsapp);
          if (!phone) {
            failures.push(`${asText(appointment.consulente_name) || "Consulente"}: sem WhatsApp`);
            continue;
          }
          try {
          const dispatch = await sendTucxaEntityChangeWhatsapp({
            fullName: firstTwoPersonNames(asText(appointment.consulente_name) || "Consulente"),
            recipientName: asText(appointment.notification_contact_name) || asText(appointment.consulente_name),
            whatsapp: phone,
            appointmentDate: asText(appointment.appointment_date),
            previousEntityName: entityNames.get(asText(appointment.entity_id)) || "Entidade anterior",
            newEntityName,
            reason,
            appointmentOrder: communicationOrder(settings.serviceOrderMode, changedOrderByAppointmentId.get(asText(appointment.id))),
          });
          if (dispatch.sent) sent += 1;
          else failures.push(`${asText(appointment.consulente_name) || "Consulente"}: ${dispatch.error || "falha no envio"}`);
          } catch (error) {
            console.error("[TUCXA AG37 troca pos-RPC WhatsApp]", { requestId: code, dbCode: asText(asRecord(error).code) });
            failures.push("Envio não confirmado. Confira antes de reenviar.");
          }
        }
      }
      if (notify && reorderedAppointmentsError) failures.push("Avisos não enviados: ordem não conferida.");

      const totalChanged = Array.isArray(changedRows) ? changedRows.length : appointmentIds.length;
      const firstTimePreserved = firstTimeAppointmentIds.size;
      const firstTimeMessage = firstTimePreserved > 0
        ? ` ${firstTimePreserved === 1 ? "A sinalização de Primeira vez foi preservada." : `${firstTimePreserved} atendimentos mantiveram a sinalização de Primeira vez.`}`
        : "";
      const emailDetails = transferEmail(asText(appointments[0]?.appointment_date), appointments.map(a => ({
        name: asText(a.consulente_name), from: entityNames.get(asText(a.entity_id)) || "Anterior", to: newEntityName,
        before: bookingOrder(a.metadata), after: changedOrderByAppointmentId.get(asText(a.id)) ?? null,
      })),reason+firstTimeMessage);
      await sendTucxaAppointmentAuditEmail({ event: "Troca de Entidade", message:emailDetails, appointmentDate: asText(appointments[0]?.appointment_date), entityName: newEntityName, details: `${totalChanged} agendamento(s). Motivo: ${reason}.${firstTimeMessage}` });
      await sendTucxaReceptionEventNotice({ organizationId: context.organizationId, eventId: crypto.randomUUID(),
        kind: "entity_change", emailDetails, details: ["TUCXA — TROCA DE ENTIDADE",
          `Data: ${asText(appointments[0]?.appointment_date)}`, `Agendamentos alterados: ${totalChanged}`,
          ...appointments.map(a => `${asText(a.consulente_name)}: ${entityNames.get(asText(a.entity_id)) || "Anterior"} (ordem ${bookingOrder(a.metadata) ?? "não informada"}) → ${newEntityName} (ordem ${changedOrderByAppointmentId.get(asText(a.id)) ?? "não informada"})`), `Motivo: ${reason}`].join("\n") });
      return NextResponse.json({
        ok: true,
        changed: totalChanged,
        firstTimePreserved,
        notified: sent,
        notificationFailures: failures,
        postChangeWarnings,
        requestId: code,
        message: (action === "change-entity-bulk"
          ? `${totalChanged} agendamento(s) alterado(s) para ${newEntityName}. ${notify ? `${sent} aviso(s) enviado(s).` : "Aviso por WhatsApp desativado."}${firstTimeMessage}`
          : `Entidade alterada para ${newEntityName}. ${notify ? (sent ? "Consulente avisado pelo WhatsApp." : "A alteração foi salva, mas o aviso não foi enviado.") : ""}${firstTimeMessage}`).trim() + (postChangeWarnings.length ? ` Atenção: ${postChangeWarnings.join(" ")} Código: ${code}` : ""),
      });
    }

    if (action === "consulente-alphabet") {
      const requestedLetter = normalizeSearchText(body.letter).slice(0, 1).toUpperCase();
      const appointmentDate = asText(body.appointmentDate);
      if (!requestedLetter) {
        return NextResponse.json({ ok: true, letters: "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split(""), letter: "", people: [] });
      }
      const people = asText(body.purpose) === "cadastro"
        ? (await supabaseAdmin.from("oh_people").select("id,full_name,whatsapp,email,notification_email,normalized_whatsapp,active,registration_source")
            .eq("organization_id", context.organizationId).eq("active", true).limit(1500)).data ?? []
        : await loadReceptionConsulentes(context.organizationId);
      let eligiblePeople = people;

      if (appointmentDate) {
        const dayEntities = await loadPilotDay(context.organizationId, appointmentDate);
        const passeAvailable = dayEntities.some((item) => /passe/i.test(item.name) && item.isAvailable && (item.available > 0 || canAuthorizeExcess));
        const availableEntityIds = new Set(dayEntities.filter((item) => item.isAvailable && (item.available > 0 || canAuthorizeExcess)).map((item) => item.id));
        const eligibility = await Promise.all(people.map(async (person) => {
          const preferences = await loadPilotPersonPreferences(context.organizationId, asText(person.id));
          if (!preferences.defaultEntityId) return { person, eligible: passeAvailable || availableEntityIds.size > 0 };
          return { person, eligible: availableEntityIds.has(preferences.defaultEntityId) || passeAvailable };
        }));
        eligiblePeople = eligibility.filter((item) => item.eligible).map((item) => item.person);
      }

      const letters = Array.from(new Set<string>(
        eligiblePeople
          .map((person) => normalizeSearchText(person.full_name).slice(0, 1).toUpperCase())
          .filter((letter): letter is string => /^[A-Z]$/.test(letter)),
      )).sort((left, right) => left.localeCompare(right, "pt-BR"));

      const selectedBasePeople = requestedLetter && /^[A-Z]$/.test(requestedLetter)
        ? eligiblePeople.filter((person) => normalizeSearchText(person.full_name).startsWith(requestedLetter.toLowerCase()))
        : [];

      const selectedPeople = await Promise.all(
        selectedBasePeople.map(async (person) => {
          const base = receptionConsulentePerson(person as Record<string, unknown>);
          const preferences = await loadPilotPersonPreferences(context.organizationId, base.id);
          let defaultEntityName = "";

          if (preferences.defaultEntityId) {
            const { data: entityRow, error: entityError } = await supabaseAdmin
              .from("oh_spiritual_entities")
              .select("id,name")
              .eq("organization_id", context.organizationId)
              .eq("id", preferences.defaultEntityId)
              .maybeSingle();
            if (entityError) throw entityError;
            defaultEntityName = asText(entityRow?.name);
          }

          return {
            ...base,
            defaultEntityId: preferences.defaultEntityId,
            defaultEntityName,
            allowDifferentEntity: preferences.allowDifferentEntity,
            allowFilhoCorrenteBooking: preferences.allowFilhoCorrenteBooking,
          };
        }),
      );

      return NextResponse.json({
        ok: true,
        letters,
        letter: requestedLetter,
        people: selectedPeople,
      });
    }

    if (action === "get-consulente") {
      const personId = asText(body.personId);
      if (!personId) return NextResponse.json({ error: "Consulente não informado." }, { status: 400 });
      const { data: person, error: personError } = await supabaseAdmin
        .from("oh_people")
        .select("id,full_name,whatsapp,normalized_whatsapp,email,notification_email,active")
        .eq("organization_id", context.organizationId)
        .eq("id", personId)
        .eq("active", true)
        .maybeSingle();
      if (personError) throw personError;
      if (!person?.id) return NextResponse.json({ error: "Consulente não localizado." }, { status: 404 });

      const eligibilityIndex = await loadPilotConsulenteEligibilityIndex(context.organizationId);
      const eligibilityReason = pilotConsulenteEligibilityReason(
        eligibilityIndex,
        asText(person.id),
        person.normalized_whatsapp || person.whatsapp,
      );
      if (eligibilityReason && asText(body.purpose) !== "cadastro") {
        return NextResponse.json({ error: eligibilityReason, requestId: code }, { status: 409 });
      }

      const preferences = await loadPilotPersonPreferences(context.organizationId, person.id);
      let defaultEntityName = "";
      let defaultIsFirst = false;
      if (preferences.defaultEntityId) {
        const { data: defaultEntity, error: defaultEntityError } = await supabaseAdmin
          .from("oh_spiritual_entities")
          .select("id,name,slug")
          .eq("organization_id", context.organizationId)
          .eq("id", preferences.defaultEntityId)
          .maybeSingle();
        if (defaultEntityError) throw defaultEntityError;
        defaultEntityName = asText(defaultEntity?.name);
        defaultIsFirst = isPilotFirstTimeEntity(defaultEntity);
      }

      const relatedConsulentes = await loadRelatedConsulentes(context.organizationId, person.id, body.purpose==="cadastro");
      const recipient=await recipientFor(context.organizationId,person.id);
      const {data:pref,error:prefError}=await supabaseAdmin.from("oh_tucxa_ag50_contacts").select("contact_id").eq("organization_id",context.organizationId).eq("person_id",person.id).maybeSingle();
      if(prefError)throw prefError;
      return NextResponse.json({
        ok: true,
        person: {
          firstTimeOnly:defaultIsFirst || (preferences.declaredFirstTime && !preferences.defaultEntityId && !(await personHasUsedPilotFirstTimeEntity(context.organizationId,person.id))),
          recipient, contact:pref?(pref.contact_id||"recepcao"):"auto",
          id: person.id,
          fullName: asText(person.full_name),
          whatsapp: asText(person.whatsapp),
          email: asText(person.notification_email) || (asText(person.email).endsWith("@organizacao-em-harmonia.local") ? "" : asText(person.email)),
          defaultEntityId: preferences.defaultEntityId,
          defaultEntityName,
          allowDifferentEntity: !defaultIsFirst && preferences.allowDifferentEntity,
          allowFilhoCorrenteBooking: preferences.allowFilhoCorrenteBooking,
          relatedConsulentes,
          whatsappUrl: whatsappUrl(asText(person.whatsapp)),
        },
      });
    }

    if (action === "update-related-consulente") {
      const ownerPersonId = asText(body.ownerPersonId);
      const requestedRelationshipId = asText(body.relationshipId);
      const historyAppointmentId = asText(body.historyAppointmentId);
      const defaultEntityId = asText(body.defaultEntityId);
      const allowDifferentEntity = asBoolean(body.allowDifferentEntity, true);

      if (!ownerPersonId || (!requestedRelationshipId && !historyAppointmentId)) {
        return NextResponse.json({
          error: "Informe o contato responsável e a pessoa vinculada.",
          requestId: code,
        }, { status: 400 });
      }
      if (!defaultEntityId) {
        return NextResponse.json({
          error: "Selecione a Entidade padrão da pessoa vinculada.",
          requestId: code,
        }, { status: 400 });
      }

      const { data: ownerPerson, error: ownerError } = await supabaseAdmin
        .from("oh_people")
        .select("id,active")
        .eq("organization_id", context.organizationId)
        .eq("id", ownerPersonId)
        .eq("active", true)
        .maybeSingle();
      if (ownerError) throw ownerError;
      if (!ownerPerson?.id) {
        return NextResponse.json({ error: "Contato responsável não localizado.", requestId: code }, { status: 404 });
      }

      if (defaultEntityId) {
        const { data: defaultEntity, error: defaultEntityError } = await supabaseAdmin
          .from("oh_spiritual_entities")
          .select("id,active,appointment_enabled")
          .eq("organization_id", context.organizationId)
          .eq("id", defaultEntityId)
          .maybeSingle();
        if (defaultEntityError) throw defaultEntityError;
        if (!defaultEntity?.id || defaultEntity.active === false || defaultEntity.appointment_enabled === false) {
          return NextResponse.json({ error: "A Entidade padrão escolhida não está ativa para agendamentos.", requestId: code }, { status: 409 });
        }
      }

      let relationshipId = requestedRelationshipId;
      let relatedPersonId = "";
      let relatedName = "";
      let relationship = "";

      if (relationshipId) {
        const { data: relationshipRow, error: relationshipError } = await supabaseAdmin
          .from("oh_tucxa_consulente_relationships")
          .select("id,related_person_id,related_name,relationship")
          .eq("organization_id", context.organizationId)
          .eq("owner_person_id", ownerPersonId)
          .eq("id", relationshipId)
          .maybeSingle();
        if (relationshipError) throw relationshipError;
        if (!relationshipRow?.id) {
          return NextResponse.json({ error: "Vínculo da pessoa não localizado para este contato.", requestId: code }, { status: 404 });
        }

        relatedPersonId = asText(relationshipRow.related_person_id);
        relatedName = asText(relationshipRow.related_name);
        relationship = asText(relationshipRow.relationship);
      } else {
        const { data: historyRow, error: historyError } = await supabaseAdmin
          .from("oh_consulente_appointments")
          .select("id,person_id,consulente_name,notification_contact_relationship")
          .eq("organization_id", context.organizationId)
          .eq("source_contact_person_id", ownerPersonId)
          .eq("notification_contact_type", "alternate")
          .eq("id", historyAppointmentId)
          .maybeSingle();
        if (historyError) throw historyError;
        if (!historyRow?.id) {
          return NextResponse.json({ error: "Histórico da pessoa vinculada não localizado.", requestId: code }, { status: 404 });
        }

        relatedPersonId = asText(historyRow.person_id);
        relatedName = asText(historyRow.consulente_name);
        relationship = asText(historyRow.notification_contact_relationship) || "Consulente";

        const { data: ownerRelationships, error: existingError } = await supabaseAdmin
          .from("oh_tucxa_consulente_relationships")
          .select("id,related_person_id,related_name,relationship")
          .eq("organization_id", context.organizationId)
          .eq("owner_person_id", ownerPersonId);
        if (existingError) throw existingError;

        const relatedByPerson = relatedPersonId
          ? (ownerRelationships ?? []).filter((item) => asText(item.related_person_id) === relatedPersonId)
          : [];
        const sameNameRelationships = (ownerRelationships ?? []).filter((item) => (
          normalizeSearchText(item.related_name) === normalizeSearchText(relatedName)
        ));
        const relatedBySnapshot = sameNameRelationships.filter((item) => (
          normalizeSearchText(item.relationship) === normalizeSearchText(relationship)
        ));
        const existingCandidates = relatedByPerson.length ? relatedByPerson : relatedBySnapshot;

        if (!relatedByPerson.length && !relatedBySnapshot.length && sameNameRelationships.length) {
          return NextResponse.json({
            error: "Já existe uma pessoa vinculada com este mesmo nome, mas com outro vínculo. Revise o cadastro antes de salvar para evitar juntar pessoas diferentes apenas pelo nome.",
            requestId: code,
          }, { status: 409 });
        }

        if (existingCandidates.length > 1) {
          return NextResponse.json({
            error: "Há mais de um vínculo compatível com este histórico. Revise o cadastro antes de salvar.",
            requestId: code,
          }, { status: 409 });
        }

        if (existingCandidates[0]?.id) {
          relationshipId = asText(existingCandidates[0].id);
        } else {
          const { data: insertedRelationship, error: insertRelationshipError } = await supabaseAdmin
            .from("oh_tucxa_consulente_relationships")
            .insert({
              organization_id: context.organizationId,
              owner_person_id: ownerPersonId,
              related_person_id: relatedPersonId || null,
              related_name: relatedName,
              relationship,
              default_entity_id: defaultEntityId || null,
              allow_different_entity: allowDifferentEntity,
              created_by_person_id: context.personId,
              updated_at: new Date().toISOString(),
            })
            .select("id")
            .single();
          if (insertRelationshipError) throw insertRelationshipError;
          relationshipId = asText(insertedRelationship?.id);
        }
      }

      if (!relationshipId || !relatedName) {
        return NextResponse.json({ error: "Não foi possível identificar a pessoa vinculada.", requestId: code }, { status: 409 });
      }

      if (relatedPersonId) {
        const { data: relatedPerson, error: relatedPersonError } = await supabaseAdmin
          .from("oh_people")
          .select("id,active")
          .eq("organization_id", context.organizationId)
          .eq("id", relatedPersonId)
          .eq("active", true)
          .maybeSingle();
        if (relatedPersonError) throw relatedPersonError;
        if (!relatedPerson?.id) {
          return NextResponse.json({ error: "O cadastro da pessoa vinculada não está ativo.", requestId: code }, { status: 409 });
        }

        await savePilotPersonPreferences(context.organizationId, relatedPersonId, {
          defaultEntityId,
          allowDifferentEntity,
        });
      }

      const { error: relationshipUpdateError } = await supabaseAdmin
        .from("oh_tucxa_consulente_relationships")
        .update({
          related_person_id: relatedPersonId || null,
          related_name: relatedName,
          relationship,
          default_entity_id: defaultEntityId || null,
          allow_different_entity: allowDifferentEntity,
          updated_at: new Date().toISOString(),
        })
        .eq("organization_id", context.organizationId)
        .eq("owner_person_id", ownerPersonId)
        .eq("id", relationshipId);
      if (relationshipUpdateError) throw relationshipUpdateError;

      const relatedConsulentes = await loadRelatedConsulentes(context.organizationId, ownerPersonId);
      return NextResponse.json({
        ok: true,
        message: "Preferências da pessoa vinculada atualizadas.",
        relatedConsulentes,
      });
    }

    if(action==="ag54-check"||action==="ag54-apply"){
      const id=asText(body.personId);
      if(!id || !(await loadReceptionConsulentes(context.organizationId)).some(p=>p.id===id)) return NextResponse.json({error:"Selecione um consulente ativo."},{status:409});
      const mode=action==="ag54-check"?"check":asText(body.mode);
      if(action==="ag54-apply" && context.excessRole!=="recepcao")return NextResponse.json({error:"Somente quem possui a função Recepção pode excluir ou inativar."},{status:403});
      if(action==="ag54-apply" && (body.confirm!=="CONFIRMO" || !["delete","retire"].includes(mode))) return NextResponse.json({error:"Confirmação inválida."},{status:400});
      const {data,error}=await supabaseAdmin.rpc("oh_ag54_remove",{p_org:context.organizationId,p_actor:context.personId,p_id:id,p_mode:mode});
      if(error)return NextResponse.json({error:ag62Message(error.message)||(error.message.includes("AG54_CHANGED")?"As dependências mudaram. Consulte novamente.":"Operação bloqueada pelo banco; nenhuma exclusão foi confirmada. Consulte novamente.")},{status:409});
      if(action==="ag54-apply" && data?.ok!==true)return NextResponse.json({error:data?.reason||"Cadastro preservado. Consulte novamente."},{status:409});
      return NextResponse.json(data);
    }
    if(action==="ag50-retire"){
      return NextResponse.json({error:"Atualize a página e utilize a verificação de exclusão/inativação AG62."},{status:409});
    }
    if (action === "ag59-contact-lookup") {
      const mode = asText(body.mode);
      const reception = context.excessRole === "recepcao";
      if (!ag59Modes(reception).some(value => value === mode) || mode === "own") {
        return NextResponse.json({ error: "Seu perfil não permite escolher esse contato." }, { status: 403 });
      }
      const query = asText(body.query);
      const phone = mode === "self" ? ag57Phone(context.whatsapp) : mode === "reception" ? AG57_RECEPTION_PHONE : ag57Phone(query);
      if (mode === "responsible" && !phone && /^[\p{L}\p{M} .'-]{3,160}$/u.test(query)) {
        const { data, error } = await supabaseAdmin.rpc("oh_ag59_contact_name_lookup", { p_org: context.organizationId, p_query: query });
        if (error) throw error;
        const rows = Array.isArray(data) ? data : [];
        if (rows.length > 25) return NextResponse.json({ error: "Muitos cadastros localizados. Informe um nome mais completo ou WhatsApp com DDD." }, { status: 400 });
        return NextResponse.json({ ok: true, found: rows.length > 0, name: query, matches: rows.map(row => ({ id: row.id, fullName: row.full_name, whatsapp: row.selectable ? row.phone : "", selectable: row.selectable === true })) });
      }
      if (!phone || (mode !== "reception" && phone === AG57_RECEPTION_PHONE && !(mode === "self" && reception))) return NextResponse.json({ error: "Informe um WhatsApp próprio válido com DDD. O número institucional tem opção própria." }, { status: 400 });
      const { data, error } = await supabaseAdmin.rpc("oh_ag57_phone_lookup", { p_org: context.organizationId, p_phone: phone });
      if (error) throw error;
      const rows = Array.isArray(data) ? data : [];
      if (rows.length === 0 && mode === "responsible") return NextResponse.json({ ok: true, found: false, phone });
      const person = rows[0];
      if (rows.length !== 1 || !person?.active || person.phone !== phone || (mode === "self" && person.id !== context.personId) || ((mode === "reception" || phone === AG57_RECEPTION_PHONE) && !ag57InstitutionalQuery(asText(person.full_name)))) {
        return NextResponse.json({ error: "Contato inexistente, inativo, duplicado ou divergente. Revise a Base Única antes de continuar." }, { status: 409 });
      }
      return NextResponse.json({ ok: true, found: true, person: { id: person.id, fullName: person.full_name, whatsapp: phone } });
    }
    if (action === "ag59-create-dependent") {
      const mode = asText(body.mode);
      const reception = context.excessRole === "recepcao";
      if (!ag59Modes(reception).some(value => value === mode) || mode === "own") {
        return NextResponse.json({ error: "Seu perfil não pode escolher esse tipo de responsável. Atualize a sessão." }, { status: 403 });
      }
      const name = asText(body.fullName).replace(/\s+/g, " ");
      const email = asText(body.email).toLowerCase();
      const contactId = mode === "self" ? context.personId : asText(body.contactId);
      const contactPhone = ag57Phone(body.contactPhone);
      const relation = mode === "reception" ? "Responsabilidade da Recepção" : mode === "self" ? "Pessoa sob responsabilidade" : asText(body.relationship);
      if (!ag57Name(name) || body.privacyAccepted !== true || (email && (!ag59ValidEmail(email) || body.emailChannelsConfirmed !== true)) ||
          !/^[0-9a-f-]{36}$/i.test(contactId) || !contactPhone || !relation || relation.length > 80) {
        return NextResponse.json({ error: "Confira nome completo sem números, responsável confirmado, vínculo, e ciência do Aviso de Privacidade." }, { status: 400 });
      }
      const visit=ag62Visit(body);
      if(!visit)return NextResponse.json({error:AG62_VISIT_ERROR},{status:400});
      await assertAg63EmailAvailable(context.organizationId, email);
      const { data, error } = await supabaseAdmin.rpc("oh_ag62_create_dependent", {
        p_first:visit.firstTime,p_entity:visit.defaultEntityId,
        p_org: context.organizationId, p_actor: context.personId, p_name: name, p_email: email,
        p_mode: mode, p_contact: contactId, p_phone: contactPhone, p_relation: relation,
      });
      if (error) {
        const messages: Record<string, string> = {
          AG57_ROLE: "Sua função não permite este responsável. Atualize a sessão.",
          AG57_ACTOR: "Seu cadastro ou vínculo institucional não está ativo.",
          AG57_CONTACT: "O responsável precisa ter WhatsApp próprio válido e cadastro ativo.",
          AG57_CONTACT_CHANGED: "O WhatsApp do responsável mudou. Pesquise novamente.",
          AG57_PHONE_OCCUPIED: "WhatsApp duplicado ou divergente. Revise a Base Única.",
          AG57_NAME_REVIEW: "Já há uma pessoa com esse nome neste vínculo. Confira o cadastro existente antes de criar outro.",
          AG57_INVALID: "Confira os dados do consulente.",
          AG57_RELATION: "Informe o tipo de vínculo.",
        };
        const emailError = ag63Error(error);
        if (emailError) return NextResponse.json({ error: emailError.message }, { status: emailError.status });
        const visitMessage=ag62Message(error.message);
        if(visitMessage)return NextResponse.json({error:visitMessage},{status:409});
        const specific = Object.keys(messages).find(key => error.message.includes(key));
        if (specific) return NextResponse.json({ error: messages[specific] }, { status: specific === "AG57_ROLE" || specific === "AG57_ACTOR" ? 403 : 409 });
        throw error;
      }
      return NextResponse.json({ ok: true, person: { id: data, fullName: name, whatsapp: "", email, contact: contactId } });
    }
    if (action === "ag57-contact-lookup") {
      const mode = asText(body.mode);
      const reception = context.excessRole === "recepcao";
      if (!reception || !["responsible", "reception"].includes(mode)) {
        return NextResponse.json({ error: "A escolha de responsável ou da Recepção exige a Função Recepção ativa." }, { status: 403 });
      }
      const query = asText(body.query);
      const phone = mode === "reception" && ag57InstitutionalQuery(query) ? AG57_RECEPTION_PHONE : ag57Phone(query);
      if (!phone || (mode === "reception" && phone !== AG57_RECEPTION_PHONE) || (mode === "responsible" && phone === AG57_RECEPTION_PHONE)) {
        return NextResponse.json({ error: mode === "reception" ? "Informe Recepção do Tucxa ou (19) 98904-5150." : "Informe o celular do responsável com DDD. Para o número institucional, use a opção Recepção." }, { status: 400 });
      }
      const { data, error } = await supabaseAdmin.rpc("oh_ag57_phone_lookup", { p_org: context.organizationId, p_phone: phone });
      if (error) throw error;
      const matches = Array.isArray(data) ? data : [];
      if (matches.length > 1 || (matches.length === 1 && (matches[0].active !== true || matches[0].phone !== phone))) {
        return NextResponse.json({ error: "WhatsApp duplicado, inativo ou divergente. Revise a Base Única antes de continuar." }, { status: 409 });
      }
      if (!matches.length && mode === "reception") return NextResponse.json({ error: "Cadastro institucional da Recepção não encontrado. Revise a Base Única." }, { status: 409 });
      const person = matches[0];
      if (person && mode === "reception" && !ag57InstitutionalQuery(asText(person.full_name))) {
        return NextResponse.json({ error: "O celular institucional está atribuído a outro nome. Revise o cadastro da Recepção na Base Única." }, { status: 409 });
      }
      return NextResponse.json({ ok: true, found: !!person, phone, person: person ? { id: person.id, fullName: person.full_name, whatsapp: phone } : null });
    }
    if (action === "ag57-create-dependent") {
      const mode = asText(body.mode);
      const reception = context.excessRole === "recepcao";
      if (!ag57Modes(reception).some(value => value === mode) || mode === "own") {
        return NextResponse.json({ error: "Seu perfil não pode escolher esse tipo de responsável. Atualize a sessão." }, { status: 403 });
      }
      const name = asText(body.fullName).replace(/\s+/g, " ");
      const email = asText(body.email).toLowerCase();
      const contactId = mode === "self" ? context.personId : asText(body.contactId);
      const contactPhone = mode === "self" ? ag57Phone(context.whatsapp) : ag57Phone(body.contactPhone);
      const relation = mode === "reception" ? "Responsabilidade da Recepção" : mode === "self" ? "Pessoa sob responsabilidade" : asText(body.relationship);
      if (!ag57Name(name) || body.privacyAccepted !== true || !ag63ValidEmail(email) ||
          !/^[0-9a-f-]{36}$/i.test(contactId) || (mode !== "self" && !contactPhone) || !relation || relation.length > 80) {
        return NextResponse.json({ error: "Confira nome completo sem números, responsável confirmado, vínculo, e ciência do Aviso de Privacidade." }, { status: 400 });
      }
      const visit=ag62Visit(body);
      if(!visit)return NextResponse.json({error:AG62_VISIT_ERROR},{status:400});
      await assertAg63EmailAvailable(context.organizationId, email);
      const { data, error } = await supabaseAdmin.rpc("oh_ag62_create_dependent", {
        p_first:visit.firstTime,p_entity:visit.defaultEntityId,
        p_org: context.organizationId, p_actor: context.personId, p_name: name, p_email: email,
        p_mode: mode, p_contact: contactId, p_phone: contactPhone, p_relation: relation,
      });
      if (error) {
        const messages: Record<string, string> = {
          AG57_ROLE: "Sua função não permite este responsável. Atualize a sessão.",
          AG57_ACTOR: "Seu cadastro ou vínculo institucional não está ativo.",
          AG57_CONTACT: "O responsável precisa ter WhatsApp próprio válido e cadastro ativo.",
          AG57_CONTACT_CHANGED: "O WhatsApp do responsável mudou. Pesquise novamente.",
          AG57_PHONE_OCCUPIED: "WhatsApp duplicado ou divergente. Revise a Base Única.",
          AG57_NAME_REVIEW: "Já há uma pessoa com esse nome neste vínculo. Confira o cadastro existente antes de criar outro.",
          AG57_INVALID: "Confira os dados do consulente.",
          AG57_RELATION: "Informe o tipo de vínculo.",
        };
        const emailError = ag63Error(error);
        if (emailError) return NextResponse.json({ error: emailError.message }, { status: emailError.status });
        const visitMessage=ag62Message(error.message);
        if(visitMessage)return NextResponse.json({error:visitMessage},{status:409});
        const specific = Object.keys(messages).find(key => error.message.includes(key));
        if (specific) return NextResponse.json({ error: messages[specific] }, { status: specific === "AG57_ROLE" || specific === "AG57_ACTOR" ? 403 : 409 });
        throw error;
      }
      return NextResponse.json({ ok: true, person: { id: data, fullName: name, whatsapp: "", email, contact: contactId } });
    }
    if (action === "ag50-new") {
      // A tela antiga escolhia Recepção implicitamente. Não permitir mais esse atalho.
      return NextResponse.json({ error: "Atualize a página e escolha um responsável no novo cadastro assistido." }, { status: 409 });
    }
    if (action === "update-consulente") {
      const personId = asText(body.personId);
      const fullName = asText(body.fullName);
      const whatsapp = normalizeBrazilPhone(body.whatsapp);
      const email = asText(body.email).toLowerCase();
      const defaultEntityId = asText(body.defaultEntityId);
      const allowDifferentEntity = asBoolean(body.allowDifferentEntity, true);
      const allowFilhoCorrenteBooking = body.allowFilhoCorrenteBooking === true;
      if (!personId || !fullName || /\p{N}/u.test(fullName) || (asText(body.whatsapp) && whatsapp.length !== 11)) return NextResponse.json({ error: "Informe pessoa, nome e telefone válidos.", requestId: code }, { status: 400 });
      if (!ag63ValidEmail(email)) return NextResponse.json({ error: AG63_EMAIL_INVALID }, { status: 400 });
      // A Recepcao pode editar o cadastro de Filho da Corrente, mas somente
      // o parametro individual aprovado permite agendar (default false).
      const eligibilityIndex = await loadPilotConsulenteEligibilityIndex(context.organizationId);
      if (!allowFilhoCorrenteBooking) {
        const eligibilityReason = pilotConsulenteEligibilityReason(eligibilityIndex, personId, whatsapp);
        if (eligibilityReason && !eligibilityIndex.filhoPersonIds.has(personId)) {
          return NextResponse.json({ error: eligibilityReason, requestId: code }, { status: 409 });
        }
      } else if (eligibilityIndex.entityPersonIds.has(personId)) {
        return NextResponse.json({ error: "Esta excecao nao se aplica a Cavalinhos/Entidades.", requestId: code }, { status: 409 });
      }

      const previousPreferences = await loadPilotPersonPreferences(context.organizationId, personId);
      if (previousPreferences.defaultEntityId && previousPreferences.defaultEntityId !== defaultEntityId) {
        const {data: previousEntity,error: previousError}=await supabaseAdmin.from("oh_spiritual_entities")
          .select("id,name,slug").eq("organization_id",context.organizationId).eq("id",previousPreferences.defaultEntityId).maybeSingle();
        if(previousError)throw previousError;
        if(isPilotFirstTimeEntity(previousEntity))return NextResponse.json({error:ag62Message("AG65_PENDING_TRANSFER"),requestId:code},{status:409});
      }

      if(defaultEntityId){
      const { data: defaultEntity, error: defaultEntityError } = await supabaseAdmin
        .from("oh_spiritual_entities")
        .select("id,active,appointment_enabled")
        .eq("organization_id", context.organizationId)
        .eq("id", defaultEntityId)
        .maybeSingle();
      if (defaultEntityError) throw defaultEntityError;
      if (!defaultEntity?.id || defaultEntity.active === false || defaultEntity.appointment_enabled === false) {
        return NextResponse.json({ error: "A Entidade padrão escolhida não está ativa para agendamentos.", requestId: code }, { status: 409 });
      }

      }
      const {error:saveError}=await supabaseAdmin.rpc("oh_ag50_edit",{p_org:context.organizationId,p_actor:context.personId,p_id:personId,p_op:"edit",
        p_values:{name:fullName,whatsapp,email,contact:asText(body.contact)||"auto"}});
      if(saveError){
        const emailError = ag63Error(saveError);
        if (emailError) return NextResponse.json({ error: emailError.message }, { status: emailError.status });
        const msg=saveError.message;
        return NextResponse.json({error:msg.includes("AG50_DUPLICATE")?"Este número já pertence a outro cadastro. Use um vínculo para receber avisos.":
          msg.includes("AG50_LOGIN")?"Este número está ligado a uma conta de acesso. Confira a conta antes de remover.":
          "Não foi possível salvar. Confira o WhatsApp e o vínculo ativo do responsável."},{status:409});
      }
      await savePilotPersonPreferences(context.organizationId, personId, { defaultEntityId, allowDifferentEntity, allowFilhoCorrenteBooking });
      return NextResponse.json({ ok: true, message: "Cadastro do Consulente atualizado." });
    }

    if (action === "save-entity") {
      const requestedEntityId = asText(body.entityId);
      const name = asText(body.name);
      const description = asText(body.description);
      const displayOrderMonday = Number(body.displayOrderMonday);
      const displayOrderTuesday = Number(body.displayOrderTuesday);
      if (![displayOrderMonday, displayOrderTuesday].every((value) => Number.isInteger(value) && value >= 0 && value <= 9999)) {
        return NextResponse.json({ error: "A ordem de segunda e terça deve ser de 0 a 9999." }, { status: 400 });
      }
      const displayOrder = displayOrderMonday;
      const cavalinhoPersonId = asText(body.cavalinhoPersonId);
      const capacity = Math.max(1, Math.round(Number(body.capacity ?? 4) || 4));
      const entityActive = body.active !== false;
      const cavalinhoWhatsappEnabled = body.cavalinhoWhatsappEnabled === true;
      const acceptsFirstTimeTransfers = body.acceptsFirstTimeTransfers === true;
      const allowsNondefaultBooking = body.allowsNondefaultBooking === true;
      const allowsSameDayBooking = body.allowsSameDayBooking === true;
      const mondayOccurrences = occurrenceList(body.mondayOccurrences);
      const tuesdayOccurrences = occurrenceList(body.tuesdayOccurrences);
      if (!name) return NextResponse.json({ error: "Informe o nome da Entidade." }, { status: 400 });
      if (entityActive && !mondayOccurrences.length && !tuesdayOccurrences.length) {
        return NextResponse.json({ error: "Defina pelo menos uma ocorrência de segunda ou terça para a Entidade." }, { status: 400 });
      }

      let entityId = requestedEntityId;
      if (entityId && !entityActive) {
        const result = await ag61Apply({
          organizationId: context.organizationId, entityId, actorId: context.personId, source: "pilot",
          confirmation: body.ag61Confirmation,
          patch: {
            name, appointment_notes: description || null, daily_capacity: capacity,
            pilot_display_order: displayOrder, pilot_display_order_monday: displayOrderMonday,
            pilot_display_order_tuesday: displayOrderTuesday,
            usual_days: [mondayOccurrences.length ? "segunda" : "", tuesdayOccurrences.length ? "terca" : ""].filter(Boolean),
            appointment_enabled: false, active: false,
            pilot_cavalinho_whatsapp_enabled: cavalinhoWhatsappEnabled,
            pilot_accepts_first_time_transfers: acceptsFirstTimeTransfers,
            pilot_allows_nondefault_booking: allowsNondefaultBooking,
            pilot_allows_same_day_booking: allowsSameDayBooking,
          },
          pilotSync: {
            schedule: [
              ...mondayOccurrences.map(occurrence => ({weekday: "segunda", occurrence})),
              ...tuesdayOccurrences.map(occurrence => ({weekday: "terca", occurrence})),
            ],
            cavalinhoPersonId,
          },
        });
        return NextResponse.json({ok:true,entityId,message:"Entidade inativada. O histórico foi preservado." + ag61ResultMessage(result.quantity,result.futureAppointments)});
      }
      if (entityId) {
        const { data, error } = await supabaseAdmin
          .from("oh_spiritual_entities")
          .update({
            name,
            appointment_notes: description || null,
            daily_capacity: capacity,
            pilot_display_order: displayOrder,
            pilot_display_order_monday: displayOrderMonday,
            pilot_display_order_tuesday: displayOrderTuesday,
            usual_days: [mondayOccurrences.length ? "segunda" : "", tuesdayOccurrences.length ? "terca" : ""].filter(Boolean),
            appointment_enabled: entityActive,
            pilot_cavalinho_whatsapp_enabled: cavalinhoWhatsappEnabled,
            pilot_accepts_first_time_transfers: acceptsFirstTimeTransfers,
            pilot_allows_nondefault_booking: allowsNondefaultBooking,
            pilot_allows_same_day_booking: allowsSameDayBooking,
            active: entityActive,
            updated_at: new Date().toISOString(),
          })
          .eq("organization_id", context.organizationId)
          .eq("id", entityId)
          .select("id")
          .maybeSingle();
        if (error) throw error;
        if (!data?.id) return NextResponse.json({ error: "Entidade não localizada." }, { status: 404 });
      } else {
        const baseSlug = slugify(name);
        let slug = baseSlug;
        let suffix = 2;
        while (true) {
          const { data: existing, error: existingError } = await supabaseAdmin
            .from("oh_spiritual_entities")
            .select("id")
            .eq("organization_id", context.organizationId)
            .eq("slug", slug)
            .maybeSingle();
          if (existingError) throw existingError;
          if (!existing?.id) break;
          slug = `${baseSlug}-${suffix}`;
          suffix += 1;
        }

        const { data, error } = await supabaseAdmin
          .from("oh_spiritual_entities")
          .insert({
            organization_id: context.organizationId,
            name,
            slug,
            line: "Atendimento Filhos de Fora",
            entity_type: "Entidade de atendimento",
            usual_days: [mondayOccurrences.length ? "segunda" : "", tuesdayOccurrences.length ? "terca" : ""].filter(Boolean),
            daily_capacity: capacity,
            pilot_display_order: displayOrder,
            pilot_display_order_monday: displayOrderMonday,
            pilot_display_order_tuesday: displayOrderTuesday,
            appointment_enabled: entityActive,
            pilot_cavalinho_whatsapp_enabled: cavalinhoWhatsappEnabled,
            pilot_accepts_first_time_transfers: acceptsFirstTimeTransfers,
            pilot_allows_nondefault_booking: allowsNondefaultBooking,
            pilot_allows_same_day_booking: allowsSameDayBooking,
            appointment_notes: description || "Cadastro realizado pela Recepção no piloto de agendamentos.",
            notes: "Cadastro realizado pelo piloto de Agendamento.",
            active: entityActive,
          })
          .select("id")
          .single();
        if (error) throw error;
        entityId = asText(data?.id);
      }

      const { error: deleteScheduleError } = await supabaseAdmin
        .from("oh_tucxa_pilot_entity_schedule")
        .delete()
        .eq("organization_id", context.organizationId)
        .eq("entity_id", entityId);
      if (deleteScheduleError) throw deleteScheduleError;

      const scheduleRows = [
        ...mondayOccurrences.map((occurrence) => ({ weekday: "segunda", occurrence })),
        ...tuesdayOccurrences.map((occurrence) => ({ weekday: "terca", occurrence })),
      ].map((item) => ({
        organization_id: context.organizationId,
        entity_id: entityId,
        weekday: item.weekday,
        month_occurrence: item.occurrence,
        default_capacity: capacity,
        active: entityActive,
      }));

      if (scheduleRows.length) {
        const { error: scheduleError } = await supabaseAdmin
          .from("oh_tucxa_pilot_entity_schedule")
          .insert(scheduleRows);
        if (scheduleError) throw scheduleError;
      }

      const { error: unlinkError } = await supabaseAdmin
        .from("oh_person_entity_links")
        .delete()
        .eq("organization_id", context.organizationId)
        .eq("entity_id", entityId)
        .eq("relationship_type", "recebe");
      if (unlinkError) throw unlinkError;

      if (cavalinhoPersonId) {
        const { error: linkError } = await supabaseAdmin
          .from("oh_person_entity_links")
          .insert({
            organization_id: context.organizationId,
            person_id: cavalinhoPersonId,
            entity_id: entityId,
            relationship_type: "recebe",
            active: true,
          });
        if (linkError) throw linkError;
      }

      return NextResponse.json({ ok: true, entityId, message: requestedEntityId ? (entityActive ? "Cadastro e calendário da Entidade atualizados." : "Entidade inativada. O cadastro e o calendário foram preservados para futura reativação.") : "Entidade cadastrada e incluída no calendário do piloto." });
    }

    if (action === "confirm-manual") {
      const appointmentId = asText(body.appointmentId);
      if (!appointmentId) return NextResponse.json({ error: "Agendamento não informado.", requestId: code }, { status: 400 });
      const now = new Date().toISOString();
      const { data, error } = await supabaseAdmin
        .from("oh_consulente_appointments")
        .update({
          status: "confirmado",
          confirmation_status: "confirmed",
          confirmed_at: now,
          confirmation_channel: "recepcao",
          cancelled_at: null,
          cancelled_by_person_id: null,
          cancellation_reason: null,
          updated_at: now,
        })
        .eq("organization_id", context.organizationId)
        .eq("id", appointmentId)
        .select("id")
        .maybeSingle();
      if (error) throw error;
      if (!data?.id) return NextResponse.json({ error: "Agendamento não localizado.", requestId: code }, { status: 404 });
      return NextResponse.json({ ok: true, message: "Agendamento confirmado pela Recepção." });
    }

    if (action === "cancel") {
      const appointmentId = asText(body.appointmentId);
      const reason = asText(body.reason);
      const attachmentName = asText(body.attachmentName);
      const attachmentType = asText(body.attachmentType).toLowerCase();
      const attachmentBase64 = asText(body.attachmentBase64);
      if (!appointmentId) return NextResponse.json({ error: "Agendamento não informado.", requestId: code }, { status: 400 });
      if (!reason) return NextResponse.json({ error: "Informe o motivo do cancelamento.", requestId: code }, { status: 400 });

      let attachmentPath: string | null = null;
      if (attachmentBase64) {
        const allowedType = attachmentType.startsWith("image/") || attachmentType === "application/pdf";
        if (!allowedType) {
          return NextResponse.json({ error: "O anexo deve ser uma imagem ou arquivo PDF.", requestId: code }, { status: 400 });
        }
        const bytes = Buffer.from(attachmentBase64, "base64");
        if (!bytes.length || bytes.length > 5 * 1024 * 1024) {
          return NextResponse.json({ error: "O anexo deve ter no máximo 5 MB.", requestId: code }, { status: 400 });
        }
        const safeName = (attachmentName || "anexo").replace(/[^a-zA-Z0-9._-]+/g, "-").slice(-120);
        attachmentPath = `${context.organizationId}/${appointmentId}/${Date.now()}-${safeName}`;
        const { error: uploadError } = await supabaseAdmin.storage
          .from("tucxa-agendamento-cancelamentos")
          .upload(attachmentPath, bytes, { contentType: attachmentType || "application/octet-stream", upsert: false });
        if (uploadError) throw uploadError;
      }

      const now = new Date().toISOString();
      const { data, error } = await supabaseAdmin
        .from("oh_consulente_appointments")
        .update({
          status: "cancelado",
          confirmation_status: "declined",
          cancelled_at: now,
          cancelled_by_person_id: context.personId,
          cancellation_reason: reason,
          cancellation_attachment_path: attachmentPath,
          cancellation_attachment_name: attachmentPath ? attachmentName || "anexo" : null,
          cancellation_attachment_type: attachmentPath ? attachmentType : null,
          updated_at: now,
        })
        .eq("organization_id", context.organizationId)
        .eq("id", appointmentId)
        .neq("status", "cancelado")
        .select("id")
        .maybeSingle();
      if (error) {
        if (attachmentPath) await supabaseAdmin.storage.from("tucxa-agendamento-cancelamentos").remove([attachmentPath]);
        throw error;
      }
      if (!data?.id) {
        if (attachmentPath) await supabaseAdmin.storage.from("tucxa-agendamento-cancelamentos").remove([attachmentPath]);
        return NextResponse.json({ error: "Agendamento não localizado.", requestId: code }, { status: 404 });
      }
      await sendTucxaCancellationReceptionNotice(context.organizationId, appointmentId);
      return NextResponse.json({ ok: true, message: "Agendamento cancelado e vaga liberada." });
    }

    return NextResponse.json({ error: "Ação não reconhecida.", requestId: code }, { status: 400 });
  } catch (error) {
    const emailError = ag63Error(error);
    if (emailError) return NextResponse.json({ error: emailError.message }, { status: emailError.status });
    if (error instanceof Ag61Conflict) return NextResponse.json({error:error.message,ag61Impact:error.impact,requestId:code},{status:409});
    if (asText(asRecord(error).message).includes("AG61_UNAVAILABLE_DEFAULT")) return NextResponse.json({error:"A entidade padrão selecionada está indisponível. Atualize o cadastro e escolha uma entidade ativa.",requestId:code},{status:409});
    if (asText(asRecord(error).message).includes("AG61_PENDING_DEFAULTS")) return NextResponse.json({error:"Existem consulentes vinculados. Reabra a inativação para conferir o impacto.",requestId:code},{status:409});
    const friendly = pilotReservationError(error);
    const info = asRecord(error);
    // AG32: log estruturado apenas no servidor; correlacione pelo requestId.
    if (friendly.status >= 500 || (diagnosticAction === "book" && bookedAppointmentId)) {
      console.error("[TUCXA piloto recepcao POST AG32]", {
        requestId: code,
        action: diagnosticAction,
        stage: bookingStep,
        bookingPersisted: Boolean(bookedAppointmentId),
        appointmentId: bookedAppointmentId || undefined,
        dbCode: asText(info.code),
        dbMessage: asText(info.message).slice(0, 500),
        dbHint: asText(info.hint).slice(0, 250),
      });
    }
    if (diagnosticAction === "book" && bookedAppointmentId) {
      // Nunca sugerir repeticao automatica: o INSERT ja foi concluido.
      return NextResponse.json({
        error: "A reserva pode ter sido criada, mas houve falha ao finalizar os avisos/dados. Verifique a lista antes de tentar novamente.",
        requestId: code,
        bookingMayExist: true,
      }, { status: 500 });
    }
    return NextResponse.json({ error: friendly.message, requestId: code }, { status: friendly.status });
  }
}
