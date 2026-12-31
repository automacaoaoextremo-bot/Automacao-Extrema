"use client";

import { customTone, eventColor, specialWork } from "@/lib/organizacao-em-harmonia/av29";
import { groupOf } from "@/lib/organizacao-em-harmonia/av27";
import Image from "next/image";
import { memo, useMemo } from "react";

export type AnnualCalendarMode = "tucxa" | "others" | "events" | "sementinha" | "mine" | "all";

export type AnnualCalendarEvent = {
  exceptionReason?: string;
  id: string;
  title: string;
  status: string;
  eventType: string;
  eventTypeLabel: string;
  classification: string;
  eventCollection?: string;
  calendarColorKey?: string;
  calendarHex?: string;
  eventSubtype?: string;
  startsAt: string | null;
  endsAt: string | null;
  timeLabel: string;
  location?: string;
  description?: string;
  /** Nome exibido no cadastro da Agenda Viva para a pessoa responsavel. */
  responsiblePersonName?: string;
  /** Cadastro explicito de Datas Importantes; ausente nos eventos antigos. */
  agendaImportantDate?: boolean;
  associatedToCurrentPerson: boolean;
};

type DayCell = {
  isoDate: string;
  dayNumber: number;
  outsideMonth: boolean;
  events: AnnualCalendarEvent[];
};

type CalendarTone = {
  background: string;
  border: string;
  text: string;
};

const compactWeekDays = ["D", "S", "T", "Q", "Q", "S", "S"];
const assetRoot = "/organizacao-em-harmonia/tucxa/agenda-viva";

/** Cores homologáveis do calendário de Umbanda, compartilhadas por legenda, dias e PDF. */
const UMBANDA_TONES = {
  monday: { background: "#F4D77E", border: "#D2AD42", text: "#44360E" },
  tuesday: { background: "#2C714C", border: "#195336", text: "#FFFFFF" },
  spiritual: { background: "#F3A89E", border: "#CD766A", text: "#54271F" },
  group1: { background: "#AA80CF", border: "#8053A9", text: "#301B45" },
  group2: { background: "#ACDEA2", border: "#6FA56B", text: "#23462B" },
  meetings: { background: "#BBCAD9", border: "#839BAC", text: "#263547" },
  workParties: { background: "#E9B173", border: "#C58D45", text: "#4B3014" },
  vacation: { background: "#A8E2F3", border: "#3997B3", text: "#12485B" },
} satisfies Record<string, CalendarTone>;


/** Não modificar o calendário histórico de 2026 ao ajustar a paleta pública de 2027+. */
const LEGACY_VACATION_TONE: CalendarTone = { background: "#F7E2A8", border: "#D9B85F", text: "#594410" };

function vacationToneForEvent(event: AnnualCalendarEvent): CalendarTone {
  const year = Number(eventDateOnly(event.startsAt).slice(0, 4));
  return Number.isInteger(year) && year > 0 && year < 2027 ? LEGACY_VACATION_TONE : UMBANDA_TONES.vacation;
}

function special(event:AnnualCalendarEvent){
  return specialWork(eventDateOnly(event.startsAt),event.title);
}
function appearance(event:AnnualCalendarEvent){
  return customTone(eventColor({calendarHex:event.calendarHex},eventDateOnly(event.startsAt),event.title));
}

function dayGroups(iso: string, events: AnnualCalendarEvent[]) {
  if (new Date(iso + "T12:00Z").getUTCDay() !== 4) return 0;
  return events.reduce((mask, e) => isInactive(e) || special(e) || normalize(e.classification) !== "umbanda" ? mask :
    mask | (groupOf([e.title,e.eventType,e.eventTypeLabel].join(" ")) || groupOf(e.calendarColorKey ?? "")), 0);
}

function ThursdayKey() {
  return <aside data-thursday-key aria-label="Quintas dos Filhos da Corrente">
    <strong>Quintas • Filhos da Corrente</strong>
    <span style={{background: UMBANDA_TONES.group1.background}}>G1 · Grupo 1</span>
    <span style={{background: UMBANDA_TONES.group2.background}}>G2 · Grupo 2</span>
  </aside>;
}

/** Legenda das demais agendas mantida para não alterar as cores já aprovadas. */
const activityLegend = [
  { label: "Atendimento · Segunda", color: UMBANDA_TONES.monday.background, text: UMBANDA_TONES.monday.text },
  { label: "Atendimento · Terça", color: UMBANDA_TONES.tuesday.background, text: UMBANDA_TONES.tuesday.text },
  { label: "Tratamento espiritual", color: UMBANDA_TONES.spiritual.background, text: UMBANDA_TONES.spiritual.text },
  { label: "Filhos da Corrente · Grupo 1", color: UMBANDA_TONES.group1.background, text: UMBANDA_TONES.group1.text },
  { label: "Filhos da Corrente · Grupo 2", color: UMBANDA_TONES.group2.background, text: UMBANDA_TONES.group2.text },
  { label: "Social / Comunidade", color: "#E7D9F1", text: "#43245C" },
  { label: "Eventos e confraternizações", color: "#EDC68F", text: "#58351C" },
  { label: "Cursos e estudos", color: "#71C7BA", text: "#103D36" },
  { label: "Reuniões e mutirões", color: "#BCCBD9", text: "#263547" },
  { label: "Férias / recesso", color: UMBANDA_TONES.vacation.background, text: UMBANDA_TONES.vacation.text },
] as const;

/** Mantém os seis espaços originais da legenda Umbanda; o último é dividido ao meio. */
const umbandaLegend = [...activityLegend.slice(0, 5), activityLegend[8]];

/** Paleta semântica única para Outras Agendas: calendário, legenda, popup e PDF. */
const featuredOtherActivities = [
  { key: "pizza", label: "Pizza", background: "#F6A96D", border: "#D38347", text: "#49250F" },
  { key: "bingo", label: "Bingo", background: "#91C8F2", border: "#5A9BC8", text: "#153D5A" },
  { key: "bazar", label: "Bazar", background: "#BF91D8", border: "#9666B1", text: "#321A47" },
  { key: "feijoada", label: "Feijoada de Ogum", background: "#9DD5A3", border: "#66A972", text: "#173F24" },
  { key: "arraia", label: "Arraiá Tucxa", background: "#F5DA78", border: "#CEAC3F", text: "#51410B" },
  { key: "confraternizacao", label: "Confraternização", background: "#F6A9BD", border: "#D97F99", text: "#59243A" },
] as const;

/**
 * Datas importantes provem do cadastro (metadata.agendaImportantDate).
 * Cadastros anteriores sem o campo mantem a classificacao legada pelo titulo.
 * Eventos explicitamente desmarcados nao aparecem, mesmo que o titulo coincida.
 */
function isImportantAgendaEvent(event: AnnualCalendarEvent) {
  if (typeof event.agendaImportantDate === "boolean") return event.agendaImportantDate;
  const title = normalize(event.title);
  return ["ferias", "recesso", "mutirao", "limpeza", "cavalinho", "cambono", "encerramento"]
    .some((keyword) => title.includes(keyword));
}

/** Compara intervalos na data civil de Campinas, sem horario nem conversao UTC adicional. */
function intersectsCalendarPeriod(start: string, end: string, year: number, month?: number) {
  if (!start) return false;
  const first = month === undefined ? `${year}-01-01` : `${year}-${String(month + 1).padStart(2, "0")}-01`;
  const last = month === undefined
    ? `${year}-12-31`
    : new Date(Date.UTC(year, month + 1, 0, 12)).toISOString().slice(0, 10);
  return start <= last && (end || start) >= first;
}

function specialAgendaNotes(events: AnnualCalendarEvent[], year: number, month?: number) {
  const seen = new Set<string>();
  const notes: { date: string; label: string; color: string; textColor: string }[] = [];
  for (const event of events) {
    if (isInactive(event) || !isImportantAgendaEvent(event)) continue;
    const date = eventDateOnly(event.startsAt);
    const rawEnd = eventDateOnly(event.endsAt);
    const end = rawEnd >= date ? rawEnd : date;
    if (!intersectsCalendarPeriod(date, end, year, month)) continue;
    const title = event.title.trim();
    if (!title) continue;
    const key = `${event.id}:${date}:${end}`;
    if (seen.has(key)) continue;
    seen.add(key);
    // Usa a mesma regra de cores do calendario para nao divergir da legenda.
    const tone = umbandaTone(event);
    const startLabel = `${date.slice(8, 10)}/${date.slice(5, 7)}`;
    const endLabel = end > date ? ` a ${end.slice(8, 10)}/${end.slice(5, 7)}` : "";
    notes.push({
      date,
      label: `${startLabel}${endLabel} · ${title}`,
      color: tone.background,
      textColor: tone.text,
    });
  }
  return notes.sort((a, b) => a.date.localeCompare(b.date) || a.label.localeCompare(b.label, "pt-BR"));
}

/** Conteudo exclusivo do popup: lista do ano ou somente do mes selecionado. */
export function AgendaImportantDates({ events, year, month }: { events: AnnualCalendarEvent[]; year: number; month?: number }) {
  const notes = useMemo(() => specialAgendaNotes(events, year, month), [events, year, month]);
  const period = month === undefined ? `em ${year}` : `em ${MONTHS_PT[month]} de ${year}`;
  if (!notes.length) return <p className="text-sm text-[#526954]">Não há datas importantes aprovadas {period}.</p>;
  return (
    <div className="grid gap-2" aria-label={`Datas importantes ${period}`}>
      {notes.map((item) => (
        <div key={`${item.date}:${item.label}`} className="rounded-xl px-3 py-3 text-center text-sm font-semibold"
          style={{ background: item.color,
            color: item.textColor }}>{item.label}</div>
      ))}
    </div>
  );
}

type ResponsibleEntry = {
  event: AnnualCalendarEvent;
  date: string;
  endDate: string;
};

/**
 * Cada ocorrencia aprovada tem sua propria data. Nao agrupar apenas pelo titulo:
 * varios bazares, pizzas ou encontros no mesmo ano precisam aparecer na lista.
 */
function responsibleEntries(events: AnnualCalendarEvent[], year: number, month?: number): ResponsibleEntry[] {
  const unique = new Map<string, ResponsibleEntry>();
  for (const event of events) {
    const start = eventDateOnly(event.startsAt);
    const rawEnd = eventDateOnly(event.endsAt);
    const end = rawEnd >= start ? rawEnd : start;
    if (isInactive(event) || !intersectsCalendarPeriod(start, end, year, month)) continue;
    if (!event.title.trim()) continue;

    const key = `${event.id}::${start}::${end}`;
    if (!unique.has(key)) unique.set(key, { event, date: start, endDate: end });
  }
  return [...unique.values()].sort((left, right) =>
    left.date.localeCompare(right.date) ||
    left.event.title.localeCompare(right.event.title, "pt-BR") ||
    (left.event.responsiblePersonName ?? "").localeCompare(right.event.responsiblePersonName ?? "", "pt-BR"),
  );
}

/** O cadastro e a identidade da pessoa permanecem intactos. */
function shortResponsibleName(name?: string) {
  const words = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "Não informado";
  // Evita exibir somente uma preposição como segundo nome (ex.: Maria de Lourdes).
  const meaningful = words.filter((word, index) => index === 0 || !/^(de|da|do|das|dos|e)$/i.test(word));
  return meaningful.slice(0, 2).join(" ");
}

function formatCalendarDate(date: string) {
  return `${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(0, 4)}`;
}

/** Exibe cada ocorrencia por data crescente e responsavel abreviado apenas na interface. */
export function AgendaResponsibleList({ events, year, month, unified = false }: { events: AnnualCalendarEvent[]; year: number; month?: number; unified?: boolean }) {
  const entries = useMemo(() => responsibleEntries(events, year, month), [events, year, month]);
  const period = month === undefined ? `${year}` : `${MONTHS_PT[month]} de ${year}`;
  if (!entries.length) return <p className="text-sm text-[#526954]">{unified
    ? "Não há atividades aprovadas com responsáveis para o período selecionado."
    : "Não há outras atividades aprovadas para o período selecionado."}</p>;
  return (
    <section className="grid gap-1.5 sm:grid-cols-2" data-agenda-responsibles aria-label={`Atividades e responsáveis em ${period}`}>
      {entries.map(({ event, date, endDate }) => {
        const tone = unified ? unifiedTone(event) : otherAgendaTone(event);
        const dateLabel = endDate > date
          ? `${formatCalendarDate(date)} a ${formatCalendarDate(endDate)}`
          : formatCalendarDate(date);
        return (
          <article key={`${event.id}::${date}::${endDate}`}
            className="min-w-0 rounded-lg border px-2.5 py-2 text-xs leading-snug sm:text-sm"
            style={{ borderColor: tone.border, backgroundColor: tone.background, color: tone.text }}>
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-2 gap-y-0.5">
              <p className="min-w-0 break-words leading-snug">
                <strong className="font-black">{event.title}</strong>
                <span className="font-semibold"> · {shortResponsibleName(event.responsiblePersonName)}</span>
              </p>
              <time dateTime={date} className="shrink-0 whitespace-nowrap text-[0.65rem] font-black tabular-nums sm:text-xs">{dateLabel}</time>
            </div>
          </article>
        );
      })}
    </section>
  );
}

function ActivityLegend({ mode, events, year, month, onOpenDetails }: { mode: "tucxa" | "others"; events: AnnualCalendarEvent[]; year: number; month?: number; onOpenDetails?: () => void }) {
  // As seis atividades têm legenda fixa; categorias adicionais só entram se houver
  // evento correspondente, para não estourar a paginação do PDF no celular/A4.
  const visibleCategories = mode === "tucxa"
    ? umbandaLegend
    : [
        ...featuredOtherActivities.map((item) => ({ label: item.label, color: item.background, text: item.text })),
        ...activityLegend.slice(5, 9).filter((item) =>
          events.some((event) => !featuredOtherActivity(event) && otherAgendaTone(event).background === item.color),
        ),
      ];
  const label = mode === "tucxa" ? "Datas Importantes" : "Responsáveis";
  return (
    <section className="mt-3 rounded-xl border border-[#DCE8DF] bg-white p-3" aria-label="Legenda de atividades">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="min-w-0 text-sm font-black text-[#123D2C]">Legenda de atividades</h3>
        {onOpenDetails && (
          <button type="button" onClick={onOpenDetails}
            className="shrink-0 rounded-xl border-2 border-[#387F52] bg-[#D7EED8] px-3 py-2 text-center font-black leading-tight text-[#123D2C] shadow-sm ring-2 ring-[#DDEBDD] transition hover:bg-[#BFDFC5] focus-visible:outline-2 focus-visible:outline-[#123D2C]"
            aria-label={`Abrir ${label}`}>
            <span className="block text-xs sm:text-sm">{label}</span>
            <span className="mt-0.5 block text-[0.5rem] font-bold tracking-wider">TOQUE PARA ABRIR</span>
          </button>
        )}
      </div>
      <div className="grid grid-cols-2 gap-2">
        {visibleCategories.map((item) => (
          mode === "tucxa" && item.label === "Reuniões e mutirões" ? (
            <span key={item.label} role="group" aria-label="Reuniões e Mutirões"
              className="flex min-h-8 overflow-hidden rounded-full text-center text-[clamp(0.58rem,2.3vw,0.82rem)] font-bold leading-tight">
              <span className="flex min-w-0 flex-1 items-center justify-center px-1 py-1"
                style={{ backgroundColor: UMBANDA_TONES.meetings.background, color: UMBANDA_TONES.meetings.text }}>Reuniões</span>
              <span className="flex min-w-0 flex-1 items-center justify-center px-1 py-1"
                style={{ backgroundColor: UMBANDA_TONES.workParties.background, color: UMBANDA_TONES.workParties.text }}>Mutirões</span>
            </span>
          ) : (
            <span key={item.label} className="flex min-h-8 items-center justify-center rounded-full px-2 py-1 text-center text-[clamp(0.58rem,2.3vw,0.82rem)] font-bold leading-tight"
              style={{ backgroundColor: item.color, color: item.text }}>
              {item.label}
            </span>
          )
        ))}
      </div>
      {/* Preserva a legenda histórica de rotas que ainda não usam as janelas da Evolução 06. */}
      {!onOpenDetails && mode === "tucxa" && <div className="mt-3"><h4 className="mb-1 text-xs font-bold text-[#123D2C]">Datas Importantes</h4><AgendaImportantDates events={events} year={year} month={month} /></div>}
    </section>
  );
}

/** Visões suportadas exclusivamente pelos calendários Umbanda e Outras Agendas. */
export type AgendaCalendarDisplay = "annual" | "monthly";

function CalendarDisplayToolbar({ year, onChangeDisplay }: {
  year: number;
  onChangeDisplay?: (next: AgendaCalendarDisplay) => void;
}) {
  // Na pagina publica, a navegacao ja aparece em duas linhas acima do calendario.
  // Sem callback (impressao e rotas antigas), o titulo permanece no PDF.
  if (onChangeDisplay) return null;
  return <h2 className="pb-2 text-center text-base font-black uppercase tracking-[0.18em] text-[#4DA1D5] sm:text-2xl">TUCXA - {year}</h2>;
}

const MONTHS_PT = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];

const sementinhaLegend = [
  { key: "bazar", label: "Bazar", color: "#C97ADC" },
  { key: "community-action", label: "Ação na comunidade", color: "#F59E52" },
  { key: "solidarity-football", label: "Futebol solidário", color: "#66D7D5" },
] as const;

function normalize(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function eventDateOnly(value: string | null) {
  if (!value) return "";
  // Datas civis sem fuso (YYYY-MM-DD ou YYYY-MM-DDTHH:mm) ja sao
  // datas locais do cadastro e nao podem recuar um dia ao converter para SP.
  const civilDate = /^(\d{4}-\d{2}-\d{2})(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)?$/.exec(value);
  if (civilDate) return civilDate[1];
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const year = parts.find((part) => part.type === "year")?.value ?? "";
  const month = parts.find((part) => part.type === "month")?.value ?? "";
  const day = parts.find((part) => part.type === "day")?.value ?? "";
  return year && month && day ? `${year}-${month}-${day}` : "";
}

function toIsoDate(date: Date) {
  return date.toISOString().slice(0, 10);
}

function buildMonthDays(events: AnnualCalendarEvent[], year: number, month: number): DayCell[] {
  const first = new Date(Date.UTC(year, month, 1, 12));
  const offset = first.getUTCDay();
  const grouped = new Map<string, AnnualCalendarEvent[]>();

  events.forEach((event) => {
    const start = eventDateOnly(event.startsAt);
    if (!start) return;
    const end = eventDateOnly(event.endsAt);
    const vacation = !special(event) && !event.exceptionReason && /ferias|recesso/.test(normalize(`${event.title} ${event.eventTypeLabel}`));
    // Somente ferias/recessos prolongados preenchem todos os dias do intervalo.
    // Eventos comuns e recorrencias ja chegam como ocorrencias da API.
    const current = new Date(`${start}T12:00:00Z`);
    let count = 0;
    while (count < 370) {
      const key = current.toISOString().slice(0, 10);
      const existing = grouped.get(key) ?? [];
      existing.push(event);
      grouped.set(key, existing);
      if (!vacation || !end || key >= end) break;
      current.setUTCDate(current.getUTCDate() + 1);
      count += 1;
    }
  });

  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(Date.UTC(year, month, index - offset + 1, 12));
    const isoDate = toIsoDate(date);
    return {
      isoDate,
      dayNumber: date.getUTCDate(),
      outsideMonth: date.getUTCMonth() !== month,
      events: grouped.get(isoDate) ?? [],
    };
  });
}

function monthName(month: number, full = false) {
  const value = new Intl.DateTimeFormat("pt-BR", {
    month: full ? "long" : "short",
    timeZone: "UTC",
  })
    .format(new Date(Date.UTC(2026, month, 1, 12)))
    .replace(".", "");
  return value.charAt(0).toLocaleUpperCase("pt-BR") + value.slice(1);
}

function isInactive(event: AnnualCalendarEvent) {
  if (event.exceptionReason) return true;
  const status = normalize(event.status);
  return status.includes("cancel") || status.includes("reprov") || status.includes("inativ");
}

function umbandaTone(event: AnnualCalendarEvent): CalendarTone {
  const override=appearance(event);
  if(override)return override;
  const text = normalize(`${event.title} ${event.eventType} ${event.eventTypeLabel} ${event.calendarColorKey ?? ""}`);
  if (text.includes("ferias") || text.includes("recesso")) return vacationToneForEvent(event);
  if (text.includes("mutirao") || text.includes("limpeza")) return UMBANDA_TONES.workParties;
  if (text.includes("reuniao") || text.includes("reunioes")) return UMBANDA_TONES.meetings;
  if (groupOf(text) === 1) return UMBANDA_TONES.group1;
  if (groupOf(text) === 2) return UMBANDA_TONES.group2;
  if (text.includes("segunda")) return UMBANDA_TONES.monday;
  if (text.includes("terca")) return UMBANDA_TONES.tuesday;
  if (text.includes("tratamento") || text.includes("quarta")) return UMBANDA_TONES.spiritual;
  return UMBANDA_TONES.meetings;
}

function socialTone(event: AnnualCalendarEvent): CalendarTone {
  const override=appearance(event);
  if(override)return override;
  return isInactive(event)
    ? { background: "#F5E8EA", border: "#A86C76", text: "#70434A" }
    : { background: "#E9C3CB", border: "#B76A7A", text: "#512F36" };
}

function sementinhaSubtype(event: AnnualCalendarEvent) {
  const explicit = normalize(event.eventSubtype ?? "");
  if (["community-action", "bazar", "solidarity-football"].includes(explicit)) return explicit;

  const text = normalize(`${event.title} ${event.eventType} ${event.calendarColorKey ?? ""}`);
  if (text.includes("futebol")) return "solidarity-football";
  if (text.includes("bazar")) return "bazar";
  return "community-action";
}

function sementinhaTone(event: AnnualCalendarEvent): CalendarTone {
  const override=appearance(event);
  if(override)return override;
  const subtype = sementinhaSubtype(event);
  const color = sementinhaLegend.find((item) => item.key === subtype)?.color ?? "#F59E52";
  return { background: color, border: color, text: "#243129" };
}

/** Detecta as seis atividades antes da classificação genérica Social / Comunidade. */
function featuredOtherActivity(event: AnnualCalendarEvent) {
  // O nome cadastrado tem prioridade sobre o rótulo do tipo, que pode ser genérico.
  const name = normalize(event.title.trim());
  const category = normalize(`${event.eventType} ${event.eventTypeLabel}`);
  const matches = (text: string) => {
    if (/\bfeijoada\b/.test(text) && /\bogum\b/.test(text)) return "feijoada";
    if (/\barraia(?:l)?\b/.test(text)) return "arraia";
    if (/\bconfraternizac[a-z]*\b/.test(text)) return "confraternizacao";
    if (/\bpizza\b/.test(text)) return "pizza";
    if (/\bbingo\b/.test(text)) return "bingo";
    if (/\bbazar\b/.test(text)) return "bazar";
    return null;
  };
  const key = matches(name) ?? matches(category);
  return featuredOtherActivities.find((item) => item.key === key);
}

function otherAgendaTone(event: AnnualCalendarEvent): CalendarTone {
  const override=appearance(event);
  if(override)return override;
  const featured = featuredOtherActivity(event);
  if (featured) return { background: featured.background, border: featured.border, text: featured.text };

  const classification = normalize(event.classification);
  const title = normalize(`${event.title} ${event.eventTypeLabel}`);
  if (classification.includes("social") || classification.includes("comunidade") ||
      classification.includes("sementinha") || normalize(event.eventCollection ?? "").includes("sementinha")) {
    return { background: "#E7D9F1", border: "#B79ACA", text: "#43245C" };
  }
  if (classification.includes("curso") || title.includes("curso") || title.includes("estudo") || title.includes("palestra") || title.includes("clube do livro")) {
    return { background: "#71C7BA", border: "#3D9E8F", text: "#103D36" };
  }
  if (classification.includes("reuniao") || title.includes("reuniao") || title.includes("mutirao")) return { background: "#BCCBD9", border: "#7A9BAE", text: "#263547" };
  if (title.includes("ferias") || title.includes("recesso")) return vacationToneForEvent(event);
  return { background: "#EDC68F", border: "#C89555", text: "#58351C" };
}

function mineTone(event: AnnualCalendarEvent): CalendarTone {
  const override=appearance(event);
  if(override)return override;
  if (event.id.startsWith("appointment:") || normalize(event.eventSubtype ?? "") === "appointment") {
    return { background: "#F8D789", border: "#D6A531", text: "#3B2F11" };
  }
  const classification = normalize(event.classification);
  if (classification.includes("umbanda")) return umbandaTone(event);
  if (classification.includes("sementinha")) return sementinhaTone(event);
  if (classification.includes("social")) return socialTone(event);
  return { background: "#DCE7F4", border: "#7896B6", text: "#19334D" };
}

function isVacationCalendarEvent(event: AnnualCalendarEvent): boolean {
  return !special(event) && /ferias|recesso/.test(normalize(`${event.title} ${event.eventType} ${event.eventTypeLabel}`));
}

function visibleDayEvents(events: AnnualCalendarEvent[]): AnnualCalendarEvent[] {
  const active = events.filter((event) => !isInactive(event));
  const scheduled = active.filter((event) => !isVacationCalendarEvent(event));
  // Ferias/recesso pintam sozinhos os dias vazios; outra atividade tem prioridade.
  return scheduled.length ? scheduled : active;
}

function prioritizedDayEvents(events: AnnualCalendarEvent[]): AnnualCalendarEvent[] {
  const vacation = (event: AnnualCalendarEvent) => /ferias|recesso/.test(normalize(event.title));
  const score = (event: AnnualCalendarEvent) =>
    special(event) ? -1 :
    isImportantAgendaEvent(event) && !vacation(event) ? 0 :
      isImportantAgendaEvent(event) ? 1 : 2;
  return [...events].sort((a, b) => score(a) - score(b));
}

function dayBackground(events: AnnualCalendarEvent[], toneFor: (event: AnnualCalendarEvent) => CalendarTone) {
  const visible = visibleDayEvents(events);
  if (visible.length && visible.every(isVacationCalendarEvent)) {
    return toneFor(visible[0]).background;
  }
  const sorted = prioritizedDayEvents(visible.length ? visible : events);
  // Uma Data Importante pontual deve ficar visivel mesmo sobre um periodo
  // de ferias. Evita degradar sua cor em gradientes nao imprimiveis.
  if (sorted[0] && isImportantAgendaEvent(sorted[0]) && !/ferias|recesso/.test(normalize(sorted[0].title))) {
    return toneFor(sorted[0]).background;
  }
  const tones = sorted.slice(0, 3).map(toneFor);
  if (tones.length === 0) return undefined;
  if (tones.length === 1) return tones[0].background;
  const step = 100 / tones.length;
  return `linear-gradient(135deg, ${tones.map((tone, index) => `${tone.background} ${index * step}% ${(index + 1) * step}%`).join(", ")})`;
}

function MiniMonth({
  events,
  year,
  month,
  toneFor,
  variant,
  onSelectDay,
  minDate,
  allowEmptyDaySelection = false,
  onlyEventDays = false,
  expanded = false,
  showJointGroupDays = false,
  onChangeMonth,
}: {
  events: AnnualCalendarEvent[];
  year: number;
  month: number;
  toneFor: (event: AnnualCalendarEvent) => CalendarTone;
  variant: "umbanda" | "events" | "sementinha" | "mine";
  onSelectDay?: (isoDate: string, events: AnnualCalendarEvent[]) => void;
  minDate?: string;
  allowEmptyDaySelection?: boolean;
  onlyEventDays?: boolean;
  expanded?: boolean;
  showJointGroupDays?: boolean;
  onChangeMonth?: (next: number) => void;
}) {
  const days = useMemo(() => buildMonthDays(events, year, month), [events, month, year]);
  const isEvents = variant === "events";
  const isSementinha = variant === "sementinha";

  const monthTitleStyle = {
    fontSize: expanded ? "1.05rem" : isEvents ? "clamp(0.5rem, 1.8vw, 0.9rem)" : "clamp(0.4rem, 1.35vw, 0.62rem)",
    lineHeight: 1,
  } as const;
  const weekDayStyle = {
    fontSize: expanded ? "0.8rem" : "clamp(0.28rem, 0.95vw, 0.44rem)",
    lineHeight: 1,
  } as const;
  const dayStyle = {
    width: "100%",
    minWidth: 0,
    aspectRatio: "1 / 1",
    padding: 0,
    fontSize: expanded ? "0.95rem" : "clamp(0.27rem, 1.05vw, 0.46rem)",
    lineHeight: 1,
  } as const;

  return (
    <section className={`min-w-0 overflow-hidden ${isEvents ? "px-0.5" : "rounded-md bg-white/90 p-1 ring-1 ring-black/15"}`}>
      <div className="relative">
        <h3
          className={`overflow-hidden text-ellipsis whitespace-nowrap text-center font-black uppercase ${
            isEvents
              ? "mb-1 font-serif normal-case text-[#4F4B4B]"
              : isSementinha
                ? "mb-1 bg-[#A7C494] py-1 tracking-[0.18em] text-white"
                : "mb-1 border-b border-black/20 bg-[#EDE7DA] py-1 text-[#10251C]"
          }`}
          style={{ ...monthTitleStyle, ...(expanded && onChangeMonth ? { paddingLeft: "2.75rem", paddingRight: "2.75rem", minHeight: "2.25rem", display: "flex" as const, alignItems: "center" as const, justifyContent: "center" as const } : {}) }}
        >
          {monthName(month, isEvents)}
        </h3>
        {expanded && onChangeMonth && (
          <div className="agenda-no-print pointer-events-none absolute inset-x-0 top-0 flex min-h-9 items-center justify-between px-1">
            <button type="button" disabled={month === 0} onClick={() => onChangeMonth(month - 1)}
              aria-label="Mês anterior" title="Mês anterior" className="pointer-events-auto flex min-h-9 min-w-10 items-center justify-center rounded-lg bg-white/90 text-lg font-bold text-[#123D2C] ring-1 ring-[#9EBCA5] disabled:cursor-not-allowed disabled:opacity-35">←</button>
            <button type="button" disabled={month === 11} onClick={() => onChangeMonth(month + 1)}
              aria-label="Próximo mês" title="Próximo mês" className="pointer-events-auto flex min-h-9 min-w-10 items-center justify-center rounded-lg bg-white/90 text-lg font-bold text-[#123D2C] ring-1 ring-[#9EBCA5] disabled:cursor-not-allowed disabled:opacity-35">→</button>
          </div>
        )}
      </div>
      <div
        className={`grid min-w-0 grid-cols-7 text-center font-black ${
          isEvents
            ? "mb-0.5 rounded-full bg-[#E8C7CE] py-0.5 text-[#684B51]"
            : "text-[#234034]"
        }`}
        style={weekDayStyle}
      >
        {compactWeekDays.map((label, index) => (
          <span key={`${month}-${label}-${index}`} className="min-w-0 py-0.5">
            {label}
          </span>
        ))}
      </div>
      <div className="grid min-w-0 grid-cols-7 gap-px text-center">
        {days.map((day, index) => {
          if (day.outsideMonth || (minDate && day.isoDate < minDate) || (onlyEventDays && day.events.length === 0)) {
            return <span key={`${day.isoDate}-${index}`} className="block min-w-0" style={dayStyle} />;
          }
          const activeEvents = day.events.filter(event => !event.exceptionReason);
          const hasException = activeEvents.length !== day.events.length;
          const summary = day.events.map(event => event.exceptionReason
            ? event.title + " • Não ocorre — " + event.exceptionReason
            : event.title + " • Responsável — " + (event.responsiblePersonName?.trim() || "A definir")).join("\n");
          const firstEvent = prioritizedDayEvents(visibleDayEvents(activeEvents))[0];
          const firstTone = firstEvent ? toneFor(firstEvent) : null;
          const specialDay=activeEvents.some(e=>!isInactive(e)&&special(e));
          const mask = showJointGroupDays && !specialDay ? dayGroups(day.isoDate,activeEvents) : 0;
          const override=firstEvent && appearance(firstEvent);
          const background = override?.background ?? (mask===1?UMBANDA_TONES.group1.background:mask===2?UMBANDA_TONES.group2.background:dayBackground(activeEvents,toneFor) ?? (hasException ? "#FFF1D8" : undefined));
          const clickable = Boolean(onSelectDay) && (day.events.length > 0 || allowEmptyDaySelection);
          return (
            <button
              key={`${day.isoDate}-${index}`}
              type="button"
              disabled={!clickable}
              onClick={() => onSelectDay?.(day.isoDate, day.events)}
              title={summary || "Sem atividades cadastradas"}
              aria-label={day.isoDate + " " + (summary || "Sem atividades cadastradas")}
              className={`relative flex min-w-0 items-center justify-center overflow-hidden rounded-[2px] font-bold ${clickable ? "cursor-pointer" : "cursor-default"}`}
              style={{
                ...dayStyle,
                background,
                color: override?.text ?? (mask===1?UMBANDA_TONES.group1.text:mask===2?UMBANDA_TONES.group2.text:firstTone?.text ?? "#26352D"),
                border: (firstTone ? `1px solid ${firstTone.border}` : "1px solid transparent"),
              }}
            >
              <span className="block min-w-0">{day.dayNumber}</span>
              {(mask===1||mask===2) && <span data-group-code className={expanded ? "ml-0.5 text-[9px]" : "hidden"}>{"G" + mask}</span>}
              {hasException && <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-[2px] bg-[#B45309]" />}
              {activeEvents.length > 1 && <span className="absolute right-0 top-0 h-1 w-1 rounded-full bg-[#123D2C] ring-1 ring-white" />}
              {activeEvents.some(isInactive) && <span className="absolute inset-x-0 top-1/2 h-px -rotate-12 bg-[#7A2737]" />}
            </button>
          );
        })}
      </div>
    </section>
  );
}

const AnnualGrid = memo(function AnnualGrid({
  events,
  year,
  toneFor,
  variant,
  onSelectDay,
  visibleMonths,
  minDate,
  allowEmptyDaySelection = false,
  onlyEventDays = false,
  showJointGroupDays = false,
  onChangeMonth,
}: {
  events: AnnualCalendarEvent[];
  year: number;
  toneFor: (event: AnnualCalendarEvent) => CalendarTone;
  variant: "umbanda" | "events" | "sementinha" | "mine";
  onSelectDay?: (isoDate: string, events: AnnualCalendarEvent[]) => void;
  visibleMonths?: number[];
  minDate?: string;
  allowEmptyDaySelection?: boolean;
  onlyEventDays?: boolean;
  showJointGroupDays?: boolean;
  onChangeMonth?: (next: number) => void;
}) {
  const months = visibleMonths ?? Array.from({ length: 12 }, (_, month) => month);
  return (
    <div data-agenda-months-grid className={`grid min-w-0 ${months.length === 1 ? "mx-auto max-w-xl grid-cols-1" : variant === "umbanda" ? "grid-cols-4" : "grid-cols-3"} gap-1 sm:gap-3`}>
      {months.map((month) => (
        <MiniMonth
          key={month}
          events={events}
          year={year}
          month={month}
          toneFor={toneFor}
          variant={variant}
          onSelectDay={onSelectDay}
          minDate={minDate}
          allowEmptyDaySelection={allowEmptyDaySelection}
          onlyEventDays={onlyEventDays}
          expanded={months.length === 1}
          showJointGroupDays={showJointGroupDays}
          onChangeMonth={months.length === 1 ? onChangeMonth : undefined}
        />
      ))}
    </div>
  );
});

type FocusedCalendarProps = {
  events: AnnualCalendarEvent[];
  year: number;
  onSelectDay?: (isoDate: string, events: AnnualCalendarEvent[]) => void;
  display?: AgendaCalendarDisplay;
  month?: number;
  onChangeDisplay?: (next: AgendaCalendarDisplay) => void;
  onChangeMonth?: (next: number) => void;
  onShowDetails?: () => void;
};

function TucxaCalendar({ events, year, onSelectDay, display = "annual", month = 0, onChangeDisplay, onShowDetails }: FocusedCalendarProps) {
  return (
    <section className="overflow-hidden rounded-3xl bg-[#FAFCF7] p-2 ring-1 ring-[#123D2C]/10" data-agenda-pdf data-agenda-calendar="tucxa">
      <CalendarDisplayToolbar year={year} onChangeDisplay={onChangeDisplay} />
      {display === "monthly" && <p className="mb-2 text-center text-sm font-black text-[#123D2C]">{MONTHS_PT[month]} de {year}</p>}
      <AnnualGrid events={events} year={year} toneFor={umbandaTone} variant="umbanda" onSelectDay={onSelectDay}
        visibleMonths={display === "monthly" ? [month] : undefined} showJointGroupDays />
      <ActivityLegend mode="tucxa" events={events} year={year} month={display === "monthly" ? month : undefined} onOpenDetails={onShowDetails} />
    </section>
  );
}

function OthersCalendar({ events, year, onSelectDay, display = "annual", month = 0, onChangeDisplay, onShowDetails }: FocusedCalendarProps) {
  return (
    <section className="overflow-hidden rounded-3xl bg-[#FAFCF7] p-2 ring-1 ring-[#123D2C]/10" data-agenda-pdf data-agenda-calendar="others">
      <CalendarDisplayToolbar year={year} onChangeDisplay={onChangeDisplay} />
      {display === "monthly" && <p className="mb-2 text-center text-sm font-black text-[#123D2C]">{MONTHS_PT[month]} de {year}</p>}
      <AnnualGrid events={events} year={year} toneFor={otherAgendaTone} variant="umbanda" onSelectDay={onSelectDay}
        visibleMonths={display === "monthly" ? [month] : undefined} />
      <ActivityLegend mode="others" events={events} year={year} onOpenDetails={onShowDetails} />
      {!onShowDetails && <div className="mt-3"><AgendaResponsibleList events={events} year={year} /></div>}
      {events.length === 0 && <p className="mt-3 text-center text-xs font-semibold text-[#526954]">Nenhuma outra atividade aprovada para {year}.</p>}
    </section>
  );
}

function EventsCalendar({ events, year, onSelectDay }: { events: AnnualCalendarEvent[]; year: number; onSelectDay?: (isoDate: string, events: AnnualCalendarEvent[]) => void }) {
  const yearEvents = useMemo(
    () => [...events].filter((event) => eventDateOnly(event.startsAt).startsWith(`${year}-`)).sort((a, b) => (a.startsAt ?? "").localeCompare(b.startsAt ?? "")),
    [events, year],
  );

  return (
    <section className="relative overflow-hidden rounded-3xl bg-[#FBFAF7] px-4 pb-5 pt-6 ring-1 ring-[#B78993]/20 sm:px-10 sm:pb-8 sm:pt-9" data-agenda-pdf>
      <Image src={`${assetRoot}/eventos-floral-top-left.webp`} alt="" width={290} height={320} className="pointer-events-none absolute left-0 top-0 w-[26%] max-w-56 opacity-90" />
      <Image src={`${assetRoot}/eventos-floral-top-right.webp`} alt="" width={310} height={335} className="pointer-events-none absolute right-0 top-0 w-[28%] max-w-60 opacity-90" />
      <Image src={`${assetRoot}/eventos-floral-bottom-left.webp`} alt="" width={275} height={295} className="pointer-events-none absolute bottom-0 left-0 w-[25%] max-w-52 opacity-90" />
      <Image src={`${assetRoot}/eventos-floral-bottom-right.webp`} alt="" width={305} height={300} className="pointer-events-none absolute bottom-0 right-0 w-[27%] max-w-56 opacity-90" />
      <div className="relative z-10 mx-auto max-w-4xl">
        <div className="mx-auto mb-5 flex aspect-square w-32 items-center justify-center rounded-full border-2 border-[#77706E] text-center sm:w-48">
          <div className="flex h-[90%] w-[90%] items-center justify-center rounded-full border border-[#77706E] px-2 font-serif text-base leading-tight text-[#A9828D] sm:text-2xl">
            Calendário<br />Evento Tucxa<br />{year}
          </div>
        </div>
        <AnnualGrid events={yearEvents} year={year} toneFor={socialTone} variant="events" onSelectDay={onSelectDay} />
        <div className="mx-auto mt-4 max-w-sm rounded-2xl bg-white/80 p-3 text-[0.58rem] font-bold uppercase leading-5 text-[#4F4B4B] ring-1 ring-[#B78993]/20 sm:text-xs">
          {yearEvents.length > 0 ? yearEvents.map((event) => (
            <p key={event.id} className={isInactive(event) ? "line-through opacity-60" : ""}>
              {eventDateOnly(event.startsAt).slice(8, 10)}/{eventDateOnly(event.startsAt).slice(5, 7)} - {event.title}
            </p>
          )) : <p>Nenhum evento da coleção Eventos do TUCXA cadastrado para {year}.</p>}
        </div>
      </div>
    </section>
  );
}

function SementinhaCalendar({ events, year, onSelectDay }: { events: AnnualCalendarEvent[]; year: number; onSelectDay?: (isoDate: string, events: AnnualCalendarEvent[]) => void }) {
  return (
    <section className="relative overflow-hidden rounded-3xl bg-[#FFFDF8] px-2 pb-3 pt-2 ring-1 ring-[#A7C494]/30 sm:px-6 sm:pb-5 sm:pt-4" data-agenda-pdf>
      <Image src={`${assetRoot}/sementinha-floral-top-left.webp`} alt="" width={340} height={185} className="pointer-events-none absolute left-0 top-0 w-[30%] max-w-72 opacity-55" />
      <Image src={`${assetRoot}/sementinha-floral-top-right.webp`} alt="" width={355} height={190} className="pointer-events-none absolute right-0 top-0 w-[31%] max-w-72 opacity-55" />
      <div className="relative z-10">
        <h2 className="mb-2 text-center text-base font-light uppercase leading-tight tracking-wide text-[#676767] sm:mb-3 sm:text-3xl">Calendário Sementinha {year}</h2>
        <AnnualGrid events={events} year={year} toneFor={sementinhaTone} variant="sementinha" onSelectDay={onSelectDay} />
        <div className="mt-3 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-[0.58rem] font-bold text-[#5D625E] sm:mt-4 sm:text-sm">
          {sementinhaLegend.map((item) => (
            <span key={item.key} className="flex items-center gap-2">
              <span className="h-4 w-4 rounded" style={{ backgroundColor: item.color }} />
              {item.label}
            </span>
          ))}
        </div>
        <div className="mt-2 grid grid-cols-[1fr_auto] items-end gap-2 sm:mt-3">
          <p className="text-center text-[0.58rem] font-semibold text-[#666] sm:text-sm">“A Caridade é uma semente que germina no coração”</p>
          <Image src={`${assetRoot}/sementinha-logo.webp`} alt="Sementinha Tucxa" width={200} height={220} className="w-20 sm:w-28" />
        </div>
      </div>
    </section>
  );
}

function MineCalendar({ events, year, onSelectDay }: { events: AnnualCalendarEvent[]; year: number; onSelectDay?: (isoDate: string, events: AnnualCalendarEvent[]) => void }) {
  return (
    <section className="overflow-hidden rounded-3xl bg-gradient-to-b from-[#EDF5EB] to-white p-3 ring-1 ring-[#123D2C]/10 sm:p-6" data-agenda-pdf>
      <div className="mb-3 text-center">
        <h2 className="text-2xl font-black text-[#123D2C]">Minhas Atividades - {year}</h2>
        <p className="mt-1 text-xs font-semibold text-slate-600">Somente atividades relacionadas ao seu grupo, funções e vínculos.</p>
      </div>
      <AnnualGrid events={events} year={year} toneFor={mineTone} variant="mine" onSelectDay={onSelectDay} />
      {events.length === 0 && <p className="mt-4 rounded-2xl bg-white p-4 text-center text-sm font-bold text-slate-500 ring-1 ring-[#123D2C]/10">Nenhuma atividade vinculada ao seu cadastro neste ano.</p>}
    </section>
  );
}

/** Mesma compatibilidade de nomes legados do filtro publico (Social / Comunidade). */
function calendarClassificationKey(value: string) {
  const key = normalize(value).replace(/[^a-z0-9]+/g, "");
  if (key.startsWith("social") || key === "comunidade") return "social";
  if (key === "evento") return "eventos";
  return key;
}

/** As legendas usam exatamente as cores homologadas do calendario; uma classificacao por vez no celular. */
export function AgendaUnifiedLegend({ classification, label }: { classification?: string | null; label?: string }) {
  type LegendItem = { label: string; color: string; text: string };
  const umbanda: LegendItem[] = [
    ...activityLegend.slice(0, 5),
    { label: "Reuniões", color: UMBANDA_TONES.meetings.background, text: UMBANDA_TONES.meetings.text },
    { label: "Mutirões", color: UMBANDA_TONES.workParties.background, text: UMBANDA_TONES.workParties.text },
    { label: "Férias / recesso", color: UMBANDA_TONES.vacation.background, text: UMBANDA_TONES.vacation.text },
  ];
  const eventos: LegendItem[] = [
    ...featuredOtherActivities.map((item) => ({ label: item.label, color: item.background, text: item.text })),
    { label: "Outros eventos", color: "#EDC68F", text: "#58351C" },
  ];
  const demais: LegendItem[] = [
    { label: "Social / comunidade", color: "#E7D9F1", text: "#43245C" },
    { label: "Cursos / estudos", color: "#71C7BA", text: "#103D36" },
    ...sementinhaLegend.map((item) => ({ label: `Sementinha · ${item.label}`, color: item.color, text: "#243129" })),
    { label: "Outros", color: "#EDC68F", text: "#58351C" },
  ];
  const sections: Array<{ title: string; items: LegendItem[] }> = classification == null ? [
    { title: "Umbanda", items: umbanda },
    { title: "Eventos", items: eventos },
    { title: "Demais calendários", items: demais },
  ] : (() => {
    const key = calendarClassificationKey(classification);
    if (key === "umbanda") return [{ title: label || "Umbanda", items: umbanda }];
    if (key === "eventos") return [{ title: label || "Eventos", items: eventos }];
    if (key === "social") return [{ title: label || "Social / comunidade", items: demais.slice(0, 1) }];
    if (key.includes("estudo")) return [{ title: label || "Estudos", items: demais.slice(1, 2) }];
    if (key.includes("sementinha")) return [{ title: label || "Sementinha", items: demais.slice(2, -1) }];
    return [{ title: label || classification, items: demais.slice(-1) }];
  })();

  return (
    <div className="grid gap-4" aria-label={classification ? `Legenda de ${label || classification}` : "Cores das atividades da Agenda Viva"}>
      <p className="text-xs font-semibold leading-5 text-[#395542]">
        {classification ? "Cores correspondentes ao calendário selecionado." : "As cores identificam as atividades no calendário. Quando houver mais de uma atividade no mesmo dia, poderão aparecer duas ou mais cores."}
      </p>
      {sections.map((section) => (
        <section key={section.title} className="rounded-2xl border border-[#DCE8DF] bg-white p-3">
          <h3 className="mb-2 text-sm font-black text-[#123D2C]">{section.title}</h3>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {section.items.map((item) => (
              <div key={`${section.title}-${item.label}`} className="rounded-xl px-3 py-2 text-center text-xs font-bold sm:text-sm"
                style={{ backgroundColor: item.color, color: item.text }}>
                {item.label}
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

/** Preserva as cores homologadas de Umbanda, Eventos e demais classificacoes. */
function unifiedTone(event: AnnualCalendarEvent): CalendarTone {
  const override=appearance(event);
  if(override)return override;
  const classification = normalize(event.classification).replace(/[^a-z0-9]+/g, "");
  if (classification === "umbanda") return umbandaTone(event);
  if (classification === "eventos" || classification === "evento") return otherAgendaTone(event);
  if (classification.includes("sementinha")) return sementinhaTone(event);
  if (classification.startsWith("social") || classification.includes("comunidade")) return otherAgendaTone(event);
  if (classification.includes("estudo")) return { background: "#71C7BA", border: "#319C8D", text: "#103D36" };
  return otherAgendaTone(event);
}

function IntegratedCalendar({
  events,
  year,
  onSelectDay,
  visibleMonths,
  minDate,
  allowEmptyDaySelection,
  title,
  subtitle,
  emptyMessage,
  onlyEventDays = false,
  classificationOptions = [],
  selectedClassifications = null,
  onToggleClassification,
  onSelectAllClassifications,
  onDeselectAllClassifications,
  onOpenLegend,
  onOpenClassificationLegend,
  onChangeMonth,
  filtersUpdating = false,
  pendingClassification = null,
  bulkSelectionPreparing = null,
  showTitle = true,
}: {
  events: AnnualCalendarEvent[];
  year: number;
  onSelectDay?: (isoDate: string, events: AnnualCalendarEvent[]) => void;
  visibleMonths?: number[];
  minDate?: string;
  allowEmptyDaySelection?: boolean;
  title?: string;
  subtitle?: string;
  emptyMessage?: string;
  onlyEventDays?: boolean;
  classificationOptions?: Array<{ value: string; label: string }>;
  selectedClassifications?: string[] | null;
  onToggleClassification?: (value: string) => void;
  onSelectAllClassifications?: () => void;
  onDeselectAllClassifications?: () => void;
  onOpenLegend?: () => void;
  onOpenClassificationLegend?: (value: string) => void;
  onChangeMonth?: (next: number) => void;
  filtersUpdating?: boolean;
  pendingClassification?: string | null;
  bulkSelectionPreparing?: "select" | "deselect" | null;
  showTitle?: boolean;
}) {
  return (
    <section className="overflow-visible rounded-3xl bg-gradient-to-b from-[#EDF5EB] to-white p-2 ring-1 ring-[#123D2C]/10 sm:p-4" data-agenda-pdf data-agenda-calendar="all">
      {showTitle && (
        <div className="mb-2 text-center">
          <h2 className="text-base font-black text-[#123D2C]">{title || `Agenda Viva do TUCXA - ${year}`}</h2>
          {subtitle && <p className="mt-1 text-xs font-semibold text-slate-600">{subtitle}</p>}
        </div>
      )}
      <div data-av28-guide>
      {events.some(e => normalize(e.classification) === "umbanda") && <ThursdayKey />}
      <p className="agenda-no-print mb-2 rounded-lg bg-white/80 px-2 py-1.5 text-center text-[0.68rem] font-semibold text-[#355743] ring-1 ring-[#DCE8DF]" role="note">
        Toque na data para detalhes
      </p>
      </div>
      <AnnualGrid
        events={events}
        year={year}
        toneFor={unifiedTone}
        variant="umbanda"
        onSelectDay={onSelectDay}
        visibleMonths={visibleMonths}
        minDate={minDate}
        allowEmptyDaySelection={allowEmptyDaySelection}
        onlyEventDays={onlyEventDays}
        showJointGroupDays
        onChangeMonth={onChangeMonth}
      />
      {year < 2027 ? (
        <div className="mt-2 flex flex-wrap gap-1.5 rounded-xl bg-white px-2 py-2 text-xs font-semibold text-[#123D2C] ring-1 ring-[#DCE8DF]" aria-label="Classificações exibidas">
          <strong className="mr-1">Classificações:</strong>
          {classificationOptions.length ? classificationOptions.map((item) => (
            <span key={item.value} className="rounded-full border border-[#B6D0BC] bg-[#E9F2E7] px-2 py-0.5">{item.label}</span>
          )) : <span>Nenhuma selecionada</span>}
        </div>
      ) : (
      <div className="mt-2 rounded-xl bg-white px-2 py-2 text-xs font-semibold text-[#123D2C] ring-1 ring-[#DCE8DF]" aria-label="Calendários disponíveis">
        <div className="mb-2 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-1">
          <div className="group relative flex min-w-0 items-center">
            <button type="button" onClick={onOpenLegend} title="Abrir a legenda de cores da Agenda Viva"
              aria-label="Calendários e legendas: ver as cores das atividades"
              className="max-w-full whitespace-nowrap rounded-full bg-[#F1F6F1] px-1.5 py-1 text-[0.5rem] font-bold tracking-tight text-[#123D2C] ring-1 ring-[#B6D0BC] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#123D2C] min-[360px]:px-2 min-[360px]:text-[0.6rem] sm:text-[0.65rem]">
              Calendários/legendas
            </button>
            <div className="pointer-events-none absolute bottom-full left-0 z-30 mb-2 hidden max-h-64 w-[min(85vw,18rem)] overflow-y-auto rounded-xl border border-[#B6D0BC] bg-white p-2 shadow-xl group-hover:block group-focus-within:block" role="tooltip">
              <p className="mb-1 text-[0.65rem] font-bold">Cores das atividades (toque para abrir)</p>
              <div className="grid grid-cols-2 gap-1">
                {activityLegend.slice(0, 5).map((item) => <span key={item.label} className="rounded-md px-1.5 py-1 text-[0.55rem] font-bold" style={{ background: item.color, color: item.text }}>{item.label}</span>)}
                {featuredOtherActivities.map((item) => <span key={item.key} className="rounded-md px-1.5 py-1 text-[0.55rem] font-bold" style={{ background: item.background, color: item.text }}>{item.label}</span>)}
                <span className="rounded-md bg-[#A8E2F3] px-1.5 py-1 text-[0.55rem] font-bold text-[#12485B]">Férias/recesso</span>
              </div>
            </div>
          </div>
          {(onSelectAllClassifications || onDeselectAllClassifications) && (
            <div className="flex shrink-0 items-center justify-end gap-1" role="group" aria-label="Seleção rápida dos calendários">
              {onDeselectAllClassifications && (
                <button type="button" onClick={onDeselectAllClassifications} disabled={filtersUpdating}
                  aria-busy={bulkSelectionPreparing === "deselect"}
                  className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-white px-1.5 py-1 text-[0.5rem] font-bold tracking-tight text-[#123D2C] ring-1 ring-[#B6D0BC] disabled:cursor-wait disabled:opacity-65 min-[360px]:px-2 min-[360px]:text-[0.6rem] sm:text-[0.65rem]">
                  {bulkSelectionPreparing === "deselect" && <span aria-hidden="true" className="inline-block h-2 w-2 animate-spin rounded-full border-2 border-current border-t-transparent" />}
                  Desmarcar todos
                </button>
              )}
              {onSelectAllClassifications && (
                <button type="button" onClick={onSelectAllClassifications} disabled={filtersUpdating}
                  aria-busy={bulkSelectionPreparing === "select"}
                  className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[#E9F2E7] px-1.5 py-1 text-[0.5rem] font-bold tracking-tight text-[#123D2C] ring-1 ring-[#B6D0BC] disabled:cursor-wait disabled:opacity-65 min-[360px]:px-2 min-[360px]:text-[0.6rem] sm:text-[0.65rem]">
                  {bulkSelectionPreparing === "select" && <span aria-hidden="true" className="inline-block h-2 w-2 animate-spin rounded-full border-2 border-current border-t-transparent" />}
                  Marcar todos
                </button>
              )}
            </div>
          )}
        </div>
        <p className="agenda-no-print mb-2 rounded-lg bg-[#F1F6F1] px-2 py-1.5 text-[0.62rem] font-medium leading-snug text-[#355743]" aria-label="Orientações para selecionar calendários">
          Toque no ✓ para mostrar ou ocultar os eventos de um calendário. Toque no nome para consultar a legenda de cores.
        </p>
        <p className="agenda-no-print text-[0.6rem] font-semibold text-[#355743]" role="status" aria-live="polite" aria-atomic="true">
          {filtersUpdating ? "Atualizando calendários..." : ""}
        </p>
        <div className="grid grid-cols-3 gap-1.5 sm:gap-2" aria-label="Selecionar calendários por classificação" aria-busy={filtersUpdating}>
          {classificationOptions.length ? [...classificationOptions]
            .sort((a, b) => Number(calendarClassificationKey(a.value) === "umbanda") - Number(calendarClassificationKey(b.value) === "umbanda"))
            .map((item) => {
              const isSelected = selectedClassifications === null ||
                selectedClassifications.some((selected) => calendarClassificationKey(selected) === calendarClassificationKey(item.value));
              const updatingThisItem = filtersUpdating && Boolean(pendingClassification) &&
                calendarClassificationKey(pendingClassification ?? "") === calendarClassificationKey(item.value);
              const chipClass = `flex min-h-8 min-w-0 w-full items-stretch overflow-hidden rounded-lg border text-[0.55rem] font-bold leading-tight transition sm:text-[0.65rem] ${
                isSelected
                  ? "border-[#9EBCA5] bg-[#E9F2E7] text-[#123D2C]"
                  : "border-[#CAD6CE] bg-[#F7F9F7] text-[#58685D]"
              }`;
              return onToggleClassification ? (
                <div key={item.value} className={chipClass}>
                  <button type="button" aria-pressed={isSelected} aria-busy={Boolean(updatingThisItem)}
                    onClick={() => onToggleClassification(item.value)} disabled={filtersUpdating}
                    className="flex w-6 shrink-0 items-center justify-center border-r border-[#B6D0BC]/60 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-wait"
                    aria-label={`${isSelected ? "Ocultar" : "Exibir"} eventos do calendário ${item.label}`}
                    title={`${isSelected ? "Ocultar" : "Exibir"} eventos de ${item.label}`}>
                    {updatingThisItem ? (
                      <span aria-hidden="true" className="inline-block h-3 w-3 animate-spin rounded-full border-2 border-[#123D2C] border-t-transparent" />
                    ) : isSelected ? "✓" : "○"}
                  </button>
                  <button type="button" onClick={() => onOpenClassificationLegend?.(item.value)}
                    disabled={!onOpenClassificationLegend}
                    className="min-w-0 flex-1 px-0.5 py-1 text-center [overflow-wrap:anywhere] focus-visible:outline-2 focus-visible:outline-offset-2 sm:px-1"
                    aria-label={`Ver a legenda de cores de ${item.label}`}
                    title={`Ver legenda de cores de ${item.label}`}>
                    {item.label}
                  </button>
                </div>
              ) : (
                <span key={item.value} className={`${chipClass} items-center justify-center px-1 py-1 text-center [overflow-wrap:anywhere]`}>{item.label}</span>
              );
            }) : <span className="col-span-3">Nenhum calendário cadastrado</span>}
        </div>
      </div>
      )}
      {events.length === 0 && (
        <p className="mt-3 rounded-2xl bg-white p-3 text-center text-sm font-bold text-slate-500 ring-1 ring-[#123D2C]/10">
          {emptyMessage || "Nenhum evento aprovado nas classificações selecionadas."}
        </p>
      )}
    </section>
  );
}

export function AnnualCalendarView({
  mode,
  events,
  year,
  onSelectDay,
  visibleMonths,
  minDate,
  allowEmptyDaySelection = false,
  title,
  subtitle,
  emptyMessage,
  onlyEventDays = false,
  display = "annual",
  month = 0,
  onChangeDisplay,
  onChangeMonth,
  onShowDetails,
  classificationOptions,
  selectedClassifications,
  onToggleClassification,
  onSelectAllClassifications,
  onDeselectAllClassifications,
  onOpenLegend,
  onOpenClassificationLegend,
  filtersUpdating,
  pendingClassification,
  bulkSelectionPreparing,
  showTitle,
}: {
  mode: AnnualCalendarMode;
  events: AnnualCalendarEvent[];
  year: number;
  onSelectDay?: (isoDate: string, events: AnnualCalendarEvent[]) => void;
  visibleMonths?: number[];
  minDate?: string;
  allowEmptyDaySelection?: boolean;
  title?: string;
  subtitle?: string;
  emptyMessage?: string;
  onlyEventDays?: boolean;
  display?: AgendaCalendarDisplay;
  month?: number;
  onChangeDisplay?: (next: AgendaCalendarDisplay) => void;
  onChangeMonth?: (next: number) => void;
  onShowDetails?: () => void;
  classificationOptions?: Array<{ value: string; label: string }>;
  selectedClassifications?: string[] | null;
  onToggleClassification?: (value: string) => void;
  onSelectAllClassifications?: () => void;
  onDeselectAllClassifications?: () => void;
  onOpenLegend?: () => void;
  onOpenClassificationLegend?: (value: string) => void;
  filtersUpdating?: boolean;
  pendingClassification?: string | null;
  bulkSelectionPreparing?: "select" | "deselect" | null;
  showTitle?: boolean;
}) {
  if (mode === "others") return <OthersCalendar events={events} year={year} onSelectDay={onSelectDay} display={display} month={month} onChangeDisplay={onChangeDisplay} onChangeMonth={onChangeMonth} onShowDetails={onShowDetails} />;
  if (mode === "events") return <EventsCalendar events={events} year={year} onSelectDay={onSelectDay} />;
  if (mode === "sementinha") return <SementinhaCalendar events={events} year={year} onSelectDay={onSelectDay} />;
  if (mode === "mine") return <MineCalendar events={events} year={year} onSelectDay={onSelectDay} />;
  if (mode === "all") {
    return (
      <IntegratedCalendar
        events={events}
        year={year}
        onSelectDay={onSelectDay}
        visibleMonths={visibleMonths}
        minDate={minDate}
        allowEmptyDaySelection={allowEmptyDaySelection}
        title={title}
        subtitle={subtitle}
        emptyMessage={emptyMessage}
        onlyEventDays={onlyEventDays}
        classificationOptions={classificationOptions}
        selectedClassifications={selectedClassifications}
        onToggleClassification={onToggleClassification}
        onSelectAllClassifications={onSelectAllClassifications}
        onDeselectAllClassifications={onDeselectAllClassifications}
        onOpenLegend={onOpenLegend}
        onOpenClassificationLegend={onOpenClassificationLegend}
        onChangeMonth={onChangeMonth}
        filtersUpdating={filtersUpdating}
        pendingClassification={pendingClassification}
        bulkSelectionPreparing={bulkSelectionPreparing}
        showTitle={showTitle}
      />
    );
  }
  return <TucxaCalendar events={events} year={year} onSelectDay={onSelectDay} display={display} month={month} onChangeDisplay={onChangeDisplay} onChangeMonth={onChangeMonth} onShowDetails={onShowDetails} />;
}
