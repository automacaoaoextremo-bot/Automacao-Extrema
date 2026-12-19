// AG40: presentation and visibility only. IDs remain the identity of every record.
export function firstLastName(value: string) {
  const parts = value.trim().split(/\s+/).filter(Boolean);
  return parts.length < 2 ? (parts[0] ?? "") : `${parts[0]} ${parts[parts.length - 1]}`;
}
function normalized(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR").trim();
}
export function cadernoSearchMatches(query: string, name: string, entity: string) {
  const q = normalized(query);
  return normalized(name).includes(q) || normalized(entity).includes(q);
}
export function bookingForwardingVisible(item: {status: string; arrivalStatus: string; forwardedAt: string}, completed: boolean) {
  if (!["solicitado", "confirmado", "aprovado", "presente", "ausente", "concluido"].includes(item.status)) return false;
  return completed === Boolean(item.forwardedAt);
}
export function arrivalIsPending(status: string) {
  return status === "pending" || status === "";
}
