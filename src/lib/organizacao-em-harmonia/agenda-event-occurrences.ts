export const ALL_MONTH_OCCURRENCES = [1, 2, 3, 4, 5] as const;

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asOccurrence(value: unknown) {
  const parsed = typeof value === "number" ? value : Number(String(value ?? "").trim());
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= 5 ? parsed : null;
}

export function normalizeAllowedMonthOccurrences(value: unknown): number[] {
  const source = Array.isArray(value) ? value : [];
  const normalized = source
    .map(asOccurrence)
    .filter((item): item is number => item !== null);

  return normalized.length > 0
    ? [...new Set(normalized)].sort((left, right) => left - right)
    : [...ALL_MONTH_OCCURRENCES];
}

export function allowedMonthOccurrencesFromMetadata(metadataValue: unknown): number[] {
  const metadata = asRecord(metadataValue);
  const raw = metadata.allowedMonthOccurrences
    ?? metadata.allowed_month_occurrences
    ?? metadata.monthOccurrences
    ?? metadata.month_occurrences;

  return normalizeAllowedMonthOccurrences(raw);
}

export function monthOccurrenceIndex(isoDate: string): number {
  const day = Number(isoDate.slice(8, 10));
  if (!Number.isInteger(day) || day < 1 || day > 31) return 0;
  return Math.floor((day - 1) / 7) + 1;
}

export function isMonthOccurrenceAllowed(metadataValue: unknown, isoDate: string): boolean {
  const occurrence = monthOccurrenceIndex(isoDate);
  if (occurrence < 1) return false;
  return allowedMonthOccurrencesFromMetadata(metadataValue).includes(occurrence);
}

export function isRecurringWeekdayOccurrenceAllowed(metadataValue: unknown, isoDate: string): boolean {
  const occurrence = monthOccurrenceIndex(isoDate);
  if (occurrence < 1) return false;

  const date = new Date(`${isoDate}T12:00:00Z`);
  const weekday = Number.isNaN(date.getTime()) ? -1 : date.getUTCDay();

  // Os trabalhos recorrentes de segunda a quinta acontecem no máximo
  // quatro vezes dentro do mesmo mês. Eventos pontuais não passam por
  // esta validação e, por isso, uma data como 30/07/2026 continua válida.
  if (weekday >= 1 && weekday <= 4 && occurrence > 4) return false;

  return allowedMonthOccurrencesFromMetadata(metadataValue).includes(occurrence);
}

export function monthOccurrencesLabel(value: unknown): string {
  const occurrences = normalizeAllowedMonthOccurrences(value);
  if (occurrences.length === ALL_MONTH_OCCURRENCES.length) return "Todas as ocorrências do mês";
  return occurrences.map((item) => `${item}ª`).join(", ");
}

export type AgendaException = { date: string; reason: string };

export function exceptionsFromMetadata(metadata: unknown): AgendaException[] {
  const raw = asRecord(metadata).occurrenceExceptions;
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is AgendaException =>
    typeof item?.date === "string" && typeof item?.reason === "string" && !!item.reason.trim());
}

export function exceptionReason(metadata: unknown, date: string) {
  return exceptionsFromMetadata(metadata).find(item => item.date === date)?.reason ?? "";
}

function validDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value))
    && new Date(value).toISOString().slice(0, 10) === value;
}

export class AgendaExceptionError extends Error {}

export function validateExceptions(raw: unknown, start: string, end: string, recurrenceRule: string | null, metadata: unknown) {
  if (!Array.isArray(raw)) throw new AgendaExceptionError("Lista de exceções inválida.");
  const seen = new Set<string>();
  const rule = (recurrenceRule ?? "").toUpperCase();
  const until = rule.match(/UNTIL=(\d{4})(\d{2})(\d{2})/)?.slice(1).join("-");
  const limit = end && end !== start ? end : start.slice(0, 4) + "-12-31";
  const interval = Number(rule.match(/INTERVAL=(\d+)/)?.[1] ?? 1);
  const byDay = rule.match(/BYDAY=([^;]+)/)?.[1].split(",");
  const weekdays = ["SU","MO","TU","WE","TH","FR","SA"];
  const first = new Date(start);
  const week = (date: Date) => (date.getTime() / 86400000 - date.getUTCDay()) / 7;
  return raw.map(entry => {
    const { date, reason } = asRecord(entry);
    if (typeof date !== "string" || !validDate(date)) throw new AgendaExceptionError("Informe uma data válida para cada exceção.");
    const label = date.split("-").reverse().join("/");
    if (seen.has(date)) throw new AgendaExceptionError("Data repetida nas exceções de " + label);
    seen.add(date);
    if (typeof reason !== "string" || !reason.trim() || reason.trim().length > 240)
      throw new AgendaExceptionError("Informe um motivo público de até 240 caracteres para " + label);
    const day = new Date(date);
    const weekday = day.getUTCDay();
    let matches = false;
    if (rule.includes("FREQ=WEEKLY")) {
      matches = (byDay ? byDay.includes(weekdays[weekday]) : weekday === first.getUTCDay())
        && Math.round(week(day) - week(first)) % interval === 0;
    } else if (rule.includes("FREQ=MONTHLY")) {
      const months = (day.getUTCFullYear() - first.getUTCFullYear()) * 12 + day.getUTCMonth() - first.getUTCMonth();
      const positions = (rule.match(/BYSETPOS=([^;]+)/)?.[1] ?? "1").split(",").map(Number);
      const last = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth() + 1, 0)).getUTCDate();
      matches = months % interval === 0 && (byDay ? byDay.includes(weekdays[weekday])
        && (positions.includes(monthOccurrenceIndex(date)) || positions.includes(-1 - Math.floor((last - day.getUTCDate()) / 7)))
        : day.getUTCDate() === first.getUTCDate());
    }
    if (!validDate(start) || date < start || date > limit || (until && date > until)
      || !matches || !isRecurringWeekdayOccurrenceAllowed(metadata, date))
      throw new AgendaExceptionError(label + " não corresponde à recorrência. Confira período, dia e ocorrências do mês.");
    return { date, reason: reason.trim() };
  }).sort((a, b) => a.date.localeCompare(b.date));
}
