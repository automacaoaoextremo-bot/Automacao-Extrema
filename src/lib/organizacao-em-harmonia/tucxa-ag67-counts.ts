// Uma linha de histórico guarda a posição antiga. Não representa uma nova reserva.
export function appointmentTotal(rows: readonly {id:string;historicalMovement?:string}[]) {
  return new Set(rows.filter(row=>!row.historicalMovement && row.id && !row.id.startsWith("ag41-history-")).map(row=>row.id)).size;
}
export function movementStatus(kind: unknown, held: boolean) {
  if (kind === "reschedule") return "Reagendado · vaga liberada";
  if (kind === "entity_change") return held ? "Trocou de Entidade · vaga mantida em Primeira Vez" : "Trocou de Entidade · vaga liberada";
  return "Cancelado · vaga liberada";
}
