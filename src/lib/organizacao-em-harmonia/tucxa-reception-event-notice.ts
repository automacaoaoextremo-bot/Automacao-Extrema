import {resolveRecipients} from "@/lib/organizacao-em-harmonia/tucxa-ag50-server";
import { emailOrder } from "@/lib/organizacao-em-harmonia/tucxa-ag48";
/** AG28 — avisos à Recepção, sempre opt-in, auditados e desligados no Preview. */
import nodemailer from "nodemailer";
import { bookingOrder } from "@/lib/organizacao-em-harmonia/tucxa-ag39-order";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { loadPilotPersonPreferences, normalizeBrazilPhone } from "@/lib/organizacao-em-harmonia/tucxa-appointment-pilot";
import { resolveAppointmentCapabilities, isReceptionRole } from "@/lib/organizacao-em-harmonia/appointment-permissions";
import { sendTucxaAppointmentAuditEmail, TUCXA_AUDIT_EMAIL } from "@/lib/organizacao-em-harmonia/tucxa-appointment-audit-email";
import { cancellationMessage } from "@/lib/organizacao-em-harmonia/tucxa-ag42-cancellation";
import { sendTucxaReceptionEventWhatsapp } from "@/lib/botconversa";

type Kind = "link_request" | "entity_change" | "reschedule" | "cancellation";
const enabled = (name: string) => process.env[name]?.trim().toLowerCase() === "true";
const asText = (x: unknown) => typeof x === "string" ? x.trim() : "";
function reception(profile: unknown) {
  if (!profile || typeof profile !== "object" || Array.isArray(profile)) return false;
  const p = profile as Record<string, unknown>;
  if (p.supportsReception === true || p.isReception === true || asText(p.pilotAccessKind).toLowerCase() === "recepcao") return true;
  return [p.functions, p.selectedFunctions, p.functionSlugs].some((source) => Array.isArray(source) && source.some((item) =>
    asText(typeof item === "object" && item ? (item as Record<string, unknown>).slug || (item as Record<string, unknown>).name || (item as Record<string, unknown>).label : item)
      .normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().includes("recepc")));
}
const validEmail = (x: unknown) => {
  const v = asText(x).toLowerCase();
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v) && !v.endsWith("@organizacao-em-harmonia.local") ? v : "";
};
export async function sendTucxaAppointmentEventEmail(to: string, kind: Kind | "confirmation" | "reminder", details: string) {
  if (process.env.TUCXA_AG67_HML === "1" || process.env.VERCEL_ENV !== "production" || !validEmail(to)) return false;
  const host = process.env.SMTP_HOST, user = process.env.SMTP_USER, pass = process.env.SMTP_PASS;
  if (!host || !user || !pass) return false;
  try {
    await nodemailer.createTransport({ host, port: Number(process.env.SMTP_PORT || 587),
      secure: (process.env.SMTP_SECURE || "").toLowerCase() === "true", auth: { user, pass } }).sendMail({
      from: process.env.EMAIL_FROM || user, to,
      subject: `[TUCXA] ${kind === "confirmation" ? "Confirmação de agendamento" : kind === "reminder" ? "Lembrete de atendimento" : kind === "link_request" ? "Solicitação de vínculo" : kind === "entity_change" ? "Troca de Entidade" : kind === "cancellation" ? "Cancelamento" : "Reagendamento"}`,
      text: emailOrder(details),
    });
    return true;
  } catch (error) { console.error("[AG28 email aviso]", error); return false; }
}
export async function sendTucxaReceptionEventNotice(input: {
  organizationId: string; eventId: string; kind: Kind; details: string; emailDetails?: string;
}) {
  // Sem automatismo no Preview; um único controle administrativo para todos os canais.
  if (process.env.TUCXA_AG67_HML === "1" || process.env.VERCEL_ENV !== "production" || !enabled("TUCXA_AG28_NOTICES_ENABLED")) {
    console.info("[AG43 avisos] envio desabilitado", { kind: input.kind, production: process.env.VERCEL_ENV === "production", enabled: enabled("TUCXA_AG28_NOTICES_ENABLED") });
    return;
  }
  try {
    const { data: memberships, error: membershipError } = await supabaseAdmin.from("oh_memberships")
      .select("person_id,role_id,status,agenda_viva_profile").eq("organization_id", input.organizationId).eq("active", true);
    if (membershipError) throw membershipError;
    const { data: roles, error: roleError } = await supabaseAdmin.from("oh_roles").select("id,name,slug,active").eq("organization_id", input.organizationId).eq("active", true);
    if (roleError) throw roleError;
    const ids = [...new Set((memberships || []).filter((row) => asText(row.status).toLowerCase() === "ativo" && (reception(row.agenda_viva_profile) || resolveAppointmentCapabilities({ profile: row.agenda_viva_profile, roles: roles ?? [] }).canReception || (roles ?? []).some(role => role.id === row.role_id && isReceptionRole(role))))
      .map((row) => asText(row.person_id)).filter(Boolean))];
    if (!ids.length) { console.warn("[AG42 recepcao] nenhum destinatario elegivel", input.kind); return; }
    const { data: people, error: peopleError } = await supabaseAdmin.from("oh_people")
      .select("id,full_name,whatsapp,normalized_whatsapp,email,notification_email")
      .eq("organization_id", input.organizationId).eq("active", true).in("id", ids);
    if (peopleError) throw peopleError;
    const contacts = (people || []).map((person) => ({ person,
      email: validEmail(person.notification_email) || validEmail(person.email),
      whatsapp: normalizeBrazilPhone(person.normalized_whatsapp || person.whatsapp),
    }));
    const duplicates = (channel: "email" | "whatsapp", value: string) =>
      contacts.filter((r) => r[channel] === value).length > 1;
    let claimed = 0;
    const stats = { optInWhatsapp: 0, skippedFlag: 0, skippedContact: 0, skippedDuplicate: 0,
      duplicateClaim: 0, failedClaim: 0, acceptedWhatsapp: 0, failedWhatsapp: 0, preferenceError: 0 };
    for (const row of contacts) {
      const personId = asText(row.person.id);
      let preferences;
      try { preferences = await loadPilotPersonPreferences(input.organizationId, personId); }
      catch { stats.preferenceError += 1; continue; }
      const specific = input.kind === "link_request" ? preferences.receptionLinkRequestChannels
        : input.kind === "entity_change" ? preferences.receptionEntityChangeChannels
        : input.kind === "reschedule" ? preferences.receptionRescheduleChannels : preferences.receptionCancellationChannels;
      // AG43: cada tipo tem autorização individual.
      const channels = [...new Set(specific)];
      for (const channel of channels) {
        if (channel !== "email" && channel !== "whatsapp") continue;
        if (channel === "whatsapp") {
          stats.optInWhatsapp += 1;
          if (!enabled("TUCXA_AG28_RECEPTION_WHATSAPP_ENABLED")) { stats.skippedFlag += 1; continue; }
        }
        const address = row[channel];
        if (!address || (channel === "whatsapp" && !/^[1-9][0-9]{9,10}$/.test(address))) {
          if (channel === "whatsapp") stats.skippedContact += 1;
          continue;
        }
        if (duplicates(channel, address)) {
          if (channel === "whatsapp") stats.skippedDuplicate += 1;
          continue;
        }
        const { error: claimError } = await supabaseAdmin.from("oh_tucxa_ag28_event_dispatches").insert({
          organization_id: input.organizationId, event_id: input.eventId, event_type: input.kind,
          recipient_person_id: personId, channel, recipient_contact: address, status: "processing",
        });
        if (claimError?.code === "23505") { if (channel === "whatsapp") stats.duplicateClaim += 1; continue; }
        if (claimError) { if (channel === "whatsapp") stats.failedClaim += 1; console.error("[AG28 claim]", claimError.code); continue; }
        claimed += 1;
        const result = channel === "email"
          ? { sent: await sendTucxaAppointmentEventEmail(address, input.kind, input.emailDetails ?? input.details), error: undefined }
          : await sendTucxaReceptionEventWhatsapp({
              kind: input.kind, whatsapp: address, recipientName: asText(row.person.full_name), details: input.details,
            });
        const sent = result.sent;
        // Only our own fixed codes enter the audit log; never provider payload or personal data.
        const failure = channel === "whatsapp" && /^AG45_[A-Z0-9_]+$/.test(result.error || "")
          ? result.error : "Envio não confirmado. Verificar manualmente.";
        if (channel === "whatsapp") {
          if (sent) stats.acceptedWhatsapp += 1;
          else {
            stats.failedWhatsapp += 1;
            console.warn("[AG45 recepcao whatsapp]", { kind: input.kind, reason: failure });
          }
        }
        const { error: updateError } = await supabaseAdmin.from("oh_tucxa_ag28_event_dispatches")
          .update({ status: sent ? "sent" : "error", error: sent ? null : failure,
            sent_at: sent ? new Date().toISOString() : null, updated_at: new Date().toISOString() })
          .eq("organization_id", input.organizationId).eq("event_id", input.eventId).eq("recipient_person_id", personId).eq("channel", channel);
        if (updateError) console.error("[AG42 log de aviso]", updateError.code);
      }
    }
    console.info("[AG45 recepcao] avisos registrados", { kind: input.kind, recipients: contacts.length, claimed, whatsappEnabled: enabled("TUCXA_AG28_RECEPTION_WHATSAPP_ENABLED"), ...stats });
  } catch (error) { console.error("[AG28 avisos recepcao]", error); }
}

/** AG42: only after a successful cancellation transition; no historical replay. */
export async function sendTucxaCancellationReceptionNotice(organizationId: string, appointmentId: string) {
  if (process.env.TUCXA_AG67_HML === "1" || process.env.VERCEL_ENV !== "production") return;
  try {
    const { data, error } = await supabaseAdmin.from("oh_consulente_appointments")
      .select("id,consulente_name,appointment_date,entity_id,metadata,status,cancellation_reason,person_id,email,whatsapp,notification_contact_type,notification_contact_name,notification_contact_whatsapp")
      .eq("organization_id", organizationId).eq("id", appointmentId).maybeSingle();
    if (error) throw error;
    if (!data || data.status !== "cancelado") return;
    await resolveRecipients(organizationId,[data]).catch(()=>{data.notification_contact_whatsapp="";data.whatsapp="";});
    const { data: entity, error: entityError } = await supabaseAdmin.from("oh_spiritual_entities").select("name")
      .eq("organization_id", organizationId).eq("id", data.entity_id).maybeSingle();
    if (entityError) console.error("[AG42 entidade do cancelamento]", entityError.code);
    const input = { name: asText(data.consulente_name), date: asText(data.appointment_date),
      entity: asText(entity?.name) || "Entidade não informada", order: bookingOrder(data.metadata) };
    const details = cancellationMessage(input);
    const audit = cancellationMessage({ ...input, reason: asText(data.cancellation_reason) });
    // Separate the administrative copy from recipient and reception opt-ins.
    const auditSent = await sendTucxaAppointmentAuditEmail({ event: "Cancelamento de agendamento", message: audit });
    let email = validEmail(data.email);
    if (!email && data.notification_contact_type !== "alternate" && data.person_id) {
      const { data: person, error: contactError } = await supabaseAdmin.from("oh_people")
        .select("notification_email,email").eq("organization_id", organizationId).eq("id", data.person_id).eq("active", true).maybeSingle();
      if (contactError) console.error("[AG42 contato email]", contactError.code);
      email = validEmail(person?.notification_email) || validEmail(person?.email);
    }
    const phone = normalizeBrazilPhone(data.notification_contact_whatsapp || data.whatsapp);
    let emailSent = false;
    let whatsappSent = false;
    // Stored notification contact is the booking's designated recipient; do not
    // infer an address from names or search other relatives.
    if (email) emailSent = email === TUCXA_AUDIT_EMAIL ? auditSent : await sendTucxaAppointmentEventEmail(email, "cancellation", details);
    if (phone && process.env.TUCXA_AG42_CANCELLATION_WHATSAPP_ENABLED === "true") {
      whatsappSent = (await sendTucxaReceptionEventWhatsapp({ kind: "cancellation_consulente",
        whatsapp: phone, recipientName: asText(data.notification_contact_name) || input.name, details })).sent;
    }
    console.info("[AG42 cancelamento] canais", { appointmentId, auditSent, emailConfigured: !!email, emailSent,
      whatsappConfigured: !!phone, whatsappEnabled: process.env.TUCXA_AG42_CANCELLATION_WHATSAPP_ENABLED === "true", whatsappSent,
      receptionEnabled: enabled("TUCXA_AG28_NOTICES_ENABLED") });
    await sendTucxaReceptionEventNotice({ organizationId, eventId: crypto.randomUUID(), kind: "cancellation", details });
  } catch (error) { console.error("[AG42 aviso cancelamento]", error); }
}
