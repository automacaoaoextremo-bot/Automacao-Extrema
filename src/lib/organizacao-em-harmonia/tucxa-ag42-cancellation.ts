// Same factual cancellation text for all authorized notification channels.
export function cancellationMessage(input: { name: string; date: string; entity: string; order: number | null; reason?: string }) {
  const date = input.date.replace(/^(\d{4})-(\d{2})-(\d{2})$/, "$3/$2/$1");
  return [
    "🌿 TUCXA — CANCELAMENTO DE AGENDAMENTO",
    "",
    "O atendimento abaixo foi cancelado:",
    "",
    `Consulente: ${input.name || "Consulente"}`,
    `Data: ${date}`,
    `Entidade: ${input.entity}`,
    `Ordem de agendamento: ${input.order ?? "não informada"}`,
    ...(input.reason ? [`Motivo registrado: ${input.reason}`] : []),
    "",
    "A vaga foi liberada e a numeração dos demais agendamentos permanece inalterada.",
    "Não é necessário comparecer para este agendamento.",
    "Caso deseje um novo atendimento, utilize o sistema de agendamento do TUCXA.",
    "",
    "Agradecemos a compreensão. 🙏",
  ].join("\n");
}
