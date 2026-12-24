export type HistoryRow = {
  id: string; personId: string; name: string; entityId: string; date: string; created: string;
  status: string; arrival: string; priority: number; forwarded: boolean; archived: boolean;
  archiveReason: string; firstTime: boolean; excess: string;
};
export type HistoryEntity = { id: string; name: string; monday?: number; tuesday?: number };
export type HistoryGroup = "day" | "month" | "entity" | "person" | "weekday";

// A registered date is a date with at least one matching record. No invented
// zero-attendance calendar days. Canceled/archived are distinct from attendance.
export function historyStats(rows: readonly HistoryRow[]) {
  const days = new Map<string, number>();
  let arrived = 0, absent = 0, canceled = 0, archived = 0, excess = 0, firstTime = 0;
  for (const r of rows) {
    days.set(r.date, (days.get(r.date) ?? 0) + 1);
    if (r.archived) archived++;
    else if (r.status === "cancelado") canceled++;
    else {
      if (r.arrival === "arrived") arrived++;
      if (r.arrival === "absent") absent++;
    }
    if (r.excess) excess++;
    if (r.firstTime) firstTime++;
  }
  const counts = [...days.values()];
  return { total: rows.length, average: days.size ? rows.length / days.size : 0,
    min: counts.length ? Math.min(...counts) : 0, max: counts.length ? Math.max(...counts) : 0,
    days: days.size, arrived, absent, canceled, archived, excess, firstTime };
}

export function historyGroups(rows: readonly HistoryRow[], grouping: HistoryGroup, entities: ReadonlyMap<string,string>) {
  const groups = new Map<string, { label: string; rows: HistoryRow[] }>();
  for (const r of rows) {
    // Never merge homonyms. Historic records without an ID remain separate.
    const key = grouping === "weekday" ? String(new Date(r.date + "T12:00:00Z").getUTCDay()) : grouping === "day" ? r.date : grouping === "month" ? r.date.slice(0,7) : grouping === "entity" ? r.entityId || "missing" : r.personId || r.id;
    const label = grouping === "weekday" ? (["Domingo","Segunda-feira","Terça-feira","Quarta-feira","Quinta-feira","Sexta-feira","Sábado"][Number(key)] || "Desconhecido") : grouping === "entity" ? entities.get(r.entityId) || "Entidade não identificada" : grouping === "person" ? r.name : key;
    const group = groups.get(key);
    if (group) group.rows.push(r);
    else groups.set(key, { label, rows: [r] });
  }
  return [...groups.entries()].map(([id,g]) => ({ id, label: g.label, ...historyStats(g.rows) }))
    .sort((a,b) => a.label.localeCompare(b.label, "pt-BR") || a.id.localeCompare(b.id));
}

export function historyCsvCell(value: unknown) {
  const raw = String(value ?? "");
  const safe = /^[\s]*[=+\-@]/.test(raw) || /^[\t\r\n]/.test(raw) ? "'" + raw : raw;
  return '"' + safe.replace(/"/g, '""') + '"';
}

export function historyDetails(rows: readonly HistoryRow[], group: HistoryGroup, id: string) {
  return rows.filter(r => (group === "entity" ? r.entityId || "missing" : group === "person" ? r.personId || r.id : group === "month" ? r.date.slice(0,7) : group === "weekday" ? String(new Date(r.date+"T12:00:00Z").getUTCDay()) : r.date) === id);
}
export function historyPeriod(rows: readonly HistoryRow[]) {
  const dates = rows.map(r=>r.date).sort();
  return { first: dates[0] || "", last: dates[dates.length-1] || "", people: new Set(rows.map(r=>r.personId).filter(Boolean)).size, entities: new Set(rows.map(r=>r.entityId).filter(Boolean)).size };
}
