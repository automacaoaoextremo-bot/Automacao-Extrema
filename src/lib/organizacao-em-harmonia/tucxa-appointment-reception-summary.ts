/** Texto único do resumo de Recepção: WhatsApp e e-mail recebem exatamente o mesmo conteúdo. */
export type ReceptionSummaryAppointment = {
  id: string;
  entity_id: string | null;
  consulente_name: string | null;
  status?: string | null;
  confirmation_status?: string | null;
  metadata: unknown;
};

/** AG36B: marker written by the transactional RPC, not inferred from occupancy. */
export function tucxaExcessAuthorizationLabel(metadata: unknown): string {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return "";
  const marker = (metadata as Record<string, unknown>).ag36bExcess;
  if (!marker || typeof marker !== "object" || Array.isArray(marker)) return "";
  const record = marker as Record<string, unknown>;
  if (typeof record.authorizationId !== "string" || !record.authorizationId) return "";
  if (record.role === "recepcao") return "Excedente — Recepção";
  if (record.role === "coordenacao") return "Excedente — Coordenação";
  return "";
}

/** Normaliza os estados operacionais para os dois rótulos usados nas mensagens. */
export function tucxaAppointmentCommunicationStatus(item: Pick<ReceptionSummaryAppointment, "status" | "confirmation_status">): "solicitado" | "confirmado" {
  const status = (item.status || "").toLowerCase().trim();
  const confirmation = (item.confirmation_status || "").toLowerCase().trim();
  return confirmation === "confirmed" || ["confirmado", "aprovado", "presente", "concluido"].includes(status)
    ? "confirmado" : "solicitado";
}

export function tucxaConsulenteNameWithStatus(item: Pick<ReceptionSummaryAppointment, "consulente_name" | "status" | "confirmation_status" | "metadata">): string {
  // AG35: mesmo indicador ativo usado na triagem; nao inferir pelo nome da Entidade.
  const metadata = item.metadata;
  const firstTime = metadata !== null && typeof metadata === "object" && !Array.isArray(metadata)
    && (metadata as Record<string, unknown>).firstTimeIndicatorActive === true;
  const excess = tucxaExcessAuthorizationLabel(metadata);
  const suffix = [firstTime ? " — *PRIMEIRA VEZ*" : "", excess ? ` — *${excess.toLocaleUpperCase("pt-BR")}*` : ""].join("");
  return `${item.consulente_name || "Consulente não informado"} (${tucxaAppointmentCommunicationStatus(item)})${suffix}`;
}

/** Totais idênticos para prévia e disparo; vagas vêm da disponibilidade da escala. */
export function tucxaReceptionCommunicationTotals(appointments: ReadonlyArray<ReceptionSummaryAppointment>, availableSlots: number) {
  const confirmado = appointments.filter((item) => tucxaAppointmentCommunicationStatus(item) === "confirmado").length;
  return {
    totalPrevisto: appointments.length,
    vagasDisponiveis: Math.max(0, Math.trunc(availableSlots)),
    confirmado,
    solicitado: appointments.length - confirmado,
  };
}


export function formatTucxaReceptionSummary(input: {
  date: string;
  appointments: ReceptionSummaryAppointment[];
  entityNames: ReadonlyMap<string, string>;
  entityLines?: ReadonlyMap<string, string>;
  entityCapacities?: ReadonlyMap<string, number>;
  cavalinhoNames?: ReadonlyMap<string, string>;
  /** Inclui entidades escaladas sem reservas, sem inferir uma identidade por nome. */
  scheduledEntityIds?: readonly string[];
  /** Entidades de escala mantidas no relatório mesmo após suspensão/ausência. */
  unavailableEntityReasons?: ReadonlyMap<string, string>;
  /** Evita repetir o título nos textos formatados do WhatsApp. */
  includeTitle?: boolean;
}): string {
  const byEntity = new Map<string, ReceptionSummaryAppointment[]>();
  for (const item of input.appointments) {
    const entityId = item.entity_id ?? "";
    const group = byEntity.get(entityId) ?? [];
    group.push(item);
    byEntity.set(entityId, group);
  }
  for (const id of input.scheduledEntityIds ?? []) {
    if (!byEntity.has(id)) byEntity.set(id, []);
  }
  const sections = [...byEntity.entries()]
    .sort(([idA], [idB]) => (input.entityNames.get(idA) || "Entidade não informada")
      .localeCompare(input.entityNames.get(idB) || "Entidade não informada", "pt-BR"))
    .map(([id, appointments]) => {
      const sorted = [...appointments].sort((a, b) =>
        (a.consulente_name ?? "").localeCompare(b.consulente_name ?? "", "pt-BR", { sensitivity: "base" })
        || a.id.localeCompare(b.id));
      const lines = sorted.map(tucxaConsulenteNameWithStatus);
      const name = input.entityNames.get(id) || "Entidade não informada";
      const line = input.entityLines?.get(id) || "";
      const cavalinho = input.cavalinhoNames?.get(id) || "";
      const capacity = input.entityCapacities?.get(id);
      const extra = [line, cavalinho].filter(Boolean).map((value) => `(${value})`).join(" ");
      const heading = `${name}${extra ? ` ${extra}` : ""} (${sorted.length}/${capacity ?? "?"})`;
      const unavailableReason = input.unavailableEntityReasons?.get(id);
      if (unavailableReason !== undefined) {
        // Nao tratar toda suspensao como ausencia pessoal.
        const normalizedReason = (unavailableReason || "").trim().normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "").toLowerCase();
        const absence = /ausen|falt|nao.*(comparec|vir|estar)|impossibilitad/i.test(normalizedReason);
        const situation = absence ? "Ausente" : "Indisponível nesta data";
        const genericReason = ["indisponivel", "indisponivel nesta data", "sem atendimento", "ausente"].includes(normalizedReason);
        return `*${heading}*\n${situation}${!absence && !genericReason && unavailableReason ? ` — ${unavailableReason}` : ""}`;
      }
      return `*${heading}*\n${lines.length ? lines.map((item) => `- ${item}`).join("\n") : "Sem consulentes agendados até o momento."}`;
    });
  const details = sections.join("\n\n") || "Nenhuma Entidade com atendimento previsto.";
  return input.includeTitle === false ? details
    : `TUCXA - Resumo de agendamentos\nTotal: ${input.appointments.length}\n\n${details}`;
}
