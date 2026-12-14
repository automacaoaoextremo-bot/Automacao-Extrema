/** Filtros de apresentação do painel. Não modifica nem migra dados financeiros. */
export type CaixaPeriod = "current" | "previous" | "last3" | "last12" | "custom";
export type DateBounds = { from: string; to: string };

function localDay(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** Extratos possuem timestamps UTC; a referência financeira da família é São Paulo. */
export function transactionDay(value: string) {
  if (!value.includes("T")) return value.slice(0, 10);
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const get = (type: string) => parts.find(part => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export function getPeriodBounds(period: CaixaPeriod, customFrom: string, customTo: string, now = new Date()): DateBounds {
  const year = now.getFullYear();
  const month = now.getMonth();
  if (period === "custom") return { from: customFrom || localDay(new Date(year, month, 1)), to: customTo || localDay(now) };
  if (period === "previous") return { from: localDay(new Date(year, month - 1, 1)), to: localDay(new Date(year, month, 0)) };
  if (period === "last3") return { from: localDay(new Date(year, month - 2, 1)), to: localDay(now) };
  if (period === "last12") return { from: localDay(new Date(year, month - 11, 1)), to: localDay(now) };
  return { from: localDay(new Date(year, month, 1)), to: localDay(new Date(year, month + 1, 0)) };
}

export function inBounds(date: string, bounds: DateBounds) {
  const day = transactionDay(date);
  return Boolean(day && bounds.from && bounds.to && bounds.from <= day && day <= bounds.to);
}

export function futureDate(maxDays: number, now = new Date()) {
  const value = new Date(now);
  value.setDate(value.getDate() + maxDays);
  return localDay(value);
}
