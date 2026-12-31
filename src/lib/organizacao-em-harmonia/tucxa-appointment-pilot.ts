import { ag62Message } from "@/lib/organizacao-em-harmonia/tucxa-ag62";
import { bookingOrder, isArchived } from "@/lib/organizacao-em-harmonia/tucxa-ag39-order";
import { tucxaExcessAuthorizationLabel } from "@/lib/organizacao-em-harmonia/tucxa-appointment-reception-summary";
import { createHash, randomBytes } from "node:crypto";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { approvedPilotExcessRole, resolveAppointmentCapabilities } from "@/lib/organizacao-em-harmonia/appointment-permissions";
import { isTucxaCalendarDateOpen, loadTucxaCalendarEvents, tucxaCalendarPermitsDate } from "@/lib/organizacao-em-harmonia/tucxa-pilot-calendar";

const SAO_PAULO_TIME_ZONE = "America/Sao_Paulo";
export const PILOT_ACTIVE_STATUSES = ["solicitado", "confirmado", "aprovado", "presente", "concluido"];

export type PilotEntityAvailability = {
  id: string;
  name: string;
  slug: string;
  /** Nome completo apenas para exibir no autoagendamento do Consulente. */
  displayName: string;
  capacity: number;
  booked: number;
  assignedCount?: number;
  available: number;
  isAvailable: boolean;
  suspendedReason: string;
};

export type PilotDateOption = {
  date: string;
  weekday: "segunda" | "terca";
  monthOccurrence: number;
  label: string;
};

export type PilotSettings = {
  confirmationCutoff: string;
  autoCancelExpiredConfirmations: boolean;
  appointmentTime: string;
  arrivalWindow: string;
  doorClosesAt: string;
  doorReopensAt: string;
  endTime: string;
  daysAhead: number;
  smsEnabled: boolean;
  rolloutStage: "reception" | "consulente" | "all";
  selfServiceEnabled: boolean;
  selfServiceViewMode: "entity_day" | "day_entity" | "both";
  useDefaultEntity: boolean;
  allowDifferentEntity: boolean;
  serviceOrderMode: "booking" | "arrival";
  triageDisplayOrder: "booking" | "alphabetical";
  triageEntityPaginationEnabled: boolean;
  triageConsulentePaginationEnabled: boolean;
  triageCadernoPaginationEnabled: boolean;
  forwardingPaginationEnabled: boolean;
  confirmationReminderOffsetsHours: number[];
  cavalinhoDailyWhatsappEnabled: boolean;
  cavalinhoDailyWhatsappTime: string;
  receptionDailyWhatsappEnabled: boolean;
  receptionDailyWhatsappTime: string;
  automaticDispatchWeekdays: number[];
};

export type PilotPersonPreferences = {
  defaultEntityId: string;
  defaultEntityChangedAt: string;
  allowDifferentEntity: boolean;
  allowFilhoCorrenteBooking: boolean;
  declaredFirstTime: boolean;
  reminderWhatsappEnabled: boolean;
  reminderOffsetsHours: number[];
  receptionSummaryChannels: string[];
  receptionNewBookingChannels: string[];
  receptionLinkRequestChannels: string[];
  receptionEntityChangeChannels: string[];
  receptionRescheduleChannels: string[];
  receptionCancellationChannels: string[];
  receptionSummaryViewMode: "entity_day" | "day_entity" | "both";
  receptionEntityOrderMode: "alphabetical" | "custom";
  linkPageSize?: number;
  showViews?: boolean;
  showLetters?: boolean;
  showForwardingLetters?: boolean;
  paginateLinks?: boolean;
  receptionOpenAcolhimentoOnLogin: boolean;
  consulenteOpenUpcomingOnLogin: boolean;
};

export type PilotConsulenteBookingRule = {
  mode: "first_time_only" | "default_entity" | "awaiting_default_entity";
  defaultEntityId: string;
};

type PilotReceptionContext = {
  whatsapp: string;
  organizationId: string;
  personId: string;
  fullName: string;
  canManage: boolean;
  excessRole: "recepcao" | "coordenacao" | null;
};

type PilotConsulenteContext = {
  organizationId: string;
  personId: string;
  fullName: string;
  whatsapp: string;
  email: string;
};

function asText(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function normalize(value: unknown) {
  return asText(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/_/g, "-")
    .trim();
}

export function isPilotFirstTimeEntity(entity: { name?: unknown; slug?: unknown } | string | null | undefined) {
  const token = typeof entity === "string"
    ? normalize(entity)
    : normalize(`${asText(entity?.slug)} ${asText(entity?.name)}`);
  return /(^|[\s-])primeira[\s-]+vez($|[\s-])/.test(token);
}

function firstTimeMetadata(value: unknown) {
  const metadata = asRecord(value);
  return {
    isFirstTimeAppointment: metadata.firstTimeAppointment === true,
    indicatorActive: metadata.firstTimeIndicatorActive === true,
    originalEntityId: asText(metadata.firstTimeOriginalEntityId),
    originalEntityName: asText(metadata.firstTimeOriginalEntityName),
    classificationCorrected: metadata.firstTimeClassificationCorrected === true,
  };
}

async function firstTimeEntityRows(organizationId: string) {
  const { data, error } = await supabaseAdmin
    .from("oh_spiritual_entities")
    .select("id,name,slug")
    .eq("organization_id", organizationId);
  if (error) throw error;
  return (data ?? []).filter((entity) => isPilotFirstTimeEntity(entity));
}

export async function personHasUsedPilotFirstTimeEntity(organizationId: string, personId: string) {
  if (!personId) return false;

  const firstTimeEntities = await firstTimeEntityRows(organizationId);
  const firstTimeEntityIds = new Set(firstTimeEntities.map((item) => asText(item.id)).filter(Boolean));

  const { data: appointments, error: appointmentError } = await supabaseAdmin
    .from("oh_consulente_appointments")
    .select("id,entity_id,metadata")
    .eq("organization_id", organizationId)
    .eq("person_id", personId);
  if (appointmentError) throw appointmentError;

  for (const appointment of appointments ?? []) {
    const metadata = firstTimeMetadata(appointment.metadata);
    // Ajuste 77: uma classificação de Primeira Vez corrigida explicitamente
    // não pode continuar valendo apenas porque o histórico de troca preserva
    // a Entidade originalmente registrada por engano.
    if (metadata.classificationCorrected) continue;
    if (metadata.isFirstTimeAppointment) return true;
    if (firstTimeEntityIds.has(asText(appointment.entity_id))) return true;
  }

  const appointmentIds = (appointments ?? [])
    .filter((item) => !firstTimeMetadata(item.metadata).classificationCorrected)
    .map((item) => asText(item.id))
    .filter(Boolean);
  if (!appointmentIds.length || !firstTimeEntityIds.size) return false;

  const { data: changes, error: changesError } = await supabaseAdmin
    .from("oh_tucxa_appointment_entity_changes")
    .select("appointment_id,previous_entity_id")
    .eq("organization_id", organizationId)
    .in("appointment_id", appointmentIds);
  if (changesError) throw changesError;

  return (changes ?? []).some((change) => firstTimeEntityIds.has(asText(change.previous_entity_id)));
}

export async function markPilotFirstTimeAppointment(
  organizationId: string,
  appointmentId: string,
  originalEntity: { id?: unknown; name?: unknown },
) {
  const { data, error } = await supabaseAdmin
    .from("oh_consulente_appointments")
    .select("id,metadata")
    .eq("organization_id", organizationId)
    .eq("id", appointmentId)
    .maybeSingle();
  if (error) throw error;
  if (!data?.id) throw new Error("Agendamento de Primeira Vez não localizado.");

  const now = new Date().toISOString();
  const currentMetadata = asRecord(data.metadata);
  const metadata = {
    ...currentMetadata,
    firstTimeAppointment: true,
    firstTimeIndicatorActive: true,
    firstTimeOriginalEntityId: asText(originalEntity.id),
    firstTimeOriginalEntityName: asText(originalEntity.name) || "Primeira Vez",
    firstTimeMarkedAt: asText(currentMetadata.firstTimeMarkedAt) || now,
  };

  const { error: updateError } = await supabaseAdmin
    .from("oh_consulente_appointments")
    .update({ metadata, updated_at: now })
    .eq("organization_id", organizationId)
    .eq("id", appointmentId);
  if (updateError) throw updateError;
}

export async function closePreviousPilotFirstTimeIndicators(
  organizationId: string,
  personId: string,
  newAppointmentId: string,
) {
  if (!personId) return;

  const { data, error } = await supabaseAdmin
    .from("oh_consulente_appointments")
    .select("id,metadata")
    .eq("organization_id", organizationId)
    .eq("person_id", personId)
    .neq("id", newAppointmentId);
  if (error) throw error;

  const now = new Date().toISOString();
  for (const appointment of data ?? []) {
    const metadata = asRecord(appointment.metadata);
    if (metadata.firstTimeAppointment !== true || metadata.firstTimeIndicatorActive !== true) continue;

    const { error: updateError } = await supabaseAdmin
      .from("oh_consulente_appointments")
      .update({
        metadata: {
          ...metadata,
          firstTimeIndicatorActive: false,
          firstTimeIndicatorClosedAt: now,
          firstTimeIndicatorClosedByAppointmentId: newAppointmentId,
        },
        updated_at: now,
      })
      .eq("organization_id", organizationId)
      .eq("id", appointment.id);
    if (updateError) throw updateError;
  }
}

export function bearerToken(request: Request) {
  const header = request.headers.get("authorization") || request.headers.get("Authorization") || "";
  return header.match(/^Bearer\s+(.+)$/i)?.[1]?.trim() || "";
}

export function normalizeBrazilPhone(value: unknown) {
  const digits = asText(value).replace(/\D/g, "");
  if (digits.startsWith("55") && digits.length > 11) return digits.slice(2);
  return digits;
}

export type PilotConsulenteEligibilityIndex = {
  excludedPersonIds: Set<string>;
  excludedWhatsappKeys: Set<string>;
  filhoPersonIds: Set<string>;
  entityPersonIds: Set<string>;
  overridePersonIds: Set<string>;
  personWhatsappKeys: Map<string, string>;
};

function isFilhoRoleToken(value: unknown) {
  const role = normalize(value).replace(/\s+/g, "-");
  return role === "filho-da-corrente" || role === "filho-corrente";
}

function profileMarksFilhoDaCorrente(value: unknown) {
  const profile = asRecord(value);
  const accessKind = normalize(profile.pilotAccessKind);
  const source = normalize(profile.source);
  const profileText = normalize(JSON.stringify(profile));

  return (
    accessKind === "recepcao"
    || accessKind === "cavalinho"
    || source === "tucxa-agendamento-piloto-01"
    || profileText.includes("filho-da-corrente")
    || profileText.includes("filho corrente")
  );
}

/**
 * Fonte única para a elegibilidade atual do Consulente no piloto.
 *
 * Regra de identidade: o WhatsApp normalizado é a chave principal. Portanto,
 * se qualquer cadastro ativo com o mesmo WhatsApp estiver atualmente como
 * Filho da Corrente ou vinculado como pessoa de uma Entidade/Cavalinho, todos
 * os cadastros que compartilham esse WhatsApp deixam de ser elegíveis para
 * novos atendimentos de segunda/terça.
 *
 * O histórico de agendamentos não entra nesta decisão.
 */
export async function loadPilotConsulenteEligibilityIndex(
  organizationId: string,
): Promise<PilotConsulenteEligibilityIndex> {
  const [
    { data: people, error: peopleError },
    { data: memberships, error: membershipsError },
    { data: roles, error: rolesError },
    { data: entityLinks, error: entityLinksError },
    { data: permittedPeople, error: overrideError },
  ] = await Promise.all([
    supabaseAdmin
      .from("oh_people")
      .select("id,whatsapp,normalized_whatsapp,active")
      .eq("organization_id", organizationId)
      .eq("active", true)
      .limit(3000),
    supabaseAdmin
      .from("oh_memberships")
      .select("person_id,role_id,active,status,agenda_viva_profile")
      .eq("organization_id", organizationId)
      .eq("active", true)
      .limit(3000),
    supabaseAdmin
      .from("oh_roles")
      .select("id,name,slug,active")
      .eq("organization_id", organizationId)
      .eq("active", true)
      .limit(500),
    supabaseAdmin
      .from("oh_person_entity_links")
      .select("person_id,entity_id,active,relationship_type")
      .eq("organization_id", organizationId)
      .eq("active", true)
      .limit(3000),
    supabaseAdmin.from("oh_tucxa_pilot_person_preferences")
      .select("person_id").eq("organization_id", organizationId)
      .eq("allow_filho_corrente_booking", true).limit(3000),
  ]);

  if (peopleError) throw peopleError;
  if (membershipsError) throw membershipsError;
  if (rolesError) throw rolesError;
  if (entityLinksError) throw entityLinksError;
  if (overrideError) throw overrideError;

  const overridePersonIds = new Set<string>((permittedPeople ?? []).map((row) => asText(row.person_id)).filter(Boolean));
  const personWhatsappKeys = new Map<string, string>();
  for (const person of people ?? []) {
    const personId = asText(person.id);
    if (!personId) continue;
    const key = normalizeBrazilPhone(person.normalized_whatsapp || person.whatsapp);
    personWhatsappKeys.set(personId, key);
  }

  const rolesById = new Map(
    (roles ?? []).map((role) => [
      asText(role.id),
      {
        slug: asText(role.slug),
        name: asText(role.name),
      },
    ]),
  );

  const filhoPersonIds = new Set<string>();
  for (const membership of memberships ?? []) {
    const personId = asText(membership.person_id);
    if (!personId) continue;
    const status = normalize(membership.status);
    if (status && status !== "ativo" && status !== "active") continue;

    const role = rolesById.get(asText(membership.role_id));
    if (
      isFilhoRoleToken(role?.slug || role?.name)
      || profileMarksFilhoDaCorrente(membership.agenda_viva_profile)
    ) {
      filhoPersonIds.add(personId);
    }
  }

  const entityPersonIds = new Set<string>(
    (entityLinks ?? [])
      .map((link) => asText(link.person_id))
      .filter(Boolean),
  );

  // A excecao individual so se aplica a Filho da Corrente, nunca ao Cavalinho
  // vinculado a Entidade. WhatsApp compartilhado de terceiros segue bloqueado.
  const excludedPersonIds = new Set<string>([
    ...[...filhoPersonIds].filter((id) => !overridePersonIds.has(id)),
    ...entityPersonIds,
  ]);

  const excludedWhatsappKeys = new Set<string>();
  for (const personId of excludedPersonIds) {
    const key = personWhatsappKeys.get(personId) || "";
    if (key) excludedWhatsappKeys.add(key);
  }

  // WhatsApp é a chave: qualquer duplicata ativa do mesmo número também sai.
  for (const [personId, key] of personWhatsappKeys.entries()) {
    if (key && excludedWhatsappKeys.has(key)) excludedPersonIds.add(personId);
  }

  return {
    excludedPersonIds,
    excludedWhatsappKeys,
    filhoPersonIds,
    entityPersonIds,
    overridePersonIds,
    personWhatsappKeys,
  };
}

export function pilotConsulenteEligibilityReason(
  index: PilotConsulenteEligibilityIndex,
  personId: string,
  whatsapp?: unknown,
) {
  const directKey = normalizeBrazilPhone(whatsapp);
  const key = directKey || index.personWhatsappKeys.get(personId) || "";

  if (index.entityPersonIds.has(personId)) {
    return "Este cadastro está atualmente vinculado a uma Entidade/Cavalinho e não pode receber atendimentos de segunda ou terça.";
  }
  if (index.filhoPersonIds.has(personId) && !index.overridePersonIds.has(personId)) {
    return "Este cadastro é atualmente Filho da Corrente e não pode receber atendimentos de segunda ou terça.";
  }
  if (key && index.excludedWhatsappKeys.has(key)) {
    return "Este WhatsApp pertence atualmente a um Filho da Corrente ou a uma Entidade/Cavalinho e não pode ser usado como Consulente.";
  }
  if (index.excludedPersonIds.has(personId)) {
    return "Este cadastro não está elegível para atendimentos de segunda ou terça.";
  }
  return "";
}

export function todayInSaoPaulo() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: SAO_PAULO_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const map = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${map.year}-${map.month}-${map.day}`;
}

function isoDateToUtc(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
}

export function addDaysIso(value: string, days: number) {
  const date = isoDateToUtc(value);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function monthOccurrence(value: string) {
  const day = Number(value.slice(8, 10));
  return Math.floor((day - 1) / 7) + 1;
}

export function pilotWeekday(value: string): "segunda" | "terca" | null {
  const day = isoDateToUtc(value).getUTCDay();
  if (day === 1) return "segunda";
  if (day === 2) return "terca";
  return null;
}

export function longDateLabel(value: string) {
  return isoDateToUtc(value).toLocaleDateString("pt-BR", {
    timeZone: "UTC",
    weekday: "long",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

export function createConfirmationToken() {
  return randomBytes(32).toString("base64url");
}

export function confirmationTokenHash(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function confirmationDeadlineIso(date: string, cutoff: string) {
  const match = cutoff.match(/^(\d{2}):(\d{2})$/);
  const hour = match?.[1] ?? "16";
  const minute = match?.[2] ?? "00";
  return new Date(`${date}T${hour}:${minute}:00-03:00`).toISOString();
}

export function isPastConfirmationDeadline(deadlineIso: string) {
  const deadline = new Date(deadlineIso);
  return Number.isNaN(deadline.getTime()) || Date.now() > deadline.getTime();
}

export async function findTucxaOrganization() {
  const { data: bySlug, error: slugError } = await supabaseAdmin
    .from("oh_organizations")
    .select("id, name, slug")
    .eq("slug", "tucxa")
    .maybeSingle();
  if (slugError) throw slugError;
  if (bySlug?.id) return { id: bySlug.id as string, name: asText(bySlug.name) || "Tucxa" };

  const { data: byName, error: nameError } = await supabaseAdmin
    .from("oh_organizations")
    .select("id, name, slug")
    .ilike("name", "%tucxa%")
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (nameError) throw nameError;
  if (!byName?.id) return null;
  return { id: byName.id as string, name: asText(byName.name) || "Tucxa" };
}

function viewMode(value: unknown): "entity_day" | "day_entity" | "both" {
  const normalized = asText(value);
  return normalized === "entity_day" || normalized === "day_entity" ? normalized : "both";
}

function positiveHourList(value: unknown, fallback: number[]) {
  if (!Array.isArray(value)) return fallback;
  const parsed = value
    .map((item) => Number(item))
    .filter((item) => Number.isFinite(item) && item > 0 && item <= 720)
    .map((item) => Math.round(item));
  return Array.from(new Set(parsed)).sort((left, right) => right - left).slice(0, 8).length
    ? Array.from(new Set(parsed)).sort((left, right) => right - left).slice(0, 8)
    : fallback;
}

export async function loadPilotSettings(organizationId: string): Promise<PilotSettings> {
  const { data, error } = await supabaseAdmin
    .from("oh_module_settings")
    .select("settings")
    .eq("organization_id", organizationId)
    .eq("module_slug", "atendimento-em-harmonia")
    .maybeSingle();
  if (error) throw error;
  const settings = asRecord(data?.settings);
  return {
    confirmationCutoff: asText(settings.pilotConfirmationCutoff) || "16:00",
    autoCancelExpiredConfirmations: settings.pilotAutoCancelExpiredConfirmations === true,
    appointmentTime: asText(settings.pilotAppointmentTime) || "20:00",
    arrivalWindow: asText(settings.pilotArrivalWindow) || "18:30–19:20",
    doorClosesAt: asText(settings.pilotDoorClosesAt) || "19:20",
    doorReopensAt: asText(settings.pilotDoorReopensAt) || "20:00",
    endTime: asText(settings.pilotEndTime) || "21:40",
    daysAhead: Math.max(14, Math.min(180, Number(settings.pilotDaysAhead ?? 90) || 90)),
    smsEnabled: settings.pilotSmsEnabled !== false,
    rolloutStage: asText(settings.pilotRolloutStage) === "all"
      ? "all"
      : asText(settings.pilotRolloutStage) === "consulente"
        ? "consulente"
        : "reception",
    selfServiceEnabled: settings.pilotSelfServiceEnabled === true,
    selfServiceViewMode: viewMode(settings.pilotSelfServiceViewMode),
    useDefaultEntity: settings.pilotUseDefaultEntity === true,
    allowDifferentEntity: settings.pilotAllowDifferentEntity !== false,
    serviceOrderMode: asText(settings.pilotServiceOrderMode) === "arrival" ? "arrival" : "booking",
    triageDisplayOrder: asText(settings.pilotTriageDisplayOrder) === "alphabetical" ? "alphabetical" : "booking",
    triageEntityPaginationEnabled: settings.pilotTriageEntityPaginationEnabled !== undefined
      ? settings.pilotTriageEntityPaginationEnabled !== false
      : settings.pilotTriagePaginationEnabled !== false,
    triageConsulentePaginationEnabled: settings.pilotTriageConsulentePaginationEnabled !== undefined
      ? settings.pilotTriageConsulentePaginationEnabled !== false
      : settings.pilotTriagePaginationEnabled !== false,
    triageCadernoPaginationEnabled: settings.pilotTriageCadernoPaginationEnabled !== undefined
      ? settings.pilotTriageCadernoPaginationEnabled === true
      : settings.pilotTriagePaginationEnabled === true,
    forwardingPaginationEnabled: settings.pilotForwardingPaginationEnabled !== false,
    confirmationReminderOffsetsHours: positiveHourList(settings.pilotConfirmationReminderOffsetsHours, [24, 4]),
    cavalinhoDailyWhatsappEnabled: settings.pilotCavalinhoDailyWhatsappEnabled === true,
    cavalinhoDailyWhatsappTime: asText(settings.pilotCavalinhoDailyWhatsappTime) || "12:00",
    receptionDailyWhatsappEnabled: settings.pilotReceptionDailyWhatsappEnabled === true,
    receptionDailyWhatsappTime: asText(settings.pilotReceptionDailyWhatsappTime) || "12:00",
    automaticDispatchWeekdays: Array.isArray(settings.pilotAutomaticDispatchWeekdays)
      ? Array.from(new Set(settings.pilotAutomaticDispatchWeekdays.map(Number).filter((item) => Number.isInteger(item) && item >= 0 && item <= 6))).sort((a, b) => a - b)
      : [1, 2],
  };
}

export async function loadPilotPersonPreferences(organizationId: string, personId: string): Promise<PilotPersonPreferences> {
  const { data, error } = await supabaseAdmin
    .from("oh_tucxa_pilot_person_preferences")
    .select("default_entity_id, default_entity_changed_at, allow_different_entity, allow_filho_corrente_booking, pilot_declared_first_time, reminder_whatsapp_enabled, reminder_offsets_hours, reception_summary_channels, reception_new_booking_channels, reception_link_request_channels, reception_entity_change_channels, reception_reschedule_channels, reception_cancellation_channels, reception_summary_view_mode, reception_entity_order_mode, reception_link_page_size, reception_show_views, reception_show_letters, reception_show_forwarding_letters, reception_paginate_links, reception_open_acolhimento_on_login, consulente_open_upcoming_on_login")
    .eq("organization_id", organizationId)
    .eq("person_id", personId)
    .maybeSingle();
  if (error) throw error;
  return {
    defaultEntityId: asText(data?.default_entity_id),
    defaultEntityChangedAt: asText(data?.default_entity_changed_at),
    allowDifferentEntity: data?.allow_different_entity === true,
    allowFilhoCorrenteBooking: data?.allow_filho_corrente_booking === true,
    declaredFirstTime: data?.pilot_declared_first_time === true,
    reminderWhatsappEnabled: data?.reminder_whatsapp_enabled !== false,
    reminderOffsetsHours: positiveHourList(data?.reminder_offsets_hours, []),
    receptionSummaryChannels: Array.isArray(data?.reception_summary_channels)
      ? data.reception_summary_channels.map(asText).filter((item) => item === "email" || item === "whatsapp")
      : ["whatsapp"],
    receptionNewBookingChannels: Array.isArray(data?.reception_new_booking_channels)
      ? data.reception_new_booking_channels.map(asText).filter((item) => item === "email" || item === "whatsapp") : [],
    receptionLinkRequestChannels: Array.isArray(data?.reception_link_request_channels)
      ? data.reception_link_request_channels.map(asText).filter((item) => item === "email" || item === "whatsapp") : [],
    receptionEntityChangeChannels: Array.isArray(data?.reception_entity_change_channels)
      ? data.reception_entity_change_channels.map(asText).filter((item) => item === "email" || item === "whatsapp") : [],
    receptionRescheduleChannels: Array.isArray(data?.reception_reschedule_channels)
      ? data.reception_reschedule_channels.map(asText).filter((item) => item === "email" || item === "whatsapp") : [],
    receptionCancellationChannels: Array.isArray(data?.reception_cancellation_channels)
      ? data.reception_cancellation_channels.map(asText).filter((item) => item === "email" || item === "whatsapp") : [],
    receptionSummaryViewMode: data ? viewMode(data.reception_summary_view_mode) : "entity_day",
    receptionEntityOrderMode: data?.reception_entity_order_mode === "alphabetical" ? "alphabetical" : "custom",
    linkPageSize: Number(data?.reception_link_page_size ?? 10),
    showViews: data?.reception_show_views === true,
    showForwardingLetters: data?.reception_show_forwarding_letters !== false,
    showLetters: data?.reception_show_letters === true,
    paginateLinks: data?.reception_paginate_links !== false,
    receptionOpenAcolhimentoOnLogin: data?.reception_open_acolhimento_on_login !== false,
    consulenteOpenUpcomingOnLogin: data?.consulente_open_upcoming_on_login !== false,
  };
}

export async function savePilotPersonPreferences(
  organizationId: string,
  personId: string,
  input: Partial<PilotPersonPreferences>,
) {
  const current = await loadPilotPersonPreferences(organizationId, personId);
  const payload = {
    organization_id: organizationId,
    person_id: personId,
    default_entity_id: input.defaultEntityId === undefined ? current.defaultEntityId || null : input.defaultEntityId || null,
    allow_different_entity: input.allowDifferentEntity ?? current.allowDifferentEntity,
    allow_filho_corrente_booking: input.allowFilhoCorrenteBooking ?? current.allowFilhoCorrenteBooking,
    pilot_declared_first_time: input.declaredFirstTime ?? current.declaredFirstTime,
    reminder_whatsapp_enabled: input.reminderWhatsappEnabled ?? current.reminderWhatsappEnabled,
    reminder_offsets_hours: input.reminderOffsetsHours === undefined
      ? current.reminderOffsetsHours
      : positiveHourList(input.reminderOffsetsHours, []),
    reception_summary_channels: input.receptionSummaryChannels === undefined
      ? current.receptionSummaryChannels
      : Array.from(new Set(input.receptionSummaryChannels.filter((item) => item === "email" || item === "whatsapp"))),
    reception_new_booking_channels: input.receptionNewBookingChannels === undefined
      ? current.receptionNewBookingChannels
      : Array.from(new Set(input.receptionNewBookingChannels.filter((item) => item === "email" || item === "whatsapp"))),
    reception_link_request_channels: input.receptionLinkRequestChannels === undefined
      ? current.receptionLinkRequestChannels : Array.from(new Set(input.receptionLinkRequestChannels.filter((item) => item === "email" || item === "whatsapp"))),
    reception_entity_change_channels: input.receptionEntityChangeChannels === undefined
      ? current.receptionEntityChangeChannels : Array.from(new Set(input.receptionEntityChangeChannels.filter((item) => item === "email" || item === "whatsapp"))),
    reception_reschedule_channels: input.receptionRescheduleChannels === undefined
      ? current.receptionRescheduleChannels : Array.from(new Set(input.receptionRescheduleChannels.filter((item) => item === "email" || item === "whatsapp"))),
    reception_cancellation_channels: input.receptionCancellationChannels === undefined
      ? current.receptionCancellationChannels : Array.from(new Set(input.receptionCancellationChannels.filter((item) => item === "email" || item === "whatsapp"))),
    reception_summary_view_mode: input.receptionSummaryViewMode ?? current.receptionSummaryViewMode,
    reception_entity_order_mode: input.receptionEntityOrderMode ?? current.receptionEntityOrderMode,
    reception_link_page_size: input.linkPageSize ?? current.linkPageSize ?? 10,
    reception_show_views: input.showViews ?? current.showViews ?? false,
    ...(input.showForwardingLetters === undefined ? {} : { reception_show_forwarding_letters: input.showForwardingLetters }),
    reception_show_letters: input.showLetters ?? current.showLetters ?? false,
    reception_paginate_links: input.paginateLinks ?? current.paginateLinks ?? true,
    reception_open_acolhimento_on_login: input.receptionOpenAcolhimentoOnLogin ?? current.receptionOpenAcolhimentoOnLogin,
    consulente_open_upcoming_on_login: input.consulenteOpenUpcomingOnLogin ?? current.consulenteOpenUpcomingOnLogin,
    updated_at: new Date().toISOString(),
  };
  const { error } = await supabaseAdmin
    .from("oh_tucxa_pilot_person_preferences")
    .upsert(payload, { onConflict: "organization_id,person_id" });
  if (error) throw error;
}

export async function firstPilotAppointmentEntityId(
  organizationId: string,
  personId: string,
) {
  if (!organizationId || !personId) return "";

  const { data, error } = await supabaseAdmin
    .from("oh_consulente_appointments")
    .select("id,entity_id,appointment_date,created_at,notification_contact_type,source_contact_person_id")
    .eq("organization_id", organizationId)
    .eq("person_id", personId)
    .not("entity_id", "is", null)
    .order("appointment_date", { ascending: true })
    .order("created_at", { ascending: true })
    .order("id", { ascending: true });

  if (error) throw error;

  // Alguns históricos legados de "Agendar para outra pessoa" usavam o
  // person_id do titular do WhatsApp. Esses registros não podem definir a
  // Entidade padrão do contato responsável.
  const first = (data ?? []).find((appointment) => !(
    asText(appointment.notification_contact_type) === "alternate"
    && asText(appointment.source_contact_person_id) === personId
  ));

  return asText(first?.entity_id);
}

async function firstPilotDefaultEligibleEntityId(organizationId: string, personId: string) {
  if (!organizationId || !personId) return "";

  const firstTimeIds = new Set(
    (await firstTimeEntityRows(organizationId)).map((entity) => asText(entity.id)).filter(Boolean),
  );

  const { data, error } = await supabaseAdmin
    .from("oh_consulente_appointments")
    .select("id,entity_id,appointment_date,created_at,notification_contact_type,source_contact_person_id")
    .eq("organization_id", organizationId)
    .eq("person_id", personId)
    .not("entity_id", "is", null)
    .order("appointment_date", { ascending: true })
    .order("created_at", { ascending: true })
    .order("id", { ascending: true });

  if (error) throw error;

  const first = (data ?? []).find((appointment) => {
    const entityId = asText(appointment.entity_id);
    if (!entityId || firstTimeIds.has(entityId)) return false;
    return !(
      asText(appointment.notification_contact_type) === "alternate"
      && asText(appointment.source_contact_person_id) === personId
    );
  });

  return asText(first?.entity_id);
}

export async function ensurePilotDefaultEntityFromFirstAppointment(
  organizationId: string,
  personId: string,
) {
  if (!organizationId || !personId) return "";

  const current = await loadPilotPersonPreferences(organizationId, personId);
  if (current.defaultEntityId) {
    const { data: currentEntity, error: currentEntityError } = await supabaseAdmin
      .from("oh_spiritual_entities")
      .select("id,name,slug")
      .eq("organization_id", organizationId)
      .eq("id", current.defaultEntityId)
      .maybeSingle();
    if (currentEntityError) throw currentEntityError;
    if (currentEntity?.id) return current.defaultEntityId;
  }

  // AG65: preservar o padrao explicito, inclusive Primeira Vez. Inferencia
  // historica somente quando ainda nao existe preferencia valida.
  const firstEntityId = await firstPilotDefaultEligibleEntityId(organizationId, personId);
  if (!firstEntityId) return "";

  await savePilotPersonPreferences(organizationId, personId, {
    defaultEntityId: firstEntityId,
  });

  return firstEntityId;
}


export async function resolvePilotConsulenteBookingRule(
  organizationId: string,
  personId: string,
): Promise<PilotConsulenteBookingRule> {
  if (!organizationId || !personId) {
    return { mode: "awaiting_default_entity", defaultEntityId: "" };
  }

  const defaultEntityId = await ensurePilotDefaultEntityFromFirstAppointment(organizationId, personId);
  if (defaultEntityId) {
    const firstTimeEntities = await firstTimeEntityRows(organizationId);
    if (firstTimeEntities.some(entity => asText(entity.id) === defaultEntityId))
      return { mode: "first_time_only", defaultEntityId };
    return { mode: "default_entity", defaultEntityId };
  }

  const declared = await loadPilotPersonPreferences(organizationId, personId);
  if (declared.declaredFirstTime && !(await personHasUsedPilotFirstTimeEntity(organizationId, personId)))
    return { mode: "first_time_only", defaultEntityId: "" };

  // Ajuste 77:
  // ausência de histórico digital ou cadastro recente NÃO significa Primeira Vez.
  // Nesta fase, quando ainda não existe Entidade padrão, a Recepção é quem
  // confirma se o atendimento é realmente de Primeira Vez ou escolhe a Entidade
  // já conhecida pela pessoa. O autoatendimento fica bloqueado até essa definição.
  return { mode: "awaiting_default_entity", defaultEntityId: "" };
}

export async function currentPilotReception(request: Request): Promise<PilotReceptionContext | null> {
  const token = bearerToken(request);
  if (!token) return null;

  const { data: authData, error: authError } = await supabaseAdmin.auth.getUser(token);
  if (authError || !authData.user) return null;

  const organization = await findTucxaOrganization();
  if (!organization) return null;

  const { data: person, error: personError } = await supabaseAdmin
    .from("oh_people")
    .select("id, full_name, active, whatsapp, normalized_whatsapp")
    .eq("organization_id", organization.id)
    .eq("auth_user_id", authData.user.id)
    .eq("active", true)
    .maybeSingle();
  if (personError || !person?.id) return null;

  const [{ data: membership, error: membershipError }, { data: roles, error: rolesError }] = await Promise.all([
    supabaseAdmin
      .from("oh_memberships")
      .select("id, active, status, agenda_viva_profile")
      .eq("organization_id", organization.id)
      .eq("person_id", person.id)
      .eq("active", true)
      .order("updated_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabaseAdmin
      .from("oh_roles")
      .select("id, name, slug, active")
      .eq("organization_id", organization.id)
      .eq("active", true),
  ]);
  if (membershipError || rolesError || !membership?.id || normalize(membership.status) !== "ativo") return null;

  const capabilities = resolveAppointmentCapabilities({
    profile: asRecord(membership.agenda_viva_profile),
    roles: roles ?? [],
  });

  const canManage = capabilities.consultationScope === "manage" && capabilities.canEdit === true;
  if (!canManage) return null;

  return {
    organizationId: organization.id,
    personId: person.id as string,
    fullName: asText(person.full_name) || "Recepção",
    whatsapp: normalizeBrazilPhone(person.whatsapp || person.normalized_whatsapp),
    canManage,
    excessRole: approvedPilotExcessRole(asRecord(membership.agenda_viva_profile), roles ?? []),
  };
}

export async function currentPilotConsulente(request: Request): Promise<PilotConsulenteContext | null> {
  const token = bearerToken(request);
  if (!token) return null;

  const { data: authData, error: authError } = await supabaseAdmin.auth.getUser(token);
  if (authError || !authData.user) return null;

  const organization = await findTucxaOrganization();
  if (!organization) return null;

  let person: { id: string; full_name: string | null; whatsapp: string | null; email: string | null; notification_email?: string | null } | null = null;
  const { data: byAuth, error: byAuthError } = await supabaseAdmin
    .from("oh_people")
    .select("id, full_name, whatsapp, email, notification_email")
    .eq("organization_id", organization.id)
    .eq("auth_user_id", authData.user.id)
    .maybeSingle();
  if (byAuthError) throw byAuthError;
  if (byAuth?.id) person = byAuth;

  if (!person && authData.user.email) {
    const { data: byEmail, error: byEmailError } = await supabaseAdmin
      .from("oh_people")
      .select("id, full_name, whatsapp, email, notification_email")
      .eq("organization_id", organization.id)
      .eq("email", authData.user.email)
      .maybeSingle();
    if (byEmailError) throw byEmailError;
    if (byEmail?.id) person = byEmail;
  }
  if (!person?.id) return null;

  const { data: membership, error: membershipError } = await supabaseAdmin
    .from("oh_memberships")
    .select("id, active, status, agenda_viva_profile")
    .eq("organization_id", organization.id)
    .eq("person_id", person.id)
    .eq("active", true)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (membershipError || !membership?.id || normalize(membership.status) !== "ativo") return null;

  const profile = asRecord(membership.agenda_viva_profile);
  const profileText = normalize([profile.accessType, profile.publico, authData.user.user_metadata?.oh_profile].map(asText).join(" "));
  if (!profileText.includes("consulente") && !profileText.includes("filho-de-fora") && !profileText.includes("filho de fora")) return null;

  // Mesmo que exista histórico/perfil antigo de Consulente, a função atual
  // prevalece. Filho da Corrente e pessoa vinculada a Entidade/Cavalinho não
  // podem iniciar novos atendimentos de segunda/terça.
  const eligibilityIndex = await loadPilotConsulenteEligibilityIndex(organization.id);
  if (pilotConsulenteEligibilityReason(eligibilityIndex, person.id, person.whatsapp)) return null;

  const email = asText(person.notification_email) || (asText(person.email).endsWith("@organizacao-em-harmonia.local") ? "" : asText(person.email));
  return {
    organizationId: organization.id,
    personId: person.id,
    fullName: asText(person.full_name) || "Filho de Fora/Consulente",
    whatsapp: normalizeBrazilPhone(person.whatsapp),
    email,
  };
}

function easterSundayUtc(year: number) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(year, month - 1, day, 12));
}

function isoFromUtcDate(value: Date) {
  return value.toISOString().slice(0, 10);
}

/**
 * Datas em que o piloto não deve oferecer atendimento.
 * Inclui feriados nacionais, 9 de Julho (SP), 8 de Dezembro (Campinas),
 * Sexta-feira da Paixão e Corpus Christi em Campinas.
 */
export function isCampinasHoliday(value: string) {
  const year = Number(value.slice(0, 4));
  if (!Number.isInteger(year)) return false;
  const fixed = new Set([
    `${year}-01-01`, `${year}-04-21`, `${year}-05-01`, `${year}-07-09`,
    `${year}-09-07`, `${year}-10-12`, `${year}-11-02`, `${year}-11-15`,
    `${year}-11-20`, `${year}-12-08`, `${year}-12-25`,
  ]);
  if (fixed.has(value)) return true;
  const easter = easterSundayUtc(year);
  const goodFriday = new Date(easter); goodFriday.setUTCDate(goodFriday.getUTCDate() - 2);
  const corpusChristi = new Date(easter); corpusChristi.setUTCDate(corpusChristi.getUTCDate() + 60);
  return value === isoFromUtcDate(goodFriday) || value === isoFromUtcDate(corpusChristi);
}

export async function loadPilotDates(organizationId: string, daysAhead: number): Promise<PilotDateOption[]> {
  const today = todayInSaoPaulo();
  const candidates: PilotDateOption[] = [];

  for (let offset = 0; offset <= daysAhead; offset += 1) {
    const date = addDaysIso(today, offset);
    const weekday = pilotWeekday(date);
    if (!weekday || isCampinasHoliday(date)) continue;
    const occurrence = monthOccurrence(date);
    if (occurrence > 4) continue;
    candidates.push({
      date,
      weekday,
      monthOccurrence: occurrence,
      label: `${longDateLabel(date)} · ${occurrence}ª ${weekday === "segunda" ? "segunda" : "terça"} do mês`,
    });
  }

  if (!candidates.length) return [];
  const calendarEvents = await loadTucxaCalendarEvents(organizationId, candidates[candidates.length - 1].date);
  const calendarCandidates = candidates.filter((item) => tucxaCalendarPermitsDate(item.date, calendarEvents));
  if (!calendarCandidates.length) return [];
  const weekdayValues = Array.from(new Set(calendarCandidates.map((item) => item.weekday)));
  const occurrences = Array.from(new Set(calendarCandidates.map((item) => item.monthOccurrence)));
  const [{ data, error }, { data: additions, error: additionsError }] = await Promise.all([
    supabaseAdmin.from("oh_tucxa_pilot_entity_schedule")
      .select("weekday,month_occurrence")
      .eq("organization_id", organizationId).eq("active", true)
      .in("weekday", weekdayValues).in("month_occurrence", occurrences),
    supabaseAdmin.from("oh_tucxa_pilot_entity_overrides")
      .select("entity_id,starts_on,ends_on")
      .eq("organization_id", organizationId).eq("available", true)
      .lte("starts_on", addDaysIso(today, daysAhead)).gte("ends_on", today),
  ]);
  if (error) throw error;
  if (additionsError) throw additionsError;
  const regular = new Set((data ?? []).map((item) => `${item.weekday}:${item.month_occurrence}`));
  return calendarCandidates.filter((item) => regular.has(`${item.weekday}:${item.monthOccurrence}`) ||
    (additions ?? []).some((special) => item.date >= special.starts_on && item.date <= special.ends_on));
}

/** AG36A: datas novas fora da escala, sem reabrir férias ou exceções. */
export async function loadPilotExtraordinaryDateOptions(organizationId: string, entityId: string, daysAhead: number) {
  const today = todayInSaoPaulo();
  const last = addDaysIso(today, daysAhead);
  const [schedule, overrides, events] = await Promise.all([
    supabaseAdmin.from("oh_tucxa_pilot_entity_schedule").select("weekday,month_occurrence")
      .eq("organization_id", organizationId).eq("entity_id", entityId).eq("active", true),
    supabaseAdmin.from("oh_tucxa_pilot_entity_overrides").select("starts_on,ends_on")
      .eq("organization_id", organizationId).eq("entity_id", entityId).lte("starts_on", last).gte("ends_on", today),
    loadTucxaCalendarEvents(organizationId, last),
  ]);
  if (schedule.error) throw schedule.error;
  if (overrides.error) throw overrides.error;
  const regular = new Set((schedule.data ?? []).map((row) => `${row.weekday}:${row.month_occurrence}`));
  const result: PilotDateOption[] = [];
  for (let offset = 0; offset <= daysAhead; offset++) {
    const date = addDaysIso(today, offset);
    const weekday = pilotWeekday(date);
    const occurrence = monthOccurrence(date);
    if (!weekday || occurrence > 4 || isCampinasHoliday(date) || !tucxaCalendarPermitsDate(date, events)) continue;
    if (regular.has(`${weekday}:${occurrence}`) || (overrides.data ?? []).some((row) => date >= row.starts_on && date <= row.ends_on)) continue;
    result.push({ date, weekday, monthOccurrence: occurrence, label: longDateLabel(date) });
  }
  return result;
}

export async function loadPilotDay(organizationId: string, date: string): Promise<PilotEntityAvailability[]> {
  const weekday = pilotWeekday(date);
  const occurrence = monthOccurrence(date);
  if (!weekday || occurrence > 5 || isCampinasHoliday(date)) return [];
  if (!(await isTucxaCalendarDateOpen(organizationId, date))) return [];

  const { data: scheduleRows, error: scheduleError } = await supabaseAdmin
    .from("oh_tucxa_pilot_entity_schedule")
    .select("entity_id, default_capacity")
    .eq("organization_id", organizationId)
    .eq("weekday", weekday)
    .eq("month_occurrence", occurrence)
    .eq("active", true);
  if (scheduleError) throw scheduleError;
  const { data: specialRows, error: specialError } = await supabaseAdmin
    .from("oh_tucxa_pilot_entity_overrides")
    .select("entity_id")
    .eq("organization_id", organizationId).eq("available", true)
    .lte("starts_on", date).gte("ends_on", date);
  if (specialError) throw specialError;
  const entityIds = Array.from(new Set([
    ...(scheduleRows ?? []).map((row) => asText(row.entity_id)),
    ...(specialRows ?? []).map((row) => asText(row.entity_id)),
  ].filter(Boolean)));
  if (!entityIds.length) return [];

  const [{ data: entities, error: entityError }, { data: overrides, error: overrideError }, { data: appointments, error: appointmentError }] = await Promise.all([
    supabaseAdmin
      .from("oh_spiritual_entities")
      .select("id, name, slug, line, daily_capacity, pilot_display_order, active, appointment_enabled")
      .eq("organization_id", organizationId)
      .in("id", entityIds),
    supabaseAdmin
      .from("oh_tucxa_pilot_entity_overrides")
      .select("id, entity_id, available, capacity, reason, created_at")
      .eq("organization_id", organizationId)
      .in("entity_id", entityIds)
      .lte("starts_on", date)
      .gte("ends_on", date)
      .order("created_at", { ascending: false }),
    supabaseAdmin
      .from("oh_consulente_appointments")
      .select("id, entity_id, status, ag67_first_origin")
      .eq("organization_id", organizationId)
      .eq("appointment_date", date)
      .in("status", PILOT_ACTIVE_STATUSES),
  ]);
  if (entityError) throw entityError;
  if (overrideError) throw overrideError;
  if (appointmentError) throw appointmentError;

  const { data: entityLinks, error: entityLinksError } = await supabaseAdmin
    .from("oh_person_entity_links")
    .select("entity_id,person_id,active")
    .eq("organization_id", organizationId)
    .eq("active", true)
    .in("entity_id", entityIds);
  if (entityLinksError) throw entityLinksError;
  const linkedPersonIds = Array.from(new Set((entityLinks ?? []).map((item) => asText(item.person_id)).filter(Boolean)));
  const { data: linkedPeople, error: linkedPeopleError } = linkedPersonIds.length
    ? await supabaseAdmin.from("oh_people").select("id,full_name").in("id", linkedPersonIds)
    : { data: [], error: null };
  if (linkedPeopleError) throw linkedPeopleError;
  const linkedNameMap = new Map<string, string>((linkedPeople ?? []).map((item) => [asText(item.id), asText(item.full_name)] as [string, string]));
  const cavalinhoNames = new Map<string, string[]>();
  for (const link of entityLinks ?? []) {
    const entityId = asText(link.entity_id); const personName = linkedNameMap.get(asText(link.person_id));
    if (!entityId || !personName) continue;
    cavalinhoNames.set(entityId, [...(cavalinhoNames.get(entityId) ?? []), personName]);
  }

  const scheduleMap = new Map((scheduleRows ?? []).map((row) => [asText(row.entity_id), Math.max(1, Number(row.default_capacity ?? 4) || 4)]));
  const overrideMap = new Map<string, { available: boolean; capacity: number | null; reason: string }>();
  for (const item of overrides ?? []) {
    const id = asText(item.entity_id);
    if (!id || overrideMap.has(id)) continue;
    overrideMap.set(id, {
      available: item.available !== false,
      capacity: item.capacity == null ? null : Math.max(1, Number(item.capacity) || 1),
      reason: asText(item.reason),
    });
  }

  const assigned = new Map<string, number>();
  const bookedMap = new Map<string, number>();
  for (const appointment of appointments ?? []) {
    const id = asText(appointment.entity_id);
    if (!id) continue;
    assigned.set(id, (assigned.get(id) ?? 0) + 1);
    const origin = asText(appointment.ag67_first_origin);
    if (origin && origin !== id) bookedMap.set(origin, (bookedMap.get(origin) ?? 0) + 1);
    bookedMap.set(id, (bookedMap.get(id) ?? 0) + 1);
  }

  return (entities ?? [])
    .filter((entity) => entity.active === true && entity.appointment_enabled === true)
    .map((entity) => {
      const id = asText(entity.id);
      const override = overrideMap.get(id);
      const capacity = Number(
        override?.capacity ?? scheduleMap.get(id) ?? Math.max(1, Number(entity.daily_capacity ?? 4) || 4),
      );
      const booked = Number(bookedMap.get(id) ?? 0);
      const isAvailable = override?.available !== false;
      return {
        id,
        name: `${asText(entity.name) || "Entidade"}${(cavalinhoNames.get(id) ?? []).length ? ` (${(cavalinhoNames.get(id) ?? []).join(", ")})` : ""}`,
        slug: asText(entity.slug),
        displayName: `${asText(entity.name) || "Entidade"}${asText(entity.line) ? ` (${asText(entity.line)})` : ""}${(cavalinhoNames.get(id) ?? []).length ? ` (${(cavalinhoNames.get(id) ?? []).join(", ")})` : ""}`,
        capacity,
        booked,
        assignedCount: assigned.get(id) ?? 0,
        available: isAvailable ? Math.max(capacity - booked, 0) : 0,
        isAvailable,
        suspendedReason: isAvailable ? "" : (override?.reason || "Atendimento suspenso nesta data."),
      } satisfies PilotEntityAvailability;
    })
    .sort((left, right) => left.name.localeCompare(right.name, "pt-BR"));
}

export async function expirePastPilotConfirmations(organizationId: string, personId?: string) {
  const settings = await loadPilotSettings(organizationId);
  if (!settings.autoCancelExpiredConfirmations) return;

  const now = new Date().toISOString();
  let query = supabaseAdmin
    .from("oh_consulente_appointments")
    .select("id, appointment_date")
    .eq("organization_id", organizationId)
    .eq("confirmation_status", "pending")
    .eq("status", "solicitado")
    .lte("appointment_date", todayInSaoPaulo());
  if (personId) query = query.eq("person_id", personId);
  const { data, error } = await query;
  if (error) throw error;
  for (const appointment of data ?? []) {
    const date = asText(appointment.appointment_date);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const deadline = confirmationDeadlineIso(date, settings.confirmationCutoff);
    if (!isPastConfirmationDeadline(deadline)) continue;
    const { error: updateError } = await supabaseAdmin
      .from("oh_consulente_appointments")
      .update({
        status: "cancelado",
        confirmation_status: "expired",
        cancelled_at: now,
        cancellation_reason: "Prazo de confirmação do piloto encerrado",
        updated_at: now,
      })
      .eq("id", appointment.id)
      .eq("confirmation_status", "pending")
      .eq("status", "solicitado");
    if (updateError) throw updateError;
  }
}

export async function loadPilotAppointments(organizationId: string, startDate: string, endDate: string, personId?: string) {
  let query = supabaseAdmin
    .from("oh_consulente_appointments")
    .select("id, person_id, entity_id, scheduled_by_person_id, consulente_name, whatsapp, appointment_date, appointment_time, status, booking_channel, confirmation_status, confirmation_expires_at, confirmation_sent_at, confirmation_channel, confirmed_at, arrival_status, arrived_at, arrival_order, forwarded_at, forwarded_by_person_id, cancelled_at, cancellation_reason, priority_order, metadata, notes, created_at")
    .eq("organization_id", organizationId)
    .gte("appointment_date", startDate)
    .lte("appointment_date", endDate)
    .order("appointment_date", { ascending: true })
    .order("created_at", { ascending: true });
  if (personId) query = query.eq("person_id", personId);
  const { data: appointments, error } = await query;
  if (error) throw error;

  const appointmentIds = (appointments ?? []).map((item) => asText(item.id)).filter(Boolean);
  const { data: entityChanges, error: entityChangesError } = appointmentIds.length
    ? await supabaseAdmin
        .from("oh_tucxa_appointment_entity_changes")
        .select("appointment_id,previous_entity_id,new_entity_id,reason,change_mode,changed_at")
        .eq("organization_id", organizationId)
        .in("appointment_id", appointmentIds)
        .order("changed_at", { ascending: false })
    : { data: [], error: null };
  if (entityChangesError) throw entityChangesError;

  const latestChangeByAppointment = new Map<string, Record<string, unknown>>();
  for (const change of entityChanges ?? []) {
    const appointmentId = asText(change.appointment_id);
    if (!appointmentId || latestChangeByAppointment.has(appointmentId)) continue;
    latestChangeByAppointment.set(appointmentId, asRecord(change));
  }

  const entityIds = Array.from(new Set([
    ...(appointments ?? []).map((item) => asText(item.entity_id)),
    ...(entityChanges ?? []).flatMap((item) => [asText(item.previous_entity_id), asText(item.new_entity_id)]),
  ].filter(Boolean)));
  const { data: entities, error: entityError } = entityIds.length
    ? await supabaseAdmin.from("oh_spiritual_entities").select("id, name").in("id", entityIds)
    : { data: [], error: null };
  if (entityError) throw entityError;
  const entityMap = new Map((entities ?? []).map((item) => [asText(item.id), asText(item.name) || "Entidade"]));

  const personIds = Array.from(new Set((appointments ?? []).map((item) => asText(item.person_id)).filter(Boolean)));
  const { data: people, error: peopleError } = personIds.length
    ? await supabaseAdmin
        .from("oh_people")
        .select("id,full_name")
        .eq("organization_id", organizationId)
        .in("id", personIds)
    : { data: [], error: null };
  if (peopleError) throw peopleError;
  const personNameMap = new Map((people ?? []).map((item) => [asText(item.id), asText(item.full_name)]));

  return (appointments ?? []).map((item) => {
    const change = latestChangeByAppointment.get(asText(item.id));
    const previousEntityId = asText(change?.previous_entity_id);
    const metadata = asRecord(item.metadata);
    const firstTime = firstTimeMetadata(metadata);
    return {
      id: asText(item.id),
      personId: asText(item.person_id),
      entityId: asText(item.entity_id),
      entityName: entityMap.get(asText(item.entity_id)) || "Entidade",
      consulenteName: personNameMap.get(asText(item.person_id)) || asText(item.consulente_name) || "Filho de Fora/Consulente",
      whatsapp: asText(item.whatsapp),
      appointmentDate: asText(item.appointment_date),
      appointmentTime: asText(item.appointment_time) || "20:00",
      status: asText(item.status),
      bookingChannel: asText(item.booking_channel),
      confirmationStatus: asText(item.confirmation_status) || "not_required",
      confirmationExpiresAt: asText(item.confirmation_expires_at),
      confirmationSentAt: asText(item.confirmation_sent_at),
      confirmationChannel: asText(item.confirmation_channel),
      confirmedAt: asText(item.confirmed_at),
      arrivalStatus: asText(item.arrival_status) || "pending",
      arrivedAt: asText(item.arrived_at),
      arrivalOrder: Number(item.arrival_order ?? 0) || null,
      forwardedAt: asText(item.forwarded_at),
      forwardedByPersonId: asText(item.forwarded_by_person_id),
      cancelledAt: asText(item.cancelled_at),
      cancellationReason: asText(item.cancellation_reason),
      previousEntityId,
      previousEntityName: previousEntityId ? entityMap.get(previousEntityId) || "Entidade anterior" : "",
      entityChangeReason: asText(change?.reason),
      entityChangeMode: asText(change?.change_mode),
      entityChangedAt: asText(change?.changed_at),
      notes: asText(item.notes),
      createdAt: asText(item.created_at),
      order: bookingOrder(metadata),
      archived: isArchived(metadata),
      isFirstTimeAppointment: firstTime.isFirstTimeAppointment,
      firstTimeIndicatorActive: firstTime.indicatorActive,
      excessAuthorizationLabel: tucxaExcessAuthorizationLabel(metadata),
      priorityFirstService: Number(item.priority_order ?? 0) > 0,
      servicePriority: Number(item.priority_order ?? 0) || null,
      firstTimeOriginalEntityId: firstTime.originalEntityId,
      firstTimeOriginalEntityName: firstTime.originalEntityName,
    };
  });
}

export function pilotReservationError(error: unknown) {
  const info = asRecord(error);
  const message = error instanceof Error ? error.message : asText(info.message);
  const dbCode = asText(info.code);
  const ag62Error=ag62Message(message);
  if(ag62Error)return {status:409,message:ag62Error};
  if (message.includes("PILOT_DATE_NOT_ALLOWED")) return { status: 409, message: "O piloto está disponível somente nas segundas e terças previstas no calendário." };
  if (message.includes("PILOT_ENTITY_NOT_SCHEDULED")) return { status: 409, message: "Esta Entidade não está prevista para esta data." };
  if (message.includes("PILOT_ENTITY_SUSPENDED")) return { status: 409, message: "O atendimento desta Entidade está suspenso para a data escolhida." };
  if (message.includes("PILOT_MEDICAL_COMPANION_REQUIRED")) return { status: 409, message: "Para agendar Dr. Alexandre ou Dr. Augusto é obrigatório ter outro atendimento na mesma data." };
  if (message.includes("PILOT_MEDICAL_WEEKDAY_INVALID")) return { status: 409, message: "Esta Entidade médica não atende no dia escolhido." };
  if (message.includes("PILOT_MEDICAL_COMPANION_CANNOT_REMOVE")) return { status: 409, message: "Mantenha o atendimento principal enquanto houver agendamento médico na mesma data." };
  if (message.includes("PILOT_DUPLICATE_SAME_ENTITY")) return { status: 409, message: "Esta pessoa ja possui uma reserva ativa com a mesma Entidade nesta data." };
  if (message.includes("PILOT_FDC_NOT_ALLOWED")) return { status: 409, message: "Este Filho da Corrente nao possui a autorizacao individual para agendar segunda ou terca." };
  if (message.includes("PILOT_ENTITY_PERSON_NOT_ALLOWED")) return { status: 409, message: "Este cadastro esta vinculado a Entidade/Cavalinho e nao pode ser agendado." };
  if (message.includes("PILOT_MAX_TWO_PERSON_DATE")) return { status: 409, message: "O limite é de dois agendamentos ativos por pessoa e data, sempre com Entidades diferentes." };
  if (message.includes("PILOT_DUPLICATE_PERSON_DATE")) return { status: 409, message: "Dois agendamentos no mesmo dia exigem Entidades diferentes e autorização em pelo menos uma delas." };
  if (message.includes("PILOT_NO_AVAILABILITY")) return { status: 409, message: "A última vaga desta Entidade para a data escolhida acabou de ser preenchida." };
  // AG32: erros estruturais nao devem parecer uma simples regra de duplicidade.
  if (["PGRST202", "42883", "42P01", "42703"].includes(dbCode)) {
    return { status: 503, message: "O sistema de agendamentos precisa de atualização no banco. Informe o código da ocorrência à administração." };
  }
  if (dbCode === "23505") {
    return { status: 409, message: "Houve conflito ao registrar o agendamento. Confira se a reserva já existe antes de tentar novamente." };
  }
  if (dbCode === "40001" || dbCode === "40P01") {
    return { status: 409, message: "Houve concorrência entre agendamentos. Atualize as vagas e tente novamente." };
  }
  return { status: 500, message: "Não foi possível concluir o agendamento agora." };
}
