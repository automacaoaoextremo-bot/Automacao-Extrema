// Contrato comum entre API, confirmação e seletor compacto.
export type Ag61ImpactItem = {
  personId: string; fullName: string;
  recommendedId: string | null; recommendedName: string | null; validCount: number;
};
export type Ag61Impact = {
  entityId: string; entityName: string; quantity: number; blocked: number;
  futureAppointments: number; fingerprint: string; items: Ag61ImpactItem[];
};
export function ag61Impact(value: unknown): Ag61Impact | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Ag61Impact;
  const count = (n: unknown) => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
  if (typeof v.entityId !== "string" || typeof v.entityName !== "string" ||
      typeof v.fingerprint !== "string" || !/^[0-9a-f]{32}$/.test(v.fingerprint) ||
      !count(v.quantity) || !count(v.blocked) || !count(v.futureAppointments) ||
      !Array.isArray(v.items) || v.items.length !== v.quantity ||
      !v.items.every(x => x && typeof x.personId === "string" && typeof x.fullName === "string" &&
        (x.recommendedId === null ? x.recommendedName === null : typeof x.recommendedId === "string" && typeof x.recommendedName === "string") &&
        count(x.validCount)) || v.items.filter(x => x.recommendedId === null).length !== v.blocked) return null;
  return v;
}
export function ag61CompactDateLabel(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return "";
  const date = new Date(value + "T12:00:00Z");
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0,10) !== value) return "";
  const weekday = date.toLocaleDateString("pt-BR", {weekday: "long", timeZone: "UTC"}).replace(/-feira$/, "");
  return value.split("-").reverse().join("/") + "-" + (Math.floor((date.getUTCDate()-1)/7)+1) + "ª" + weekday + "/mês";
}
