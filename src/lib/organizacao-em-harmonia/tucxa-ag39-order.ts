// One canonical number from the reservation metadata; never infer arrival from booking.
export function positiveOrder(value: unknown): number | null {
  if (typeof value !== "number" && typeof value !== "string") return null;
  if (typeof value === "string" && !/^\d+$/.test(value.trim())) return null;
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}
export function bookingOrder(metadata: unknown): number | null {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return null;
  const m = metadata as Record<string, unknown>;
  return positiveOrder(m.order) ?? positiveOrder(m.confirmed_order);
}
export function isArchived(metadata: unknown): boolean {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return false;
  const marker = (metadata as Record<string, unknown>).ag38Exclusion;
  return !!marker && typeof marker === "object" && !Array.isArray(marker) && !!(marker as Record<string, unknown>).at;
}
export function serviceOrder(mode: "booking" | "arrival", item: { order?: number | null; arrivalOrder?: number | null }) {
  return positiveOrder(mode === "booking" ? item.order : item.arrivalOrder);
}
export function communicationOrder(mode: "booking" | "arrival", order: unknown) {
  return mode === "booking" ? positiveOrder(order) : null;
}
export function arrivalWindowForDate(date: string, configured = "18:30–19:20") {
  return date >= "2027-01-01" ? "18:30–19:10" : configured;
}
