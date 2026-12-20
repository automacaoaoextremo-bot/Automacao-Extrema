// Historical source positions are display-only, never real appointment IDs.
export const AG41_MOVEMENT_SELECT = "id,appointment_id,person_id,consulente_name,entity_id,appointment_date,appointment_time,booking_order,movement,target_entity_id,target_date,target_order,moved_at";
export function movementLabel(movement: unknown) {
  return movement === "reschedule" ? "Reagendado" : "Trocou de Entidade";
}
export function movementDescription(row: Record<string, unknown>, targetName: string) {
  const target = String(row.target_date ?? "").replace(/^(\d{4})-(\d{2})-(\d{2})$/, "$3/$2/$1");
  return [movementLabel(row.movement), targetName, target, row.target_order ? `ordem ${row.target_order}` : ""].filter(Boolean).join(" · ");
}

export function receptionEventChannels(kind: string, specific: string[], booking: string[]) {
  return [...new Set([...specific, ...(kind === "link_request" ? [] : booking)])]
    .filter(channel => channel === "email" || channel === "whatsapp");
}
