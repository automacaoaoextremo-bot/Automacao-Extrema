export type BotConversaSyncInput = {
  leadId: string;
  responsibleName: string;
  email: string;
  whatsapp: string;
  loginUrl: string;
  source: string;
  organizationName: string;
  founderTermsAccepted: boolean;
  accessEmailSent: boolean;
  status: string;
  trialDays: number;
};

export type PresencaBotConversaSyncInput = {
  leadId: string;
  responsibleName: string;
  email: string;
  whatsapp: string;
  loginUrl: string;
  source: string;
  eventName: string;
  eventType: string;
  eventDate?: string | null;
  guestsEstimate?: number | null;
  founderTermsAccepted: boolean;
  accessEmailSent: boolean;
  status: string;
  trialDays: number;
};

export type OrganizacaoBotConversaSyncInput = {
  leadId: string;
  contactName: string;
  email: string;
  whatsapp: string;
  moduleName: string;
  moduleSlug: string;
  priorityModuleName?: string;
  priorityModuleSlug?: string;
  organizationName?: string | null;
  loginUrl: string;
  source: string;
  founderTermsAccepted: boolean;
  accessEmailSent: boolean;
  status: string;
  trialDays: number;
  implantationDueAt?: string | null;
  reminderHoursBeforeDue?: number | null;
};

type BotConversaContactInput = {
  responsibleName: string;
  email: string;
  whatsapp: string;
};

type BotConversaJson =
  | string
  | number
  | boolean
  | null
  | BotConversaJson[]
  | { [key: string]: BotConversaJson };

type BotConversaStepResult = {
  step: string;
  ok: boolean;
  skipped?: boolean;
  status?: number;
  reason?: string;
  path?: string;
  method?: string;
  data?: BotConversaJson;
  responseText?: string;
};

export type BotConversaSyncResult = {
  enabled: boolean;
  ok: boolean;
  reason: string;
  subscriberId: string | null;
  steps: BotConversaStepResult[];
};

type BotConversaRequestResult = {
  ok: boolean;
  status: number;
  data: BotConversaJson;
  text: string;
  path: string;
  method: string;
};

type BotConversaFieldConfig = {
  fieldId: string;
  label: string;
  value: string | number;
};

const DEFAULT_BASE_URL = "https://backend.botconversa.com.br";
const DEFAULT_CREATE_CONTACT_PATH = "/api/v1/webhook/subscriber/";
const DEFAULT_TAG_PATH_TEMPLATE =
  "/api/v1/webhook/subscriber/{subscriberId}/tags/{tagId}/";
const DEFAULT_FIELD_PATH_TEMPLATE =
  "/api/v1/webhook/subscriber/{subscriberId}/custom_fields/{fieldId}/";
const DEFAULT_FLOW_PATH_TEMPLATE =
  "/api/v1/webhook/subscriber/{subscriberId}/send_flow/{flowId}/";

function env(name: string) {
  return process.env[name]?.trim() ?? "";
}

function firstEnv(...names: string[]) {
  for (const name of names) {
    const value = env(name);
    if (value) return value;
  }
  return "";
}

function isEnabled() {
  return env("BOTCONVERSA_ENABLED").toLowerCase() === "true";
}

function debugEnabled() {
  return env("BOTCONVERSA_DEBUG").toLowerCase() === "true";
}

function onlyDigits(value: string | null | undefined) {
  return String(value ?? "").replace(/\D/g, "");
}

function normalizePhoneForBotConversa(value: string) {
  const digits = onlyDigits(value);
  if (!digits) return "";
  return digits.startsWith("55") ? digits : `55${digits}`;
}

function firstName(value: string) {
  return value.trim().split(/\s+/)[0] || value.trim();
}

function lastName(value: string) {
  const parts = value.trim().split(/\s+/).filter(Boolean);
  return parts.length > 1 ? parts.slice(1).join(" ") : "";
}

function cleanBaseUrl(value: string) {
  return (value || DEFAULT_BASE_URL).replace(/\/+$/, "");
}

function isConfigured(value: string) {
  const text = value.trim();
  return Boolean(
    text &&
    !text.includes("...") &&
    !text.includes("PREENCHER") &&
    !text.includes("SEU_") &&
    !text.includes("SUA_"),
  );
}

function fillTemplate(template: string, values: Record<string, string>) {
  return Object.entries(values).reduce(
    (current, [key, value]) =>
      current.replaceAll(`{${key}}`, encodeURIComponent(value)),
    template,
  );
}

function boolLabel(value: boolean) {
  return value ? "sim" : "nao";
}

function optionalValue(value: string | number | null | undefined) {
  if (value === null || value === undefined) return "";
  return String(value);
}

function botConversaDateValue(value: string) {
  const trimmed = String(value).trim();
  if (!trimmed) return "";

  // BotConversa Swagger: campos do tipo Date (type 2) exigem %d.%m.%Y.
  // Ex.: 2026-10-06 ou 06/10/2026 -> 06.10.2026.
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})(?:$|[T\s])/.exec(trimmed);
  if (isoMatch) {
    return `${isoMatch[3]}.${isoMatch[2]}.${isoMatch[1]}`;
  }

  const brMatch = /^(\d{2})[\/.](\d{2})[\/.](\d{4})$/.exec(trimmed);
  if (brMatch) {
    return `${brMatch[1]}.${brMatch[2]}.${brMatch[3]}`;
  }

  return trimmed;
}

function botConversaWait(milliseconds: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, milliseconds));
}

export function buildCorrenteLeadBotConversaMessage(
  input: BotConversaSyncInput,
) {
  const greeting = firstName(input.responsibleName);

  return [
    `Pronto, ${greeting}. Seu cadastro do Corrente em Dia já foi recebido.`,
    "",
    "Seu acesso inicial já foi preparado para começar a configuração da organização.",
    "",
    "Link de acesso:",
    input.loginUrl,
    "",
    "E-mail usado no cadastro:",
    input.email,
    "",
    "As orientações também foram enviadas para esse e-mail. Se não encontrar a mensagem de acesso, confira também spam/lixo eletrônico.",
    "",
    'Se já tiver senha, use sua senha atual. Se não lembrar, clique em "Esqueci minha senha" na tela de login.',
    "",
    "Dados recebidos:",
    `Nome do contato: ${input.responsibleName}`,
    `WhatsApp informado: ${input.whatsapp}`,
    `Código do lead: ${input.leadId}`,
    `Cliente Fundador: ${input.founderTermsAccepted ? "interesse confirmado" : "será confirmado no primeiro acesso"}`,
    "",
    "Próximo passo:",
    "entre no sistema, complete o cadastro da organização, configure Pix, contribuições, funções e contribuintes.",
    "",
    "Se tiver qualquer dificuldade, responda AJUDA por aqui.",
  ].join("\n");
}

export function buildPresencaLeadBotConversaMessage(
  input: PresencaBotConversaSyncInput,
) {
  const greeting = firstName(input.responsibleName);

  return [
    `Pronto, ${greeting}. Seu cadastro do Presença Querida já foi recebido.`,
    "",
    "Seu acesso inicial já foi preparado para começar a configuração do evento.",
    "",
    "Link de acesso:",
    input.loginUrl,
    "",
    "E-mail usado no cadastro:",
    input.email,
    "",
    "As orientações também foram enviadas para esse e-mail. Se não encontrar a mensagem de acesso, confira também spam/lixo eletrônico.",
    "",
    'Se já tiver senha, use sua senha atual. Se não lembrar, clique em "Esqueci minha senha" na tela de login.',
    "",
    "Dados recebidos:",
    `Nome do contato: ${input.responsibleName}`,
    `WhatsApp informado: ${input.whatsapp}`,
    `Evento: ${input.eventName}`,
    `Tipo de evento: ${input.eventType}`,
    input.eventDate
      ? `Data prevista: ${input.eventDate}`
      : "Data prevista: será definida ou confirmada no painel",
    input.guestsEstimate
      ? `Convidados estimados: ${input.guestsEstimate}`
      : "Convidados estimados: será confirmado no painel",
    `Código do lead: ${input.leadId}`,
    `Cliente Fundador: ${input.founderTermsAccepted ? "interesse confirmado" : "será confirmado no primeiro acesso"}`,
    "",
    "Próximo passo:",
    "entre no sistema, complete os dados do evento, ajuste o convite, cadastre convidados e teste uma confirmação antes de enviar para todos.",
    "",
    "Se tiver qualquer dificuldade, responda AJUDA por aqui.",
  ].join("\n");
}

export function buildOrganizacaoLeadBotConversaMessage(
  input: OrganizacaoBotConversaSyncInput,
) {
  const greeting = firstName(input.contactName);
  const priorityModuleName = input.priorityModuleName || input.moduleName;
  const dueLine = input.implantationDueAt
    ? `Prazo sugerido para concluir configuração e treinamento: ${new Date(input.implantationDueAt).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}`
    : "Prazo de implantação assistida: será combinado com a equipe da AE.";

  return [
    `Pronto, ${greeting}. Seu cadastro da Organização em Harmonia já foi recebido.`,
    "",
    "Seu acesso inicial já foi preparado para começar a configuração da organização.",
    "",
    "Link de acesso:",
    input.loginUrl,
    "",
    "E-mail usado no cadastro:",
    input.email,
    "",
    "As orientações também foram enviadas para esse e-mail. Se não encontrar a mensagem de acesso, confira também spam/lixo eletrônico.",
    "",
    'Se já tiver senha, use sua senha atual. Se não lembrar, clique em "Esqueci minha senha" na tela de login.',
    "",
    "Dados recebidos:",
    `Nome do contato: ${input.contactName}`,
    `WhatsApp informado: ${input.whatsapp}`,
    input.organizationName
      ? `Organização: ${input.organizationName}`
      : "Organização: será confirmada no primeiro acesso",
    `Interesse inicial: ${input.moduleName}`,
    `Primeiro módulo recomendado: ${priorityModuleName}`,
    `Código do lead: ${input.leadId}`,
    `Cliente Fundador: ${input.founderTermsAccepted ? "interesse confirmado" : "será confirmado no primeiro acesso"}`,
    "",
    "Como funcionará a validação:",
    "1. Primeiro, confirmamos a organização, pessoas, funções e permissões na Base Única.",
    "2. Depois, configuramos o primeiro módulo e treinamos os envolvidos.",
    `3. A avaliação de ${input.trialDays} dias começa após configuração e treinamento mínimos, não antes disso.`,
    dueLine,
    "",
    "Próximo passo:",
    "acesse a área da Organização em Harmonia, complete o cadastro da organização e comece pela Base Única. Para o Tucxa, a recomendação é iniciar pelo Agenda Viva, organizando calendário, grupos, atividades, eventos, aprovações e responsáveis.",
    "",
    "Se tiver qualquer dificuldade, responda AJUDA por aqui.",
  ].join("\n");
}

function parseJson(text: string): BotConversaJson {
  if (!text) return null;
  try {
    return JSON.parse(text) as BotConversaJson;
  } catch {
    return text;
  }
}

function getNestedRecord(
  value: BotConversaJson,
  key: string,
): Record<string, BotConversaJson> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const nested = value[key];
  if (!nested || typeof nested !== "object" || Array.isArray(nested))
    return null;
  return nested as Record<string, BotConversaJson>;
}

function pickString(value: BotConversaJson, keys: string[]) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return "";
  const record = value as Record<string, BotConversaJson>;

  for (const key of keys) {
    const item = record[key];
    if (typeof item === "string" || typeof item === "number")
      return String(item);
  }

  for (const parentKey of [
    "data",
    "subscriber",
    "user",
    "contact",
    "result",
    "response",
  ]) {
    const nested = getNestedRecord(value, parentKey);
    if (!nested) continue;
    for (const key of keys) {
      const item = nested[key];
      if (typeof item === "string" || typeof item === "number")
        return String(item);
    }
  }

  return "";
}

function resolveSubscriberId(data: BotConversaJson) {
  return pickString(data, [
    "id",
    "subscriber_id",
    "subscriberId",
    "user_id",
    "contact_id",
    "contactId",
  ]);
}

function safeLog(message: string, payload?: BotConversaJson) {
  if (!debugEnabled()) return;
  console.log(`[BotConversa] ${message}`, payload ?? "");
}

async function botconversaRequest(
  path: string,
  init: {
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
    body?: BotConversaJson;
  },
): Promise<BotConversaRequestResult> {
  const baseUrl = cleanBaseUrl(env("BOTCONVERSA_API_BASE_URL"));
  const apiKey =
    env("BOTCONVERSA_API_KEY") || env("BOTCONVERSA_WEBHOOK_INTEGRATION_KEY");
  const headerName = env("BOTCONVERSA_API_HEADER_NAME") || "API-KEY";
  const authScheme = env("BOTCONVERSA_AUTH_SCHEME");
  const url = `${baseUrl}${path.startsWith("/") ? path : `/${path}`}`;

  if (!apiKey) {
    return {
      ok: false,
      status: 0,
      data: null,
      text: "BOTCONVERSA_API_KEY não configurada.",
      path,
      method: init.method,
    };
  }

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    [headerName]: authScheme ? `${authScheme} ${apiKey}` : apiKey,
  };

  safeLog(`${init.method} ${path}`, init.body ?? null);

  if (process.env.TUCXA_AG67_HML === "1") throw new Error("AG67: BotConversa bloqueado na homologação.");
  const response = await fetch(url, {
    method: init.method,
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });

  const text = await response.text();
  const data = parseJson(text);

  safeLog(`${init.method} ${path} -> ${response.status}`, data);

  return {
    ok: response.ok,
    status: response.status,
    data,
    text,
    path,
    method: init.method,
  };
}

function contactPayload(input: BotConversaContactInput) {
  const phone = normalizePhoneForBotConversa(input.whatsapp);
  const name = input.responsibleName.trim();

  return {
    phone,
    telefone: phone,
    name,
    nome: name,
    first_name: firstName(name),
    last_name: lastName(name),
    email: input.email,
  } satisfies Record<string, BotConversaJson>;
}

async function createOrUpdateSubscriber(
  input: BotConversaContactInput,
): Promise<{ subscriberId: string | null; result: BotConversaStepResult }> {
  const phone = normalizePhoneForBotConversa(input.whatsapp);
  if (!phone) {
    return {
      subscriberId: null,
      result: {
        step: "create_or_update_subscriber",
        ok: false,
        skipped: true,
        reason: "Lead sem WhatsApp válido.",
      },
    };
  }

  const path =
    env("BOTCONVERSA_CREATE_CONTACT_PATH") || DEFAULT_CREATE_CONTACT_PATH;
  const response = await botconversaRequest(path, {
    method: "POST",
    body: contactPayload(input),
  });
  const subscriberId = resolveSubscriberId(response.data);

  return {
    subscriberId: subscriberId || null,
    result: {
      step: "create_or_update_subscriber",
      ok: response.ok && Boolean(subscriberId),
      status: response.status,
      path: response.path,
      method: response.method,
      reason: subscriberId
        ? "Contato criado/atualizado no BotConversa."
        : "Contato criado/atualizado, mas o ID não foi identificado na resposta. Verifique o endpoint/body da sua conta.",
      data: response.data,
      responseText: response.ok ? undefined : response.text,
    },
  };
}

function correnteTagIds(input: BotConversaSyncInput) {
  return [
    firstEnv(
      "BOTCONVERSA_CED_TAG_LEAD_SITE_ID",
      "BOTCONVERSA_CED_TAG_LEAD_SITE",
    ),
    input.accessEmailSent
      ? firstEnv(
          "BOTCONVERSA_CED_TAG_EMAIL_SENT_ID",
          "BOTCONVERSA_CED_TAG_EMAIL_SENT",
        )
      : "",
    input.founderTermsAccepted
      ? firstEnv(
          "BOTCONVERSA_CED_TAG_FOUNDER_ID",
          "BOTCONVERSA_CED_TAG_FOUNDER",
        )
      : "",
    firstEnv(
      "BOTCONVERSA_CED_TAG_WAITING_ACCESS_ID",
      "BOTCONVERSA_CED_TAG_WAITING_ACCESS",
    ),
  ].filter(isConfigured);
}

function presencaTagIds(input: PresencaBotConversaSyncInput) {
  return [
    firstEnv("BOTCONVERSA_PQ_TAG_LEAD_SITE_ID", "BOTCONVERSA_PQ_TAG_LEAD_SITE"),
    input.accessEmailSent
      ? firstEnv(
          "BOTCONVERSA_PQ_TAG_EMAIL_SENT_ID",
          "BOTCONVERSA_PQ_TAG_EMAIL_SENT",
        )
      : "",
    input.founderTermsAccepted
      ? firstEnv("BOTCONVERSA_PQ_TAG_FOUNDER_ID", "BOTCONVERSA_PQ_TAG_FOUNDER")
      : "",
    firstEnv(
      "BOTCONVERSA_PQ_TAG_WAITING_ACCESS_ID",
      "BOTCONVERSA_PQ_TAG_WAITING_ACCESS",
    ),
  ].filter(isConfigured);
}

function organizacaoTagIds(input: OrganizacaoBotConversaSyncInput) {
  return [
    firstEnv("BOTCONVERSA_OH_TAG_LEAD_SITE_ID", "BOTCONVERSA_OH_TAG_LEAD_SITE"),
    input.accessEmailSent
      ? firstEnv(
          "BOTCONVERSA_OH_TAG_EMAIL_SENT_ID",
          "BOTCONVERSA_OH_TAG_EMAIL_SENT",
        )
      : "",
    input.founderTermsAccepted
      ? firstEnv("BOTCONVERSA_OH_TAG_FOUNDER_ID", "BOTCONVERSA_OH_TAG_FOUNDER")
      : "",
    firstEnv(
      "BOTCONVERSA_OH_TAG_WAITING_ACCESS_ID",
      "BOTCONVERSA_OH_TAG_WAITING_ACCESS",
      "BOTCONVERSA_OH_TAG_IMPLANTATION_ID",
    ),
    input.priorityModuleSlug === "agenda-viva"
      ? firstEnv(
          "BOTCONVERSA_OH_TAG_AGENDA_VIVA_ID",
          "BOTCONVERSA_OH_TAG_AGENDA_VIVA",
        )
      : "",
    input.organizationName?.toLowerCase().includes("tucxa")
      ? firstEnv(
          "BOTCONVERSA_OH_TAG_TUCXA_ID",
          "BOTCONVERSA_OH_TAG_TUCXA",
        )
      : "",
  ].filter(isConfigured);
}

async function applyTags(subscriberId: string, tagIds: string[]) {
  const results: BotConversaStepResult[] = [];

  if (tagIds.length === 0) {
    return [
      {
        step: "apply_tags",
        ok: true,
        skipped: true,
        reason: "Nenhum ID de etiqueta configurado.",
      },
    ];
  }

  const template =
    env("BOTCONVERSA_TAG_PATH_TEMPLATE") || DEFAULT_TAG_PATH_TEMPLATE;
  for (const tagId of tagIds) {
    const path = fillTemplate(template, { subscriberId, tagId });
    const response = await botconversaRequest(path, {
      method: "POST",
      body: { tag_id: tagId },
    });
    results.push({
      step: `apply_tag_${tagId}`,
      ok: response.ok,
      status: response.status,
      path: response.path,
      method: response.method,
      data: response.data,
      responseText: response.ok ? undefined : response.text,
    });
  }

  return results;
}

function correnteCustomFields(input: BotConversaSyncInput) {
  const message = buildCorrenteLeadBotConversaMessage(input);
  const values: BotConversaFieldConfig[] = [
    {
      fieldId: firstEnv(
        "BOTCONVERSA_CED_FIELD_NAME_ID",
        "BOTCONVERSA_CED_FIELD_NAME",
      ),
      label: "ced_nome_contato",
      value: input.responsibleName,
    },
    {
      fieldId: firstEnv(
        "BOTCONVERSA_CED_FIELD_EMAIL_ID",
        "BOTCONVERSA_CED_FIELD_EMAIL",
      ),
      label: "ced_email",
      value: input.email,
    },
    {
      fieldId: firstEnv(
        "BOTCONVERSA_CED_FIELD_WHATSAPP_ID",
        "BOTCONVERSA_CED_FIELD_WHATSAPP",
      ),
      label: "ced_whatsapp",
      value: normalizePhoneForBotConversa(input.whatsapp),
    },
    {
      fieldId: firstEnv(
        "BOTCONVERSA_CED_FIELD_LEAD_ID_ID",
        "BOTCONVERSA_CED_FIELD_LEAD_ID",
      ),
      label: "ced_lead_id",
      value: input.leadId,
    },
    {
      fieldId: firstEnv(
        "BOTCONVERSA_CED_FIELD_ORIGIN_ID",
        "BOTCONVERSA_CED_FIELD_ORIGIN",
      ),
      label: "ced_origem",
      value: input.source,
    },
    {
      fieldId: firstEnv(
        "BOTCONVERSA_CED_FIELD_STATUS_ID",
        "BOTCONVERSA_CED_FIELD_STATUS",
      ),
      label: "ced_status",
      value: input.status,
    },
    {
      fieldId: firstEnv(
        "BOTCONVERSA_CED_FIELD_LOGIN_URL_ID",
        "BOTCONVERSA_CED_FIELD_LOGIN_URL",
      ),
      label: "ced_login_url",
      value: input.loginUrl,
    },
    {
      fieldId: firstEnv(
        "BOTCONVERSA_CED_FIELD_FOUNDER_ID",
        "BOTCONVERSA_CED_FIELD_FOUNDER",
      ),
      label: "ced_interesse_cliente_fundador",
      value: input.founderTermsAccepted ? "sim" : "pendente_no_primeiro_acesso",
    },
    {
      fieldId: firstEnv(
        "BOTCONVERSA_CED_FIELD_EMAIL_SENT_ID",
        "BOTCONVERSA_CED_FIELD_EMAIL_SENT",
      ),
      label: "ced_acesso_email_enviado",
      value: boolLabel(input.accessEmailSent),
    },
    {
      fieldId: firstEnv(
        "BOTCONVERSA_CED_FIELD_FIRST_ACCESS_ID",
        "BOTCONVERSA_CED_FIELD_FIRST_ACCESS",
      ),
      label: "ced_primeiro_acesso_status",
      value: "aguardando_primeiro_acesso",
    },
    {
      fieldId: firstEnv(
        "BOTCONVERSA_CED_FIELD_RESPONSE_ID",
        "BOTCONVERSA_CED_FIELD_RESPONSE",
        "BOTCONVERSA_CED_FIELD_MESSAGE_ID",
        "BOTCONVERSA_CED_FIELD_MESSAGE",
      ),
      label: "ced_resp_botconversa",
      value: message,
    },
  ];

  return values.filter((item) => isConfigured(item.fieldId));
}

function presencaCustomFields(input: PresencaBotConversaSyncInput) {
  const message = buildPresencaLeadBotConversaMessage(input);
  const values: BotConversaFieldConfig[] = [
    {
      fieldId: firstEnv(
        "BOTCONVERSA_PQ_FIELD_NAME_ID",
        "BOTCONVERSA_PQ_FIELD_NAME",
      ),
      label: "pq_nome_contato",
      value: input.responsibleName,
    },
    {
      fieldId: firstEnv(
        "BOTCONVERSA_PQ_FIELD_EMAIL_ID",
        "BOTCONVERSA_PQ_FIELD_EMAIL",
      ),
      label: "pq_email",
      value: input.email,
    },
    {
      fieldId: firstEnv(
        "BOTCONVERSA_PQ_FIELD_WHATSAPP_ID",
        "BOTCONVERSA_PQ_FIELD_WHATSAPP",
      ),
      label: "pq_whatsapp",
      value: normalizePhoneForBotConversa(input.whatsapp),
    },
    {
      fieldId: firstEnv(
        "BOTCONVERSA_PQ_FIELD_LEAD_ID_ID",
        "BOTCONVERSA_PQ_FIELD_LEAD_ID",
      ),
      label: "pq_lead_id",
      value: input.leadId,
    },
    {
      fieldId: firstEnv(
        "BOTCONVERSA_PQ_FIELD_EVENT_NAME_ID",
        "BOTCONVERSA_PQ_FIELD_EVENT_NAME",
      ),
      label: "pq_evento_nome",
      value: input.eventName,
    },
    {
      fieldId: firstEnv(
        "BOTCONVERSA_PQ_FIELD_EVENT_TYPE_ID",
        "BOTCONVERSA_PQ_FIELD_EVENT_TYPE",
      ),
      label: "pq_evento_tipo",
      value: input.eventType,
    },
    {
      fieldId: firstEnv(
        "BOTCONVERSA_PQ_FIELD_EVENT_DATE_ID",
        "BOTCONVERSA_PQ_FIELD_EVENT_DATE",
      ),
      label: "pq_evento_data",
      value: optionalValue(input.eventDate),
    },
    {
      fieldId: firstEnv(
        "BOTCONVERSA_PQ_FIELD_GUESTS_ESTIMATE_ID",
        "BOTCONVERSA_PQ_FIELD_GUESTS_ESTIMATE",
      ),
      label: "pq_convidados_estimados",
      value: optionalValue(input.guestsEstimate),
    },
    {
      fieldId: firstEnv(
        "BOTCONVERSA_PQ_FIELD_ORIGIN_ID",
        "BOTCONVERSA_PQ_FIELD_ORIGIN",
      ),
      label: "pq_origem",
      value: input.source,
    },
    {
      fieldId: firstEnv(
        "BOTCONVERSA_PQ_FIELD_STATUS_ID",
        "BOTCONVERSA_PQ_FIELD_STATUS",
      ),
      label: "pq_status",
      value: input.status,
    },
    {
      fieldId: firstEnv(
        "BOTCONVERSA_PQ_FIELD_LOGIN_URL_ID",
        "BOTCONVERSA_PQ_FIELD_LOGIN_URL",
      ),
      label: "pq_login_url",
      value: input.loginUrl,
    },
    {
      fieldId: firstEnv(
        "BOTCONVERSA_PQ_FIELD_FOUNDER_ID",
        "BOTCONVERSA_PQ_FIELD_FOUNDER",
      ),
      label: "pq_interesse_cliente_fundador",
      value: input.founderTermsAccepted ? "sim" : "pendente_no_primeiro_acesso",
    },
    {
      fieldId: firstEnv(
        "BOTCONVERSA_PQ_FIELD_EMAIL_SENT_ID",
        "BOTCONVERSA_PQ_FIELD_EMAIL_SENT",
      ),
      label: "pq_acesso_email_enviado",
      value: boolLabel(input.accessEmailSent),
    },
    {
      fieldId: firstEnv(
        "BOTCONVERSA_PQ_FIELD_FIRST_ACCESS_ID",
        "BOTCONVERSA_PQ_FIELD_FIRST_ACCESS",
      ),
      label: "pq_primeiro_acesso_status",
      value: "aguardando_primeiro_acesso",
    },
    {
      fieldId: firstEnv(
        "BOTCONVERSA_PQ_FIELD_RESPONSE_ID",
        "BOTCONVERSA_PQ_FIELD_RESPONSE",
        "BOTCONVERSA_PQ_FIELD_MESSAGE_ID",
        "BOTCONVERSA_PQ_FIELD_MESSAGE",
      ),
      label: "pq_resp_botconversa",
      value: message,
    },
  ];

  return values.filter((item) => isConfigured(item.fieldId));
}

function organizacaoCustomFields(input: OrganizacaoBotConversaSyncInput) {
  const message = buildOrganizacaoLeadBotConversaMessage(input);
  const values: BotConversaFieldConfig[] = [
    {
      fieldId: firstEnv(
        "BOTCONVERSA_OH_FIELD_NAME_ID",
        "BOTCONVERSA_OH_FIELD_NAME",
      ),
      label: "oh_nome_contato",
      value: input.contactName,
    },
    {
      fieldId: firstEnv(
        "BOTCONVERSA_OH_FIELD_EMAIL_ID",
        "BOTCONVERSA_OH_FIELD_EMAIL",
      ),
      label: "oh_email",
      value: input.email,
    },
    {
      fieldId: firstEnv(
        "BOTCONVERSA_OH_FIELD_WHATSAPP_ID",
        "BOTCONVERSA_OH_FIELD_WHATSAPP",
      ),
      label: "oh_whatsapp",
      value: normalizePhoneForBotConversa(input.whatsapp),
    },
    {
      fieldId: firstEnv(
        "BOTCONVERSA_OH_FIELD_LEAD_ID_ID",
        "BOTCONVERSA_OH_FIELD_LEAD_ID",
      ),
      label: "oh_lead_id",
      value: input.leadId,
    },
    {
      fieldId: firstEnv(
        "BOTCONVERSA_OH_FIELD_MODULE_ID",
        "BOTCONVERSA_OH_FIELD_MODULE",
      ),
      label: "oh_modulo",
      value: input.moduleName,
    },
    {
      fieldId: firstEnv(
        "BOTCONVERSA_OH_FIELD_MODULE_SLUG_ID",
        "BOTCONVERSA_OH_FIELD_MODULE_SLUG",
      ),
      label: "oh_modulo_slug",
      value: input.moduleSlug,
    },
    {
      fieldId: firstEnv(
        "BOTCONVERSA_OH_FIELD_PRIORITY_MODULE_ID",
        "BOTCONVERSA_OH_FIELD_PRIORITY_MODULE",
      ),
      label: "oh_modulo_prioritario",
      value: input.priorityModuleName || input.moduleName,
    },
    {
      fieldId: firstEnv(
        "BOTCONVERSA_OH_FIELD_IMPLANTATION_DUE_AT_ID",
        "BOTCONVERSA_OH_FIELD_IMPLANTATION_DUE_AT",
      ),
      label: "oh_prazo_implantacao",
      value: optionalValue(input.implantationDueAt),
    },
    {
      fieldId: firstEnv(
        "BOTCONVERSA_OH_FIELD_ORGANIZATION_ID",
        "BOTCONVERSA_OH_FIELD_ORGANIZATION",
      ),
      label: "oh_organizacao",
      value: optionalValue(input.organizationName),
    },
    {
      fieldId: firstEnv(
        "BOTCONVERSA_OH_FIELD_ORIGIN_ID",
        "BOTCONVERSA_OH_FIELD_ORIGIN",
      ),
      label: "oh_origem",
      value: input.source,
    },
    {
      fieldId: firstEnv(
        "BOTCONVERSA_OH_FIELD_STATUS_ID",
        "BOTCONVERSA_OH_FIELD_STATUS",
      ),
      label: "oh_status",
      value: input.status,
    },
    {
      fieldId: firstEnv(
        "BOTCONVERSA_OH_FIELD_LOGIN_URL_ID",
        "BOTCONVERSA_OH_FIELD_LOGIN_URL",
      ),
      label: "oh_login_url",
      value: input.loginUrl,
    },
    {
      fieldId: firstEnv(
        "BOTCONVERSA_OH_FIELD_FOUNDER_ID",
        "BOTCONVERSA_OH_FIELD_FOUNDER",
      ),
      label: "oh_interesse_cliente_fundador",
      value: input.founderTermsAccepted ? "sim" : "pendente_confirmacao",
    },
    {
      fieldId: firstEnv(
        "BOTCONVERSA_OH_FIELD_EMAIL_SENT_ID",
        "BOTCONVERSA_OH_FIELD_EMAIL_SENT",
      ),
      label: "oh_email_enviado",
      value: boolLabel(input.accessEmailSent),
    },
    {
      fieldId: firstEnv(
        "BOTCONVERSA_OH_FIELD_RESPONSE_ID",
        "BOTCONVERSA_OH_FIELD_RESPONSE",
        "BOTCONVERSA_OH_FIELD_MESSAGE_ID",
        "BOTCONVERSA_OH_FIELD_MESSAGE",
      ),
      label: "oh_resp_botconversa",
      value: message,
    },
  ];

  return values.filter((item) => isConfigured(item.fieldId));
}

function customFieldBody(field: BotConversaFieldConfig): BotConversaJson {
  const mode = env("BOTCONVERSA_FIELD_BODY_MODE").toLowerCase();

  if (mode === "custom_field_value") {
    return { custom_field_value: field.value };
  }

  if (mode === "value_only") {
    return field.value;
  }

  if (mode === "value_and_field") {
    return { custom_field: field.fieldId, value: field.value };
  }

  return { value: field.value };
}

async function setCustomFields(
  subscriberId: string,
  fields: BotConversaFieldConfig[],
) {
  const results: BotConversaStepResult[] = [];

  if (fields.length === 0) {
    return [
      {
        step: "set_custom_fields",
        ok: true,
        skipped: true,
        reason: "Nenhum ID de campo personalizado configurado.",
      },
    ];
  }

  const template =
    env("BOTCONVERSA_FIELD_PATH_TEMPLATE") || DEFAULT_FIELD_PATH_TEMPLATE;
  const method = (env("BOTCONVERSA_FIELD_METHOD") || "POST").toUpperCase() as
    "POST" | "PUT" | "PATCH";

  for (const field of fields) {
    const path = fillTemplate(template, {
      subscriberId,
      fieldId: field.fieldId,
    });

    const response = await botconversaRequest(path, {
      method,
      body: customFieldBody(field),
    });

    results.push({
      step: `set_field_${field.label}`,
      ok: response.ok,
      status: response.status,
      path: response.path,
      method: response.method,
      data: response.data,
      responseText: response.ok ? undefined : response.text,
    });


  }

  return results;
}

function failedCustomFieldStep(steps: BotConversaStepResult[]) {
  const nonDateFailure = steps.find(
    (step) => step.ok === false && !step.step.includes("tucxa_data"),
  );
  if (nonDateFailure) return nonDateFailure;

  const dateSteps = steps.filter((step) => step.step.includes("tucxa_data"));
  if (dateSteps.length > 0 && !dateSteps.some((step) => step.ok === true)) {
    return dateSteps[dateSteps.length - 1];
  }

  return undefined;
}

async function sendFlow(
  subscriberId: string,
  input: {
    flowId: string;
    enabled: boolean;
    stepLabel: string;
    disabledReason: string;
  },
) {
  if (!input.enabled || !isConfigured(input.flowId)) {
    return {
      step: input.stepLabel,
      ok: true,
      skipped: true,
      reason: input.disabledReason,
    };
  }

  const template =
    env("BOTCONVERSA_FLOW_PATH_TEMPLATE") || DEFAULT_FLOW_PATH_TEMPLATE;
  const path = fillTemplate(template, { subscriberId, flowId: input.flowId });
  const response = await botconversaRequest(path, {
    method: "POST",
    body: { flow_id: input.flowId },
  });

  return {
    step: input.stepLabel,
    ok: response.ok,
    status: response.status,
    path: response.path,
    method: response.method,
    data: response.data,
    responseText: response.ok ? undefined : response.text,
  };
}

export function getBotConversaConfigSummary() {
  const ohFlowId = firstEnv("BOTCONVERSA_OH_FLOW_ID", "BOTCONVERSA_OH_FLOW");
  const cedFlowId = firstEnv("BOTCONVERSA_CED_FLOW_ID", "BOTCONVERSA_CED_FLOW");
  const pqFlowId = firstEnv("BOTCONVERSA_PQ_FLOW_ID", "BOTCONVERSA_PQ_FLOW");

  return {
    enabled: isEnabled(),
    baseUrl: cleanBaseUrl(env("BOTCONVERSA_API_BASE_URL")),
    createContactPath:
      env("BOTCONVERSA_CREATE_CONTACT_PATH") || DEFAULT_CREATE_CONTACT_PATH,
    tagPathTemplate:
      env("BOTCONVERSA_TAG_PATH_TEMPLATE") || DEFAULT_TAG_PATH_TEMPLATE,
    fieldPathTemplate:
      env("BOTCONVERSA_FIELD_PATH_TEMPLATE") || DEFAULT_FIELD_PATH_TEMPLATE,
    fieldMethod: env("BOTCONVERSA_FIELD_METHOD") || "POST",
    fieldBodyMode: env("BOTCONVERSA_FIELD_BODY_MODE") || "value",
    flowPathTemplate:
      env("BOTCONVERSA_FLOW_PATH_TEMPLATE") || DEFAULT_FLOW_PATH_TEMPLATE,
    apiHeaderName: env("BOTCONVERSA_API_HEADER_NAME") || "API-KEY",
    authScheme: env("BOTCONVERSA_AUTH_SCHEME") || "",
    hasApiKey: Boolean(
      env("BOTCONVERSA_API_KEY") || env("BOTCONVERSA_WEBHOOK_INTEGRATION_KEY"),
    ),
    cedSendFlowEnabled: env("BOTCONVERSA_CED_SEND_FLOW").toLowerCase() === "true",
    cedFlowConfigured: isConfigured(cedFlowId),
    cedResponseFieldConfigured: Boolean(
      firstEnv(
        "BOTCONVERSA_CED_FIELD_RESPONSE_ID",
        "BOTCONVERSA_CED_FIELD_RESPONSE",
        "BOTCONVERSA_CED_FIELD_MESSAGE_ID",
        "BOTCONVERSA_CED_FIELD_MESSAGE",
      ),
    ),
    pqSendFlowEnabled: env("BOTCONVERSA_PQ_SEND_FLOW").toLowerCase() === "true",
    pqFlowConfigured: isConfigured(pqFlowId),
    pqResponseFieldConfigured: Boolean(
      firstEnv(
        "BOTCONVERSA_PQ_FIELD_RESPONSE_ID",
        "BOTCONVERSA_PQ_FIELD_RESPONSE",
        "BOTCONVERSA_PQ_FIELD_MESSAGE_ID",
        "BOTCONVERSA_PQ_FIELD_MESSAGE",
      ),
    ),
    ohSendFlowEnabled: env("BOTCONVERSA_OH_SEND_FLOW").toLowerCase() === "true",
    ohFlowConfigured: isConfigured(ohFlowId),
    ohResponseFieldConfigured: Boolean(
      firstEnv(
        "BOTCONVERSA_OH_FIELD_RESPONSE_ID",
        "BOTCONVERSA_OH_FIELD_RESPONSE",
        "BOTCONVERSA_OH_FIELD_MESSAGE_ID",
        "BOTCONVERSA_OH_FIELD_MESSAGE",
      ),
    ),
    ohTagsConfigured: {
      leadSite: Boolean(firstEnv("BOTCONVERSA_OH_TAG_LEAD_SITE_ID", "BOTCONVERSA_OH_TAG_LEAD_SITE")),
      emailSent: Boolean(firstEnv("BOTCONVERSA_OH_TAG_EMAIL_SENT_ID", "BOTCONVERSA_OH_TAG_EMAIL_SENT")),
      founder: Boolean(firstEnv("BOTCONVERSA_OH_TAG_FOUNDER_ID", "BOTCONVERSA_OH_TAG_FOUNDER")),
      waitingAccess: Boolean(
        firstEnv(
          "BOTCONVERSA_OH_TAG_WAITING_ACCESS_ID",
          "BOTCONVERSA_OH_TAG_WAITING_ACCESS",
          "BOTCONVERSA_OH_TAG_IMPLANTATION_ID",
        ),
      ),
      agendaViva: Boolean(firstEnv("BOTCONVERSA_OH_TAG_AGENDA_VIVA_ID", "BOTCONVERSA_OH_TAG_AGENDA_VIVA")),
      tucxa: Boolean(firstEnv("BOTCONVERSA_OH_TAG_TUCXA_ID", "BOTCONVERSA_OH_TAG_TUCXA")),
    },
  };
}

async function runSync(
  input: BotConversaContactInput,
  work: (subscriberId: string, steps: BotConversaStepResult[]) => Promise<void>,
): Promise<BotConversaSyncResult> {
  if (!isEnabled()) {
    return {
      enabled: false,
      ok: true,
      reason: "BOTCONVERSA_ENABLED não está true. Integração ignorada.",
      subscriberId: null,
      steps: [],
    };
  }

  const steps: BotConversaStepResult[] = [];

  try {
    const subscriber = await createOrUpdateSubscriber(input);
    steps.push(subscriber.result);

    if (!subscriber.subscriberId) {
      return {
        enabled: true,
        ok: false,
        reason:
          "Não foi possível identificar o ID do contato no BotConversa. Verifique o retorno do endpoint de contato na documentação autenticada.",
        subscriberId: null,
        steps,
      };
    }

    await work(subscriber.subscriberId, steps);

    const ok = steps.every((step) => step.ok || step.skipped);
    return {
      enabled: true,
      ok,
      reason: ok
        ? "Contato enriquecido no BotConversa."
        : "Integração BotConversa executada com alguma falha. Verifique steps.",
      subscriberId: subscriber.subscriberId,
      steps,
    };
  } catch (error) {
    const reason =
      error instanceof Error
        ? error.message
        : "Erro inesperado ao sincronizar BotConversa.";
    return {
      enabled: true,
      ok: false,
      reason,
      subscriberId: null,
      steps,
    };
  }
}

export async function syncCorrenteLeadWithBotConversa(
  input: BotConversaSyncInput,
): Promise<BotConversaSyncResult> {
  return runSync(input, async (subscriberId, steps) => {
    steps.push(...(await applyTags(subscriberId, correnteTagIds(input))));
    steps.push(
      ...(await setCustomFields(subscriberId, correnteCustomFields(input))),
    );
    steps.push(
      await sendFlow(subscriberId, {
        flowId: firstEnv("BOTCONVERSA_CED_FLOW_ID", "BOTCONVERSA_CED_FLOW"),
        enabled: env("BOTCONVERSA_CED_SEND_FLOW").toLowerCase() === "true",
        stepLabel: "send_ced_flow",
        disabledReason:
          "Envio automático de fluxo desativado ou BOTCONVERSA_CED_FLOW_ID não configurado.",
      }),
    );
  });
}

export async function syncPresencaLeadWithBotConversa(
  input: PresencaBotConversaSyncInput,
): Promise<BotConversaSyncResult> {
  return runSync(input, async (subscriberId, steps) => {
    steps.push(...(await applyTags(subscriberId, presencaTagIds(input))));
    steps.push(
      ...(await setCustomFields(subscriberId, presencaCustomFields(input))),
    );
    steps.push(
      await sendFlow(subscriberId, {
        flowId: firstEnv("BOTCONVERSA_PQ_FLOW_ID", "BOTCONVERSA_PQ_FLOW"),
        enabled: env("BOTCONVERSA_PQ_SEND_FLOW").toLowerCase() === "true",
        stepLabel: "send_pq_flow",
        disabledReason:
          "Envio automático de fluxo desativado ou BOTCONVERSA_PQ_FLOW_ID não configurado.",
      }),
    );
  });
}

export async function syncOrganizacaoLeadWithBotConversa(
  input: OrganizacaoBotConversaSyncInput,
): Promise<BotConversaSyncResult> {
  return runSync(
    {
      responsibleName: input.contactName,
      email: input.email,
      whatsapp: input.whatsapp,
    },
    async (subscriberId, steps) => {
      steps.push(...(await applyTags(subscriberId, organizacaoTagIds(input))));
      steps.push(
        ...(await setCustomFields(
          subscriberId,
          organizacaoCustomFields(input),
        )),
      );
      steps.push(
        await sendFlow(subscriberId, {
          flowId: firstEnv("BOTCONVERSA_OH_FLOW_ID", "BOTCONVERSA_OH_FLOW"),
          enabled: env("BOTCONVERSA_OH_SEND_FLOW").toLowerCase() === "true",
          stepLabel: "send_oh_flow",
          disabledReason:
            "Envio automático de fluxo desativado ou BOTCONVERSA_OH_FLOW_ID não configurado.",
        }),
      );
    },
  );
}

export type TucxaAppointmentBotConversaInput = {
  fullName: string;
  recipientName?: string;
  whatsapp: string;
  appointmentDate: string;
  entityName: string;
  confirmationUrl?: string;
  reminderOffsetHours?: number | null;
  appointmentOrder?: number | null;
  individualNotice?: string;
  kind: "confirmation" | "reminder" | "confirmed_reminder" | "pizza" | "christmas_basket" | "reception_booking" | "reschedule";
};

export type TucxaEntityChangeBotConversaInput = {
  fullName: string;
  recipientName?: string;
  whatsapp: string;
  appointmentDate: string;
  previousEntityName: string;
  newEntityName: string;
  reason: string;
  appointmentOrder?: number | null;
};

export type TucxaAppointmentBotConversaResult = {
  sent: boolean;
  provider: "botconversa" | "disabled";
  subscriberId?: string;
  flowId?: string;
  error?: string;
  steps?: BotConversaStepResult[];
};

function tucxaAppointmentEnabled() {
  return isEnabled() && env("BOTCONVERSA_TUCXA_ENABLED").toLowerCase() === "true";
}

function tucxaAppointmentFields(input: TucxaAppointmentBotConversaInput): BotConversaFieldConfig[] {
  const fields: BotConversaFieldConfig[] = [
    {
      fieldId: firstEnv("BOTCONVERSA_TUCXA_FIELD_NAME_ID", "BOTCONVERSA_TUCXA_FIELD_NAME"),
      label: "tucxa_nome",
      value: input.fullName,
    },
    {
      fieldId: firstEnv("BOTCONVERSA_TUCXA_FIELD_DATE_ID", "BOTCONVERSA_TUCXA_FIELD_DATE"),
      label: "tucxa_data",
      value: botConversaDateValue(input.appointmentDate),
    },
    {
      fieldId: firstEnv("BOTCONVERSA_TUCXA_FIELD_ENTITY_ID", "BOTCONVERSA_TUCXA_FIELD_ENTITY"),
      label: "tucxa_entidade",
      value: input.entityName,
    },
    ...((input.appointmentOrder || ["confirmation", "reminder", "confirmed_reminder", "reception_booking", "reschedule"].includes(input.kind)) ? [{
      fieldId: firstEnv("BOTCONVERSA_TUCXA_FIELD_ORDER_ID", "BOTCONVERSA_TUCXA_FIELD_ORDER"),
      label: "tucxa_ordem",
      value: String(input.appointmentOrder ?? 0),
    }] : []),
    ...(input.individualNotice ? [{
      fieldId: firstEnv("BOTCONVERSA_TUCXA_FIELD_INDIVIDUAL_NOTICE_ID", "BOTCONVERSA_TUCXA_FIELD_INDIVIDUAL_NOTICE"),
      label: "tucxa_aviso_individual",
      value: input.individualNotice,
    }] : []),
    ...(input.confirmationUrl
      ? [{
          fieldId: firstEnv(
            "BOTCONVERSA_TUCXA_FIELD_CONFIRMATION_URL_ID",
            "BOTCONVERSA_TUCXA_FIELD_CONFIRMATION_URL",
          ),
          label: "tucxa_link_confirmacao",
          value: input.confirmationUrl,
        }]
      : []),
    ...(input.reminderOffsetHours !== null && input.reminderOffsetHours !== undefined
      ? [{
          fieldId: firstEnv(
            "BOTCONVERSA_TUCXA_FIELD_REMINDER_HOURS_ID",
            "BOTCONVERSA_TUCXA_FIELD_REMINDER_HOURS",
          ),
          label: "tucxa_antecedencia_horas",
          value: String(input.reminderOffsetHours),
        }]
      : []),
  ];

  return fields.filter((field) => isConfigured(field.fieldId));
}

async function findOrCreateTucxaSubscriber(input: TucxaAppointmentBotConversaInput, strictLookup = false) {
  const phone = normalizePhoneForBotConversa(input.whatsapp);
  if (!phone) {
    return { subscriberId: "", steps: [] as BotConversaStepResult[], error: "WhatsApp inválido." };
  }

  const steps: BotConversaStepResult[] = [];
  const lookupPath = `/api/v1/webhook/subscriber/get_by_phone/${encodeURIComponent(phone)}/`;
  const lookup = await botconversaRequest(lookupPath, { method: "GET" });
  const existingId = resolveSubscriberId(lookup.data);

  steps.push({
    step: "lookup_tucxa_subscriber",
    ok: lookup.ok || lookup.status === 404,
    status: lookup.status,
    path: lookup.path,
    method: lookup.method,
    data: lookup.data,
    responseText: lookup.ok || lookup.status === 404 ? undefined : lookup.text,
  });

  if (existingId && (!strictLookup || lookup.ok)) return { subscriberId: existingId, steps, error: "" };
  // For operational notices, never create a contact on an ambiguous lookup failure.
  if (strictLookup && !lookup.ok && lookup.status !== 404) {
    return { subscriberId: "", steps, error: "Falha na consulta do contato." };
  }

  const create = await botconversaRequest("/api/v1/webhook/subscriber/", {
    method: "POST",
    body: {
      phone,
      first_name: firstName(input.recipientName || input.fullName),
      // A API do BotConversa exige last_name não vazio. Para nomes monônimos,
      // repetimos o próprio nome apenas no cadastro do subscriber.
      last_name: lastName(input.recipientName || input.fullName) || firstName(input.recipientName || input.fullName),
      has_opt_in_whatsapp: true,
    },
  });
  const createdId = !strictLookup || create.ok ? resolveSubscriberId(create.data) : "";

  steps.push({
    step: "create_tucxa_subscriber",
    ok: create.ok && Boolean(createdId),
    status: create.status,
    path: create.path,
    method: create.method,
    data: create.data,
    responseText: create.ok ? undefined : create.text,
  });

  return {
    subscriberId: createdId,
    steps,
    error: createdId ? "" : create.text || "Não foi possível criar/localizar o contato no BotConversa.",
  };
}

export async function sendTucxaAppointmentWhatsapp(
  input: TucxaAppointmentBotConversaInput,
): Promise<TucxaAppointmentBotConversaResult> {
  if (!tucxaAppointmentEnabled()) {
    return {
      sent: false,
      provider: "disabled",
      error: "BotConversa do Agendamento não habilitado.",
    };
  }

  const requiredFieldIds = [
    ["BOTCONVERSA_TUCXA_FIELD_NAME_ID", firstEnv("BOTCONVERSA_TUCXA_FIELD_NAME_ID", "BOTCONVERSA_TUCXA_FIELD_NAME")],
    ["BOTCONVERSA_TUCXA_FIELD_DATE_ID", firstEnv("BOTCONVERSA_TUCXA_FIELD_DATE_ID", "BOTCONVERSA_TUCXA_FIELD_DATE")],
    ["BOTCONVERSA_TUCXA_FIELD_ENTITY_ID", firstEnv("BOTCONVERSA_TUCXA_FIELD_ENTITY_ID", "BOTCONVERSA_TUCXA_FIELD_ENTITY")],
    ...(input.appointmentOrder ? [[
      "BOTCONVERSA_TUCXA_FIELD_ORDER_ID",
      firstEnv("BOTCONVERSA_TUCXA_FIELD_ORDER_ID", "BOTCONVERSA_TUCXA_FIELD_ORDER"),
    ]] : []),
    ...(input.confirmationUrl
      ? [[
          "BOTCONVERSA_TUCXA_FIELD_CONFIRMATION_URL_ID",
          firstEnv("BOTCONVERSA_TUCXA_FIELD_CONFIRMATION_URL_ID", "BOTCONVERSA_TUCXA_FIELD_CONFIRMATION_URL"),
        ]]
      : []),
  ] as Array<[string, string]>;

  const missingFields = requiredFieldIds.filter(([, value]) => !isConfigured(value)).map(([name]) => name);
  if (missingFields.length) {
    return {
      sent: false,
      provider: "disabled",
      error: `Campos personalizados do BotConversa não configurados: ${missingFields.join(", ")}.`,
    };
  }

  if ((input.kind === "confirmation" || input.kind === "reschedule") && !input.confirmationUrl) {
    return {
      sent: false,
      provider: "disabled",
      error: "Link de confirmação não informado.",
    };
  }

  const flowId = input.kind === "reschedule"
    ? firstEnv("BOTCONVERSA_TUCXA_RESCHEDULE_CONSULENTE_FLOW_ID")
    : input.kind === "reception_booking"
    ? firstEnv("BOTCONVERSA_TUCXA_RECEPTION_BOOKING_FLOW_ID", "BOTCONVERSA_TUCXA_RECEPTION_BOOKING_FLOW")
    : input.kind === "reminder"
    ? firstEnv("BOTCONVERSA_TUCXA_REMINDER_FLOW_ID", "BOTCONVERSA_TUCXA_REMINDER_FLOW")
    : input.kind === "confirmed_reminder"
      ? firstEnv("BOTCONVERSA_TUCXA_CONFIRMED_REMINDER_FLOW_ID", "BOTCONVERSA_TUCXA_CONFIRMED_REMINDER_FLOW")
      : input.kind === "pizza"
        ? firstEnv("BOTCONVERSA_TUCXA_PIZZA_FLOW_ID", "BOTCONVERSA_TUCXA_PIZZA_FLOW")
        : input.kind === "christmas_basket"
          ? firstEnv("BOTCONVERSA_TUCXA_CESTA_NATAL_FLOW_ID", "BOTCONVERSA_TUCXA_CESTA_NATAL_FLOW")
          : firstEnv("BOTCONVERSA_TUCXA_CONFIRMATION_FLOW_ID", "BOTCONVERSA_TUCXA_CONFIRMATION_FLOW");

  if (!isConfigured(flowId)) {
    const error = input.kind === "reschedule"
      ? "Fluxo TUCXA - Reagendamento nao configurado."
      : input.kind === "reception_booking"
      ? "Fluxo TUCXA - Agendamento Realizado não configurado."
      : input.kind === "reminder"
      ? "Fluxo BotConversa de lembrete não configurado."
      : input.kind === "confirmed_reminder"
        ? "Fluxo BotConversa de lembrete para presença confirmada não configurado."
        : input.kind === "pizza"
          ? "Fluxo BotConversa da mensagem beneficente das pizzas não configurado."
          : input.kind === "christmas_basket"
            ? "Fluxo BotConversa da Cesta de Natal não configurado."
            : "Fluxo BotConversa de confirmação não configurado.";
    return {
      sent: false,
      provider: "disabled",
      error,
    };
  }

  try {
    const subscriber = await findOrCreateTucxaSubscriber(input);
    if (!subscriber.subscriberId) {
      return {
        sent: false,
        provider: "botconversa",
        error: subscriber.error,
        steps: subscriber.steps,
      };
    }

    const steps = [...subscriber.steps];
    const fieldSteps = await setCustomFields(subscriber.subscriberId, tucxaAppointmentFields(input));
    steps.push(...fieldSteps);

    const failedFieldStep = failedCustomFieldStep(fieldSteps);
    if (failedFieldStep) {
      return {
        sent: false,
        provider: "botconversa",
        subscriberId: subscriber.subscriberId,
        flowId,
        error: `Não foi possível atualizar todos os campos do BotConversa antes do envio (${failedFieldStep.step}).`,
        steps,
      };
    }

    await botConversaWait(900);

    const flowPath = `/api/v1/webhook/subscriber/${encodeURIComponent(subscriber.subscriberId)}/send_flow/`;
    const numericFlowId = Number(flowId);
    let flow = await botconversaRequest(flowPath, {
      method: "POST",
      body: { flow: Number.isFinite(numericFlowId) ? numericFlowId : flowId },
    });
    if (!flow.ok && (flow.status === 409 || flow.status === 429 || flow.status >= 500)) {
      await botConversaWait(1500);
      flow = await botconversaRequest(flowPath, {
        method: "POST",
        body: { flow: Number.isFinite(numericFlowId) ? numericFlowId : flowId },
      });
    }

    steps.push({
      step: input.kind === "reminder"
        ? "send_tucxa_reminder_flow"
        : input.kind === "confirmed_reminder"
          ? "send_tucxa_confirmed_reminder_flow"
          : input.kind === "pizza"
            ? "send_tucxa_pizza_flow"
            : input.kind === "christmas_basket"
              ? "send_tucxa_christmas_basket_flow"
              : "send_tucxa_confirmation_flow",
      ok: flow.ok,
      status: flow.status,
      path: flow.path,
      method: flow.method,
      data: flow.data,
      responseText: flow.ok ? undefined : flow.text,
    });

    return {
      sent: flow.ok,
      provider: "botconversa",
      subscriberId: subscriber.subscriberId,
      flowId,
      error: flow.ok ? undefined : flow.text || "Falha ao disparar fluxo no BotConversa.",
      steps,
    };
  } catch (error) {
    return {
      sent: false,
      provider: "botconversa",
      error: error instanceof Error ? error.message : "Falha inesperada no BotConversa.",
    };
  }
}

export type TucxaReceptionConfirmationBotConversaInput = {
  consulenteName: string;
  appointmentDate: string;
  entityName: string;
  loginUrl: string;
  receptionWhatsapp?: string;
  appointmentOrder?: number | null;
};

export async function sendTucxaReceptionConfirmationWhatsapp(
  input: TucxaReceptionConfirmationBotConversaInput,
): Promise<TucxaAppointmentBotConversaResult> {
  if (!tucxaAppointmentEnabled()) {
    return {
      sent: false,
      provider: "disabled",
      error: "BotConversa do Agendamento não habilitado.",
    };
  }

  const flowId = firstEnv(
    "BOTCONVERSA_TUCXA_RECEPTION_CONFIRMATION_FLOW_ID",
    "BOTCONVERSA_TUCXA_RECEPTION_CONFIRMATION_FLOW",
  );
  if (!isConfigured(flowId)) {
    return {
      sent: false,
      provider: "disabled",
      error: "Fluxo BotConversa de aviso à Recepção não configurado.",
    };
  }

  const requiredFieldIds = [
    ["BOTCONVERSA_TUCXA_FIELD_NAME_ID", firstEnv("BOTCONVERSA_TUCXA_FIELD_NAME_ID", "BOTCONVERSA_TUCXA_FIELD_NAME")],
    ["BOTCONVERSA_TUCXA_FIELD_DATE_ID", firstEnv("BOTCONVERSA_TUCXA_FIELD_DATE_ID", "BOTCONVERSA_TUCXA_FIELD_DATE")],
    ["BOTCONVERSA_TUCXA_FIELD_ENTITY_ID", firstEnv("BOTCONVERSA_TUCXA_FIELD_ENTITY_ID", "BOTCONVERSA_TUCXA_FIELD_ENTITY")],
    [
      "BOTCONVERSA_TUCXA_FIELD_CONFIRMATION_URL_ID",
      firstEnv("BOTCONVERSA_TUCXA_FIELD_CONFIRMATION_URL_ID", "BOTCONVERSA_TUCXA_FIELD_CONFIRMATION_URL"),
    ],
  ] as Array<[string, string]>;

  const missingFields = requiredFieldIds.filter(([, value]) => !isConfigured(value)).map(([name]) => name);
  if (missingFields.length) {
    return {
      sent: false,
      provider: "disabled",
      error: `Campos personalizados do BotConversa não configurados: ${missingFields.join(", ")}.`,
    };
  }

  const receptionWhatsapp = input.receptionWhatsapp
    || firstEnv("TUCXA_RECEPTION_WHATSAPP", "BOTCONVERSA_TUCXA_RECEPTION_WHATSAPP")
    || "5519989045150";

  const contactInput: TucxaAppointmentBotConversaInput = {
    fullName: "Recepção TUCXA",
    whatsapp: receptionWhatsapp,
    appointmentDate: input.appointmentDate,
    entityName: input.entityName,
    confirmationUrl: input.loginUrl,
    appointmentOrder: input.appointmentOrder,
    kind: "confirmation",
  };

  const fieldInput: TucxaAppointmentBotConversaInput = {
    ...contactInput,
    fullName: input.consulenteName,
  };

  try {
    const subscriber = await findOrCreateTucxaSubscriber(contactInput);
    if (!subscriber.subscriberId) {
      return {
        sent: false,
        provider: "botconversa",
        error: subscriber.error,
        steps: subscriber.steps,
      };
    }

    const steps = [...subscriber.steps];
    const fieldSteps = await setCustomFields(subscriber.subscriberId, tucxaAppointmentFields(fieldInput));
    steps.push(...fieldSteps);

    const failedFieldStep = failedCustomFieldStep(fieldSteps);
    if (failedFieldStep) {
      return {
        sent: false,
        provider: "botconversa",
        subscriberId: subscriber.subscriberId,
        flowId,
        error: `Não foi possível atualizar todos os campos do BotConversa antes do aviso à Recepção (${failedFieldStep.step}).`,
        steps,
      };
    }

    await botConversaWait(900);

    const flowPath = `/api/v1/webhook/subscriber/${encodeURIComponent(subscriber.subscriberId)}/send_flow/`;
    const numericFlowId = Number(flowId);
    let flow = await botconversaRequest(flowPath, {
      method: "POST",
      body: { flow: Number.isFinite(numericFlowId) ? numericFlowId : flowId },
    });
    if (!flow.ok && (flow.status === 409 || flow.status === 429 || flow.status >= 500)) {
      await botConversaWait(1500);
      flow = await botconversaRequest(flowPath, {
        method: "POST",
        body: { flow: Number.isFinite(numericFlowId) ? numericFlowId : flowId },
      });
    }

    steps.push({
      step: "send_tucxa_reception_confirmation_flow",
      ok: flow.ok,
      status: flow.status,
      path: flow.path,
      method: flow.method,
      data: flow.data,
      responseText: flow.ok ? undefined : flow.text,
    });

    return {
      sent: flow.ok,
      provider: "botconversa",
      subscriberId: subscriber.subscriberId,
      flowId,
      error: flow.ok ? undefined : flow.text || "Falha ao disparar aviso para a Recepção no BotConversa.",
      steps,
    };
  } catch (error) {
    return {
      sent: false,
      provider: "botconversa",
      error: error instanceof Error ? error.message : "Falha inesperada ao avisar a Recepção pelo BotConversa.",
    };
  }
}


export async function sendTucxaEntityChangeWhatsapp(
  input: TucxaEntityChangeBotConversaInput,
): Promise<TucxaAppointmentBotConversaResult> {
  if (!tucxaAppointmentEnabled()) {
    return { sent: false, provider: "disabled", error: "BotConversa do Agendamento não habilitado." };
  }

  const previousEntityFieldId = firstEnv(
    "BOTCONVERSA_TUCXA_FIELD_PREVIOUS_ENTITY_ID",
    "BOTCONVERSA_TUCXA_FIELD_PREVIOUS_ENTITY",
  );
  const reasonFieldId = firstEnv(
    "BOTCONVERSA_TUCXA_FIELD_CHANGE_REASON_ID",
    "BOTCONVERSA_TUCXA_FIELD_CHANGE_REASON",
  );
  const flowId = firstEnv(
    "BOTCONVERSA_TUCXA_ENTITY_CHANGE_FLOW_ID",
    "BOTCONVERSA_TUCXA_ENTITY_CHANGE_FLOW",
  );

  const required = [
    ["BOTCONVERSA_TUCXA_FIELD_NAME_ID", firstEnv("BOTCONVERSA_TUCXA_FIELD_NAME_ID", "BOTCONVERSA_TUCXA_FIELD_NAME")],
    ["BOTCONVERSA_TUCXA_FIELD_DATE_ID", firstEnv("BOTCONVERSA_TUCXA_FIELD_DATE_ID", "BOTCONVERSA_TUCXA_FIELD_DATE")],
    ["BOTCONVERSA_TUCXA_FIELD_ENTITY_ID", firstEnv("BOTCONVERSA_TUCXA_FIELD_ENTITY_ID", "BOTCONVERSA_TUCXA_FIELD_ENTITY")],
    ...(input.appointmentOrder ? [["BOTCONVERSA_TUCXA_FIELD_ORDER_ID", firstEnv("BOTCONVERSA_TUCXA_FIELD_ORDER_ID", "BOTCONVERSA_TUCXA_FIELD_ORDER")]] : []),
    ["BOTCONVERSA_TUCXA_FIELD_PREVIOUS_ENTITY_ID", previousEntityFieldId],
    ["BOTCONVERSA_TUCXA_FIELD_CHANGE_REASON_ID", reasonFieldId],
    ["BOTCONVERSA_TUCXA_ENTITY_CHANGE_FLOW_ID", flowId],
  ] as Array<[string, string]>;
  const missing = required.filter(([, value]) => !isConfigured(value)).map(([name]) => name);
  if (missing.length) {
    return { sent: false, provider: "disabled", error: `Configuração BotConversa ausente: ${missing.join(", ")}.` };
  }

  try {
    const subscriber = await findOrCreateTucxaSubscriber({
      kind: "reminder",
      fullName: input.fullName,
      recipientName: input.recipientName,
      whatsapp: input.whatsapp,
      appointmentDate: input.appointmentDate,
      entityName: input.newEntityName,
    });
    if (!subscriber.subscriberId) {
      return { sent: false, provider: "botconversa", error: subscriber.error, steps: subscriber.steps };
    }

    const fields: BotConversaFieldConfig[] = [
      { fieldId: firstEnv("BOTCONVERSA_TUCXA_FIELD_NAME_ID", "BOTCONVERSA_TUCXA_FIELD_NAME"), label: "tucxa_nome", value: input.fullName },
      { fieldId: firstEnv("BOTCONVERSA_TUCXA_FIELD_DATE_ID", "BOTCONVERSA_TUCXA_FIELD_DATE"), label: "tucxa_data", value: botConversaDateValue(input.appointmentDate) },
      { fieldId: firstEnv("BOTCONVERSA_TUCXA_FIELD_ENTITY_ID", "BOTCONVERSA_TUCXA_FIELD_ENTITY"), label: "tucxa_entidade", value: input.newEntityName },
      { fieldId: previousEntityFieldId, label: "tucxa_entidade_anterior", value: input.previousEntityName },
      { fieldId: reasonFieldId, label: "tucxa_motivo_alteracao", value: input.reason },
      ...(isConfigured(firstEnv("BOTCONVERSA_TUCXA_FIELD_ORDER_ID", "BOTCONVERSA_TUCXA_FIELD_ORDER")) ? [{ fieldId: firstEnv("BOTCONVERSA_TUCXA_FIELD_ORDER_ID", "BOTCONVERSA_TUCXA_FIELD_ORDER"), label: "tucxa_ordem", value: String(input.appointmentOrder ?? 0) }] : []),
    ];

    const steps = [...subscriber.steps];
    const fieldSteps = await setCustomFields(subscriber.subscriberId, fields);
    steps.push(...fieldSteps);
    const failed = failedCustomFieldStep(fieldSteps);
    if (failed) {
      return {
        sent: false, provider: "botconversa", subscriberId: subscriber.subscriberId, flowId,
        error: `Não foi possível atualizar todos os campos do BotConversa antes do envio (${failed.step}).`, steps,
      };
    }

    await botConversaWait(900);
    const flowPath = `/api/v1/webhook/subscriber/${encodeURIComponent(subscriber.subscriberId)}/send_flow/`;
    const numericFlowId = Number(flowId);
    let flow = await botconversaRequest(flowPath, {
      method: "POST",
      body: { flow: Number.isFinite(numericFlowId) ? numericFlowId : flowId },
    });
    if (!flow.ok && (flow.status === 409 || flow.status === 429 || flow.status >= 500)) {
      await botConversaWait(1500);
      flow = await botconversaRequest(flowPath, {
        method: "POST",
        body: { flow: Number.isFinite(numericFlowId) ? numericFlowId : flowId },
      });
    }
    steps.push({
      step: "send_tucxa_entity_change_flow", ok: flow.ok, status: flow.status,
      path: flow.path, method: flow.method, data: flow.data, responseText: flow.ok ? undefined : flow.text,
    });
    return {
      sent: flow.ok, provider: "botconversa", subscriberId: subscriber.subscriberId, flowId,
      error: flow.ok ? undefined : flow.text || "Não foi possível disparar o fluxo de alteração de Entidade.", steps,
    };
  } catch (error) {
    return {
      sent: false, provider: "botconversa",
      error: error instanceof Error ? error.message : "Falha ao enviar alteração de Entidade pelo BotConversa.",
    };
  }
}

export type TucxaOperationalSummaryBotConversaInput = {
  recipientName: string;
  whatsapp: string;
  appointmentDate: string;
  entityName: string;
  summary: string;
  audience: "cavalinho" | "reception";
};

/** Dispara o resumo operacional do dia usando os mesmos campos seguros do piloto. */
export async function sendTucxaOperationalSummaryWhatsapp(
  input: TucxaOperationalSummaryBotConversaInput,
): Promise<TucxaAppointmentBotConversaResult> {
  if (!tucxaAppointmentEnabled()) {
    return { sent: false, provider: "disabled", error: "BotConversa do Agendamento não habilitado." };
  }
  const flowId = input.audience === "cavalinho"
    ? firstEnv("BOTCONVERSA_TUCXA_CAVALINHO_DAILY_FLOW_ID", "BOTCONVERSA_TUCXA_CAVALINHO_DAILY_FLOW")
    : firstEnv("BOTCONVERSA_TUCXA_RECEPTION_DAILY_FLOW_ID", "BOTCONVERSA_TUCXA_RECEPTION_DAILY_FLOW");
  if (!flowId) {
    return { sent: false, provider: "disabled", error: `Fluxo diário ${input.audience} não configurado.` };
  }
  const fieldInput: TucxaAppointmentBotConversaInput = {
    fullName: input.recipientName,
    recipientName: input.recipientName,
    whatsapp: input.whatsapp,
    appointmentDate: input.appointmentDate,
    entityName: input.entityName,
    individualNotice: input.summary,
    kind: "reminder",
  };
  try {
    const subscriber = await findOrCreateTucxaSubscriber(fieldInput);
    if (!subscriber.subscriberId) return { sent: false, provider: "botconversa", error: subscriber.error, steps: subscriber.steps };
    const steps = [...subscriber.steps];
    const fieldSteps = await setCustomFields(subscriber.subscriberId, tucxaAppointmentFields(fieldInput));
    steps.push(...fieldSteps);
    const failed = fieldSteps.find((step) => !step.ok);
    if (failed) return { sent: false, provider: "botconversa", subscriberId: subscriber.subscriberId, flowId, error: `Não foi possível preparar o resumo (${failed.step}).`, steps };
    await botConversaWait(900);
    const flowPath = `/api/v1/webhook/subscriber/${encodeURIComponent(subscriber.subscriberId)}/send_flow/`;
    const numericFlowId = Number(flowId);
    const flow = await botconversaRequest(flowPath, { method: "POST", body: { flow: Number.isFinite(numericFlowId) ? numericFlowId : flowId } });
    steps.push({ step: `send_tucxa_${input.audience}_daily_flow`, ok: flow.ok, status: flow.status, path: flow.path, method: flow.method, data: flow.data, responseText: flow.ok ? undefined : flow.text });
    return { sent: flow.ok, provider: "botconversa", subscriberId: subscriber.subscriberId, flowId, error: flow.ok ? undefined : flow.text || "Falha ao disparar resumo operacional.", steps };
  } catch (error) {
    return { sent: false, provider: "botconversa", flowId, error: error instanceof Error ? error.message : "Falha inesperada no resumo operacional." };
  }
}

/** AG28: envio de avisos operacionais à Recepção, com campos específicos do fluxo.
 * Não é habilitado por esta função; o chamador exige opt-in e controles de produção.
 */
export async function sendTucxaReceptionEventWhatsapp(input: {
  kind: "link_request" | "entity_change" | "reschedule" | "cancellation" | "cancellation_consulente";
  whatsapp: string;
  recipientName: string;
  details: string;
}): Promise<{ sent: boolean; error?: string }> {
  // AG45: stable, non-sensitive failure categories, also enforce production here.
  if (process.env.VERCEL_ENV !== "production") return { sent: false, error: "AG45_PREVIEW_BLOCKED" };
  if (!tucxaAppointmentEnabled()) return { sent: false, error: "AG45_BOT_DISABLED" };
  if (!isConfigured(firstEnv("BOTCONVERSA_API_KEY", "BOTCONVERSA_WEBHOOK_INTEGRATION_KEY"))) {
    return { sent: false, error: "AG45_API_KEY_MISSING" };
  }
  const flowId = input.kind === "link_request"
    ? firstEnv("BOTCONVERSA_TUCXA_LINK_REQUEST_FLOW_ID")
    : input.kind === "entity_change"
      ? firstEnv("BOTCONVERSA_TUCXA_ENTITY_CHANGE_RECEPTION_FLOW_ID")
      : input.kind === "cancellation"
        ? firstEnv("BOTCONVERSA_TUCXA_CANCELLATION_RECEPTION_FLOW_ID")
        : input.kind === "cancellation_consulente"
          ? firstEnv("BOTCONVERSA_TUCXA_CANCELLATION_CONSULENTE_FLOW_ID")
          : firstEnv("BOTCONVERSA_TUCXA_RESCHEDULE_RECEPTION_FLOW_ID");
  const fieldId = input.kind === "cancellation_consulente"
    ? firstEnv("BOTCONVERSA_TUCXA_CANCELLATION_CONSULENTE_DETAILS_FIELD_ID")
    : firstEnv("BOTCONVERSA_TUCXA_RECEPTION_EVENT_DETAILS_FIELD_ID");
  if (!isConfigured(flowId)) return { sent: false, error: "AG45_FLOW_MISSING" };
  if (!isConfigured(fieldId)) return { sent: false, error: "AG45_FIELD_MISSING" };
  const digits = onlyDigits(input.whatsapp);
  const phone = digits.length === 10 || digits.length === 11 ? `55${digits}` : digits;
  if (!/^55[1-9][0-9]{9,10}$/.test(phone)) return { sent: false, error: "AG45_INVALID_CONTACT" };
  try {
    const subscriber = await findOrCreateTucxaSubscriber({
      kind: "reminder", fullName: input.recipientName, recipientName: input.recipientName,
      whatsapp: phone, appointmentDate: new Date().toISOString().slice(0, 10), entityName: "Recepção TUCXA",
    }, true);
    if (!subscriber.subscriberId) {
      const last = subscriber.steps.at(-1);
      const stage = last?.step === "create_tucxa_subscriber" ? "CONTACT_CREATE" : "CONTACT_LOOKUP";
      return { sent: false, error: `AG45_${stage}_HTTP_${last?.status ?? 0}` };
    }
    const steps = await setCustomFields(subscriber.subscriberId, [{ fieldId, label: input.kind === "cancellation_consulente" ? "tucxa_cancelamento_consulente" : "tucxa_evento_recepcao", value: input.details }]);
    const failedField = failedCustomFieldStep(steps);
    if (failedField) return { sent: false, error: `AG45_FIELD_WRITE_HTTP_${failedField.status ?? 0}` };
    // Same propagation interval as the existing successful appointment flows.
    await botConversaWait(900);
    const numeric = Number(flowId);
    const response = await botconversaRequest(`/api/v1/webhook/subscriber/${encodeURIComponent(subscriber.subscriberId)}/send_flow/`, {
      method: "POST", body: { flow: Number.isFinite(numeric) ? numeric : flowId },
    });
    // Do not retry: after a timeout or ambiguous HTTP error the flow may already have been accepted.
    return { sent: response.ok, error: response.ok ? undefined : `AG45_FLOW_SEND_HTTP_${response.status}` };
  } catch { return { sent: false, error: "AG45_PROVIDER_EXCEPTION" }; }
}
