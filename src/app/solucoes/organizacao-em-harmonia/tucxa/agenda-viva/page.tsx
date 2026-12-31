"use client";

import { customTone, eventColor } from "@/lib/organizacao-em-harmonia/av29";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition, type ReactNode, type TouchEvent } from "react";
import { createPortal, flushSync } from "react-dom";
import { TucxaPublicHeader } from "@/components/organizacao-em-harmonia/tucxa-public-header";
import { instantToSaoPauloDateIso, saoPauloDateIso } from "@/lib/organizacao-em-harmonia/sao-paulo-date";
import {
  AnnualCalendarView,
  AgendaImportantDates,
  AgendaResponsibleList,
  AgendaUnifiedLegend,
  type AgendaCalendarDisplay,
  type AnnualCalendarEvent,
  type AnnualCalendarMode,
} from "@/components/organizacao-em-harmonia/annual-calendar-modal";

type AgendaEvent = {
  exceptionReason?: string;
  id: string;
  title: string;
  status: string;
  eventType: string;
  eventTypeLabel: string;
  classification: string;
  eventCollection: string;
  calendarColorKey: string;
  calendarHex?: string;
  eventSubtype: string;
  audience: string;
  responsiblePersonId: string;
  responsiblePersonName: string;
  associatedToCurrentPerson: boolean;
  startsAt: string | null;
  endsAt: string | null;
  dateLabel: string;
  timeLabel: string;
  locationLabel: string;
  recurrenceLabel: string;
  notes: string;
  continuesDuringVacation?: boolean;
  agendaImportantDate?: boolean;
};

type FilterOption = {
  value: string;
  label: string;
};

type CalendarView = "schedule" | "day" | "threeDays" | "week" | "month" | "year";

type PeriodMode = "future" | "all";
type CalendarMode = AnnualCalendarMode | "interactive";

type AgendaPreferences = {
  defaultView?: CalendarView;
  periodMode?: PeriodMode;
  eventTypes?: string[];
  classification?: string;
  audience?: string;
  responsible?: string;
  startDate?: string;
  endDate?: string;
  showAnnualGuide?: boolean;
  calendarMode?: CalendarMode;
  calendarClassifications?: string[] | null;
};

type AgendaPayload = {
  ok?: boolean;
  events?: AgendaEvent[];
  annualCalendarEvents?: AgendaEvent[];
  exceptionNotices?: AgendaEvent[];
  agendaPreferences?: AgendaPreferences;
  filters?: {
    eventTypes?: FilterOption[];
    classifications?: string[];
    classificationOptions?: FilterOption[];
    audiences?: string[];
    responsiblePeople?: FilterOption[];
  };
  currentPerson?: {
    fullName?: string;
  };
  error?: string;
};

type CalendarDay = {
  isoDate: string;
  dayNumber: number;
  month: number;
  year: number;
  outsideMonth: boolean;
  isToday: boolean;
  events: AgendaEvent[];
};

type TouchPoint = {
  x: number;
  y: number;
};

type EventTone = {
  background: string;
  border: string;
  text: string;
  soft: string;
};

const todayIso = saoPauloDateIso();
// A Agenda Viva publica apresenta somente calendarios a partir de 2027.
const MIN_PUBLIC_CALENDAR_YEAR = 2027;
const saoPauloTimeZone = "America/Sao_Paulo";
const weekDayLabels = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const compactWeekDayLabels = ["D", "S", "T", "Q", "Q", "S", "S"];
const calendarViews: { value: CalendarView; label: string; description: string }[] = [
  { value: "schedule", label: "Agenda", description: "Lista objetiva" },
  { value: "day", label: "Dia", description: "Um dia" },
  { value: "threeDays", label: "3 dias", description: "Comparar próximos dias" },
  { value: "week", label: "Semana", description: "Visão semanal" },
  { value: "month", label: "Mês", description: "Grade mensal" },
  { value: "year", label: "Ano", description: "Calendário anual" },
];

const PUBLIC_PREFERENCES_KEY = "oh:tucxa:agenda-viva:public-preferences";

const calendarModeOptions: Array<{ value: CalendarMode; label: string; description: string }> = [
  { value: "all", label: "Agenda Viva do TUCXA", description: "Um único calendário com todas as classificações e filtros combináveis" },
];

const eventTones: EventTone[] = [
  { background: "#2563EB", border: "#1D4ED8", text: "#FFFFFF", soft: "#DBEAFE" },
  { background: "#F97316", border: "#EA580C", text: "#FFFFFF", soft: "#FFEDD5" },
  { background: "#16A34A", border: "#15803D", text: "#FFFFFF", soft: "#DCFCE7" },
  { background: "#9333EA", border: "#7E22CE", text: "#FFFFFF", soft: "#F3E8FF" },
  { background: "#DC2626", border: "#B91C1C", text: "#FFFFFF", soft: "#FEE2E2" },
  { background: "#0F766E", border: "#0F5F59", text: "#FFFFFF", soft: "#CCFBF1" },
  { background: "#BE185D", border: "#9D174D", text: "#FFFFFF", soft: "#FCE7F3" },
  { background: "#CA8A04", border: "#A16207", text: "#FFFFFF", soft: "#FEF3C7" },
];

const tucxaLegendTones: Array<{ label: string; keywords: string[]; tone: EventTone }> = [
  { label: "Grupo Segunda-feira", keywords: ["segunda", "segunda-feira", "filhos de fora segunda"], tone: { background: "#F5B7B1", border: "#D9827B", text: "#1F2937", soft: "#FCE3E0" } },
  { label: "Grupo Terça-feira", keywords: ["terca", "terça", "terça-feira", "filhos de fora terca"], tone: { background: "#B8D8F1", border: "#6BAED6", text: "#123D2C", soft: "#E4F1FB" } },
  { label: "Tratamento espiritual", keywords: ["tratamento", "transformacao", "transformação", "quarta"], tone: { background: "#CDE8CC", border: "#80B97F", text: "#123D2C", soft: "#EAF7E8" } },
  { label: "Grupo 1", keywords: ["grupo 1", "grupo-1"], tone: { background: "#6EA87A", border: "#2F6B43", text: "#FFFFFF", soft: "#DDEDDD" } },
  { label: "Grupo 2", keywords: ["grupo 2", "grupo-2"], tone: { background: "#4EA3D8", border: "#2477A8", text: "#FFFFFF", soft: "#D9EEF9" } },
  { label: "Férias/recesso", keywords: ["ferias", "férias", "recesso"], tone: { background: "#A8E2F3", border: "#3997B3", text: "#12485B", soft: "#E3F6FC" } },
  { label: "Mutirão/limpeza", keywords: ["mutirao", "mutirão", "limpeza"], tone: { background: "#F8D789", border: "#D6A531", text: "#3B2F11", soft: "#FFF2CF" } },
  { label: "Encerramento", keywords: ["encerramento"], tone: { background: "#E9DFCB", border: "#BFAE8F", text: "#3B2F11", soft: "#F6EFE2" } },
];


function normalize(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}


function canonicalTaxonomy(value: string) {
  return normalize(value).replace(/[^a-z0-9]+/g, "");
}

function isEventosDoTucxa(event: AgendaEvent) {
  const collectionCandidates = [
    event.eventCollection,
    event.calendarColorKey,
    event.eventType,
    event.eventTypeLabel,
  ].map(canonicalTaxonomy);

  if (collectionCandidates.some((value) => [
    "eventosdotucxa",
    "eventostucxa",
    "eventotucxa",
    "calendariofisicotucxa2026",
  ].includes(value))) {
    return true;
  }

  // Compatibilidade para cadastros antigos que ainda não possuem coleção.
  if (canonicalTaxonomy(event.eventCollection)) return false;
  const classification = canonicalTaxonomy(event.classification);
  return ["social", "socialcomunidade", "comunidade", "eventosocial", "eventossociais"].includes(classification)
    || classification.startsWith("social");
}

function hasClassification(event: AgendaEvent, expected: "umbanda" | "social" | "sementinha") {
  const classification = canonicalTaxonomy(event.classification);
  if (expected === "umbanda") return classification === "umbanda";
  if (expected === "sementinha") return classification.includes("sementinha");
  return isEventosDoTucxa(event);
}

function publicClassificationKey(value: string): string {
  const key = canonicalTaxonomy(value);
  if (key.startsWith("social") || key === "comunidade") return "social";
  if (key === "evento") return "eventos";
  return key;
}

function matchesClassification(event: AgendaEvent, selected: string[]) {
  const actual = publicClassificationKey(event.classification);
  return selected.some((value) => publicClassificationKey(value) === actual);
}

function isAppointmentEvent(event: AgendaEvent) {
  return canonicalTaxonomy(event.eventType) === "agendamento"
    || canonicalTaxonomy(event.eventSubtype) === "appointment"
    || event.id.startsWith("appointment:");
}



function dateFromIso(value: string) {
  const [year = "", month = "", day = ""] = value.split("-");
  const parsedYear = Number(year);
  const parsedMonth = Number(month);
  const parsedDay = Number(day);
  if (!Number.isFinite(parsedYear) || !Number.isFinite(parsedMonth) || !Number.isFinite(parsedDay)) return new Date();
  return new Date(Date.UTC(parsedYear, parsedMonth - 1, parsedDay, 12));
}

function toIsoDate(date: Date) {
  return date.toISOString().slice(0, 10);
}

function startOfDay(date: Date) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), 12));
}

function addDays(date: Date, amount: number) {
  const next = new Date(date);
  next.setUTCDate(next.getUTCDate() + amount);
  return next;
}

function addMonths(date: Date, amount: number) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + amount, 1, 12));
}

function addYears(date: Date, amount: number) {
  return new Date(Date.UTC(date.getUTCFullYear() + amount, date.getUTCMonth(), 1, 12));
}

function startOfWeek(date: Date) {
  const base = startOfDay(date);
  base.setUTCDate(base.getUTCDate() - base.getUTCDay());
  return base;
}

function eventDateOnly(value: string | null) {
  return instantToSaoPauloDateIso(value);
}

function eventStartDate(event: AgendaEvent) {
  const isoDate = eventDateOnly(event.startsAt);
  return isoDate ? dateFromIso(isoDate) : null;
}

function eventStartHour(event: AgendaEvent) {
  if (!event.startsAt) return null;
  const date = new Date(event.startsAt);
  if (Number.isNaN(date.getTime())) return null;
  const hourText = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", hour12: false, timeZone: saoPauloTimeZone }).format(date);
  const parsed = Number(hourText);
  return Number.isFinite(parsed) ? parsed : null;
}

function eventEndHour(event: AgendaEvent) {
  if (!event.endsAt) return eventStartHour(event);
  const date = new Date(event.endsAt);
  if (Number.isNaN(date.getTime())) return eventStartHour(event);
  const hourText = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", hour12: false, timeZone: saoPauloTimeZone }).format(date);
  const parsed = Number(hourText);
  return Number.isFinite(parsed) ? parsed : eventStartHour(event);
}

function eventDurationHours(event: AgendaEvent) {
  const start = eventStartHour(event);
  const end = eventEndHour(event);
  if (start === null || end === null || end <= start) return 1;
  return Math.min(Math.max(end - start, 1), 4);
}

function longDateLabel(date: Date) {
  const label = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "2-digit", month: "long", year: "numeric", timeZone: "UTC" }).format(date);
  return label.charAt(0).toLocaleUpperCase("pt-BR") + label.slice(1);
}

function monthTitle(date: Date) {
  const label = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(date);
  return label.charAt(0).toLocaleUpperCase("pt-BR") + label.slice(1);
}


function statusIsDone(status: string) {
  const normalized = normalize(status);
  return normalized.includes("conclu") || normalized.includes("realiz") || normalized.includes("finaliz");
}

function eventTone(event: AgendaEvent) {
  if (event.exceptionReason) return { background: "#B45309", soft: "#FFF1D8", border: "#B45309", text: "#78350F", label: "Não ocorre" };
  const override=customTone(eventColor({calendarHex:event.calendarHex},eventDateOnly(event.startsAt),event.title));
  if(override)return {...override,label:event.title};
  const search = normalize(`${event.title} ${event.eventType} ${event.eventTypeLabel} ${event.classification}`);
  const matched = tucxaLegendTones.find((item) => item.keywords.some((keyword) => search.includes(normalize(keyword))));
  if (matched) return matched.tone;

  const key = `${event.eventType}-${event.classification}-${event.audience}`;
  const index = Array.from(key).reduce((total, char) => total + char.charCodeAt(0), 0) % eventTones.length;
  return eventTones[index] ?? eventTones[0];
}

function TucxaLegend() {
  const legendRows = [
    { kind: "section", label: "Atendimento\nFilhos de Fora" },
    { kind: "tone", label: "Grupo Segunda-Feira", tone: tucxaLegendTones[0]?.tone },
    { kind: "tone", label: "Grupo Terça-Feira", tone: tucxaLegendTones[1]?.tone },
    { kind: "tone", label: "Tratamento Espiritual", tone: tucxaLegendTones[2]?.tone },
    { kind: "section", label: "Atendimento\nFilhos da Corrente" },
    { kind: "tone", label: "Grupo 1", tone: tucxaLegendTones[3]?.tone },
    { kind: "tone", label: "Grupo 2", tone: tucxaLegendTones[4]?.tone },
    { kind: "note", label: "24/01 - Mutirão de Limpeza" },
    { kind: "note", label: "28/01 e 29/07 de 2027\nCavalinhos e Cambonos\nde segunda, terça e quarta" },
    { kind: "note", label: "20/12 - Encerramento" },
    { kind: "vacation", label: "Períodos de Férias:\nJaneiro até 28\nJulho até 29\na partir de 21 de Dezembro" },
  ];

  return (
    <aside className="grid gap-1 text-center text-[0.42rem] font-black uppercase leading-tight text-[#10251C] sm:text-[0.5rem]">
      {legendRows.map((row, index) => {
        if (row.kind === "section") {
          return (
            <div key={`${row.kind}-${index}`} className="whitespace-pre-line border border-dashed border-[#10251C] bg-[#F6EFD8] px-1 py-1">
              {row.label}
            </div>
          );
        }

        if (row.kind === "tone" && row.tone) {
          return (
            <div key={`${row.kind}-${index}`} className="px-1 py-1" style={{ backgroundColor: row.tone.background, color: row.tone.text === "#FFFFFF" ? "#10251C" : row.tone.text }}>
              {row.label}
            </div>
          );
        }

        if (row.kind === "vacation") {
          return (
            <div key={`${row.kind}-${index}`} className="whitespace-pre-line bg-[#DDEDDD] px-1 py-1 text-[0.38rem] leading-tight">
              {row.label}
            </div>
          );
        }

        return (
          <div key={`${row.kind}-${index}`} className="whitespace-pre-line bg-[#FFF4CF] px-1 py-1 text-[0.38rem] leading-tight">
            {row.label}
          </div>
        );
      })}
    </aside>
  );
}

function AnnualMiniMonth({ events, monthDate, onSelectMonth }: { events: AgendaEvent[]; monthDate: Date; onSelectMonth?: (date: Date) => void }) {
  const days = useMemo(() => buildMonthDays(events, monthDate), [events, monthDate]);

  return (
    <button type="button" onClick={() => onSelectMonth?.(monthDate)} className="rounded-sm bg-white p-0.5 text-left ring-1 ring-[#10251C]/40 transition hover:scale-[1.02]">
      <h3 className="border-b border-[#10251C]/40 bg-[#EDE7DA] py-0.5 text-center text-[0.46rem] font-black uppercase leading-none text-[#10251C] sm:text-[0.55rem]">
        {monthTitle(monthDate).split(" de ")[0]}
      </h3>
      <div className="grid grid-cols-7 text-center text-[0.34rem] font-black leading-none text-[#10251C] sm:text-[0.42rem]">
        {compactWeekDayLabels.map((label, index) => <span key={`${monthDate.toISOString()}-${label}-${index}`} className="py-0.5">{label}</span>)}
      </div>
      <div className="grid grid-cols-7 gap-px text-center">
        {days.map((day, index) => {
          if (day.outsideMonth) return <span key={`${day.isoDate}-${index}`} className="h-3 sm:h-3.5" />;
          const tone = day.events[0] ? eventTone(day.events[0]) : null;
          return (
            <span
              key={`${day.isoDate}-${index}`}
              className="flex h-3 items-center justify-center text-[0.34rem] font-bold leading-none sm:h-3.5 sm:text-[0.42rem]"
              style={{ backgroundColor: tone ? tone.background : "#FFFFFF", color: tone ? tone.text : "#10251C", border: tone ? `1px solid ${tone.border}` : "1px solid #D8D8D8" }}
            >
              {day.dayNumber}
            </span>
          );
        })}
      </div>
    </button>
  );
}

function DynamicAnnualTucxaPoster({ events, year, onSelectMonth }: { events: AgendaEvent[]; year: number; onSelectMonth?: (date: Date) => void }) {
  return (
    <section className="overflow-hidden rounded-3xl bg-white p-2 ring-1 ring-[#123D2C]/10">
      <div className="grid grid-cols-[4.9rem_1fr] gap-2 sm:grid-cols-[6rem_1fr] sm:gap-3">
        <TucxaLegend />
        <div className="min-w-0">
          <h2 className="pb-1 text-center text-base font-black uppercase tracking-[0.18em] text-[#4DA1D5] sm:text-xl">Tucxa - {year}</h2>
          <div className="grid grid-cols-4 gap-1.5 sm:gap-2">
            {Array.from({ length: 12 }, (_, monthIndex) => (
              <AnnualMiniMonth key={monthIndex} events={events} monthDate={new Date(Date.UTC(year, monthIndex, 1, 12))} onSelectMonth={onSelectMonth} />
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

function visiblePeriodStart(view: CalendarView, periodStart: Date) {
  if (view === "week") return startOfWeek(periodStart);
  if (view === "month" || view === "year") return new Date(Date.UTC(periodStart.getUTCFullYear(), periodStart.getUTCMonth(), 1, 12));
  return startOfDay(periodStart);
}

function movePeriod(view: CalendarView, periodStart: Date, direction: -1 | 1) {
  if (view === "year") return addYears(periodStart, direction);
  if (view === "month") return addMonths(periodStart, direction);
  if (view === "week") return addDays(periodStart, 7 * direction);
  if (view === "threeDays") return addDays(periodStart, 3 * direction);
  return addDays(periodStart, direction);
}

function eventsByDate(events: AgendaEvent[]) {
  const grouped = new Map<string, AgendaEvent[]>();
  events.forEach((event) => {
    const date = eventDateOnly(event.startsAt);
    if (!date) return;
    const current = grouped.get(date) ?? [];
    current.push(event);
    grouped.set(date, current);
  });

  grouped.forEach((items) => {
    items.sort((a, b) => (a.startsAt ?? "").localeCompare(b.startsAt ?? ""));
  });

  return grouped;
}

function buildMonthDays(events: AgendaEvent[], baseDate: Date): CalendarDay[] {
  const year = baseDate.getUTCFullYear();
  const month = baseDate.getUTCMonth();
  const firstDay = new Date(Date.UTC(year, month, 1, 12));
  const offset = firstDay.getUTCDay();
  const grouped = eventsByDate(events);

  return Array.from({ length: 42 }, (_, index) => {
    const day = index - offset + 1;
    const date = new Date(Date.UTC(year, month, day, 12));
    const isoDate = toIsoDate(date);
    return {
      isoDate,
      dayNumber: date.getUTCDate(),
      month: date.getUTCMonth(),
      year: date.getUTCFullYear(),
      outsideMonth: date.getUTCMonth() !== month,
      isToday: isoDate === todayIso,
      events: grouped.get(isoDate) ?? [],
    };
  });
}

function periodDays(view: CalendarView, periodStart: Date) {
  if (view === "day") return [startOfDay(periodStart)];
  if (view === "threeDays") return Array.from({ length: 3 }, (_, index) => addDays(startOfDay(periodStart), index));
  return Array.from({ length: 7 }, (_, index) => addDays(startOfWeek(periodStart), index));
}

function monthLabel(date: Date) {
  const label = new Intl.DateTimeFormat("pt-BR", { month: "short", timeZone: "UTC" }).format(date).replace(".", "");
  return label.charAt(0).toLocaleUpperCase("pt-BR") + label.slice(1);
}

function uniqueSortedEvents(events: AgendaEvent[]) {
  return [...events].sort((a, b) => (a.startsAt ?? "9999").localeCompare(b.startsAt ?? "9999"));
}

function isCalendarView(value: unknown): value is CalendarView {
  return typeof value === "string" && calendarViews.some((item) => item.value === value);
}

function cleanStringArray(value: unknown) {
  return Array.isArray(value) ? value.map((item) => (typeof item === "string" ? item : "")).filter(Boolean) : [];
}

function CalendarEventPill({ event, compact = false }: { event: AgendaEvent; compact?: boolean }) {
  const tone = eventTone(event);
  const done = statusIsDone(event.status);

  return (
    <div
      className={`overflow-hidden rounded-xl px-2 py-1 font-black shadow-sm ${done ? "opacity-55" : ""} ${compact ? "text-[0.56rem] leading-tight" : "text-xs leading-tight"}`}
      style={{ backgroundColor: done ? tone.soft : tone.background, border: `1px solid ${tone.border}`, color: done ? tone.border : tone.text }}
      title={`${event.title} • ${event.timeLabel}`}
    >
      <span className="block truncate">{event.exceptionReason ? "Não ocorre • " + event.title : compact ? event.title.slice(0, 12) : event.title}</span>
      {!compact && <span className="block truncate text-[0.68rem] font-bold opacity-90">{event.timeLabel}</span>}
    </div>
  );
}

function FilterSummary({ summary }: { summary: string }) {
  return <p className="rounded-2xl bg-[#F7FAF2] px-3 py-2 text-xs font-bold leading-5 text-slate-600 ring-1 ring-[#123D2C]/10">{summary}</p>;
}

function MonthCalendar({ events, periodStart, onSelectDay, compact = false, filterSummary }: { events: AgendaEvent[]; periodStart: Date; onSelectDay: (day: CalendarDay) => void; compact?: boolean; filterSummary?: string }) {
  const monthDays = useMemo(() => buildMonthDays(events, periodStart), [events, periodStart]);
  const title = `CALENDÁRIO MENSAL - ${monthTitle(periodStart)}`;

  return (
    <section className="overflow-hidden rounded-[1.5rem] bg-white shadow ring-1 ring-[#123D2C]/10">
      <div className="bg-white p-3 sm:p-4">
        <div className="flex flex-col gap-2">
          <h2 className="text-[1.05rem] font-black uppercase tracking-[0.14em] text-[#123D2C] sm:text-2xl">{title}</h2>
          {filterSummary && <FilterSummary summary={filterSummary} />}
          <p className="text-xs font-black uppercase tracking-[0.12em] text-[#2F6B43]">Toque nos dias com cores diferentes para o detalhe do evento.</p>
        </div>
      </div>

      <div className="grid grid-cols-7 border-y border-[#123D2C]/10 bg-[#F7FAF2] text-center text-[0.62rem] font-black uppercase tracking-[0.12em] text-[#2F6B43] sm:text-xs">
        {compactWeekDayLabels.map((day, index) => (
          <span key={`${day}-${index}`} className="py-1.5 sm:py-2">
            {day}
          </span>
        ))}
      </div>

      <div className="grid grid-cols-7 bg-white">
        {monthDays.map((day) => {
          const firstTone = day.events[0] ? eventTone(day.events[0]) : null;
          return (
            <button
              key={day.isoDate}
              type="button"
              title={day.events.map(e => e.exceptionReason ? e.title + " • Não ocorre — " + e.exceptionReason : e.title).join("\n")}
              onClick={() => onSelectDay(day)}
              className={`min-h-[3.1rem] border-b border-r border-[#123D2C]/10 p-1 text-left align-top transition hover:bg-[#F7FAF2] sm:min-h-24 sm:p-2 ${day.outsideMonth ? "bg-slate-50 text-slate-400" : "bg-white text-[#123D2C]"}`}
              style={firstTone && day.events.length > 0 ? { backgroundColor: firstTone.soft, border: `2px solid ${firstTone.border}` } : undefined}
            >
              <span className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-black sm:h-7 sm:w-7 sm:text-sm ${day.isToday ? "bg-[#123D2C] text-white" : ""}`}>{day.dayNumber}</span>
              {compact ? (
                <span className="mt-1 flex flex-wrap gap-0.5">
                  {day.events.slice(0, 4).map((event) => {
                    const tone = eventTone(event);
                    return <span key={`${day.isoDate}-${event.id}`} className="h-1.5 w-3 rounded-full" style={{ backgroundColor: tone.background }} title={event.title} />;
                  })}
                  {day.events.length > 4 && <span className="text-[0.55rem] font-black text-[#2F6B43]">+{day.events.length - 4}</span>}
                </span>
              ) : (
                <span className="mt-1 grid gap-1">
                  {day.events.slice(0, 2).map((event) => (
                    <CalendarEventPill key={`${day.isoDate}-${event.id}`} event={event} compact />
                  ))}
                  {day.events.length > 2 && <span className="text-[0.62rem] font-black text-[#2F6B43]">+{day.events.length - 2}</span>}
                </span>
              )}
              {firstTone && day.events.length > 0 && <span className="sr-only">Dia com evento: {day.events.map((event) => event.title).join(", ")}</span>}
            </button>
          );
        })}
      </div>
    </section>
  );
}

function TimeGridCalendar({ events, view, periodStart, onSelectDay }: { events: AgendaEvent[]; view: "day" | "threeDays" | "week"; periodStart: Date; onSelectDay: (day: CalendarDay) => void }) {
  const days = useMemo(() => periodDays(view, periodStart), [periodStart, view]);
  const grouped = useMemo(() => eventsByDate(events), [events]);

  return (
    <section className="grid gap-3 rounded-[1.5rem] bg-white p-3 shadow ring-1 ring-[#123D2C]/10 sm:p-4">
      {days.map((day) => {
        const iso = toIsoDate(day);
        const dayEvents = grouped.get(iso) ?? [];
        const calendarDay: CalendarDay = {
          isoDate: iso,
          dayNumber: day.getUTCDate(),
          month: day.getUTCMonth(),
          year: day.getUTCFullYear(),
          outsideMonth: false,
          isToday: iso === todayIso,
          events: dayEvents,
        };
        return (
          <article key={iso} className="rounded-3xl bg-[#F7FAF2] p-3 ring-1 ring-[#123D2C]/10">
            <button type="button" onClick={() => onSelectDay(calendarDay)} className="flex w-full items-center justify-between text-left">
              <span>
                <span className="block text-xs font-black uppercase tracking-[0.16em] text-[#2F6B43]">{weekDayLabels[day.getUTCDay()]}</span>
                <span className="mt-1 block text-xl font-black text-[#123D2C]">{longDateLabel(day)}</span>
              </span>
              <span className={`inline-flex h-11 w-11 items-center justify-center rounded-full text-lg font-black ${iso === todayIso ? "bg-[#123D2C] text-white" : "bg-white text-[#123D2C]"}`}>{day.getUTCDate()}</span>
            </button>
            <div className="mt-3 grid gap-2">
              {dayEvents.length === 0 && <p className="rounded-2xl bg-white p-3 text-sm font-bold text-slate-500">Sem eventos nesta data.</p>}
              {dayEvents.map((event) => {
                const tone = eventTone(event);
                const start = eventStartHour(event);
                const end = eventEndHour(event);
                return (
                  <button key={`${iso}-${event.id}`} type="button" onClick={() => onSelectDay(calendarDay)} className="rounded-2xl p-3 text-left shadow-sm" style={{ backgroundColor: tone.soft, border: `1px solid ${tone.border}` }}>
                    <p className="font-black text-[#123D2C]">{event.exceptionReason ? "Não ocorre • " + event.title + " — " + event.exceptionReason : event.title}</p>
                    <p className="mt-1 text-sm font-bold text-slate-700">{event.timeLabel} • {event.locationLabel}</p>
                    {start !== null && <p className="mt-1 text-xs font-black uppercase tracking-[0.12em] text-slate-500">{start}h{end !== null && end !== start ? ` • ${eventDurationHours(event)}h de duração` : ""}</p>}
                  </button>
                );
              })}
            </div>
          </article>
        );
      })}
    </section>
  );
}

function ScheduleCalendar({ events, periodStart, onSelectDay }: { events: AgendaEvent[]; periodStart: Date; onSelectDay: (day: CalendarDay) => void }) {
  const grouped = useMemo(() => eventsByDate(events), [events]);
  const dates = useMemo(
    () => Array.from(grouped.keys()).filter((date) => date >= toIsoDate(periodStart)).sort(),
    [grouped, periodStart],
  );

  return (
    <section className="rounded-[1.5rem] bg-white p-3 shadow ring-1 ring-[#123D2C]/10 sm:p-5">
      <div className="grid gap-4">
        {dates.slice(0, 60).map((isoDate) => {
          const date = dateFromIso(isoDate);
          const dayEvents = grouped.get(isoDate) ?? [];
          const day: CalendarDay = { isoDate, dayNumber: date.getUTCDate(), month: date.getUTCMonth(), year: date.getUTCFullYear(), outsideMonth: false, isToday: isoDate === todayIso, events: dayEvents };
          return (
            <article key={isoDate} className="grid gap-3 border-b border-[#123D2C]/10 pb-4 last:border-b-0 last:pb-0 sm:grid-cols-[110px_1fr]">
              <button type="button" onClick={() => onSelectDay(day)} className="text-left">
                <p className="text-xs font-black uppercase tracking-[0.18em] text-[#2F6B43]">{weekDayLabels[date.getUTCDay()]}</p>
                <p className={`mt-1 inline-flex h-12 w-12 items-center justify-center rounded-full text-2xl font-black ${isoDate === todayIso ? "bg-[#123D2C] text-white" : "bg-[#E9F2E7] text-[#123D2C]"}`}>{date.getUTCDate()}</p>
                <p className="mt-1 text-xs font-bold text-slate-500">{monthLabel(date)}</p>
              </button>
              <div className="grid gap-2">
                {dayEvents.map((event) => (
                  <button key={`${isoDate}-${event.id}`} type="button" onClick={() => onSelectDay(day)} className="rounded-2xl bg-[#F7FAF2] p-3 text-left ring-1 ring-[#123D2C]/10">
                    <div className="flex items-start gap-2">
                      <span className="mt-1 h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: eventTone(event).background }} />
                      <div className="min-w-0 flex-1">
                        <p className="font-black text-[#123D2C]">{event.exceptionReason ? "Não ocorre • " + event.title + " — " + event.exceptionReason : event.title}</p>
                        <p className="mt-1 text-sm font-semibold leading-6 text-slate-600">{event.timeLabel} • {event.locationLabel}</p>
                        <p className="text-xs font-black uppercase tracking-[0.14em] text-[#2F6B43]">{event.eventTypeLabel} • {event.classification}</p>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </article>
          );
        })}
        {dates.length === 0 && <p className="rounded-3xl bg-[#F7FAF2] p-5 font-bold text-slate-500">Nenhum compromisso encontrado para esta visão.</p>}
      </div>
    </section>
  );
}

function YearCalendar({ events, periodStart, onSelectMonth }: { events: AgendaEvent[]; periodStart: Date; onSelectMonth: (date: Date) => void }) {
  const year = periodStart.getUTCFullYear();

  return (
    <section className="rounded-[1.5rem] bg-white p-3 shadow ring-1 ring-[#123D2C]/10 sm:p-5">
      <div className="mb-4">
        <h2 className="text-2xl font-black text-[#123D2C]">Tucxa - {year}</h2>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {Array.from({ length: 12 }, (_, monthIndex) => {
          const monthDate = new Date(Date.UTC(year, monthIndex, 1, 12));
          const days = buildMonthDays(events, monthDate);
          return (
            <button key={monthIndex} type="button" onClick={() => onSelectMonth(monthDate)} className="rounded-3xl bg-[#FBFCF8] p-3 text-left ring-1 ring-[#123D2C]/10 transition hover:-translate-y-0.5 hover:bg-[#F7FAF2] hover:shadow-lg">
              <p className="mb-2 text-center text-sm font-black uppercase tracking-[0.16em] text-[#123D2C]">{monthLabel(monthDate)}</p>
              <div className="grid grid-cols-7 gap-0.5 text-center text-[0.58rem] font-black text-[#2F6B43]">
                {compactWeekDayLabels.map((label, index) => <span key={`${monthIndex}-${label}-${index}`}>{label}</span>)}
              </div>
              <div className="mt-1 grid grid-cols-7 gap-0.5">
                {days.map((day) => {
                  if (day.outsideMonth) {
                    return <span key={day.isoDate} aria-hidden="true" className="h-6 rounded bg-transparent" />;
                  }

                  const tone = day.events[0] ? eventTone(day.events[0]) : null;
                  return (
                    <span
                      key={day.isoDate}
                      className={`flex h-6 items-center justify-center rounded text-[0.65rem] font-black ${day.isToday ? "text-white" : "text-[#123D2C]"}`}
                      style={{ backgroundColor: day.isToday ? "#123D2C" : tone ? tone.soft : "#FFFFFF", border: day.events.length ? `2px solid ${tone?.border ?? "#DDE9DD"}` : "1px solid #EEF3EE" }}
                    >
                      {day.dayNumber}
                    </span>
                  );
                })}
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}

function ExceptionList({ events, year, month }: { events: AgendaEvent[]; year: number; month?: number }) {
  const prefix = String(year) + (month === undefined ? "-" : "-" + String(month + 1).padStart(2, "0") + "-");
  const notices = events.filter(event => event.exceptionReason && eventDateOnly(event.startsAt).startsWith(prefix));
  if (!notices.length) return null;
  return (
    <section data-agenda-exceptions className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 print:text-[9pt]">
      <h3 className="break-after-avoid font-black">Exceções • Atividades que não ocorrerão</h3>
      <ul className="mt-1 divide-y divide-amber-200">
        {notices.map(item => <li key={item.id} className="break-inside-avoid py-1 [overflow-wrap:anywhere]">
          <strong>{eventDateOnly(item.startsAt).split("-").reverse().join("/")} • {item.title}</strong> — {item.exceptionReason}
        </li>)}
      </ul>
    </section>
  );
}

function EventDetailsList({ events, title = "Detalhes dos eventos" }: { events: AgendaEvent[]; title?: string }) {
  return (
    <section className="grid gap-3">
      <div>
        <p className="text-xs font-black uppercase tracking-[0.2em] text-[#2F6B43]">Eventos</p>
        <h2 className="mt-1 text-2xl font-black text-[#123D2C]">{title}</h2>
      </div>
      {events.map((event) => event.exceptionReason ? (
        <article key={event.id} className="rounded-2xl bg-amber-50 p-4 text-amber-950 ring-1 ring-amber-300 [overflow-wrap:anywhere]">
          <h3 className="font-black">{event.title} • Não ocorre nesta data</h3>
          <p className="mt-1 text-sm">{event.exceptionReason}</p>
        </article>
      ) : (
        <article key={event.id} className="rounded-[1.5rem] bg-white p-4 shadow ring-1 ring-[#123D2C]/10">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <p className="text-xs font-black uppercase tracking-[0.2em] text-[#2F6B43]">{event.eventTypeLabel} • {event.classification}</p>
              <h2 className="mt-1 text-xl font-black text-[#123D2C]">{event.title}</h2>
              <p className="mt-2 text-sm font-semibold leading-6 text-slate-600">{event.dateLabel} • {event.timeLabel} • {event.locationLabel}</p>
            </div>
            <span className={`w-fit rounded-full px-3 py-1 text-xs font-black ${statusIsDone(event.status) ? "bg-slate-100 text-slate-600" : "bg-emerald-50 text-emerald-800"}`}>{event.status}</span>
          </div>
          <div className="mt-3 grid gap-2 text-sm font-semibold leading-6 text-slate-600 sm:grid-cols-3">
            <p className="rounded-2xl bg-[#F7FAF2] p-3">{event.recurrenceLabel}</p>
            <p className="rounded-2xl bg-[#F7FAF2] p-3">Público: {event.audience}</p>
            <p className="rounded-2xl bg-[#F7FAF2] p-3">Responsável: {event.responsiblePersonName}</p>
          </div>
          {event.associatedToCurrentPerson && <p className="mt-3 rounded-2xl bg-emerald-50 p-3 text-sm font-black text-emerald-800">Você está associado a esta atividade.</p>}
          {event.notes && <p className="mt-3 text-sm font-semibold leading-6 text-slate-600">{event.notes}</p>}
        </article>
      ))}
      {events.length === 0 && <p className="rounded-3xl bg-white p-5 font-bold text-slate-500 shadow ring-1 ring-[#123D2C]/10">Nenhum evento encontrado com estes filtros.</p>}
    </section>
  );
}

function CalendarRenderer({ view, events, periodStart, onSelectDay, onSelectMonth, filterSummary, compactMonth = false }: { view: CalendarView; events: AgendaEvent[]; periodStart: Date; onSelectDay: (day: CalendarDay) => void; onSelectMonth: (date: Date) => void; filterSummary?: string; compactMonth?: boolean }) {
  if (view === "month") return <MonthCalendar events={events} periodStart={periodStart} onSelectDay={onSelectDay} compact={compactMonth} filterSummary={filterSummary} />;
  if (view === "day" || view === "threeDays" || view === "week") return <TimeGridCalendar events={events} view={view} periodStart={periodStart} onSelectDay={onSelectDay} />;
  if (view === "schedule") return <ScheduleCalendar events={events} periodStart={periodStart} onSelectDay={onSelectDay} />;
  return <YearCalendar events={events} periodStart={periodStart} onSelectMonth={onSelectMonth} />;
}

function ModalShell({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 bg-[#10251C]/70 px-3 py-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label={title}>
      <div className="mx-auto flex h-full max-w-5xl flex-col overflow-hidden rounded-[1.75rem] bg-[#F7FAF2] shadow-2xl ring-1 ring-white/30">
        <div className="flex items-center justify-between gap-3 border-b border-[#123D2C]/10 bg-white px-4 py-3">
          <h2 className="min-w-0 flex-1 break-words text-[0.74rem] font-black uppercase leading-tight tracking-[0.02em] text-[#123D2C] sm:text-xl sm:tracking-[0.12em]">{title}</h2>
          <button type="button" onClick={onClose} className="shrink-0 rounded-2xl bg-[#123D2C] px-4 py-2 text-sm font-black text-white">Fechar</button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-5">{children}</div>
      </div>
    </div>
  );
}

/** Mantem a selecao do PDF isolada: marcar/desmarcar nao recompila os 12 meses. */
function PdfCalendarSelectionDialog({
  classificationOptions,
  initialSelection,
  onClose,
  onPrint,
}: {
  classificationOptions: FilterOption[];
  initialSelection: string[];
  onClose: () => void;
  onPrint: (selection: string[]) => void;
}) {
  const [selected, setSelected] = useState<string[]>(initialSelection);
  const [feedback, setFeedback] = useState("");
  const count = selected.length;

  function selectAll() {
    setSelected(classificationOptions.map((item) => item.value));
    setFeedback(`Todos os ${classificationOptions.length} calendários selecionados.`);
  }

  function deselectAll() {
    setSelected([]);
    setFeedback("Todos os calendários desmarcados.");
  }

  function toggle(value: string, checked: boolean) {
    setSelected((current) => checked
      ? [...current.filter((item) => publicClassificationKey(item) !== publicClassificationKey(value)), value]
      : current.filter((item) => publicClassificationKey(item) !== publicClassificationKey(value)));
    setFeedback(checked ? "Calendário incluído na impressão." : "Calendário retirado da impressão.");
  }

  return (
    <ModalShell title="Gerar PDF — escolha os calendários" onClose={onClose}>
      <div className="grid gap-3 text-[#123D2C]">
        <p className="text-sm font-semibold leading-5">Selecione os calendários que deseja incluir no PDF. Esta escolha não altera os filtros da tela.</p>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={selectAll}
            className="rounded-full bg-[#E9F2E7] px-3 py-2 text-xs font-bold ring-1 ring-[#B6D0BC]">Marcar todos</button>
          <button type="button" onClick={deselectAll}
            className="rounded-full bg-white px-3 py-2 text-xs font-bold ring-1 ring-[#B6D0BC]">Desmarcar todos</button>
        </div>
        <p role="status" aria-live="polite" aria-atomic="true"
          className="min-h-5 text-xs font-semibold text-[#355743]">
          {feedback || `${count} de ${classificationOptions.length} calendários selecionados.`}
        </p>
        <fieldset className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <legend className="mb-2 text-xs font-bold">Calendários para impressão</legend>
          {classificationOptions.map((item) => (
            <label key={item.value} className="flex items-center gap-2 rounded-xl bg-white px-3 py-2 text-sm font-semibold ring-1 ring-[#DCE8DF]">
              <input type="checkbox" checked={selected.some((value) => publicClassificationKey(value) === publicClassificationKey(item.value))}
                onChange={(event) => toggle(item.value, event.target.checked)}
                className="h-4 w-4 accent-[#123D2C]" />
              {item.label}
            </label>
          ))}
        </fieldset>
        {count === 0 && <p role="status" className="text-sm font-medium text-amber-800">Selecione ao menos um calendário para imprimir.</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-xl bg-white px-4 py-3 text-sm font-bold ring-1 ring-[#B6D0BC]">Cancelar</button>
          <button type="button" onClick={() => onPrint(selected)} disabled={count === 0}
            className="rounded-xl bg-[#123D2C] px-4 py-3 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-50">Imprimir ou salvar como PDF</button>
        </div>
      </div>
    </ModalShell>
  );
}

function AnnualGuideModal({ events, periodStart, onClose, onSelectMonth }: { events: AgendaEvent[]; periodStart: Date; onClose: () => void; onSelectMonth: (date: Date) => void }) {
  const year = periodStart.getUTCFullYear();

  return (
    <ModalShell title={`Visão PDF - Calendário anual ${year}`} onClose={onClose}>
      <div className="grid gap-3" data-agenda-pdf>
        <div style={{ touchAction: "pan-x pan-y pinch-zoom" }}>
          <DynamicAnnualTucxaPoster
            events={events}
            year={year}
            onSelectMonth={(date) => {
              onSelectMonth(date);
              onClose();
            }}
          />
        </div>
        <div className="agenda-no-print flex justify-end">
          <button type="button" onClick={() => window.print()} className="rounded-2xl bg-[#123D2C] px-4 py-3 text-sm font-black text-white shadow">
            Imprimir ou salvar como PDF
          </button>
        </div>
      </div>
    </ModalShell>
  );
}

function DayEventsModal({ day, onClose }: { day: CalendarDay; onClose: () => void }) {
  return (
    <ModalShell title={`Eventos de ${longDateLabel(dateFromIso(day.isoDate))}`} onClose={onClose}>
      <EventDetailsList events={day.events} title="Detalhe do evento" />
    </ModalShell>
  );
}

function ViewButtons({ view, onChange }: { view: CalendarView; onChange: (view: CalendarView) => void }) {
  return (
    <div className="grid grid-cols-3 gap-2 sm:flex sm:flex-wrap">
      {calendarViews.map((item) => (
        <button
          key={item.value}
          type="button"
          onClick={() => onChange(item.value)}
          className={`min-h-9 rounded-xl px-2 py-1.5 text-xs font-black shadow-sm ring-1 transition sm:px-3 sm:text-sm ${view === item.value ? "bg-[#123D2C] text-white ring-[#123D2C]" : "bg-white text-[#123D2C] ring-[#123D2C]/10"}`}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}

export default function AgendaVivaPublicaPage() {
  const [showReminders, setShowReminders] = useState(false);
  useEffect(() => {
    let pending: AbortController | undefined;
    async function refresh() {
      pending?.abort();
      const controller = new AbortController();
      pending = controller;
      try {
        const res = await fetch("/api/tucxa/av28", {cache:"no-store", signal:controller.signal});
        const visible = res.ok && (await res.json()).visible === true;
        if (!controller.signal.aborted) setShowReminders(visible);
      } catch {
        if (!controller.signal.aborted) setShowReminders(false);
      }
    }
    void refresh();
    window.addEventListener("pageshow", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      pending?.abort();
      window.removeEventListener("focus", refresh);
      window.removeEventListener("pageshow", refresh);
    };
  }, []);
  const [payload, setPayload] = useState<AgendaPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [periodMode, setPeriodMode] = useState<PeriodMode>("future");
  const [eventTypes, setEventTypes] = useState<string[]>([]);
  const [classification, setClassification] = useState("");
  const [audience, setAudience] = useState("");
  const [responsible, setResponsible] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [view, setView] = useState<CalendarView>("month");
  const [calendarMode, setCalendarMode] = useState<CalendarMode>("all");
  // null significa todas; [] significa nenhuma. Nao afeta filtros administrativos.
  const [selectedCalendarClassifications, setSelectedCalendarClassifications] = useState<string[] | null>(null);
  // Atualizacao concorrente: permite mostrar o feedback antes de renderizar a grade filtrada.
  const [filterUpdating, startFilterTransition] = useTransition();
  const [filterUpdateTarget, setFilterUpdateTarget] = useState<string | null>(null);
  // Feedback urgente, separado da transicao que recalcula a grade.
  const [bulkSelectionPreparing, setBulkSelectionPreparing] = useState<"select" | "deselect" | null>(null);
  const bulkSelectionTimer = useRef<number | null>(null);
  const [periodStart, setPeriodStart] = useState(() => {
    const today = dateFromIso(todayIso);
    return today.getUTCFullYear() < MIN_PUBLIC_CALENDAR_YEAR
      ? new Date(Date.UTC(MIN_PUBLIC_CALENDAR_YEAR, 0, 1, 12))
      : today;
  });
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [calendarOpen, setCalendarOpen] = useState(false);
  // Feedback imediato enquanto a grade anual (12 meses) esta sendo preparada.
  const [calendarOpening, setCalendarOpening] = useState(false);
  const calendarOpeningTimer = useRef<number | null>(null);
  const [annualDisplay, setAnnualDisplay] = useState<AgendaCalendarDisplay>("annual");
  const [annualViewUpdating, startAnnualViewTransition] = useTransition();
  const [annualViewPreparing, setAnnualViewPreparing] = useState(false);
  const annualViewTimer = useRef<number | null>(null);
  const [annualMonth, setAnnualMonth] = useState(0);
  // As escolhas do PDF sao independentes do filtro aplicado na tela.
  const [pdfOptionsOpen, setPdfOptionsOpen] = useState(false);
  const [pdfOpening, setPdfOpening] = useState(false);
  const pdfOpeningTimer = useRef<number | null>(null);
  const [pdfInitialClassifications, setPdfInitialClassifications] = useState<string[]>([]);
  const [pdfPrintClassifications, setPdfPrintClassifications] = useState<string[] | null>(null);
  // Evita recriar o array de meses enquanto apenas o feedback do filtro muda.
  const calendarVisibleMonths = useMemo(() => annualDisplay === "monthly" ? [annualMonth] : undefined, [annualDisplay, annualMonth]);
  const [homePopup, setHomePopup] = useState<null | "legend" | "responsible" | "important" | "classification">(null);
  const [introductionPopup, setIntroductionPopup] = useState<"why" | "how" | null>(null);
  const [legendClassification, setLegendClassification] = useState<string | null>(null);
  const [annualGuideOpen, setAnnualGuideOpen] = useState(false);
  const [selectedDay, setSelectedDay] = useState<CalendarDay | null>(null);
  const [savingDefaults, setSavingDefaults] = useState(false);
  const [notice, setNotice] = useState("");
  const touchStart = useRef<TouchPoint | null>(null);
  const preferencesApplied = useRef(false);

  const applyPreferences = useCallback((preferences?: AgendaPreferences) => {
    if (!preferences) return;
    if (isCalendarView(preferences.defaultView)) setView(preferences.defaultView);
    // A partir da Evo15, o calendario publico sempre usa a visao unificada.
    setCalendarMode("all");
    if (Array.isArray(preferences.calendarClassifications)) {
      setSelectedCalendarClassifications(cleanStringArray(preferences.calendarClassifications));
    }
    if (preferences.periodMode === "all" || preferences.periodMode === "future") setPeriodMode(preferences.periodMode);
    setEventTypes(cleanStringArray(preferences.eventTypes));
    setClassification(typeof preferences.classification === "string" ? preferences.classification : "");
    setAudience(typeof preferences.audience === "string" ? preferences.audience : "");
    setResponsible(typeof preferences.responsible === "string" ? preferences.responsible : "");
    setStartDate(typeof preferences.startDate === "string" ? preferences.startDate : "");
    setEndDate(typeof preferences.endDate === "string" ? preferences.endDate : "");
  }, []);

  const load = useCallback(async () => {
    const response = await fetch("/api/organizacao-em-harmonia/consulentes/agenda?public=1", {
      cache: "no-store",
    });
    const result = (await response.json()) as AgendaPayload;
    if (!response.ok) throw new Error(result.error || "Não foi possível carregar a Agenda Viva.");

    if (!preferencesApplied.current) {
      let localPreferences: AgendaPreferences | undefined;
      const stored = window.localStorage.getItem(PUBLIC_PREFERENCES_KEY);
      if (stored) {
        try {
          localPreferences = JSON.parse(stored) as AgendaPreferences;
        } catch {
          window.localStorage.removeItem(PUBLIC_PREFERENCES_KEY);
        }
      }
      applyPreferences(localPreferences ?? result.agendaPreferences);
      preferencesApplied.current = true;
    }

    setPayload(result);
    setAnnualGuideOpen(false);
    setCalendarOpen(false);
  }, [applyPreferences]);

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      load()
        .catch((err) => {
          if (active) setError(err instanceof Error ? err.message : "Erro ao carregar Agenda Viva.");
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 0);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [load]);

  useEffect(() => () => {
    if (calendarOpeningTimer.current !== null) {
      window.clearTimeout(calendarOpeningTimer.current);
      calendarOpeningTimer.current = null;
    }
    if (annualViewTimer.current !== null) {
      window.clearTimeout(annualViewTimer.current);
      annualViewTimer.current = null;
    }
    if (bulkSelectionTimer.current !== null) {
      window.clearTimeout(bulkSelectionTimer.current);
      bulkSelectionTimer.current = null;
    }
    if (pdfOpeningTimer.current !== null) {
      window.clearTimeout(pdfOpeningTimer.current);
      pdfOpeningTimer.current = null;
    }
  }, []);

  const eventTypeLabels = useMemo(() => {
    return new Map((payload?.filters?.eventTypes ?? []).map((option) => [option.value, option.label]));
  }, [payload?.filters?.eventTypes]);

  const interactiveSourceEvents = useMemo(
    () => uniqueSortedEvents([...(payload?.annualCalendarEvents ?? payload?.events ?? []), ...(payload?.exceptionNotices ?? [])]),
    [payload?.exceptionNotices, payload?.annualCalendarEvents, payload?.events],
  );

  const filteredEvents = useMemo(() => {
    return interactiveSourceEvents.filter((event) => {
      const dateOnly = eventDateOnly(event.startsAt);
      if (isAppointmentEvent(event)) return false;
      if (periodMode === "future" && dateOnly && dateOnly < todayIso) return false;
      if (eventTypes.length > 0 && !eventTypes.includes(event.eventType)) return false;
      if (classification && event.classification !== classification) return false;
      if (audience && event.audience !== audience) return false;
      if (responsible) {
        if (responsible === "__associated__" && !event.associatedToCurrentPerson) return false;
        if (responsible !== "__associated__") {
          const target = event.responsiblePersonId || event.responsiblePersonName;
          if (target !== responsible) return false;
        }
      }
      if (startDate && dateOnly && dateOnly < startDate) return false;
      if (endDate && dateOnly && dateOnly > endDate) return false;
      return true;
    });
  }, [audience, classification, endDate, eventTypes, interactiveSourceEvents, periodMode, responsible, startDate]);

  const classificationOptions = useMemo(() => {
    const options = payload?.filters?.classificationOptions ?? [];
    if (options.length) return options;
    return (payload?.filters?.classifications ?? []).map((value) => ({ value, label: value }));
  }, [payload?.filters?.classificationOptions, payload?.filters?.classifications]);

  const calendarModeEvents = useMemo(() => {
    if (calendarMode === "interactive") return filteredEvents;

    const fixedAnnualEvents = uniqueSortedEvents([...(payload?.annualCalendarEvents ?? payload?.events ?? []), ...(payload?.exceptionNotices ?? [])]);
    const personalEvents = uniqueSortedEvents(payload?.events ?? []);

    if (calendarMode === "all") {
      const eligible = fixedAnnualEvents.filter((event) => !isAppointmentEvent(event));
      if (selectedCalendarClassifications === null) return eligible;
      return eligible.filter((event) => matchesClassification(event, selectedCalendarClassifications));
    }

    if (calendarMode === "tucxa") {
      return fixedAnnualEvents.filter((event) => !isAppointmentEvent(event) && hasClassification(event, "umbanda"));
    }
    if (calendarMode === "others") {
      return fixedAnnualEvents.filter((event) => !isAppointmentEvent(event) && !hasClassification(event, "umbanda"));
    }
    if (calendarMode === "events") {
      return fixedAnnualEvents.filter((event) => !isAppointmentEvent(event) && isEventosDoTucxa(event));
    }
    if (calendarMode === "sementinha") {
      return fixedAnnualEvents.filter((event) => !isAppointmentEvent(event) && hasClassification(event, "sementinha"));
    }
    if (calendarMode === "mine") {
      return personalEvents.filter((event) => event.associatedToCurrentPerson);
    }

    return [];
  }, [calendarMode, filteredEvents, payload?.exceptionNotices, payload?.annualCalendarEvents, payload?.events, selectedCalendarClassifications]);

  const printSelection = useMemo(
    () => pdfOptionsOpen ? pdfPrintClassifications : selectedCalendarClassifications,
    [pdfOptionsOpen, pdfPrintClassifications, selectedCalendarClassifications],
  );
  const printCalendarEvents = useMemo(() => {
    if (calendarMode !== "all") return calendarModeEvents;
    const source = interactiveSourceEvents.filter((event) => !isAppointmentEvent(event));
    return printSelection === null
      ? source
      : source.filter((event) => matchesClassification(event, printSelection));
  }, [calendarMode, calendarModeEvents, interactiveSourceEvents, printSelection]);
  // O layout compacto depende da escolha no diálogo, não do filtro da tela.
  const umbandaAnnualPdf = !annualGuideOpen && calendarMode === "all" && annualDisplay === "annual"
    && pdfOptionsOpen && pdfPrintClassifications?.length === 1
    && publicClassificationKey(pdfPrintClassifications[0]) === "umbanda";
  const printClassificationOptions = useMemo(
    () => printSelection === null
      ? classificationOptions
      : classificationOptions.filter((item) => printSelection.some((value) => publicClassificationKey(value) === publicClassificationKey(item.value))),
    [classificationOptions, printSelection],
  );

  const visibleEvents = useMemo(() => {
    const start = visiblePeriodStart(view, periodStart);

    if (view === "year") {
      const year = start.getUTCFullYear();
      return filteredEvents.filter((event) => eventStartDate(event)?.getUTCFullYear() === year);
    }

    if (view === "month") {
      const year = start.getUTCFullYear();
      const month = start.getUTCMonth();
      return filteredEvents.filter((event) => {
        const date = eventStartDate(event);
        return date ? date.getUTCFullYear() === year && date.getUTCMonth() === month : false;
      });
    }

    if (view === "schedule") return filteredEvents.filter((event) => eventDateOnly(event.startsAt) >= toIsoDate(start));

    const days = periodDays(view, start);
    const allowed = new Set(days.map(toIsoDate));
    return filteredEvents.filter((event) => allowed.has(eventDateOnly(event.startsAt)));
  }, [filteredEvents, periodStart, view]);

  const counters = useMemo(() => {
    const events = payload?.events ?? [];
    const future = events.filter((event) => {
      const dateOnly = eventDateOnly(event.startsAt);
      return !dateOnly || dateOnly >= todayIso;
    }).length;
    const year = periodStart.getUTCFullYear();
    const annualVisible = calendarModeEvents.filter((event) => eventDateOnly(event.startsAt).startsWith(`${year}-`)).length;
    return {
      total: events.length,
      future,
      filtered: calendarMode === "interactive" ? filteredEvents.length : calendarModeEvents.length,
      visible: calendarMode === "interactive" ? visibleEvents.length : annualVisible,
    };
  }, [calendarMode, calendarModeEvents, filteredEvents.length, payload?.events, periodStart, visibleEvents.length]);

  const filterSummary = useMemo(() => {
    const availableEventTypes = payload?.filters?.eventTypes ?? [];
    const allEventTypesSelected = availableEventTypes.length > 0 && eventTypes.length === availableEventTypes.length && availableEventTypes.every((option) => eventTypes.includes(option.value));
    const parts = [periodMode === "future" ? "a partir de hoje" : "calendário completo"];

    if (eventTypes.length > 0 && !allEventTypesSelected) {
      const selectedLabels = eventTypes.map((value) => eventTypeLabels.get(value) ?? value);
      parts.push(selectedLabels.length <= 3 ? `tipos: ${selectedLabels.join(", ")}` : `${selectedLabels.length} tipos de evento`);
    }

    if (classification) parts.push(classification);
    if (audience) parts.push(`público: ${audience}`);
    if (responsible === "__associated__") parts.push("minhas atividades");
    else if (responsible) parts.push(`responsável: ${payload?.filters?.responsiblePeople?.find((item) => item.value === responsible)?.label ?? responsible}`);
    if (startDate || endDate) parts.push(`${startDate || "início"} até ${endDate || "fim"}`);
    return `Exibindo ${parts.join(" • ")} • ${visibleEvents.length} evento(s) nesta visão.`;
  }, [audience, classification, endDate, eventTypeLabels, eventTypes, payload?.filters?.eventTypes, payload?.filters?.responsiblePeople, periodMode, responsible, startDate, visibleEvents.length]);

  function clearFilters() {
    setPeriodMode("future");
    setEventTypes([]);
    setClassification("");
    setAudience("");
    setResponsible("");
    setStartDate("");
    setEndDate("");
  }

  function goToday() {
    setPeriodStart(dateFromIso(todayIso));
  }

  function move(direction: -1 | 1) {
    setPeriodStart((current) => movePeriod(view, current, direction));
  }

  function selectDay(day: CalendarDay) {
    if (day.events.length > 0) {
      setSelectedDay(day);
      return;
    }

    setPeriodStart(startOfDay(dateFromIso(day.isoDate)));
    setView("day");
  }

  function selectMonth(date: Date) {
    setPeriodStart(new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1, 12)));
    setView("month");
  }

  function onTouchStart(event: TouchEvent<HTMLElement>) {
    const touch = event.touches.item(0);
    if (!touch) return;
    touchStart.current = { x: touch.clientX, y: touch.clientY };
  }

  function onTouchEnd(event: TouchEvent<HTMLElement>) {
    const first = touchStart.current;
    const touch = event.changedTouches.item(0);
    touchStart.current = null;
    if (!first || !touch) return;

    const deltaX = touch.clientX - first.x;
    const deltaY = touch.clientY - first.y;
    if (Math.abs(deltaX) < 55 || Math.abs(deltaX) < Math.abs(deltaY)) return;
    move(deltaX < 0 ? 1 : -1);
  }

  function toggleEventType(value: string) {
    setEventTypes((current) => (current.includes(value) ? current.filter((item) => item !== value) : [...current, value]));
  }

  function toggleAllEventTypes() {
    const allTypes = (payload?.filters?.eventTypes ?? []).map((option) => option.value);
    setEventTypes((current) => current.length === allTypes.length ? [] : allTypes);
  }

  async function saveDefaults() {
    setSavingDefaults(true);
    setNotice("");
    setError("");
    try {
      const preferences: AgendaPreferences = {
        defaultView: view,
        calendarMode: "all",
        calendarClassifications: selectedCalendarClassifications,
        periodMode,
        eventTypes,
        classification,
        audience,
        responsible,
        startDate,
        endDate,
        showAnnualGuide: false,
      };
      window.localStorage.setItem(PUBLIC_PREFERENCES_KEY, JSON.stringify(preferences));
      setPayload((current) => (current ? { ...current, agendaPreferences: preferences } : current));
      setNotice("Padrão da Agenda Viva salvo neste dispositivo.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao salvar o padrão da Agenda Viva.");
    } finally {
      setSavingDefaults(false);
    }
  }

  function annualEventsForMode(nextMode: CalendarMode) {
    const fixedAnnualEvents = uniqueSortedEvents([...(payload?.annualCalendarEvents ?? payload?.events ?? []), ...(payload?.exceptionNotices ?? [])]);
    const interactiveEvents = uniqueSortedEvents(payload?.events ?? []);
    const events = ["all", "tucxa", "others", "events", "sementinha"].includes(nextMode)
      ? fixedAnnualEvents
      : interactiveEvents;

    if (nextMode === "tucxa") {
      return events.filter((event) => !isAppointmentEvent(event) && hasClassification(event, "umbanda"));
    }
    if (nextMode === "others") {
      return events.filter((event) => !isAppointmentEvent(event) && !hasClassification(event, "umbanda"));
    }
    if (nextMode === "events") {
      return events.filter((event) => !isAppointmentEvent(event) && isEventosDoTucxa(event));
    }
    if (nextMode === "sementinha") {
      return events.filter((event) => !isAppointmentEvent(event) && hasClassification(event, "sementinha"));
    }
    if (nextMode === "mine") {
      return events.filter((event) => event.associatedToCurrentPerson);
    }

    const eligible = events.filter((event) => !isAppointmentEvent(event));
    if (nextMode === "all" && selectedCalendarClassifications !== null) {
      return eligible.filter((event) => matchesClassification(event, selectedCalendarClassifications));
    }
    return eligible;
  }

  function focusAvailableYear(nextMode: CalendarMode) {
    if (nextMode === "interactive") return;

    const years = Array.from(new Set(
      annualEventsForMode(nextMode)
        .map((event) => eventDateOnly(event.startsAt).slice(0, 4))
        .filter((value) => /^\d{4}$/.test(value))
        .map(Number)
        .filter((year) => year >= MIN_PUBLIC_CALENDAR_YEAR),
    )).sort((left, right) => left - right);

    if (years.length === 0 || years.includes(periodStart.getUTCFullYear())) return;

    const currentYear = Math.max(MIN_PUBLIC_CALENDAR_YEAR, dateFromIso(todayIso).getUTCFullYear());
    const preferredYear = years.find((year) => year >= currentYear) ?? years[years.length - 1];
    setPeriodStart(new Date(Date.UTC(preferredYear, 0, 1, 12)));
  }

  function selectCalendarMode(nextMode: CalendarMode) {
    setCalendarMode(nextMode);
    focusAvailableYear(nextMode);
  }

  /** null = todos; [] = nenhum. Renderizacao da grade em transicao nao bloqueante. */
  function toggleCalendarClassification(value: string) {
    if (filterUpdating || bulkSelectionPreparing !== null) return;
    const normalizedValue = publicClassificationKey(value);
    // Atualizacao urgente para o estado visual; filtragem pesada em uma transicao.
    setFilterUpdateTarget(normalizedValue);
    startFilterTransition(() => {
      setSelectedCalendarClassifications((current) => {
        const selected = current === null
          ? classificationOptions.map((item) => item.value)
          : classificationOptions
            .filter((item) => current.some((entry) => publicClassificationKey(entry) === publicClassificationKey(item.value)))
            .map((item) => item.value);
        const enabled = selected.some((entry) => publicClassificationKey(entry) === normalizedValue);
        const next = enabled
          ? selected.filter((entry) => publicClassificationKey(entry) !== normalizedValue)
          : [...selected, value];
        return next.length === classificationOptions.length ? null : next;
      });
    });
  }

  function updateAllCalendarClassifications(action: "select" | "deselect") {
    if (filterUpdating || bulkSelectionPreparing !== null || bulkSelectionTimer.current !== null) return;
    if (action === "select" && selectedCalendarClassifications === null) return;
    if (action === "deselect" && selectedCalendarClassifications?.length === 0) return;
    // Atualiza o botao imediatamente. Somente depois de uma oportunidade de
    // pintura recalcula os meses, sem introduzir espera adicional apos o clique.
    setBulkSelectionPreparing(action);
    setFilterUpdateTarget(null);
    bulkSelectionTimer.current = window.setTimeout(() => {
      bulkSelectionTimer.current = null;
      startFilterTransition(() => setSelectedCalendarClassifications(action === "select" ? null : []));
      setBulkSelectionPreparing(null);
    }, 80);
  }

  function selectAllCalendarClassifications() {
    updateAllCalendarClassifications("select");
  }

  function deselectAllCalendarClassifications() {
    updateAllCalendarClassifications("deselect");
  }

  function showAnnualView() {
    if (annualDisplay === "annual" || annualViewPreparing || annualViewUpdating) return;
    // Da tempo ao navegador para pintar o feedback antes de montar os 12 meses.
    setAnnualViewPreparing(true);
    annualViewTimer.current = window.setTimeout(() => {
      annualViewTimer.current = null;
      startAnnualViewTransition(() => setAnnualDisplay("annual"));
      setAnnualViewPreparing(false);
    }, 80);
  }

  function openPdfOptions() {
    if (pdfOpening || pdfOptionsOpen || pdfOpeningTimer.current !== null) return;
    // Apresenta imediatamente o indicador antes de montar o popup de escolha.
    setPdfOpening(true);
    pdfOpeningTimer.current = window.setTimeout(() => {
      pdfOpeningTimer.current = null;
      const currentSelection = selectedCalendarClassifications === null
        ? classificationOptions.map((item) => item.value)
        : classificationOptions
            .filter((item) => selectedCalendarClassifications.some((value) => publicClassificationKey(value) === publicClassificationKey(item.value)))
            .map((item) => item.value);
      setPdfInitialClassifications(currentSelection);
      setPdfPrintClassifications(null);
      setPdfOptionsOpen(true);
      setPdfOpening(false);
    }, 80);
  }

  function printSelectedCalendars(selection: string[]) {
    if (selection.length === 0) return;
    // Apenas aqui a selecao e aplicada ao calendario para impressao.
    // flushSync garante que o DOM do PDF corresponda aos itens escolhidos.
    flushSync(() => setPdfPrintClassifications([...selection]));
    window.print();
  }

  function closePdfOptions() {
    if (pdfOpeningTimer.current !== null) {
      window.clearTimeout(pdfOpeningTimer.current);
      pdfOpeningTimer.current = null;
    }
    setPdfOpening(false);
    setPdfOptionsOpen(false);
    setPdfInitialClassifications([]);
    setPdfPrintClassifications(null);
  }

  function openCalendarMode(nextMode: CalendarMode) {
    if (calendarOpening || calendarOpeningTimer.current !== null) return;
    // Primeiro pinta o estado de carregamento no botao. Montar o calendario
    // no mesmo clique pode bloquear o primeiro feedback em celulares lentos.
    setCalendarOpening(true);
    calendarOpeningTimer.current = window.setTimeout(() => {
      calendarOpeningTimer.current = null;
      selectCalendarMode(nextMode);
      setAnnualDisplay("annual");
      setAnnualMonth(periodStart.getUTCMonth());
      setCalendarOpen(true);
      setCalendarOpening(false);
    }, 80);
  }


  /** Apenas os meses do calendário anual atualmente publicado, sem acesso a anos futuros não aprovados. */
  const selectCalendarMonth = useCallback((nextMonth: number) => {
    if (!Number.isInteger(nextMonth) || nextMonth < 0 || nextMonth > 11) return;
    setAnnualMonth(nextMonth);
    setPeriodStart((current) => new Date(Date.UTC(current.getUTCFullYear(), nextMonth, 1, 12)));
  }, []);

  const selectAnnualDay = useCallback((isoDate: string, events: AnnualCalendarEvent[]) => {
    if (events.length === 0) return;

    const completeEvents = events.map((annualEvent): AgendaEvent => {
      const agendaEvent = payload?.events?.find((event) => event.id === annualEvent.id);
      if (agendaEvent) {
        return {
          ...agendaEvent,
          ...annualEvent,
          dateLabel: isoDate,
          responsiblePersonName: annualEvent.responsiblePersonName?.trim() || agendaEvent.responsiblePersonName || "",
        };
      }

      return {
        ...annualEvent,
        eventCollection: annualEvent.eventCollection ?? "",
        calendarColorKey: annualEvent.calendarColorKey ?? "",
        eventSubtype: annualEvent.eventSubtype ?? "",
        audience: "",
        responsiblePersonId: "",
        responsiblePersonName: annualEvent.responsiblePersonName ?? "",
        dateLabel: isoDate,
        locationLabel: "",
        recurrenceLabel: "",
        notes: "",
      };
    });

    const date = dateFromIso(isoDate);
    setSelectedDay({
      isoDate,
      dayNumber: date.getUTCDate(),
      month: date.getUTCMonth(),
      year: date.getUTCFullYear(),
      outsideMonth: false,
      isToday: isoDate === todayIso,
      events: completeEvents,
    });
  }, [payload?.events]);


  const modalCalendar = (
    <div className="grid gap-3">
      <div className="agenda-no-print sticky -top-3 z-30 -mx-3 -mt-3 grid gap-1.5 border-b border-[#123D2C]/10 bg-[#F7FAF2]/95 px-3 pb-2 pt-3 shadow-sm backdrop-blur sm:-top-5 sm:-mx-5 sm:-mt-5 sm:px-5 sm:pt-5">
        <div className="grid grid-cols-[2.25rem_minmax(0,0.8fr)_2.25rem_minmax(0,1fr)_minmax(0,1fr)] gap-1.5">
          <button type="button" onClick={() => move(-1)} aria-label="Período anterior" className="min-h-9 rounded-xl bg-white px-1 py-1.5 text-xs font-black text-[#123D2C] shadow ring-1 ring-[#123D2C]/10">←</button>
          <button type="button" onClick={goToday} className="min-h-9 min-w-0 rounded-xl bg-[#E9F2E7] px-1.5 py-1.5 text-xs font-black text-[#123D2C] shadow ring-1 ring-[#123D2C]/10">Hoje</button>
          <button type="button" onClick={() => move(1)} aria-label="Próximo período" className="min-h-9 rounded-xl bg-white px-1 py-1.5 text-xs font-black text-[#123D2C] shadow ring-1 ring-[#123D2C]/10">→</button>
          <button type="button" onClick={() => setFiltersOpen(true)} className="min-h-9 min-w-0 rounded-xl bg-white px-1.5 py-1.5 text-xs font-black text-[#123D2C] shadow ring-1 ring-[#123D2C]/10">Filtros</button>
          <button
            type="button"
            onClick={() => {
              setCalendarOpen(false);
              setAnnualGuideOpen(true);
            }}
            className="min-h-9 min-w-0 whitespace-nowrap rounded-xl bg-white px-1.5 py-1.5 text-xs font-black text-[#123D2C] shadow ring-1 ring-[#123D2C]/10"
          >
            <span className="sm:hidden">PDF</span>
            <span className="hidden sm:inline">Visão PDF</span>
          </button>
        </div>
        <ViewButtons view={view} onChange={setView} />
      </div>
      <section onTouchStart={onTouchStart} onTouchEnd={onTouchEnd} className="touch-pan-y">
        <CalendarRenderer view={view} events={visibleEvents} periodStart={periodStart} onSelectDay={selectDay} onSelectMonth={selectMonth} filterSummary={filterSummary} compactMonth />
      </section>
    </div>
  );

  return (
    <main className="min-h-screen bg-[#F7FAF2] text-[#10251C]">
      <TucxaPublicHeader
        navLabel="Agenda Viva"
        showSupport={false}
        topActions={[
          { label: "Voltar", href: "/solucoes/organizacao-em-harmonia/tucxa?semPopup=1&abrir=agenda-viva#modulos", variant: "secondary" },
          { label: "Ajuda", href: "#duvidas", action: "supportWhatsapp", variant: "secondary" },
        ]}
      />

      <section id="inicio" className="mx-auto max-w-6xl scroll-mt-48 px-4 py-5 sm:px-6 lg:px-8">
        <div className="rounded-[2rem] bg-[#123D2C] p-4 text-white shadow-xl shadow-green-900/15 ring-1 ring-[#123D2C]/10 sm:p-6">
          <div className="grid gap-4">
            <div>
              <p className="mb-1 text-[0.65rem] font-black uppercase tracking-[0.15em] text-[#D5EDDB]">Agenda Viva do TUCXA</p>
              <h1 className="text-2xl font-black leading-tight text-white sm:text-3xl">Saiba o que vem pela frente. Organize-se com tranquilidade.</h1>
              <p className="mt-2 text-sm font-semibold leading-6 text-white/95">As atividades do TUCXA em um só lugar: consulte datas, veja o que está programado e confira informações atualizadas, sem depender de um calendário antigo.</p>
            </div>

            {showReminders && <a className="agenda-no-print justify-self-start rounded-xl bg-white px-4 py-2 text-sm font-bold text-[#123D2C]" href="/solucoes/organizacao-em-harmonia/tucxa/agenda-viva/lembretes">Lembretes de quinta • Filhos da Corrente</a>}
            {loading && <p className="rounded-3xl bg-[#E9F2E7] p-4 font-bold text-[#123D2C]">Carregando agenda...</p>}
            {error && <p className="rounded-3xl bg-red-50 p-4 font-bold text-red-700 ring-1 ring-red-100">{error}</p>}
            {notice && <p className="rounded-3xl bg-emerald-50 p-4 font-bold text-emerald-800 ring-1 ring-emerald-100">{notice}</p>}

            {!loading && !error && (
              <>
                <section className="rounded-[1.75rem] bg-white/10 p-3 ring-1 ring-white/20 sm:p-4">
                  <div className="grid gap-3">
                    <div className="grid gap-2" aria-label="Conheça a Agenda Viva">
                      {([
                        { key: "why" as const, label: "Por que consultar a Agenda Viva?" },
                        { key: "how" as const, label: "Como consultar?" },
                      ]).map((item) => (
                        <button key={item.key} type="button" onClick={() => setIntroductionPopup(item.key)}
                          className="flex min-h-17 flex-col items-center justify-center gap-1 rounded-2xl bg-[#E9F2E7] px-3 py-3 text-center text-sm font-semibold text-[#123D2C] ring-1 ring-white/30 transition hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">
                          <span>{item.label}</span>
                          <span className="text-[0.62rem] font-black tracking-widest text-[#3F6653]">TOQUE PARA CONTINUAR</span>
                        </button>
                      ))}
                    </div>
                    <div className="grid grid-cols-1 gap-3" aria-label="Abrir calendário">
                      {calendarModeOptions.map((option) => (
                        <button
                          key={option.value}
                          type="button"
                          onClick={() => openCalendarMode(option.value)}
                          title={option.description}
                          disabled={calendarOpening}
                          aria-busy={calendarOpening}
                          aria-label={calendarOpening ? "Abrindo Agenda Viva do TUCXA" : `Abrir ${option.label}`}
                          className="flex min-h-24 flex-col items-center justify-center gap-2 rounded-2xl bg-white px-2 py-4 text-center text-sm font-black leading-tight text-[#123D2C] shadow-sm ring-1 ring-[#123D2C]/15 transition hover:bg-[#E9F2E7] disabled:cursor-progress focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#123D2C] sm:text-lg"
                        >
                          {calendarOpening ? (
                            <span role="status" aria-live="polite" className="flex flex-col items-center gap-2">
                              <span aria-hidden="true" className="h-5 w-5 animate-spin rounded-full border-2 border-[#123D2C]/20 border-t-[#123D2C]" />
                              <span>Abrindo Agenda Viva...</span>
                              <span className="text-[0.62rem] font-semibold text-[#2F6B43]">Preparando o calendário para consulta</span>
                            </span>
                          ) : (
                            <>
                              <span>{option.label}</span>
                              <span className="text-[0.6rem] font-black uppercase tracking-widest text-[#2F6B43]">CONSULTAR O CALENDÁRIO</span>
                            </>
                          )}
                        </button>
                      ))}
                    </div>
                  </div>
                </section>

              </>
            )}
          </div>
        </div>
      </section>

      {introductionPopup && (
        <ModalShell
          title={introductionPopup === "why" ? "Por que consultar a Agenda Viva?" : "Como consultar a Agenda Viva?"}
          onClose={() => setIntroductionPopup(null)}
        >
          {introductionPopup === "why" ? (
            <section className="grid gap-3 rounded-2xl bg-[#E9F2E7] p-3 sm:p-5">
              <p className="text-[0.65rem] font-black uppercase tracking-wider text-[#2F6B43]">Por que consultar</p>
              <h3 className="text-lg font-black text-[#123D2C]">A informação certa facilita o planejamento de todos.</h3>
              <p className="text-sm leading-6 text-[#395542]">A Agenda Viva reúne as datas dos trabalhos, eventos e atividades do TUCXA em um lugar só. Assim, é mais fácil se organizar e acompanhar alterações publicadas.</p>
              {[
                ["Para quem participa", "Consulte as datas e saiba quais atividades estão programadas antes de se deslocar."],
                ["Para os Filhos da Corrente", "Acompanhe trabalhos, reuniões, mutirões e períodos de férias em um calendário compartilhado."],
                ["Para a organização", "Utilize as informações publicadas para planejar responsabilidades e divulgar atividades com antecedência."],
              ].map(([title, body]) => (
                <article key={title} className="rounded-xl bg-white p-3 ring-1 ring-[#DCE8DF]">
                  <h4 className="text-sm font-black text-[#123D2C]">{title}</h4>
                  <p className="mt-1 text-xs leading-5 text-[#395542]">{body}</p>
                </article>
              ))}
            </section>
          ) : (
            <section className="grid gap-3 rounded-2xl bg-[#E9F2E7] p-3 sm:p-5">
              <p className="text-[0.65rem] font-black uppercase tracking-wider text-[#2F6B43]">Como consultar</p>
              <h3 className="text-lg font-black text-[#123D2C]">Encontre as atividades em poucos toques.</h3>
              {[
                ["1. Abra o calendário", "Toque em Agenda Viva do TUCXA para consultar a programação."],
                ["2. Escolha a visão", "Use MENSAL ou ANUAL. Na visão mensal, as setas ao lado do mês permitem avançar e voltar."],
                ["3. Selecione os calendários", "Use a marca de seleção para mostrar ou ocultar atividades. Toque no nome de uma classificação para ver somente suas cores."],
                ["4. Consulte os detalhes", "Toque em um dia para ver as atividades e os responsáveis disponíveis. Use PDF para imprimir ou salvar."],
              ].map(([title, body]) => (
                <article key={title} className="rounded-xl bg-white p-3 ring-1 ring-[#DCE8DF]">
                  <h4 className="text-sm font-black text-[#123D2C]">{title}</h4>
                  <p className="mt-1 text-xs leading-5 text-[#395542]">{body}</p>
                </article>
              ))}
            </section>
          )}
        </ModalShell>
      )}

      {annualGuideOpen && (
        <AnnualGuideModal
          events={filteredEvents}
          periodStart={periodStart}
          onClose={() => {
            setAnnualGuideOpen(false);
            if (calendarMode === "interactive") setCalendarOpen(true);
          }}
          onSelectMonth={selectMonth}
        />
      )}

      {calendarOpen && calendarMode === "interactive" && (
        <ModalShell title="Calendário interativo" onClose={() => setCalendarOpen(false)}>
          {modalCalendar}
        </ModalShell>
      )}

      {calendarOpen && calendarMode !== "interactive" && (
        <ModalShell
          title={`Agenda Viva do TUCXA - ${periodStart.getUTCFullYear()}`}
          onClose={() => setCalendarOpen(false)}
        >
          <div className="grid gap-3" data-av28-annual={calendarMode === "all" && annualDisplay === "annual" ? "true" : undefined}>
            <div className="agenda-no-print flex flex-wrap items-center justify-center gap-1.5" aria-label="Visualização e período do calendário">
              <div className="inline-flex items-center gap-1" role="group" aria-label="Tipo de visualização">
                <button type="button" onClick={() => setAnnualDisplay("monthly")} disabled={annualViewPreparing || annualViewUpdating} aria-pressed={annualDisplay === "monthly"}
                  className={`rounded-full px-1.5 py-0.5 text-[0.6rem] font-bold leading-tight ring-1 sm:px-2 sm:text-[0.65rem] ${annualDisplay === "monthly" ? "bg-[#123D2C] text-white ring-[#123D2C]" : "bg-white text-[#123D2C] ring-[#B7D0BF]"}`}>MENSAL</button>
                <button type="button" onClick={openPdfOptions} disabled={pdfOpening || pdfOptionsOpen}
                  aria-busy={pdfOpening} aria-label={pdfOpening ? "Abrindo opcoes do PDF" : "Abrir opcoes do PDF"}
                  className="inline-flex items-center gap-1 rounded-full bg-[#E9F2E7] px-1.5 py-0.5 text-[0.6rem] font-bold leading-tight text-[#123D2C] ring-1 ring-[#B7D0BF] disabled:cursor-wait sm:px-2 sm:text-[0.65rem]">
                  {pdfOpening && <span aria-hidden="true" className="inline-block h-2.5 w-2.5 animate-spin rounded-full border-2 border-current border-t-transparent" />}
                  {pdfOpening ? "Abrindo PDF..." : "PDF"}
                </button>
                <button type="button" onClick={showAnnualView} disabled={annualViewPreparing || annualViewUpdating}
                  aria-busy={annualViewPreparing || annualViewUpdating} aria-pressed={annualDisplay === "annual"}
                  className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[0.6rem] font-bold leading-tight ring-1 disabled:cursor-wait sm:px-2 sm:text-[0.65rem] ${annualDisplay === "annual" ? "bg-[#123D2C] text-white ring-[#123D2C]" : "bg-white text-[#123D2C] ring-[#B7D0BF]"}`}>
                  {(annualViewPreparing || annualViewUpdating) && <span aria-hidden="true" className="inline-block h-2.5 w-2.5 animate-spin rounded-full border-2 border-current border-t-transparent" />}
                  {annualViewPreparing || annualViewUpdating ? "Abrindo ANUAL..." : "ANUAL"}
                </button>
              </div>
            </div>
            {(annualViewPreparing || annualViewUpdating || pdfOpening) && (
              <p role="status" aria-live="polite" className="agenda-no-print text-center text-xs font-semibold text-[#123D2C]">
                {pdfOpening ? "Abrindo as opções do PDF..." : "Preparando os 12 meses do calendário..."}
              </p>
            )}
            <div data-av28-months className="grid min-w-0 gap-3">
            <AnnualCalendarView
              mode={calendarMode as AnnualCalendarMode}
              events={calendarModeEvents}
              year={periodStart.getUTCFullYear()}
              onSelectDay={selectAnnualDay}
              display={annualDisplay}
              month={annualMonth}
              onChangeDisplay={setAnnualDisplay}
              onChangeMonth={selectCalendarMonth}
              visibleMonths={calendarVisibleMonths}
              classificationOptions={classificationOptions}
              selectedClassifications={selectedCalendarClassifications}
              onToggleClassification={toggleCalendarClassification}
              onSelectAllClassifications={selectAllCalendarClassifications}
              onDeselectAllClassifications={deselectAllCalendarClassifications}
              filtersUpdating={filterUpdating || bulkSelectionPreparing !== null}
              pendingClassification={filterUpdateTarget}
              bulkSelectionPreparing={bulkSelectionPreparing}
              onOpenLegend={() => setHomePopup("legend")}
              onOpenClassificationLegend={(value) => {
                setLegendClassification(value);
                setHomePopup("classification");
              }}
              showTitle={false}
            />
            <ExceptionList events={calendarModeEvents} year={periodStart.getUTCFullYear()}
              month={annualDisplay === "monthly" ? annualMonth : undefined} />
            </div>
          </div>
        </ModalShell>
      )}

      {pdfOptionsOpen && (
        <PdfCalendarSelectionDialog
          classificationOptions={classificationOptions}
          initialSelection={pdfInitialClassifications}
          onClose={closePdfOptions}
          onPrint={printSelectedCalendars}
        />
      )}

      {homePopup && (
        <ModalShell
          title={homePopup === "legend" ? "Legendas e cores" : homePopup === "important" ? "Datas Importantes" : homePopup === "classification" ? `Legenda de ${classificationOptions.find((item) => publicClassificationKey(item.value) === publicClassificationKey(legendClassification ?? ""))?.label ?? legendClassification ?? "Calendário"}` : "Atividades e Responsáveis"}
          onClose={() => setHomePopup(null)}
        >
          {homePopup === "legend" ? (
            <div className="grid gap-3">
              <AgendaUnifiedLegend />
              <button type="button" onClick={() => setHomePopup("important")}
                className="rounded-xl bg-[#E9F2E7] px-4 py-3 text-sm font-bold text-[#123D2C]">
                Consultar Datas Importantes de {periodStart.getUTCFullYear()}
              </button>
            </div>
          ) : homePopup === "classification" ? (
            <AgendaUnifiedLegend
              classification={legendClassification}
              label={classificationOptions.find((item) => publicClassificationKey(item.value) === publicClassificationKey(legendClassification ?? ""))?.label}
            />
          ) : homePopup === "important" ? (
            <AgendaImportantDates
              events={interactiveSourceEvents.filter((event) => publicClassificationKey(event.classification) === "umbanda" && !isAppointmentEvent(event))}
              year={periodStart.getUTCFullYear()}
            />
          ) : (
            <AgendaResponsibleList
              events={interactiveSourceEvents.filter((event) => !isAppointmentEvent(event) && Boolean(event.responsiblePersonName?.trim()))}
              year={periodStart.getUTCFullYear()}
              unified
            />
          )}
        </ModalShell>
      )}

      {filtersOpen && (
        <ModalShell title="Filtros da Agenda Viva" onClose={() => setFiltersOpen(false)}>
          <div className="grid gap-4">
            <div className="grid gap-2 sm:grid-cols-4">
              <article className="rounded-3xl bg-[#123D2C] p-4 text-white">
                <p className="text-2xl font-black">{counters.future}</p>
                <p className="text-xs font-bold text-[#CFE2C7]">A partir de hoje</p>
              </article>
              <article className="rounded-3xl bg-[#E9F2E7] p-4 text-[#123D2C]">
                <p className="text-2xl font-black">{counters.total}</p>
                <p className="text-xs font-bold">Calendário completo</p>
              </article>
              <article className="rounded-3xl bg-white p-4 text-[#123D2C] ring-1 ring-[#123D2C]/10">
                <p className="text-2xl font-black">{counters.filtered}</p>
                <p className="text-xs font-bold">Resultado filtrado</p>
              </article>
              <article className="rounded-3xl bg-white p-4 text-[#123D2C] ring-1 ring-[#123D2C]/10">
                <p className="text-2xl font-black">{counters.visible}</p>
                <p className="text-xs font-bold">Na visão atual</p>
              </article>
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              <label className="grid gap-1 text-sm font-black text-[#123D2C]">
                Visão do conteúdo
                <select value={periodMode} onChange={(event) => setPeriodMode(event.target.value as PeriodMode)} className="rounded-2xl border border-slate-200 bg-white px-4 py-3 font-semibold text-slate-700 outline-none focus:border-[#31C16B]">
                  <option value="future">A partir da data atual</option>
                  <option value="all">Calendário completo, incluindo concluídos</option>
                </select>
              </label>
              <label className="grid gap-1 text-sm font-black text-[#123D2C]">
                Classificação do evento
                <select value={classification} onChange={(event) => setClassification(event.target.value)} className="rounded-2xl border border-slate-200 bg-white px-4 py-3 font-semibold text-slate-700 outline-none focus:border-[#31C16B]">
                  <option value="">Todos</option>
                  {(payload?.filters?.classifications ?? []).map((item) => <option key={item} value={item}>{item}</option>)}
                </select>
              </label>
              <label className="grid gap-1 text-sm font-black text-[#123D2C]">
                Público
                <select value={audience} onChange={(event) => setAudience(event.target.value)} className="rounded-2xl border border-slate-200 bg-white px-4 py-3 font-semibold text-slate-700 outline-none focus:border-[#31C16B]">
                  <option value="">Todos</option>
                  {(payload?.filters?.audiences ?? []).map((item) => <option key={item} value={item}>{item}</option>)}
                </select>
              </label>
              <label className="grid gap-1 text-sm font-black text-[#123D2C]">
                Pessoa associada/responsável
                <select value={responsible} onChange={(event) => setResponsible(event.target.value)} className="rounded-2xl border border-slate-200 bg-white px-4 py-3 font-semibold text-slate-700 outline-none focus:border-[#31C16B]">
                  <option value="">Todos</option>
                  <option value="__associated__">Somente minhas atividades</option>
                  {(payload?.filters?.responsiblePeople ?? []).map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
              </label>
              <label className="grid gap-1 text-sm font-black text-[#123D2C]">
                Período inicial
                <input type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} className="rounded-2xl border border-slate-200 bg-white px-4 py-3 font-semibold text-slate-700 outline-none focus:border-[#31C16B]" />
              </label>
              <label className="grid gap-1 text-sm font-black text-[#123D2C]">
                Período final
                <input type="date" value={endDate} onChange={(event) => setEndDate(event.target.value)} className="rounded-2xl border border-slate-200 bg-white px-4 py-3 font-semibold text-slate-700 outline-none focus:border-[#31C16B]" />
              </label>
            </div>

            <section className="rounded-3xl bg-white p-4 ring-1 ring-[#123D2C]/10">
              <p className="text-sm font-black text-[#123D2C]">Tipo de Evento</p>
              <p className="mt-1 text-xs font-semibold text-slate-500">Pode escolher mais de uma opção.</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" onClick={toggleAllEventTypes} className="rounded-2xl bg-white px-4 py-2 text-sm font-black text-[#123D2C] shadow ring-1 ring-[#123D2C]/10">
                  {eventTypes.length === (payload?.filters?.eventTypes ?? []).length ? "Deselecionar todos" : "Selecionar todos"}
                </button>
              </div>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {(payload?.filters?.eventTypes ?? []).map((option) => (
                  <label key={option.value} className="flex items-center gap-2 rounded-2xl bg-[#F7FAF2] p-3 text-sm font-bold text-[#123D2C] ring-1 ring-[#123D2C]/10">
                    <input type="checkbox" checked={eventTypes.includes(option.value)} onChange={() => toggleEventType(option.value)} className="h-5 w-5 accent-[#123D2C]" />
                    {option.label}
                  </label>
                ))}
              </div>
            </section>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <button type="button" onClick={clearFilters} className="rounded-2xl bg-white px-4 py-3 font-black text-[#123D2C] shadow ring-1 ring-[#123D2C]/10">Limpar filtros</button>
              <button type="button" onClick={saveDefaults} disabled={savingDefaults} className="rounded-2xl bg-[#E9F2E7] px-4 py-3 font-black text-[#123D2C] shadow ring-1 ring-[#123D2C]/10 disabled:cursor-not-allowed disabled:opacity-60">{savingDefaults ? "Salvando..." : "Salvar como padrão"}</button>
              <button type="button" onClick={() => setFiltersOpen(false)} className="rounded-2xl bg-[#123D2C] px-4 py-3 font-black text-white shadow ring-1 ring-[#123D2C]">Aplicar</button>
            </div>
          </div>
        </ModalShell>
      )}

      {selectedDay && <DayEventsModal day={selectedDay} onClose={() => setSelectedDay(null)} />}

      {/* Impressao isolada do restante da pagina. O calendario do modal continua
          sendo a unica fonte dos eventos; evita a segunda pagina fantasma. */}
      {typeof document !== "undefined" && (annualGuideOpen || (calendarOpen && calendarMode !== "interactive")) && createPortal(
        <section data-agenda-print-root
          data-umbanda-annual={umbandaAnnualPdf ? "true" : undefined}
          data-agenda-print-profile={printCalendarEvents.some((event) => publicClassificationKey(event.classification) === "umbanda")
            ? (printCalendarEvents.some((event) => publicClassificationKey(event.classification) !== "umbanda") ? "mixed" : "umbanda")
            : "others"}
          aria-label="Agenda Viva para impressao">
          {annualGuideOpen ? (
            <DynamicAnnualTucxaPoster events={filteredEvents} year={periodStart.getUTCFullYear()} />
          ) : (
            <AnnualCalendarView
              mode={calendarMode as AnnualCalendarMode}
              events={printCalendarEvents}
              title={umbandaAnnualPdf ? `Agenda Viva do TUCXA - Umbanda ${periodStart.getUTCFullYear()}` : undefined}
              year={periodStart.getUTCFullYear()}
              display={annualDisplay}
              month={annualMonth}
              visibleMonths={calendarMode === "all" && annualDisplay === "monthly" ? [annualMonth] : undefined}
              classificationOptions={printClassificationOptions}
            />
          )}
          {!annualGuideOpen && calendarMode === "all" && (
            <div className="mt-2 grid gap-2" data-agenda-print-extra>
              {printCalendarEvents.some((event) => publicClassificationKey(event.classification) === "umbanda") && (
                <AgendaImportantDates
                  events={printCalendarEvents.filter((event) => publicClassificationKey(event.classification) === "umbanda")}
                  year={periodStart.getUTCFullYear()}
                  month={annualDisplay === "monthly" ? annualMonth : undefined}
                />
              )}
              {printCalendarEvents.some((event) => publicClassificationKey(event.classification) !== "umbanda") && (
                <AgendaResponsibleList
                  events={printCalendarEvents.filter((event) => publicClassificationKey(event.classification) !== "umbanda")}
                  year={periodStart.getUTCFullYear()}
                  month={annualDisplay === "monthly" ? annualMonth : undefined}
                />
              )}
            </div>
          )}
          <ExceptionList events={annualGuideOpen ? filteredEvents : printCalendarEvents} year={periodStart.getUTCFullYear()}
            month={!annualGuideOpen && annualDisplay === "monthly" ? annualMonth : undefined} />
        </section>,
        document.body,
      )}
    </main>
  );
}
