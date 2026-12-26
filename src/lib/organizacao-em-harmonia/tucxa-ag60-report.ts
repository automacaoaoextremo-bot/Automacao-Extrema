// AG60: formato compartilhado por relatório, tela, impressão e exportação.
export type Ag60ReportRow = Record<string, string | number | null>;

const reportText = (value: unknown) => typeof value === "string" ? value.trim() : "";
const reportCount = (value: unknown) => {
  const n = Number(value);
  return Number.isSafeInteger(n) && n >= 0 ? n : 0;
};
export function ag60DatePtBr(value: unknown): string {
  const iso = reportText(value);
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso.slice(8,10) + "/" + iso.slice(5,7) + "/" + iso.slice(0,4) : iso;
}
export function ag60MapReportRow(item: Record<string, unknown>): Ag60ReportRow {
  const dates = Array.isArray(item.dates) ? item.dates.map(value => {
    if (!value || typeof value !== "object") return "";
    const detail = value as Record<string, unknown>;
    return [ag60DatePtBr(detail.date), reportText(detail.status)].filter(Boolean).join(" · ");
  }).filter(Boolean).join("; ") : "";
  const categories: Record<string, string> = {
    regular: "Regular",
    passes: "Passes (histórico ou contingência)",
    passes_unavailable: "Passes indisponível (histórico)",
    regular_unavailable: "Regular indisponível (histórico considerado, não recomendável)",
    first_time: "Primeira Vez (não elegível)",
    unavailable: "Entidade sem cadastro (revisar histórico)",
  };
  return {
    "Consulente": reportText(item.full_name),
    "Entidade padrão atual": reportText(item.current_name) || "—",
    "Entidade recomendada": reportText(item.recommended_name) || "—",
    "Situação do padrão": reportText(item.status),
    "Entidade": reportText(item.entity_name) || "Entidade sem cadastro",
    "Agendamentos válidos": reportCount(item.valid_count),
    "Comparecimentos registrados": reportCount(item.attendance_count),
    "Cancelamentos": reportCount(item.cancelled_count),
    "Datas e situação": dates,
    "Critério": categories[reportText(item.kind)] || "Não elegível",
    "Agend. padrão atual": reportCount(item.current_count),
    "Agend. da recomendada": reportCount(item.recommended_count),
    "Total elegível": reportCount(item.total_count),
    "Empate": reportCount(item.tied_count) > 1 ? "Sim" : "Não",
    "Último agendamento da recomendada": ag60DatePtBr(item.last_date),
    "ID consulente": reportText(item.person_id),
    "ID entidade": reportText(item.entity_id),
  };
}
export type Ag60ReportGroup = {
  id: string;
  name: string;
  current: string;
  recommended: string;
  status: string;
  tie: boolean;
  currentCount: number;
  recommendedCount: number;
  eligibleCount: number;
  rows: Ag60ReportRow[];
};
export function ag60GroupReport(rows: Ag60ReportRow[]): Ag60ReportGroup[] {
  const groups = new Map<string, Ag60ReportGroup>();
  const seen = new Set<string>();
  for (const row of rows) {
    const id = reportText(row["ID consulente"]);
    // Não agrupe pelo nome, nem invente uma identidade para registros incompletos.
    if (!id) throw new Error("AG60: relatório sem identificação individual.");
    const key = id + ":" + reportText(row["ID entidade"]);
    if (seen.has(key)) throw new Error("AG60: entidade duplicada entre páginas. Consulte novamente.");
    seen.add(key);
    let group = groups.get(id);
    if (!group) {
      group = {
        id, name: reportText(row.Consulente), current: reportText(row["Entidade padrão atual"]),
        recommended: reportText(row["Entidade recomendada"]),
        status: reportText(row["Situação do padrão"]), tie: row.Empate === "Sim",
        currentCount: reportCount(row["Agend. padrão atual"]), recommendedCount: reportCount(row["Agend. da recomendada"]),
        eligibleCount: reportCount(row["Total elegível"]), rows: [],
      };
      groups.set(id, group);
    } else if (group.current !== row["Entidade padrão atual"] || group.recommended !== row["Entidade recomendada"] || group.status !== row["Situação do padrão"] || group.currentCount !== reportCount(row["Agend. padrão atual"]) || group.recommendedCount !== reportCount(row["Agend. da recomendada"]) || group.eligibleCount !== reportCount(row["Total elegível"])) {
      throw new Error("AG60: resultado mudou durante a consulta. Consulte novamente.");
    }
    group.rows.push(row);
  }
  return [...groups.values()].sort((a,b) => a.name.localeCompare(b.name,"pt-BR") || a.id.localeCompare(b.id));
}
export function ag60Divergences(groups: Ag60ReportGroup[]) {
  return groups.filter(group => group.status === "Divergente" || group.status === "Sem padrão");
}
export function ag60Summary(groups: Ag60ReportGroup[]) {
  return {
    people: groups.length, correct: groups.filter(g => g.status === "Correto").length,
    divergent: groups.filter(g => g.status === "Divergente").length,
    missing: groups.filter(g => g.status === "Sem padrão").length,
    ineligible: groups.filter(g => g.status === "Sem histórico elegível").length,
    valid: groups.reduce((n,g) => n + g.rows.reduce((m,r) => m + reportCount(r["Agendamentos válidos"]),0),0),
    attended: groups.reduce((n,g) => n + g.rows.reduce((m,r) => m + reportCount(r["Comparecimentos registrados"]),0),0),
  };
}
function html(value: unknown): string {
  return String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"',"&quot;").replaceAll("'","&#39;");
}
export function ag60PrintableReport(rows: Ag60ReportRow[]) {
  const groups = ag60GroupReport(rows);
  const stats = ag60Summary(groups);
  const differences = ag60Divergences(groups);
  const grouped = groups.map(g => `<section class="ag60-person">
    <h2>${html(g.name)} <small>· ID ${html(g.id)}</small></h2>
    <div class="ag60-meta"><strong>Padrão atual:</strong> ${html(g.current)} (${g.currentCount}) · <strong>Entidade recomendada:</strong> ${html(g.recommended)} (${g.recommendedCount}) · <strong>${html(g.status)}</strong>${g.tie ? " · Empate" : ""}</div>
    <table class="ag60-details"><thead><tr><th>Entidade</th><th>Agend.</th><th>Comparec.</th><th>Cancel.</th><th>Datas e situação</th></tr></thead><tbody>
    ${g.rows.map(r => `<tr><td><strong>${html(r.Entidade)}</strong><div class="ag60-criterion">${html(r.Critério)}</div></td><td>${html(r["Agendamentos válidos"])}</td><td>${html(r["Comparecimentos registrados"])}</td><td>${html(r["Cancelamentos"])}</td><td>${html(r["Datas e situação"])}</td></tr>`).join("")}
    </tbody></table></section>`).join("");
  return `<h1>TUCXA · Consulentes x Agendamentos</h1>
    <p class="ag60-summary">Consulentes: ${stats.people} · Corretos: ${stats.correct} · Divergentes: ${stats.divergent} · Sem padrão: ${stats.missing} · Sem histórico elegível: ${stats.ineligible}<br>Agendamentos válidos: ${stats.valid} · Comparecimentos registrados: ${stats.attended}</p>
    <p class="ag60-summary">Histórico até hoje. Cancelamentos são exibidos, mas não entram na frequência. Entidades regulares ativas e habilitadas do histórico têm prioridade. Passes é recomendado se todos os agendamentos válidos forem de Passes ou se não houver entidade regular ativa no histórico após indisponibilidade da entidade regular. Uma recomendação de Passes com zero agendamentos é contingência sem histórico próprio. Primeira Vez não define padrão permanente; sem identificação de outra entidade, o caso exige revisão. Agend. = agendamento válido; Comparec. = presença registrada; Cancel. = cancelado ou cancelamento solicitado.</p>
    ${grouped}
    <section class="ag60-differences"><h2>Consulentes com padrão divergente ou não definido (${differences.length})</h2>
    ${differences.length ? `<table class="ag60-details"><thead><tr><th>Consulente</th><th>Entidade padrão atual</th><th>Entidade recomendada</th><th>Situação</th></tr></thead><tbody>${differences.map(g => `<tr><td>${html(g.name)}<div class="ag60-criterion">${html(g.id)}</div></td><td>${html(g.current)} (${g.currentCount})</td><td>${html(g.recommended)} (${g.recommendedCount})</td><td>${html(g.status)}</td></tr>`).join("")}</tbody></table>` : "<p>Nenhuma divergência nesta consulta.</p>"}</section>`;
}
