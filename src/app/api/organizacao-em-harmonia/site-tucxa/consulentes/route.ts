import { ag62Visit, AG62_VISIT_ERROR, ag62Message, ag62FirstEntity } from "@/lib/organizacao-em-harmonia/tucxa-ag62";
import { ag57Name, ag57Phone, AG57_RECEPTION_PHONE } from "@/lib/organizacao-em-harmonia/tucxa-ag57";
import { NextResponse } from "next/server";
import nodemailer from "nodemailer";
import { supabaseAdmin } from "@/lib/supabase-admin";
import {
  loadPilotConsulenteEligibilityIndex,
  normalizeBrazilPhone,
  pilotConsulenteEligibilityReason,
} from "@/lib/organizacao-em-harmonia/tucxa-appointment-pilot";

export const dynamic = "force-dynamic";

const DEFAULT_INTERNAL_EMAIL = "automacao.ao.extremo@gmail.com";
const CONSULENTE_MODULES = ["agenda-viva", "atendimento-em-harmonia", "corrente-em-dia"];

type ConsulenteBody = {
  firstTime?: boolean | null;
  defaultEntityId?: string;
  action?: string;
  requestType?: string;
  identifier?: string;
  name?: string;
  whatsapp?: string;
  email?: string;
  password?: string;
  contributionMode?: string;
  preferredDay?: string;
  notes?: string;
  statusToken?: string;
  privacyNoticeAccepted?: boolean;
  privacyNoticeVersion?: string;
  communicationsOptIn?: boolean;
};

type PersonRow = {
  id: string;
  full_name: string | null;
  email: string | null;
  whatsapp: string | null;
  normalized_whatsapp?: string | null;
  active: boolean | null;
  notes: string | null;
  auth_user_id?: string | null;
  communications_opt_in?: boolean | null;
};

class ConsulenteCadastroError extends Error {
  status: number;

  constructor(message: string, status = 409) {
    super(message);
    this.name = "ConsulenteCadastroError";
    this.status = status;
  }
}

function asText(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function onlyDigits(value: unknown) {
  return asText(value).replace(/\D/g, "");
}

function normalizeEmail(value: unknown) {
  return asText(value).toLowerCase();
}

function internalEmail() {
  return process.env.OH_ACCESS_REVIEW_EMAIL || process.env.OH_CONSULENTE_REVIEW_EMAIL || process.env.EMAIL_COPY_TO || DEFAULT_INTERNAL_EMAIL;
}

function siteUrl() {
  return (process.env.NEXT_PUBLIC_SITE_URL || "https://www.automacaoextrema.com").replace(/\/$/, "");
}

function statusUrl(token: string) {
  return `${siteUrl()}/solucoes/organizacao-em-harmonia/tucxa/consulente/status?token=${encodeURIComponent(token)}`;
}

function consulenteLoginUrl() {
  const returnTo = "/solucoes/organizacao-em-harmonia/tucxa/consulente/painel";
  return `${siteUrl()}/solucoes/organizacao-em-harmonia/agendamento/login?context=portal&returnTo=${encodeURIComponent(returnTo)}`;
}

function obrigadoUrl(whatsappLink: string) {
  const login = `/solucoes/organizacao-em-harmonia/agendamento/login?context=portal&returnTo=${encodeURIComponent("/solucoes/organizacao-em-harmonia/tucxa/consulente/painel")}`;
  const params = new URLSearchParams({ login });
  if (whatsappLink) params.set("whatsapp", whatsappLink);
  return `/solucoes/organizacao-em-harmonia/tucxa/consulente/obrigado?${params.toString()}`;
}

function syntheticEmailFromPhone(phone: string) {
  return `tucxa-consulente-${phone}@organizacao-em-harmonia.local`;
}

function hasSmtpConfig() {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS && process.env.EMAIL_FROM);
}

function whatsappUrl(phone: string, message: string) {
  const digits = onlyDigits(phone);
  if (!digits) return "";
  const normalized = digits.startsWith("55") ? digits : `55${digits}`;
  return `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`;
}

function phoneCandidates(rawPhone: string) {
  const digits = onlyDigits(rawPhone);
  if (!digits) return [];
  const withoutCountry = digits.startsWith("55") && digits.length > 11 ? digits.slice(2) : digits;
  const last11 = digits.length > 11 ? digits.slice(-11) : digits;
  return Array.from(new Set([digits, withoutCountry, last11, `55${withoutCountry}`, `55${last11}`].filter(Boolean)));
}

async function sendEmail(input: { to: string; subject: string; text: string; cc?: string }) {
  if (process.env.EMAIL_NOTIFICATIONS_ENABLED === "false" || !hasSmtpConfig()) return { skipped: true };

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
    cc: input.cc || internalEmail(),
    subject: input.subject,
    text: input.text,
  });

  return { skipped: false };
}

async function findTucxaOrganizationId() {
  const { data: bySlug } = await supabaseAdmin.from("oh_organizations").select("id").eq("slug", "tucxa").maybeSingle();
  if (bySlug?.id) return bySlug.id as string;

  const { data: byName } = await supabaseAdmin.from("oh_organizations").select("id").ilike("name", "%tucxa%").order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (byName?.id) return byName.id as string;

  return null;
}


async function findApprovalResponsible(organizationId: string, requestType: string) {
  const fallback = { email: internalEmail(), whatsapp: process.env.TUCXA_PUBLIC_WHATSAPP || process.env.AE_INTERNAL_WHATSAPP || "", name: "Responsável pelo cadastro" };

  const { data } = await supabaseAdmin
    .from("oh_approval_rules")
    .select("responsible_person_id, fallback_email, fallback_whatsapp, label, active")
    .eq("organization_id", organizationId)
    .eq("scope", requestType)
    .eq("active", true)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const rule = data as { responsible_person_id?: string | null; fallback_email?: string | null; fallback_whatsapp?: string | null; label?: string | null } | null;

  if (rule?.responsible_person_id) {
    const { data: person } = await supabaseAdmin
      .from("oh_people")
      .select("full_name, email, whatsapp")
      .eq("id", rule.responsible_person_id)
      .maybeSingle();

    if (person) {
      const candidate = person as { full_name?: string | null; email?: string | null; whatsapp?: string | null };
      return {
        email: candidate.email || rule.fallback_email || fallback.email,
        whatsapp: candidate.whatsapp || rule.fallback_whatsapp || fallback.whatsapp,
        name: candidate.full_name || rule.label || fallback.name,
      };
    }
  }

  return {
    email: rule?.fallback_email || fallback.email,
    whatsapp: rule?.fallback_whatsapp || fallback.whatsapp,
    name: rule?.label || fallback.name,
  };
}

async function findPersonByIdentifier(organizationId: string, identifier: string) {
  const value = asText(identifier);
  if (!value) return null;

  if (value.includes("@")) {
    const { data, error } = await supabaseAdmin
      .from("oh_people")
      .select("id, full_name, email, whatsapp, normalized_whatsapp, active, notes, auth_user_id, communications_opt_in")
      .eq("organization_id", organizationId)
      .ilike("email", value.toLowerCase())
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw error;
    return (data as PersonRow | null) ?? null;
  }

  const phones = phoneCandidates(value);
  if (!phones.length) return null;

  const { data, error } = await supabaseAdmin
    .from("oh_people")
    .select("id, full_name, email, whatsapp, normalized_whatsapp, active, notes, auth_user_id, communications_opt_in")
    .eq("organization_id", organizationId)
    .in("whatsapp", phones)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  if (data) return data as PersonRow;

  const normalized = normalizeBrazilPhone(value);
  if (!normalized) return null;

  const { data: normalizedData, error: normalizedError } = await supabaseAdmin
    .from("oh_people")
    .select("id, full_name, email, whatsapp, normalized_whatsapp, active, notes, auth_user_id, communications_opt_in")
    .eq("organization_id", organizationId)
    .eq("normalized_whatsapp", normalized)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (normalizedError) throw normalizedError;
  return (normalizedData as PersonRow | null) ?? null;
}

async function defaultConsulenteRoleId(organizationId: string) {
  const { data } = await supabaseAdmin
    .from("oh_roles")
    .select("id")
    .eq("organization_id", organizationId)
    .in("slug", ["consulente", "filho-de-fora", "visitante", "membro"])
    .limit(1)
    .maybeSingle();
  return data?.id ?? null;
}

async function ensureAuthUser(input: { person: PersonRow | null; emailForAuth: string; password: string; fullName: string; whatsapp: string; organizationId: string }) {
  if (input.person?.auth_user_id) {
    const { error } = await supabaseAdmin.auth.admin.updateUserById(input.person.auth_user_id, {
      password: input.password,
      email_confirm: true,
      user_metadata: {
        full_name: input.fullName,
        whatsapp: input.whatsapp,
        organization_id: input.organizationId,
        oh_profile: "consulente",
        oh_access_status: "active",
      },
    });
    if (error) throw error;
    return input.person.auth_user_id;
  }

  const { data, error } = await supabaseAdmin.auth.admin.createUser({
    email: input.emailForAuth,
    password: input.password,
    email_confirm: true,
    user_metadata: {
      full_name: input.fullName,
      whatsapp: input.whatsapp,
      organization_id: input.organizationId,
      oh_profile: "consulente",
      oh_access_status: "active",
    },
  });

  if (error) {
    if (error.message.toLowerCase().includes("already")) {
      const { data: found } = await supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: 1000 });
      const user = found.users.find((item: { email?: string | null; id: string; phone?: string | null; user_metadata?: Record<string, unknown> }) => item.email?.toLowerCase() === input.emailForAuth.toLowerCase());
      if (user?.id) {
        const metadataOrganizationId = asText(user.user_metadata?.organization_id);
        const metadataWhatsapp = normalizeBrazilPhone(user.phone || user.user_metadata?.whatsapp);
        const submittedWhatsapp = normalizeBrazilPhone(input.whatsapp);

        if (
          metadataOrganizationId !== input.organizationId
          || !metadataWhatsapp
          || metadataWhatsapp !== submittedWhatsapp
        ) {
          throw new ConsulenteCadastroError(
            "Este e-mail já está vinculado a outro acesso. Entre com o WhatsApp já cadastrado ou procure a administração do Tucxa para revisar o vínculo.",
          );
        }

        const { error: updateError } = await supabaseAdmin.auth.admin.updateUserById(user.id, {
          password: input.password,
          email_confirm: true,
          user_metadata: {
            ...(user.user_metadata ?? {}),
            full_name: input.fullName,
            whatsapp: input.whatsapp,
            organization_id: input.organizationId,
            oh_profile: "consulente",
            oh_access_status: "active",
          },
        });
        if (updateError) throw updateError;
        return user.id;
      }
    }
    throw error;
  }

  return data.user.id;
}

async function membershipFor(organizationId: string, personId: string) {
  const { data, error } = await supabaseAdmin
    .from("oh_memberships")
    .select("id")
    .eq("organization_id", organizationId)
    .eq("person_id", personId)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data as { id: string } | null;
}

async function savePublicRequest(body: Required<ConsulenteBody>, options?: { statusToken?: string; personId?: string; statusUrl?: string }) {
  const organizationId = await findTucxaOrganizationId();
  if (!organizationId) return null;

  const payload = {
    organization_id: organizationId,
    source: "site-tucxa",
    request_type: body.requestType,
    full_name: body.name || null,
    whatsapp: onlyDigits(body.whatsapp) || null,
    email: body.email || null,
    contribution_mode: body.contributionMode || null,
    preferred_day: body.preferredDay || null,
    notes: body.notes || null,
    status: body.requestType === "cadastro-consulente" ? "ativo" : "novo",
    status_tracking_token: options?.statusToken || null,
    person_id: options?.personId || null,
    metadata: {
      publicStatusUrl: options?.statusUrl || null,
      loginUrl: consulenteLoginUrl(),
      accessStatus: body.requestType === "cadastro-consulente" ? "liberado" : "recebido",
      modules: CONSULENTE_MODULES,
      privacyNoticeAccepted: body.privacyNoticeAccepted === true,
      privacyNoticeVersion: body.privacyNoticeVersion || null,
      communicationsOptIn: body.communicationsOptIn === true,
      submittedAt: new Date().toISOString(),
    },
  };

  const { data } = await supabaseAdmin.from("oh_public_site_requests").insert(payload).select("id, status_tracking_token").single();
  return data as { id: string; status_tracking_token: string | null } | null;
}

async function submitCadastro(body: Required<ConsulenteBody>) {
  const organizationId = await findTucxaOrganizationId();
  if (!organizationId) throw new Error("Organização Tucxa não localizada na Base Única.");

  const whatsapp = normalizeBrazilPhone(body.whatsapp);
  const email = normalizeEmail(body.email);
  const emailForAuth = email || syntheticEmailFromPhone(whatsapp);
  const existingByPhone = await findPersonByIdentifier(organizationId, whatsapp);
  const existingByEmail = email ? await findPersonByIdentifier(organizationId, email) : null;
  const normalizedWhatsapp = normalizeBrazilPhone(whatsapp);

  if (
    existingByEmail?.id
    && existingByEmail.id !== existingByPhone?.id
    && normalizeBrazilPhone(existingByEmail.normalized_whatsapp || existingByEmail.whatsapp) !== normalizedWhatsapp
  ) {
    throw new ConsulenteCadastroError(
      "Este e-mail já pertence a outro cadastro no Tucxa. Use o WhatsApp do cadastro correto ou procure a administração antes de continuar.",
    );
  }

  // WhatsApp é a chave operacional. O e-mail só pode reutilizar um cadastro
  // quando aponta inequivocamente para o mesmo número.
  const existing = existingByPhone
    ?? (
      existingByEmail
      && normalizeBrazilPhone(existingByEmail.normalized_whatsapp || existingByEmail.whatsapp) === normalizedWhatsapp
        ? existingByEmail
        : null
    );

  const eligibilityIndex = await loadPilotConsulenteEligibilityIndex(organizationId);
  const eligibilityReason = existing?.id
    ? pilotConsulenteEligibilityReason(
        eligibilityIndex,
        existing.id,
        existing.normalized_whatsapp || existing.whatsapp || normalizedWhatsapp,
      )
    : (
        normalizedWhatsapp && eligibilityIndex.excludedWhatsappKeys.has(normalizedWhatsapp)
          ? "Este WhatsApp pertence atualmente a um Filho da Corrente ou a uma Entidade/Cavalinho e não pode ser cadastrado como Consulente."
          : ""
      );

  if (eligibilityReason) {
    throw new ConsulenteCadastroError(eligibilityReason);
  }

  const now = new Date().toISOString();
  const communicationsOptIn = body.communicationsOptIn === true;
  const privacyPayload = {
    notification_email: email || null,
    privacy_notice_accepted_at: now,
    privacy_notice_version: body.privacyNoticeVersion || "2026-07-19",
    privacy_notice_source: "cadastro-consulente-tucxa",
    communications_opt_in: communicationsOptIn,
    communications_opt_in_at: communicationsOptIn ? now : null,
    communications_opt_in_source: communicationsOptIn ? "cadastro-consulente-tucxa" : null,
    communications_opt_out_at: !communicationsOptIn && existing?.communications_opt_in === true ? now : null,
  };

  const visit = ag62Visit(body);
  if (!existing?.id && !visit) throw new ConsulenteCadastroError(AG62_VISIT_ERROR,400);
  let personId = existing?.id ?? "";
  if (existing?.id) {
    const { error } = await supabaseAdmin
      .from("oh_people")
      .update({
        full_name: body.name,
        email: emailForAuth,
        whatsapp,
        active: true,
        ...privacyPayload,
        notes: "Cadastro de consulente/filho de fora atualizado pelo site do Tucxa. Acesso liberado automaticamente.",
        updated_at: now,
      })
      .eq("id", existing.id);
    if (error) throw error;
  } else {
    if(!visit)throw new ConsulenteCadastroError(AG62_VISIT_ERROR,400);
    const {data,error}=await supabaseAdmin.rpc("oh_ag62_create_public",{
      p_org:organizationId,p_name:body.name,p_phone:whatsapp,p_email:email,p_auth_email:emailForAuth,
      p_privacy_version:body.privacyNoticeVersion,p_opt_in:communicationsOptIn,p_first:visit.firstTime,p_entity:visit.defaultEntityId
    });
    if(error)throw new ConsulenteCadastroError(ag62Message(error.message)||(error.message.includes("AG57_PHONE_OCCUPIED")?"WhatsApp ou e-mail já cadastrado. Procure o acesso existente.":"Não foi possível registrar o novo cadastro. Confira os dados."));
    personId=asText(data);
    if(!personId)throw new ConsulenteCadastroError("Cadastro sem identificação. Consulte a Recepção antes de repetir.");
  }

  const authUserId = await ensureAuthUser({ person: existing, emailForAuth, password: body.password, fullName: body.name, whatsapp, organizationId });
  const { error: personAuthError } = await supabaseAdmin.from("oh_people").update({ auth_user_id: authUserId, updated_at: new Date().toISOString() }).eq("id", personId);
  if (personAuthError) throw personAuthError;

  const roleId = await defaultConsulenteRoleId(organizationId);
  const membership = await membershipFor(organizationId, personId);
  const payload = {
    organization_id: organizationId,
    person_id: personId,
    role_id: roleId,
    module_slugs: CONSULENTE_MODULES,
    active: true,
    status: "ativo",
    is_main_contact: false,
    can_receive_notifications: Boolean(email || whatsapp),
    agenda_viva_profile: {
      publico: "consulente-filho-de-fora",
      canScheduleAttendance: true,
      canContributeIdentified: true,
      preferredContact: email ? "email-whatsapp" : "whatsapp",
      validationStatus: "ativo",
      accessReleasedAt: new Date().toISOString(),
      accessType: "consulente-filho-de-fora",
    },
    updated_at: new Date().toISOString(),
  };

  if (membership?.id) {
    const { error } = await supabaseAdmin.from("oh_memberships").update(payload).eq("id", membership.id);
    if (error) throw error;
  } else {
    const { error } = await supabaseAdmin.from("oh_memberships").insert(payload);
    if (error) throw error;
  }

  return { organizationId, emailForAuth, personId, newVisit: existing?.id ? null : visit };
}

export async function GET(request: Request) {
  if(new URL(request.url).searchParams.get("ag62")==="entities"){
    const org=await findTucxaOrganizationId();
    if(!org)return NextResponse.json({error:"TUCXA não localizado."},{status:404});
    const {data,error}=await supabaseAdmin.from("oh_spiritual_entities").select("id,name,slug").eq("organization_id",org).eq("active",true).eq("appointment_enabled",true).order("name");
    if(error)return NextResponse.json({error:"Não foi possível consultar as Entidades."},{status:503});
    return NextResponse.json({entities:(data||[]).filter(e=>!ag62FirstEntity(e)).map(({id,name})=>({id,name}))});
  }
  return NextResponse.json({ ok: true, service: "organizacao-em-harmonia-site-tucxa-consulentes" });
}

export async function POST(request: Request) {
  try {
    const raw = (await request.json().catch(() => ({}))) as ConsulenteBody;
    const body: Required<ConsulenteBody> = {
      firstTime: typeof raw.firstTime==="boolean"?raw.firstTime:null,
      defaultEntityId: asText(raw.defaultEntityId),
      action: asText(raw.action) || "request",
      requestType: asText(raw.requestType) || "atendimento",
      identifier: asText(raw.identifier),
      name: asText(raw.name),
      whatsapp: asText(raw.whatsapp),
      email: normalizeEmail(raw.email),
      password: asText(raw.password),
      contributionMode: asText(raw.contributionMode),
      preferredDay: asText(raw.preferredDay),
      notes: asText(raw.notes),
      statusToken: asText(raw.statusToken),
      privacyNoticeAccepted: raw.privacyNoticeAccepted === true,
      privacyNoticeVersion: asText(raw.privacyNoticeVersion) || "2026-07-19",
      communicationsOptIn: raw.communicationsOptIn === true,
    };

    if (body.action === "resolve-login") {
      const organizationId = await findTucxaOrganizationId();
      if (!organizationId) return NextResponse.json({ error: "Organização Tucxa não localizada." }, { status: 404 });
      const person = await findPersonByIdentifier(organizationId, body.identifier);
      if (!person?.email) return NextResponse.json({ error: "Cadastro não localizado. Faça o primeiro cadastro para liberar seu acesso." }, { status: 404 });
      return NextResponse.json({ ok: true, authEmail: person.email });
    }

    if (body.action === "submit-cadastro") {
      const whatsapp = normalizeBrazilPhone(body.whatsapp);
      if (!ag57Name(body.name)) return NextResponse.json({ error: "Informe seu nome completo, sem números." }, { status: 400 });
      if (!ag57Phone(body.whatsapp) || whatsapp===AG57_RECEPTION_PHONE) return NextResponse.json({ error: "Informe seu WhatsApp próprio com DDD. Se não possuir, procure a Recepção para cadastrar com responsável." }, { status: 400 });
      if (body.email && !body.email.includes("@")) return NextResponse.json({ error: "Confira o e-mail informado ou deixe em branco." }, { status: 400 });
      if (body.password.length < 8) return NextResponse.json({ error: "Crie uma senha com pelo menos 8 caracteres." }, { status: 400 });
      if (!body.privacyNoticeAccepted) {
        return NextResponse.json({ error: "Leia o Aviso de Privacidade e confirme que está ciente do tratamento dos seus dados." }, { status: 400 });
      }

      const token = body.statusToken || crypto.randomUUID();
      const publicStatusUrl = statusUrl(token);
      const publicLoginUrl = consulenteLoginUrl();
      const saved = await submitCadastro(body);
      const visitMessage=saved.newVisit?.firstTime===true?"No primeiro agendamento, será direcionado para Primeira Vez e a Recepção definirá a Entidade.":saved.newVisit?.firstTime===false?"Entidade habitual registrada. A troca de Entidade padrão é permitida uma única vez.":"Cadastro existente: as preferências de atendimento foram preservadas.";
      await savePublicRequest({ ...body, whatsapp }, { statusToken: token, personId: saved.personId, statusUrl: publicStatusUrl }).catch(() => undefined);

      const responsible = await findApprovalResponsible(saved.organizationId, "consulente-cadastro").catch(() => ({ email: internalEmail(), whatsapp: process.env.TUCXA_PUBLIC_WHATSAPP || "", name: "Responsável pelo cadastro" }));
      const subject = `[Tucxa] Novo cadastro de consulente - ${body.name}`;
      const text = [
        "Novo cadastro de Consulente / Filho de Fora recebido pelo site do Tucxa.",
        "",
        `Nome: ${body.name}`,
        `WhatsApp: ${whatsapp}`,
        `E-mail: ${body.email || "não informado"}`,
        `Aviso de Privacidade: ciência registrada na versão ${body.privacyNoticeVersion}`,
        `Comunicações futuras por e-mail: ${body.communicationsOptIn ? "autorizadas" : "não autorizadas"}`,
        "Senha: cadastrada no Supabase Auth e não enviada por e-mail.",
        "Status: acesso liberado automaticamente para Consulente / Filho de Fora.",
        visitMessage,
        `Responsável de acompanhamento: ${responsible.name}`,
        "",
        "Link de login do consulente:",
        publicLoginUrl,
        "",
        `Origem: ${siteUrl()}/solucoes/organizacao-em-harmonia/tucxa/consulente/cadastro`,
      ].join("\n");

      await sendEmail({ to: responsible.email || internalEmail(), subject, text, cc: internalEmail() });

      if (body.email) {
        const userSubject = "[Tucxa] Cadastro recebido - acesso liberado";
        const userText = [
          `Olá, ${body.name}.`,
          "",
          "Recebemos seu cadastro como Consulente / Filho de Fora no site do Tucxa.",
          "Seu acesso já está liberado para entrar com o WhatsApp ou e-mail cadastrado e a senha criada no formulário.",
          visitMessage,
          "",
          "Link de login:",
          publicLoginUrl,
          "",
          "Dentro da área logada, você poderá acessar Agenda Viva, Atendimento em Harmonia, seus agendamentos e contribuições quando aplicável.",
        ].join("\n");
        await sendEmail({ to: body.email, subject: userSubject, text: userText, cc: internalEmail() });
      }

      const waMessage = [
        "Olá. Fiz meu cadastro como Consulente / Filho de Fora pelo site do Tucxa.",
        `Nome: ${body.name}`,
        "Meu acesso como Consulente / Filho de Fora já foi liberado.",
        visitMessage,
        "",
        "Link de login:",
        publicLoginUrl,
      ].join("\n");
      const waUrl = whatsappUrl(process.env.TUCXA_PUBLIC_WHATSAPP || whatsapp, waMessage);

      return NextResponse.json({
        ok: true,
        message: "Cadastro recebido. Seu acesso já está liberado. "+visitMessage,
        statusUrl: publicLoginUrl,
        redirectUrl: obrigadoUrl(waUrl),
        whatsappUrl: waUrl,
      });
    }

    if (body.requestType !== "contribuicao-anonima" && !body.name) {
      return NextResponse.json({ error: "Informe seu nome ou escolha contribuição anônima." }, { status: 400 });
    }
    if (body.requestType !== "contribuicao-anonima" && !body.whatsapp && !body.email) {
      return NextResponse.json({ error: "Informe WhatsApp ou e-mail para retorno, se necessário." }, { status: 400 });
    }
    if (body.email && !body.email.includes("@")) {
      return NextResponse.json({ error: "Confira o e-mail informado." }, { status: 400 });
    }

    await savePublicRequest(body).catch(() => undefined);

    const subject = `[Tucxa] Novo contato de consulente - ${body.name || "contribuição anônima"}`;
    const text = [
      "Novo contato recebido pelo site específico do Tucxa.",
      "",
      `Tipo: ${body.requestType}`,
      `Nome: ${body.name || "não informado / anônimo"}`,
      `WhatsApp: ${body.whatsapp || "não informado"}`,
      `E-mail: ${body.email || "não informado"}`,
      `Contribuição: ${body.contributionMode || "não informado"}`,
      `Preferência de dia: ${body.preferredDay || "sem preferência"}`,
      body.notes ? `Mensagem: ${body.notes}` : "Mensagem: não informada",
      "",
      `Origem: ${siteUrl()}/solucoes/organizacao-em-harmonia/tucxa/consulente/cadastro`,
    ].join("\n");

    await sendEmail({ to: internalEmail(), subject, text, cc: internalEmail() });

    const waMessage = [
      "Olá. Enviei meus dados pelo site do Tucxa.",
      `Tipo: ${body.requestType}`,
      body.name ? `Nome: ${body.name}` : "Contribuição anônima",
      body.notes ? `Mensagem: ${body.notes}` : "",
    ]
      .filter(Boolean)
      .join("\n");

    return NextResponse.json({
      ok: true,
      message: "Recebemos suas informações. A organização do Tucxa dará sequência conforme a necessidade.",
      whatsappUrl: whatsappUrl(process.env.TUCXA_PUBLIC_WHATSAPP || body.whatsapp, waMessage),
    });
  } catch (error) {
    const status = error instanceof ConsulenteCadastroError ? error.status : 500;
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Erro ao registrar contato." },
      { status },
    );
  }
}
