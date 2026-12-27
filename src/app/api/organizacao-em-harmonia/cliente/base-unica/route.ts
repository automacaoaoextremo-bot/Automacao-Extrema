import { ag63Error, ag63ValidEmail, AG63_EMAIL_INVALID } from "@/lib/organizacao-em-harmonia/tucxa-ag63";
import { assertAg63EmailAvailable } from "@/lib/organizacao-em-harmonia/tucxa-ag63-server";
import { Ag61Conflict, ag61Apply, ag61IsTucxa, ag61Preview, ag61ResultMessage } from "@/lib/organizacao-em-harmonia/tucxa-ag61-server";
import { NextResponse } from "next/server";
import { hasReceptionFunction, normalizeReceptionSchedule, receptionScheduleIsValid } from "@/lib/organizacao-em-harmonia/tucxa-reception-schedule";
import nodemailer from "nodemailer";
import { getOrganizacaoAuthContext } from "@/lib/organizacao-auth";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { parseFamilyLinks, syncPersonFamilyLinks } from "@/lib/organizacao-em-harmonia/family-links";

function asText(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function asBool(value: unknown, fallback = true) {
  if (typeof value === "boolean") return value;
  const text = asText(value).toLowerCase();
  if (!text) return fallback;
  return ["sim", "s", "yes", "true", "1", "ativo"].includes(text);
}

function asNumber(value: unknown, fallback: number) {
  const numberValue = typeof value === "number" ? value : Number(asText(value).replace(",", "."));
  return Number.isFinite(numberValue) ? numberValue : fallback;
}


const DEFAULT_MODULE_SLUGS = ["agenda-viva", "atendimento-em-harmonia", "corrente-em-dia"];

function internalReviewEmail() {
  return process.env.OH_ACCESS_REVIEW_EMAIL || process.env.EMAIL_COPY_TO || "automacao.ao.extremo@gmail.com";
}

function siteUrl() {
  return (process.env.NEXT_PUBLIC_SITE_URL || "https://www.automacaoextrema.com").replace(/\/$/, "");
}

function firstName(value: string | null | undefined) {
  return String(value ?? "").trim().split(/\s+/)[0] || "irmão(ã)";
}

function displayEmail(email: string | null | undefined) {
  if (!email) return "";
  return email.endsWith("@organizacao-em-harmonia.local") ? "" : email;
}

function whatsappUrl(phone: string | null | undefined, message: string) {
  const digits = normalizePhone(phone ?? "");
  if (!digits) return "";
  const normalized = digits.startsWith("55") ? digits : `55${digits}`;
  return `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`;
}

function hasSmtpConfig() {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS && process.env.EMAIL_FROM);
}

async function sendAccessEmail(input: { to: string; cc?: string; subject: string; text: string; html?: string }) {
  if (process.env.EMAIL_NOTIFICATIONS_ENABLED === "false" || !hasSmtpConfig()) return;

  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === "true",
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
  });

  await transporter.sendMail({
    from: `"${process.env.EMAIL_FROM_NAME || "Automação Extrema"}" <${process.env.EMAIL_FROM}>`,
    to: input.to,
    cc: input.cc || internalReviewEmail(),
    subject: input.subject,
    text: input.text,
    html: input.html,
  });
}

function errorToMessage(error: unknown, fallback: string) {
  if (error instanceof Error && error.message) return error.message;
  if (error && typeof error === "object") {
    const candidate = error as { message?: unknown; details?: unknown; hint?: unknown; code?: unknown };
    const parts = [candidate.message, candidate.details, candidate.hint, candidate.code]
      .map((item) => (typeof item === "string" ? item.trim() : ""))
      .filter(Boolean);
    if (parts.length) return parts.join(" | ");
  }
  return fallback;
}

function nullableText(value: unknown) {
  const text = asText(value);
  return text ? text : null;
}

function slugify(value: string) {
  return (
    value
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "registro"
  );
}

function normalizePhone(value: unknown) {
  return asText(value).replace(/\D/g, "");
}

function normalizeModules(value: unknown) {
  if (Array.isArray(value)) return value.map((item) => asText(item)).filter(Boolean);
  return asText(value)
    .split(/[;,|]/)
    .map((item) => item.trim())
    .filter(Boolean);
}


async function filhoDaCorrenteRoleId(organizationId: string) {
  const { data, error } = await supabaseAdmin
    .from("oh_roles")
    .select("id")
    .eq("organization_id", organizationId)
    .eq("slug", "filho-da-corrente")
    .eq("active", true)
    .maybeSingle();
  if (error) throw error;
  return (data?.id as string | undefined) ?? null;
}

function asTextList(value: unknown) {
  if (Array.isArray(value)) return value.map((item) => asText(item)).filter(Boolean);
  return asText(value)
    .split(/[;,|]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function agendaVivaProfileFromBody(body: Record<string, unknown>) {
  return {
    isCavalinho: asBool(body.isCavalinho, false),
    entityNames: asTextList(body.entityNames ?? body.entidades),
    spiritualLines: asTextList(body.spiritualLines ?? body.linhas),
    isCambono: asBool(body.isCambono, false),
    cambonoEntityNames: asTextList(body.cambonoEntityNames ?? body.entidadesCambonadas),
    isReserveCambono: asBool(body.isReserveCambono, false),
    supportsReception: asBool(body.supportsReception, false),
    supportsOrganization: asBool(body.supportsOrganization, false),
    participatesMonday: asBool(body.participatesMonday, false),
    participatesTuesday: asBool(body.participatesTuesday, false),
    participatesWednesday: asBool(body.participatesWednesday, false),
    participatesThursday: asBool(body.participatesThursday, false),
    thursdayGroup: asText(body.thursdayGroup) || "",
    canApproveEvents: asBool(body.canApproveEvents, false),
    canEditCalendar: asBool(body.canEditCalendar, false),
    canViewReports: asBool(body.canViewReports, false),
    attendanceNotes: asText(body.attendanceNotes),
  };
}

type AgendaProfile = ReturnType<typeof agendaVivaProfileFromBody> & Record<string, unknown>;

function mergeProfile(current: unknown, patch: Record<string, unknown>) {
  const base = current && typeof current === "object" && !Array.isArray(current) ? (current as AgendaProfile) : {};
  return { ...base, ...patch };
}

async function listPayload(organizationId: string) {
  const [organizationResult, peopleResult, rolesResult, membershipsResult, moduleSettingsResult, locationsResult, entitiesResult, entityLinksResult, validationRequestsResult] = await Promise.all([
    supabaseAdmin
      .from("oh_organizations")
      .select("id, name, slug, organization_type, email, whatsapp, enabled_modules, status")
      .eq("id", organizationId)
      .maybeSingle(),
    supabaseAdmin
      .from("oh_people")
      .select("id, full_name, email, whatsapp, active, notes, auth_user_id, created_at, updated_at")
      .eq("organization_id", organizationId)
      .order("full_name", { ascending: true }),
    supabaseAdmin
      .from("oh_roles")
      .select("id, name, slug, description, active, is_system, parent_role_id")
      .eq("organization_id", organizationId)
      .order("name", { ascending: true }),
    supabaseAdmin
      .from("oh_memberships")
      .select("id, person_id, role_id, module_slugs, active, status, is_main_contact, can_receive_notifications, agenda_viva_profile")
      .eq("organization_id", organizationId),
    supabaseAdmin
      .from("oh_module_settings")
      .select("id, module_slug, enabled, settings")
      .eq("organization_id", organizationId)
      .order("module_slug", { ascending: true }),
    supabaseAdmin
      .from("oh_locations")
      .select("id, name, location_type, zip_code, address, number, complement, district, city, state, is_primary, active, notes")
      .eq("organization_id", organizationId)
      .order("is_primary", { ascending: false })
      .order("name", { ascending: true }),
    supabaseAdmin
      .from("oh_spiritual_entities")
      .select("id, name, slug, line, entity_type, description, usual_materials, usual_days, daily_capacity, appointment_enabled, appointment_notes, attends_consulentes, primary_medium_person_id, notes, active")
      .eq("organization_id", organizationId)
      .order("name", { ascending: true }),
    supabaseAdmin
      .from("oh_person_entity_links")
      .select("id, person_id, entity_id, relationship_type, is_primary_for_attendance, active, notes")
      .eq("organization_id", organizationId)
      .eq("active", true),
    supabaseAdmin
      .from("oh_first_access_validation_requests")
      .select("id, person_id, status, summary, created_at, updated_at")
      .eq("organization_id", organizationId)
      .order("updated_at", { ascending: false }),
  ]);

  for (const result of [organizationResult, peopleResult, rolesResult, membershipsResult, moduleSettingsResult]) {
    if (result.error) throw result.error;
  }

  return {
    organization: organizationResult.data,
    people: peopleResult.data ?? [],
    roles: rolesResult.data ?? [],
    memberships: membershipsResult.data ?? [],
    modules: moduleSettingsResult.data ?? [],
    locations: locationsResult.status === 200 && !locationsResult.error ? locationsResult.data ?? [] : [],
    entities: entitiesResult.status === 200 && !entitiesResult.error ? entitiesResult.data ?? [] : [],
    entityLinks: entityLinksResult.status === 200 && !entityLinksResult.error ? entityLinksResult.data ?? [] : [],
    validationRequests: validationRequestsResult.status === 200 && !validationRequestsResult.error ? validationRequestsResult.data ?? [] : [],
    warnings: [
      locationsResult.error ? `Localidades: ${locationsResult.error.message}` : "",
      entitiesResult.error ? `Entidades: ${entitiesResult.error.message}` : "",
      entityLinksResult.error ? `Vínculos pessoa-entidade: ${entityLinksResult.error.message}` : "",
      validationRequestsResult.error ? `Validações: ${validationRequestsResult.error.message}` : "",
    ].filter(Boolean),
  };
}

type EntityLinkInput = {
  entityId: string;
  relationshipType: string;
  isPrimaryForAttendance: boolean;
};

function entityLinksFromBody(value: unknown): EntityLinkInput[] {
  if (!Array.isArray(value)) return [];
  const links = value.flatMap((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return [];
    const record = item as Record<string, unknown>;
    const entityId = asText(record.entityId ?? record.entity_id);
    if (!entityId) return [];
    return [{
      entityId,
      relationshipType: asText(record.relationshipType ?? record.relationship_type) || "recebe",
      isPrimaryForAttendance: asBool(record.isPrimaryForAttendance ?? record.is_primary_for_attendance, false),
    }];
  });
  let primaryFound = false;
  return links.map((link) => {
    const isPrimary = link.isPrimaryForAttendance && !primaryFound;
    if (isPrimary) primaryFound = true;
    return { ...link, isPrimaryForAttendance: isPrimary };
  });
}

async function upsertPerson(organizationId: string, body: Record<string, unknown>) {
  const personId = asText(body.personId ?? body.id);
  const fullName = asText(body.fullName ?? body.full_name);
  const email = asText(body.email).toLowerCase();
  const whatsapp = normalizePhone(body.whatsapp);
  const notes = asText(body.notes ?? body.observacoes);
  const roleId = asText(body.roleId ?? body.role_id);
  const moduleSlugs = normalizeModules(body.moduleSlugs ?? body.module_slugs ?? body.modulos);
  const active = asBool(body.active, true);
  const primaryRoleId = await filhoDaCorrenteRoleId(organizationId);
  const isFilhoDaCorrente = Boolean(roleId && primaryRoleId && roleId === primaryRoleId);
  const agendaVivaProfile = isFilhoDaCorrente
    ? agendaVivaProfileFromBody(body)
    : agendaVivaProfileFromBody({});

  if (!fullName) throw new Error("Informe o nome completo do envolvido.");

  const { data: organization, error: organizationError } = await supabaseAdmin.from("oh_organizations")
    .select("slug").eq("id", organizationId).single();
  if (organizationError) throw organizationError;
  const isTucxa = organization?.slug === "tucxa";
  if (isTucxa && !personId) {
    if (!ag63ValidEmail(email)) throw new Error(AG63_EMAIL_INVALID);
    await assertAg63EmailAvailable(organizationId, email);
  }
  let selectedPersonId = personId;

  if (selectedPersonId) {
    const { error } = await supabaseAdmin
      .from("oh_people")
      .update({
        full_name: fullName,
        email: email || null,
        whatsapp: whatsapp || null,
        active,
        notes: notes || null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", selectedPersonId)
      .eq("organization_id", organizationId);
    if (error) throw error;
  } else {
    const { data: existingByEmail } = email && !isTucxa
      ? await supabaseAdmin
          .from("oh_people")
          .select("id")
          .eq("organization_id", organizationId)
          .ilike("email", email)
          .maybeSingle()
      : { data: null };

    if (existingByEmail?.id) {
      selectedPersonId = existingByEmail.id as string;
      const { error } = await supabaseAdmin
        .from("oh_people")
        .update({
          full_name: fullName,
          whatsapp: whatsapp || null,
          active,
          notes: notes || null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", selectedPersonId);
      if (error) throw error;
    } else {
      const { data, error } = await supabaseAdmin
        .from("oh_people")
        .insert({
          organization_id: organizationId,
          full_name: fullName,
          email: email || null,
          whatsapp: whatsapp || null,
          active,
          notes: notes || null,
        })
        .select("id")
        .single();
      if (error) throw error;
      selectedPersonId = data.id as string;
    }
  }

  if (selectedPersonId) {
    const { data: existingMembership } = await supabaseAdmin
      .from("oh_memberships")
      .select("id")
      .eq("organization_id", organizationId)
      .eq("person_id", selectedPersonId)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();

    const membershipPayload = {
      organization_id: organizationId,
      person_id: selectedPersonId,
      role_id: roleId || null,
      module_slugs: moduleSlugs.length > 0 ? moduleSlugs : DEFAULT_MODULE_SLUGS,
      active,
      // Cadastro na Base Única não equivale a Primeiro Acesso aprovado.
      // A aprovação dos Filhos da Corrente só acontece pelo fluxo de validação.
      status: active ? "cadastro_base_unica" : "inativo",
      agenda_viva_profile: mergeProfile(agendaVivaProfile, { validationStatus: active ? "pendente_primeiro_acesso" : "inativo" }),
      updated_at: new Date().toISOString(),
    };

    if (existingMembership?.id) {
      const { error } = await supabaseAdmin.from("oh_memberships").update(membershipPayload).eq("id", existingMembership.id);
      if (error) throw error;
    } else {
      const { error } = await supabaseAdmin.from("oh_memberships").insert(membershipPayload);
      if (error) throw error;
    }
  }

  if (selectedPersonId && Object.prototype.hasOwnProperty.call(body, "entityLinks")) {
    const links = isFilhoDaCorrente ? entityLinksFromBody(body.entityLinks) : [];
    const { error: deleteLinksError } = await supabaseAdmin
      .from("oh_person_entity_links")
      .delete()
      .eq("organization_id", organizationId)
      .eq("person_id", selectedPersonId)
      .eq("relationship_type", "recebe");
    if (deleteLinksError) throw deleteLinksError;

    if (links.length > 0) {
      const { error: linksError } = await supabaseAdmin
        .from("oh_person_entity_links")
        .insert(links.map((link) => ({
          organization_id: organizationId,
          person_id: selectedPersonId,
          entity_id: link.entityId,
          relationship_type: "recebe",
          is_primary_for_attendance: link.isPrimaryForAttendance,
          active: true,
          updated_at: new Date().toISOString(),
        })));
      if (linksError) throw linksError;
    }
  }

  return selectedPersonId;
}

async function upsertRole(organizationId: string, body: Record<string, unknown>) {
  const roleId = asText(body.roleId ?? body.id);
  const name = asText(body.name);
  const description = asText(body.description);
  const requestedSlug = slugify(asText(body.slug) || name);
  const active = asBool(body.active, true);
  const parentRoleId = asText(body.parentRoleId ?? body.parent_role_id);

  if (!name) throw new Error("Informe o nome da função.");
  if (roleId && parentRoleId === roleId) {
    throw new Error("Uma função não pode ser filha dela mesma.");
  }

  let normalizedParentRoleId: string | null = null;

  if (parentRoleId) {
    const { data: parentRole, error: parentError } = await supabaseAdmin
      .from("oh_roles")
      .select("id, parent_role_id, active")
      .eq("organization_id", organizationId)
      .eq("id", parentRoleId)
      .maybeSingle();

    if (parentError) throw parentError;
    if (!parentRole?.id) {
      throw new Error("A função principal selecionada não foi encontrada.");
    }
    if (parentRole.parent_role_id) {
      throw new Error(
        "Para manter a hierarquia simples, selecione como função principal uma função de primeiro nível.",
      );
    }

    normalizedParentRoleId = parentRole.id;
  }

  if (roleId) {
    const { error } = await supabaseAdmin
      .from("oh_roles")
      .update({
        name,
        slug: requestedSlug,
        description: description || null,
        active,
        parent_role_id: normalizedParentRoleId,
        updated_at: new Date().toISOString(),
      })
      .eq("id", roleId)
      .eq("organization_id", organizationId);
    if (error) throw error;
    return;
  }

  const { error } = await supabaseAdmin
    .from("oh_roles")
    .insert({
      organization_id: organizationId,
      name,
      slug: requestedSlug,
      description: description || null,
      active,
      is_system: false,
      parent_role_id: normalizedParentRoleId,
    });
  if (error) throw error;
}

async function toggleRole(organizationId: string, body: Record<string, unknown>) {
  const roleId = asText(body.roleId);
  const active = asBool(body.active, true);
  if (!roleId) throw new Error("Função não informada.");
  const { error } = await supabaseAdmin
    .from("oh_roles")
    .update({ active, updated_at: new Date().toISOString() })
    .eq("id", roleId)
    .eq("organization_id", organizationId);
  if (error) throw error;
}

async function deleteRole(organizationId: string, body: Record<string, unknown>) {
  const roleId = asText(body.roleId);
  if (!roleId) throw new Error("Função não informada.");

  const { error } = await supabaseAdmin
    .from("oh_roles")
    .update({ active: false, updated_at: new Date().toISOString() })
    .eq("id", roleId)
    .eq("organization_id", organizationId);
  if (error) throw error;
}

async function upsertEntity(organizationId: string, actorId: string, body: Record<string, unknown>): Promise<Record<string,unknown>> {
  const entityId = asText(body.entityId ?? body.id);
  const name = asText(body.name);
  if (!name) throw new Error("Informe o nome da entidade.");

  const usualDays = normalizeModules(body.usualDays ?? body.usual_days);
  const active = asBool(body.active, false);
  const requestedAppointmentEnabled = asBool(body.appointmentEnabled ?? body.appointment_enabled, false);

  if (active && usualDays.length === 0) {
    throw new Error("Para manter a entidade ativa, defina pelo menos um dia em que ela costuma atender.");
  }
  if (requestedAppointmentEnabled && (!active || usualDays.length === 0)) {
    throw new Error("O agendamento só pode ser habilitado para uma entidade ativa e com pelo menos um dia de atendimento.");
  }

  const payload = {
    organization_id: organizationId,
    name,
    slug: slugify(asText(body.slug) || name),
    line: asText(body.line) || null,
    entity_type: asText(body.entityType ?? body.entity_type) || null,
    description: asText(body.description) || null,
    usual_materials: asText(body.usualMaterials ?? body.usual_materials) || null,
    usual_days: usualDays,
    daily_capacity: Math.max(1, Math.trunc(asNumber(body.dailyCapacity ?? body.daily_capacity, 4))),
    appointment_enabled: active && usualDays.length > 0 && requestedAppointmentEnabled,
    appointment_notes: asText(body.appointmentNotes ?? body.appointment_notes) || null,
    attends_consulentes: asBool(body.attendsConsulentes ?? body.attends_consulentes, false),
    primary_medium_person_id: nullableText(body.primaryMediumPersonId ?? body.primary_medium_person_id),
    notes: asText(body.notes) || null,
    active,
    updated_at: new Date().toISOString(),
  };

  if (entityId) {
    if ((!payload.active || !payload.appointment_enabled) && await ag61IsTucxa(organizationId)) {
      const result=await ag61Apply({organizationId,entityId,actorId,source:"base-unica",patch:payload,confirmation:body.ag61Confirmation});
      return {message:"Entidade salva como indisponível para agendamentos."+ag61ResultMessage(result.quantity,result.futureAppointments)};
    }
    const { error } = await supabaseAdmin
      .from("oh_spiritual_entities")
      .update(payload)
      .eq("id", entityId)
      .eq("organization_id", organizationId);
    if (error) throw error;
    return {};
  }

  const { error } = await supabaseAdmin.from("oh_spiritual_entities").insert(payload);
  if (error) throw error;
  return {};
}

async function toggleEntity(organizationId: string, actorId: string, body: Record<string, unknown>): Promise<Record<string,unknown>> {
  const entityId = asText(body.entityId);
  const active = asBool(body.active, true);
  if (!entityId) throw new Error("Entidade não informada.");

  const { data: entity, error: entityError } = await supabaseAdmin
    .from("oh_spiritual_entities")
    .select("id, usual_days")
    .eq("id", entityId)
    .eq("organization_id", organizationId)
    .maybeSingle();
  if (entityError) throw entityError;
  if (!entity?.id) throw new Error("Entidade não localizada.");

  const usualDays = normalizeModules(entity.usual_days);
  if (active && usualDays.length === 0) {
    throw new Error("Defina pelo menos um dia de atendimento antes de ativar esta entidade.");
  }

  if (!active && await ag61IsTucxa(organizationId)) {
    const result=await ag61Apply({organizationId,entityId,actorId,source:"base-unica",patch:{active:false,appointment_enabled:false},confirmation:body.ag61Confirmation});
    return {message:"Entidade inativada. O histórico foi preservado."+ag61ResultMessage(result.quantity,result.futureAppointments)};
  }
  const { error } = await supabaseAdmin
    .from("oh_spiritual_entities")
    .update({
      active,
      appointment_enabled: active && usualDays.length > 0,
      updated_at: new Date().toISOString(),
    })
    .eq("id", entityId)
    .eq("organization_id", organizationId);
  if (error) throw error;
  return {};
}

async function deleteEntity(organizationId: string, actorId: string, body: Record<string, unknown>) {
  const entityId = asText(body.entityId);
  if (!entityId) throw new Error("Entidade não informada.");

  const { data: entity, error: entityError } = await supabaseAdmin
    .from("oh_spiritual_entities")
    .select("id,name")
    .eq("id", entityId)
    .eq("organization_id", organizationId)
    .maybeSingle();
  if (entityError) throw entityError;
  if (!entity?.id) throw new Error("Entidade não localizada.");

  const [
    { count: attendanceCount, error: attendanceError },
    { count: recommendationCount, error: recommendationError },
  ] = await Promise.all([
    supabaseAdmin
      .from("oh_consulente_appointments")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", organizationId)
      .eq("entity_id", entityId),
    supabaseAdmin
      .from("oh_consulente_appointments")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", organizationId)
      .eq("recommended_by_entity_id", entityId),
  ]);
  if (attendanceError) throw attendanceError;
  if (recommendationError) throw recommendationError;

  const historyCount = Number(attendanceCount ?? 0) + Number(recommendationCount ?? 0);
  const isTucxa=await ag61IsTucxa(organizationId);
  const impact=isTucxa ? await ag61Preview(organizationId,entityId) : null;
  if (isTucxa && (historyCount>0 || (impact?.quantity ?? 0)>0 || (impact?.futureAppointments ?? 0)>0)) {
    const result=await ag61Apply({organizationId,entityId,actorId,source:"base-unica",patch:{active:false,appointment_enabled:false},confirmation:body.ag61Confirmation});
    return {entityDeleteMode:"inactivated",entityDeleteHistoryCount:historyCount,
      message:`${asText(entity.name) || "Entidade"} foi apenas inativada para preservar os vínculos e o histórico.`+ag61ResultMessage(result.quantity,result.futureAppointments)};
  }
  if (historyCount > 0) {
    const { error: deactivateError } = await supabaseAdmin
      .from("oh_spiritual_entities")
      .update({ active: false, appointment_enabled: false, updated_at: new Date().toISOString() })
      .eq("id", entityId)
      .eq("organization_id", organizationId);
    if (deactivateError) throw deactivateError;

    return {
      entityDeleteMode: "inactivated",
      entityDeleteHistoryCount: historyCount,
      message: `${asText(entity.name) || "Entidade"} possui histórico de atendimento e foi apenas inativada. O histórico foi preservado.`,
    };
  }

  const { error: deleteError } = await supabaseAdmin
    .from("oh_spiritual_entities")
    .delete()
    .eq("id", entityId)
    .eq("organization_id", organizationId);
  if (deleteError) throw deleteError;

  return {
    entityDeleteMode: "deleted",
    entityDeleteHistoryCount: 0,
    message: `${asText(entity.name) || "Entidade"} foi excluída definitivamente porque não possui histórico de atendimento.`,
  };
}

async function upsertLocation(organizationId: string, body: Record<string, unknown>) {
  const locationId = asText(body.locationId ?? body.id);
  const name = asText(body.name) || "Nova localidade";
  const isPrimary = asBool(body.isPrimary ?? body.is_primary, false);
  const active = asBool(body.active, true);
  const zipCode = asText(body.zipCode ?? body.zip_code).replace(/\D/g, "");

  const locationPayload = {
    organization_id: organizationId,
    name,
    location_type: asText(body.locationType ?? body.location_type) || "sede",
    zip_code: zipCode || null,
    address: nullableText(body.address),
    number: nullableText(body.number),
    complement: nullableText(body.complement),
    district: nullableText(body.district),
    city: nullableText(body.city),
    state: nullableText(asText(body.state).toUpperCase()),
    is_primary: isPrimary,
    active,
    notes: nullableText(body.notes),
    updated_at: new Date().toISOString(),
  };

  if (isPrimary) {
    const { error: clearPrimaryError } = await supabaseAdmin
      .from("oh_locations")
      .update({ is_primary: false, updated_at: new Date().toISOString() })
      .eq("organization_id", organizationId)
      .neq("id", locationId || "00000000-0000-0000-0000-000000000000");
    if (clearPrimaryError) throw clearPrimaryError;
  }

  if (locationId) {
    const { error } = await supabaseAdmin
      .from("oh_locations")
      .update(locationPayload)
      .eq("id", locationId)
      .eq("organization_id", organizationId);
    if (error) throw error;
  } else {
    const { error } = await supabaseAdmin.from("oh_locations").insert(locationPayload);
    if (error) throw error;
  }

  if (isPrimary) {
    const organizationPayload: Record<string, unknown> = {
      city: locationPayload.city,
      state: locationPayload.state,
      updated_at: new Date().toISOString(),
    };

    if (locationPayload.zip_code !== null) organizationPayload.zip_code = locationPayload.zip_code;
    if (locationPayload.address !== null) organizationPayload.address = locationPayload.address;
    if (locationPayload.number !== null) organizationPayload.number = locationPayload.number;
    if (locationPayload.complement !== null) organizationPayload.complement = locationPayload.complement;

    const { error } = await supabaseAdmin.from("oh_organizations").update(organizationPayload).eq("id", organizationId);
    if (error) throw error;
  }
}

async function deleteLocation(organizationId: string, body: Record<string, unknown>) {
  const locationId = asText(body.locationId);
  if (!locationId) throw new Error("Localidade não informada.");
  const { error } = await supabaseAdmin
    .from("oh_locations")
    .update({ active: false, updated_at: new Date().toISOString() })
    .eq("id", locationId)
    .eq("organization_id", organizationId);
  if (error) throw error;
}

async function bulkUpdateProfiles(organizationId: string, body: Record<string, unknown>) {
  const personIds = asTextList(body.personIds);
  if (personIds.length === 0) throw new Error("Selecione pelo menos um envolvido.");

  const patch: Record<string, unknown> = {};
  const fields = [
    "isCavalinho",
    "isCambono",
    "isReserveCambono",
    "supportsReception",
    "supportsOrganization",
    "participatesMonday",
    "participatesTuesday",
    "participatesWednesday",
    "participatesThursday",
    "thursdayGroup",
    "canApproveEvents",
    "canEditCalendar",
    "canViewReports",
  ];

  for (const field of fields) {
    if (Object.prototype.hasOwnProperty.call(body, field)) patch[field] = body[field];
  }

  if (Object.prototype.hasOwnProperty.call(body, "entityNames")) patch.entityNames = asTextList(body.entityNames);
  if (Object.prototype.hasOwnProperty.call(body, "cambonoEntityNames")) patch.cambonoEntityNames = asTextList(body.cambonoEntityNames);
  if (Object.prototype.hasOwnProperty.call(body, "spiritualLines")) patch.spiritualLines = asTextList(body.spiritualLines);
  if (Object.prototype.hasOwnProperty.call(body, "attendanceNotes")) patch.attendanceNotes = asText(body.attendanceNotes);

  const roleId = asText(body.roleId);
  const moduleSlugs = normalizeModules(body.moduleSlugs);

  const { data: memberships, error } = await supabaseAdmin
    .from("oh_memberships")
    .select("id, person_id, agenda_viva_profile")
    .eq("organization_id", organizationId)
    .in("person_id", personIds);
  if (error) throw error;

  for (const membership of memberships ?? []) {
    const updatePayload: Record<string, unknown> = {
      agenda_viva_profile: mergeProfile(membership.agenda_viva_profile, patch),
      updated_at: new Date().toISOString(),
    };
    if (roleId) updatePayload.role_id = roleId;
    if (moduleSlugs.length > 0) updatePayload.module_slugs = moduleSlugs;
    const { error: updateError } = await supabaseAdmin.from("oh_memberships").update(updatePayload).eq("id", membership.id);
    if (updateError) throw updateError;
  }
}


async function syncCavalinhoEntityLinks(
  organizationId: string,
  personId: string,
  entityIdsValue: unknown,
  primaryEntityIdValue: unknown,
) {
  const entityIds = Array.from(new Set(asTextList(entityIdsValue)));
  const primaryEntityId = asText(primaryEntityIdValue);
  if (primaryEntityId && !entityIds.includes(primaryEntityId)) {
    throw new Error("A entidade que atende Consulentes precisa estar entre as entidades recebidas.");
  }
  const relationshipTypes = ["recebe", "cavalinho", "incorporates_for_consulente"];
  const now = new Date().toISOString();

  if (entityIds.length > 0) {
    const { data: entities, error: entityError } = await supabaseAdmin
      .from("oh_spiritual_entities")
      .select("id")
      .eq("organization_id", organizationId)
      .eq("active", true)
      .in("id", entityIds);
    if (entityError) throw entityError;
    if ((entities ?? []).length !== entityIds.length) {
      throw new Error("Uma ou mais entidades selecionadas não estão ativas ou não pertencem à organização.");
    }
  }

  const { error: deactivateError } = await supabaseAdmin
    .from("oh_person_entity_links")
    .update({ active: false, updated_at: now })
    .eq("organization_id", organizationId)
    .eq("person_id", personId)
    .in("relationship_type", relationshipTypes);
  if (deactivateError) throw deactivateError;

  if (entityIds.length === 0) return;

  const rows = entityIds.map((entityId) => ({
    organization_id: organizationId,
    person_id: personId,
    entity_id: entityId,
    relationship_type: "recebe",
    is_primary_for_attendance: entityId === primaryEntityId,
    active: true,
    updated_at: now,
  }));

  const { error: upsertError } = await supabaseAdmin
    .from("oh_person_entity_links")
    .upsert(rows, { onConflict: "organization_id,person_id,entity_id,relationship_type" });
  if (upsertError) throw upsertError;
}

async function updateAccessStatus(organizationId: string, body: Record<string, unknown>, approved: boolean) {
  const personId = asText(body.personId);
  const reviewNotes = asText(body.reviewNotes ?? body.notes);
  if (!personId) throw new Error("Pessoa não informada para validação de acesso.");

  const { data: person, error: personError } = await supabaseAdmin
    .from("oh_people")
    .select("id, full_name, email, whatsapp, notes, auth_user_id, active")
    .eq("id", personId)
    .eq("organization_id", organizationId)
    .maybeSingle();
  if (personError) throw personError;
  if (!person?.id) throw new Error("Envolvido não localizado na Base Única.");

  const { data: currentMembership, error: currentMembershipError } = await supabaseAdmin
    .from("oh_memberships")
    .select("id, agenda_viva_profile, active, status, module_slugs")
    .eq("organization_id", organizationId)
    .eq("person_id", personId)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (currentMembershipError) throw currentMembershipError;
  if (!currentMembership?.id) throw new Error("Vínculo do envolvido não localizado.");

  const { data: validationRequest, error: validationRequestError } = await supabaseAdmin
    .from("oh_first_access_validation_requests")
    .select("id, status, summary, full_name, whatsapp, email, function_slugs, agenda_slugs")
    .eq("organization_id", organizationId)
    .eq("person_id", personId)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (validationRequestError) throw validationRequestError;

  const requestSummary = asRecord(validationRequest?.summary);
  const requestType = asText(requestSummary.requestType);
  const now = new Date().toISOString();

  if (requestType === "profile_update") {
    if (!validationRequest?.id) throw new Error("Solicitação de atualização cadastral não localizada.");
    const currentProfile = asRecord(currentMembership.agenda_viva_profile);
    const requestedPerson = asRecord(requestSummary.requestedPerson);
    const requestedProfile = asRecord(requestSummary.requestedProfile);
    const requestedFamilyLinks = parseFamilyLinks(
      requestedProfile.familyLinks ?? requestSummary.familyLinks,
    );
    const requestedFunctionSlugs = asTextList(requestedProfile.functionSlugs ?? validationRequest?.function_slugs);
    const requestedAgendaSlugs = asTextList(requestedProfile.agendaSlugs ?? validationRequest?.agenda_slugs);
    const requestedSelectedFunctions = Array.isArray(requestedProfile.selectedFunctions)
      ? requestedProfile.selectedFunctions
      : Array.isArray(requestSummary.selectedFunctions)
        ? requestSummary.selectedFunctions
        : [];
    const requestedSelectedAgenda = Array.isArray(requestedProfile.selectedAgenda)
      ? requestedProfile.selectedAgenda
      : Array.isArray(requestSummary.selectedAgenda)
        ? requestSummary.selectedAgenda
        : [];
    const requestedEntityIds = asTextList(
      requestedProfile.selectedEntityIds ??
      requestedProfile.cavalinhoEntityIds ??
      requestSummary.selectedEntityIds ??
      requestSummary.cavalinhoEntityIds,
    );
    const requestedSelectedEntities = Array.isArray(requestedProfile.selectedEntities)
      ? requestedProfile.selectedEntities
      : Array.isArray(requestSummary.selectedEntities)
        ? requestSummary.selectedEntities
        : [];
    const requestedCavalinhoConsulenteEntityId = asText(
      requestedProfile.cavalinhoConsulenteEntityId ?? requestSummary.cavalinhoConsulenteEntityId,
    );
    const requestedCavalinhoConsulenteDefinitionCompleted =
      requestedProfile.cavalinhoConsulenteDefinitionCompleted === true ||
      requestSummary.cavalinhoConsulenteDefinitionCompleted === true;
    const requestedReceptionSchedule = normalizeReceptionSchedule(requestedProfile.receptionSchedule);
    if (hasReceptionFunction(requestedFunctionSlugs) && !receptionScheduleIsValid(requestedProfile.receptionSchedule)) {
      throw new Error("A escala de Recepção da solicitação não contém ocorrências válidas.");
    }
    const requestedFullName = asText(requestedPerson.fullName ?? validationRequest?.full_name) || asText(person.full_name);
    const requestedWhatsapp = normalizePhone(requestedPerson.whatsapp ?? validationRequest?.whatsapp) || normalizePhone(person.whatsapp);
    const requestedEmail = asText(requestedPerson.email ?? validationRequest?.email).toLowerCase();
    const requestedNotes = asText(requestedPerson.notes ?? requestSummary.notes);

    if (approved) {
      const { error: approvedPersonError } = await supabaseAdmin
        .from("oh_people")
        .update({
          full_name: requestedFullName,
          whatsapp: requestedWhatsapp,
          email: requestedEmail || person.email,
          notes: requestedNotes || null,
          active: true,
          updated_at: now,
        })
        .eq("id", personId)
        .eq("organization_id", organizationId);
      if (approvedPersonError) throw approvedPersonError;

      const approvedSnapshot = {
        person: {
          fullName: requestedFullName,
          whatsapp: requestedWhatsapp,
          email: requestedEmail,
          notes: requestedNotes,
        },
        profile: {
          functionSlugs: requestedFunctionSlugs,
          receptionSchedule: requestedReceptionSchedule,
          agendaSlugs: requestedAgendaSlugs,
          selectedFunctions: requestedSelectedFunctions,
          selectedAgenda: requestedSelectedAgenda,
          selectedEntityIds: requestedEntityIds,
          selectedEntities: requestedSelectedEntities,
          cavalinhoConsulenteEntityId: requestedCavalinhoConsulenteEntityId,
          cavalinhoConsulenteDefinitionCompleted: requestedCavalinhoConsulenteDefinitionCompleted,
          familyLinks: requestedFamilyLinks,
        },
        approvedAt: now,
      };
      const nextProfile = mergeProfile(currentProfile, {
        functionSlugs: requestedFunctionSlugs,
        receptionSchedule: hasReceptionFunction(requestedFunctionSlugs) ? requestedReceptionSchedule : { monday: [], tuesday: [] },
        agendaSlugs: requestedAgendaSlugs,
        selectedFunctions: requestedSelectedFunctions,
        selectedAgenda: requestedSelectedAgenda,
        selectedEntityIds: requestedEntityIds,
        selectedEntities: requestedSelectedEntities,
        cavalinhoConsulenteEntityId: requestedCavalinhoConsulenteEntityId,
        cavalinhoConsulenteDefinitionCompleted: requestedCavalinhoConsulenteDefinitionCompleted,
        familyLinks: requestedFamilyLinks,
        validationStatus: "ativo",
        profileUpdateStatus: "aprovado",
        pendingProfileUpdate: null,
        pendingProfileUpdateAt: null,
        approvedProfileSnapshot: approvedSnapshot,
        lastProfileUpdateAt: now,
        reviewedAt: now,
        reviewNotes: reviewNotes || "",
      });

      const { error: approvedMembershipError } = await supabaseAdmin
        .from("oh_memberships")
        .update({
          active: true,
          status: "ativo",
          module_slugs: Array.isArray(currentMembership.module_slugs) && currentMembership.module_slugs.length
            ? currentMembership.module_slugs
            : DEFAULT_MODULE_SLUGS,
          agenda_viva_profile: nextProfile,
          updated_at: now,
        })
        .eq("id", currentMembership.id);
      if (approvedMembershipError) throw approvedMembershipError;
      await syncCavalinhoEntityLinks(organizationId, personId, requestedEntityIds, requestedCavalinhoConsulenteEntityId);
      await syncPersonFamilyLinks({
        organizationId,
        personId,
        links: requestedFamilyLinks,
        source: "profile_update_approved",
      });
    } else {
      const nextProfile = mergeProfile(currentProfile, {
        validationStatus: "ativo",
        profileUpdateStatus: "ajuste_solicitado",
        pendingProfileUpdate: null,
        pendingProfileUpdateAt: null,
        lastRejectedProfileUpdate: requestSummary,
        reviewedAt: now,
        reviewNotes: reviewNotes || "",
      });
      const { error: rejectedMembershipError } = await supabaseAdmin
        .from("oh_memberships")
        .update({
          active: true,
          status: "ativo",
          agenda_viva_profile: nextProfile,
          updated_at: now,
        })
        .eq("id", currentMembership.id);
      if (rejectedMembershipError) throw rejectedMembershipError;
    }

    await supabaseAdmin
      .from("oh_first_access_validation_requests")
      .update({ status: approved ? "aprovado" : "ajuste_solicitado", updated_at: now })
      .eq("id", validationRequest.id);

    if (person.auth_user_id) {
      const metadataPatch: Record<string, unknown> = {
        full_name: approved ? requestedFullName : person.full_name,
        whatsapp: approved ? requestedWhatsapp : person.whatsapp,
        organization_id: organizationId,
        oh_profile: "filho-da-corrente",
        oh_access_status: "ativo",
        profile_update_status: approved ? "aprovado" : "ajuste_solicitado",
      };
      const { error: authError } = await supabaseAdmin.auth.admin.updateUserById(person.auth_user_id as string, {
        user_metadata: metadataPatch,
      });
      if (authError) throw authError;
    }

    const currentEmail = displayEmail(approved ? requestedEmail || person.email : person.email);
    const panelUrl = `${siteUrl()}/solucoes/organizacao-em-harmonia/tucxa/filho-da-corrente/painel`;
    const updateMessage = approved
      ? [
          `Olá, ${firstName(approved ? requestedFullName : person.full_name)}.`,
          "",
          "Sua atualização cadastral no Tucxa em Harmonia foi aprovada.",
          "As funções, agendas e dados aprovados já estão disponíveis no seu acesso.",
          "",
          "Acesse seu painel para conferir as informações atualizadas.",
          panelUrl,
          "",
          "Tucxa em Harmonia",
        ].join("\n")
      : [
          `Olá, ${firstName(person.full_name)}.`,
          "",
          "Sua atualização cadastral no Tucxa em Harmonia precisa de ajustes.",
          "Seu acesso anterior continua ativo e as alterações solicitadas não foram aplicadas.",
          "",
          reviewNotes || "Revise os dados, funções e agendas e envie uma nova atualização para validação.",
        ].join("\n");

    if (currentEmail) {
      await sendAccessEmail({
        to: currentEmail,
        cc: internalReviewEmail(),
        subject: approved ? "Atualização cadastral aprovada - Tucxa em Harmonia" : "Ajuste solicitado na atualização cadastral - Tucxa em Harmonia",
        text: updateMessage,
      });
    }

    return {
      whatsappUrl: whatsappUrl(approved ? requestedWhatsapp : person.whatsapp, updateMessage),
      emailSent: Boolean(currentEmail),
      emailTo: currentEmail,
      profileUpdateDecision: approved ? "approved" : "adjustment_requested",
    };
  }

  // Primeiro Acesso: a escala deve existir no perfil pendente antes da aprovação.
  // Não atualizar o perfil ativo se uma solicitação antiga de Recepção não a tiver.
  const firstAccessProfile = asRecord(currentMembership.agenda_viva_profile);
  const firstAccessFunctions = asTextList(firstAccessProfile.functionSlugs ?? validationRequest?.function_slugs);
  if (approved && hasReceptionFunction(firstAccessFunctions) && !receptionScheduleIsValid(firstAccessProfile.receptionSchedule)) {
    throw new Error("Escala da Recepção ausente no Primeiro Acesso. Solicite ajuste do cadastro antes da aprovação.");
  }

  const firstAccessEntityIds = asTextList(
    requestSummary.selectedEntityIds ??
    requestSummary.cavalinhoEntityIds,
  );
  const firstAccessSelectedEntities = Array.isArray(requestSummary.selectedEntities)
    ? requestSummary.selectedEntities
    : [];
  const firstAccessCavalinhoConsulenteEntityId = asText(requestSummary.cavalinhoConsulenteEntityId);
  const firstAccessCavalinhoConsulenteDefinitionCompleted = requestSummary.cavalinhoConsulenteDefinitionCompleted === true;
  const firstAccessFamilyLinks = parseFamilyLinks(requestSummary.familyLinks);

  const nextStatus = approved ? "ativo" : "ajuste_solicitado";
  const { error: personUpdateError } = await supabaseAdmin
    .from("oh_people")
    .update({
      active: approved,
      notes: reviewNotes || null,
      updated_at: now,
    })
    .eq("id", personId)
    .eq("organization_id", organizationId);
  if (personUpdateError) throw personUpdateError;

  const mergedProfile = mergeProfile(currentMembership.agenda_viva_profile, {
    source: "primeiro_acesso_filho_corrente",
    validationStatus: nextStatus,
    ...(approved
      ? {
          selectedEntityIds: firstAccessEntityIds,
          selectedEntities: firstAccessSelectedEntities,
          cavalinhoConsulenteEntityId: firstAccessCavalinhoConsulenteEntityId,
          cavalinhoConsulenteDefinitionCompleted: firstAccessCavalinhoConsulenteDefinitionCompleted,
          familyLinks: firstAccessFamilyLinks,
        }
      : {}),
    reviewedAt: now,
    reviewNotes: reviewNotes || "",
  });
  const primaryRoleId = await filhoDaCorrenteRoleId(organizationId);

  const membershipUpdate = {
    active: approved,
    status: nextStatus,
    ...(primaryRoleId ? { role_id: primaryRoleId } : {}),
    module_slugs: DEFAULT_MODULE_SLUGS,
    agenda_viva_profile: mergedProfile,
    updated_at: now,
  };

  const { error: membershipError } = await supabaseAdmin
    .from("oh_memberships")
    .update(membershipUpdate)
    .eq("organization_id", organizationId)
    .eq("person_id", personId);
  if (membershipError) throw membershipError;
  if (approved) {
    await syncCavalinhoEntityLinks(organizationId, personId, firstAccessEntityIds, firstAccessCavalinhoConsulenteEntityId);
    await syncPersonFamilyLinks({
      organizationId,
      personId,
      links: firstAccessFamilyLinks,
      source: "first_access_approved",
    });
  }

  await supabaseAdmin
    .from("oh_first_access_validation_requests")
    .update({ status: nextStatus, updated_at: now })
    .eq("organization_id", organizationId)
    .eq("person_id", personId);

  if (person.auth_user_id) {
    const { error: authError } = await supabaseAdmin.auth.admin.updateUserById(person.auth_user_id as string, {
      user_metadata: {
        full_name: person.full_name,
        whatsapp: person.whatsapp,
        organization_id: organizationId,
        oh_profile: "filho-da-corrente",
        oh_access_status: nextStatus,
      },
    });
    if (authError) throw authError;
  }

  const loginUrl = `${siteUrl()}/solucoes/organizacao-em-harmonia/agendamento/login?context=portal&returnTo=${encodeURIComponent("/solucoes/organizacao-em-harmonia/tucxa/filho-da-corrente/painel")}`;
  const firstAccessUrl = `${siteUrl()}/solucoes/organizacao-em-harmonia/tucxa/filho-da-corrente/primeiro-acesso`;
  const email = displayEmail(person.email);
  const emailMessage = approved
    ? [
        `Olá, ${firstName(person.full_name)}.`,
        "",
        "Seu acesso à Organização em Harmonia do Tucxa foi liberado.",
        "",
        "Acesse pelo link abaixo usando seu e-mail ou WhatsApp e a senha cadastrada no primeiro acesso:",
        loginUrl,
        "",
        reviewNotes ? `Orientação do responsável: ${reviewNotes}` : "Qualquer dúvida, fale com o responsável do Tucxa.",
      ].join("\n")
    : [
        `Olá, ${firstName(person.full_name)}.`,
        "",
        "Conferimos seu cadastro na Organização em Harmonia do Tucxa e precisamos ajustar algumas informações antes de liberar o acesso.",
        "",
        reviewNotes || "Por favor, confirme seu nome completo, WhatsApp e vínculo com o Tucxa.",
        "",
        "Você pode atualizar seus dados pelo primeiro acesso:",
        firstAccessUrl,
      ].join("\n");

  if (email) {
    await sendAccessEmail({
      to: email,
      cc: internalReviewEmail(),
      subject: approved ? "Acesso liberado - Organização em Harmonia Tucxa" : "Ajuste de cadastro - Organização em Harmonia Tucxa",
      text: emailMessage,
    });
  }

  return { whatsappUrl: whatsappUrl(person.whatsapp, emailMessage), emailSent: Boolean(email), emailTo: email };
}

async function deleteAccessValidation(organizationId: string, body: Record<string, unknown>) {
  const personId = asText(body.personId);
  if (!personId) throw new Error("Pessoa não informada para excluir o pedido de validação.");

  const { data: latestRequest, error: requestLookupError } = await supabaseAdmin
    .from("oh_first_access_validation_requests")
    .select("id, summary")
    .eq("organization_id", organizationId)
    .eq("person_id", personId)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (requestLookupError) throw requestLookupError;

  if (asText(asRecord(latestRequest?.summary).requestType) === "profile_update") {
    const { data: membership, error: membershipLookupError } = await supabaseAdmin
      .from("oh_memberships")
      .select("id, agenda_viva_profile")
      .eq("organization_id", organizationId)
      .eq("person_id", personId)
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (membershipLookupError) throw membershipLookupError;

    if (membership?.id) {
      const profile = mergeProfile(membership.agenda_viva_profile, {
        profileUpdateStatus: "cancelado",
        pendingProfileUpdate: null,
        pendingProfileUpdateAt: null,
      });
      const { error: clearError } = await supabaseAdmin
        .from("oh_memberships")
        .update({ agenda_viva_profile: profile, updated_at: new Date().toISOString() })
        .eq("id", membership.id);
      if (clearError) throw clearError;
    }

    if (latestRequest?.id) {
      const { error: deleteRequestError } = await supabaseAdmin
        .from("oh_first_access_validation_requests")
        .delete()
        .eq("id", latestRequest.id);
      if (deleteRequestError) throw deleteRequestError;
    }

    return { deletedValidation: true, preservedExistingAccess: true };
  }

  const { data: person, error: personError } = await supabaseAdmin
    .from("oh_people")
    .select("id, auth_user_id, full_name")
    .eq("id", personId)
    .eq("organization_id", organizationId)
    .maybeSingle();
  if (personError) throw personError;
  if (!person?.id) throw new Error("Pedido de validação não localizado.");

  const { error: requestsError } = await supabaseAdmin
    .from("oh_first_access_validation_requests")
    .delete()
    .eq("organization_id", organizationId)
    .eq("person_id", personId);
  if (requestsError) throw requestsError;

  const { error: membershipsError } = await supabaseAdmin
    .from("oh_memberships")
    .delete()
    .eq("organization_id", organizationId)
    .eq("person_id", personId);
  if (membershipsError) throw membershipsError;

  const { error: personDeleteError } = await supabaseAdmin
    .from("oh_people")
    .delete()
    .eq("id", personId)
    .eq("organization_id", organizationId);
  if (personDeleteError) throw personDeleteError;

  if (person.auth_user_id) {
    await supabaseAdmin.auth.admin.deleteUser(person.auth_user_id as string).catch(() => undefined);
  }

  return { deletedValidation: true, deletedPersonName: person.full_name };
}

async function resetPilotAccess(organizationId: string, body: Record<string, unknown>) {
  const personId = asText(body.personId);
  if (!personId) throw new Error("Pessoa não informada para excluir o acesso do piloto.");

  const { data: person, error: personError } = await supabaseAdmin
    .from("oh_people")
    .select("id, full_name, auth_user_id")
    .eq("organization_id", organizationId)
    .eq("id", personId)
    .maybeSingle();
  if (personError) throw personError;
  if (!person?.id) throw new Error("Filho da Corrente não localizado.");

  const previousAuthUserId = asText(person.auth_user_id);
  if (previousAuthUserId) {
    const { error: unlinkError } = await supabaseAdmin
      .from("oh_people")
      .update({ auth_user_id: null, updated_at: new Date().toISOString() })
      .eq("organization_id", organizationId)
      .eq("id", person.id);
    if (unlinkError) throw unlinkError;

    const { error: deleteAuthError } = await supabaseAdmin.auth.admin.deleteUser(previousAuthUserId);
    if (deleteAuthError) {
      await supabaseAdmin
        .from("oh_people")
        .update({ auth_user_id: previousAuthUserId, updated_at: new Date().toISOString() })
        .eq("organization_id", organizationId)
        .eq("id", person.id);
      throw deleteAuthError;
    }
  }

  const { data: membership, error: membershipError } = await supabaseAdmin
    .from("oh_memberships")
    .select("id, agenda_viva_profile")
    .eq("organization_id", organizationId)
    .eq("person_id", person.id)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (membershipError) throw membershipError;

  if (membership?.id) {
    const profile = { ...asRecord(membership.agenda_viva_profile) };
    delete profile.pilotOnboardingCompletedAt;
    delete profile.pilotLgpdAcceptedAt;
    profile.pilotFirstAccessRequired = true;
    profile.pilotAccessResetAt = new Date().toISOString();

    const { error: updateMembershipError } = await supabaseAdmin
      .from("oh_memberships")
      .update({ agenda_viva_profile: profile, updated_at: new Date().toISOString() })
      .eq("id", membership.id);
    if (updateMembershipError) throw updateMembershipError;
  }

  return {
    resetPilotAccess: true,
    personId: person.id,
    personName: person.full_name,
    hadLogin: Boolean(previousAuthUserId),
  };
}

export async function GET(request: Request) {
  const auth = await getOrganizacaoAuthContext(request);
  if (!auth.ok) return auth.response;

  try {
    const payload = await listPayload(auth.context.organizationId);
    return NextResponse.json({ ...payload, currentPerson: auth.context.person });
  } catch (error) {
    return NextResponse.json({ error: errorToMessage(error, "Erro ao carregar Base Única.") }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const auth = await getOrganizacaoAuthContext(request);
  if (!auth.ok) return auth.response;

  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const action = asText(body.action) || "upsertPerson";

    let actionResult: Record<string, unknown> = {};

    if (action === "resetPilotAccess") {
      actionResult = await resetPilotAccess(auth.context.organizationId, body);
    } else if (action === "deletePerson") {
      const personId = asText(body.personId);
      if (!personId) throw new Error("Pessoa não informada.");
      if(await ag61IsTucxa(auth.context.organizationId)){
        const {data:members,error:membershipError}=await supabaseAdmin.from("oh_memberships").select("role_id").eq("organization_id",auth.context.organizationId).eq("person_id",personId);
        if(membershipError)throw membershipError;
        const {data:roles,error:roleError}=await supabaseAdmin.from("oh_roles").select("id,slug").eq("organization_id",auth.context.organizationId);
        if(roleError)throw roleError;
        const institutional=(members||[]).some(m=>roles?.some(r=>r.id===m.role_id && r.slug!=="consulente"));
        if(!institutional)return NextResponse.json({error:"Para excluir um consulente do TUCXA, utilize Excluir/Inativar no Atendimento em Harmonia com a função Recepção. A operação será precedida de verificação das dependências."},{status:403});
      }
      const { error } = await supabaseAdmin.from("oh_people").delete().eq("id", personId).eq("organization_id", auth.context.organizationId);
      if (error) throw error;
    } else if (action === "togglePerson") {
      const personId = asText(body.personId);
      const active = asBool(body.active, true);
      if (!personId) throw new Error("Pessoa não informada.");
      const { error: personError } = await supabaseAdmin
        .from("oh_people")
        .update({ active, updated_at: new Date().toISOString() })
        .eq("id", personId)
        .eq("organization_id", auth.context.organizationId);
      if (personError) throw personError;
      const { error: membershipError } = await supabaseAdmin
        .from("oh_memberships")
        .update({ active, status: active ? "cadastro_base_unica" : "inativo", updated_at: new Date().toISOString() })
        .eq("organization_id", auth.context.organizationId)
        .eq("person_id", personId);
      if (membershipError) throw membershipError;
    } else if (action === "approveAccess") {
      actionResult = await updateAccessStatus(auth.context.organizationId, body, true);
    } else if (action === "requestAccessAdjustment") {
      actionResult = await updateAccessStatus(auth.context.organizationId, body, false);
    } else if (action === "deleteAccessValidation") {
      actionResult = await deleteAccessValidation(auth.context.organizationId, body);
    } else if (action === "upsertRole") {
      await upsertRole(auth.context.organizationId, body);
    } else if (action === "toggleRole") {
      await toggleRole(auth.context.organizationId, body);
    } else if (action === "deleteRole") {
      await deleteRole(auth.context.organizationId, body);
    } else if (action === "upsertEntity") {
      actionResult = await upsertEntity(auth.context.organizationId, auth.context.user.id, body);
    } else if (action === "toggleEntity") {
      actionResult = await toggleEntity(auth.context.organizationId, auth.context.user.id, body);
    } else if (action === "deleteEntity") {
      actionResult = await deleteEntity(auth.context.organizationId, auth.context.user.id, body);
    } else if (action === "upsertLocation") {
      await upsertLocation(auth.context.organizationId, body);
    } else if (action === "deleteLocation") {
      await deleteLocation(auth.context.organizationId, body);
    } else if (action === "bulkUpdateProfiles") {
      await bulkUpdateProfiles(auth.context.organizationId, body);
    } else {
      await upsertPerson(auth.context.organizationId, body);
    }

    const payload = await listPayload(auth.context.organizationId);
    return NextResponse.json({ ok: true, ...actionResult, ...payload });
  } catch (error) {
    const emailError = ag63Error(error);
    if (emailError) return NextResponse.json({ error: emailError.message }, { status: emailError.status });
    if (error instanceof Ag61Conflict) return NextResponse.json({error:error.message,ag61Impact:error.impact},{status:409});
    if (asText(asRecord(error).message).includes("AG61_PENDING_DEFAULTS")) return NextResponse.json({error:"Existem consulentes vinculados. Reabra a inativação e confira o impacto."},{status:409});
    if (asText(asRecord(error).message).includes("AG61_ENTITY_HISTORY_PROTECTED")) return NextResponse.json({error:"A entidade possui histórico. Reabra a operação para inativar preservando os registros."},{status:409});
    return NextResponse.json({ error: errorToMessage(error, "Erro ao salvar Base Única.") }, { status: 500 });
  }
}
