"use client";
import { appointmentTotal } from "@/lib/organizacao-em-harmonia/tucxa-ag67-counts";

import { ag61Impact } from "@/lib/organizacao-em-harmonia/tucxa-ag61";
import { useAg61Confirmation } from "@/components/organizacao-em-harmonia/tucxa-ag61-impact";

import { AG57_RECEPTION_PHONE, ag57Name, ag57Phone, type Ag57Mode } from "@/lib/organizacao-em-harmonia/tucxa-ag57";

import { ag63Email, AG63_EMAIL_OCCUPIED, AG63_EMAIL_UNAVAILABLE, AG63_EMAIL_INVALID } from "@/lib/organizacao-em-harmonia/tucxa-ag63";
import { ag59Modes, ag59ValidEmail } from "@/lib/organizacao-em-harmonia/tucxa-ag59";
import {firstTimeLabel} from "@/lib/organizacao-em-harmonia/tucxa-ag50";
import {conflict,totalCapacity,validSize,type Existing} from "@/lib/organizacao-em-harmonia/tucxa-ag49";
import { Ag62VisitFields } from "@/components/organizacao-em-harmonia/tucxa-ag62-visit";
import { AG62_EMPTY_VISIT, AG62_VISIT_ERROR, ag62Visit, ag62FirstEntity, ag66DirectFirstVisit, ag66AssistedVisit, ag67FirstBooking, ag66IsPasse, type Ag62Visit } from "@/lib/organizacao-em-harmonia/tucxa-ag62";
import { LinkDirectory } from "@/components/organizacao-em-harmonia/tucxa-ag48-links";
import { triageMovement, triageNeighbors } from "@/lib/organizacao-em-harmonia/tucxa-ag46-triage";
import { effectiveForwardingLetter, forwardingAction } from "@/lib/organizacao-em-harmonia/tucxa-ag68";
import { firstLastName, cadernoSearchMatches, bookingForwardingVisible, arrivalIsPending } from "@/lib/organizacao-em-harmonia/tucxa-ag40-triage";
import { serviceOrder } from "@/lib/organizacao-em-harmonia/tucxa-ag39-order";
import { entityMatchesOperationalFilter, groupOperationalAppointments, operationalBookingAllowed, operationalServiceDateLabel, paginateOperationalGroups, type OperationalGroup } from "@/lib/organizacao-em-harmonia/tucxa-ag44-operational-groups";

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  FilhoCorrentePanelHeader,
  filhoAgendamentoSignOutAction,
  filhoSupportAction,
} from "@/components/organizacao-em-harmonia/filho-corrente-panel-header";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { ServiceDatePicker } from "@/components/organizacao-em-harmonia/tucxa-ag38-history";
import { TucxaGestaoContent } from "./gestao/gestao";
import { TucxaDiagnosticoEnviosContent } from "@/components/organizacao-em-harmonia/tucxa-diagnostico-envios";
import { disambiguatedPersonDisplayNames, firstTwoPersonNames } from "@/lib/organizacao-em-harmonia/person-display";

import { dualAttendanceLabels } from "@/lib/organizacao-em-harmonia/tucxa-dual-attendance";

const API_PATH = "/api/organizacao-em-harmonia/filhos-corrente/agendamento-piloto";
const LEGACY_BOOKING_API = "/api/organizacao-em-harmonia/filhos-corrente/agendamentos";
const UNIFIED_LOGIN = "/solucoes/organizacao-em-harmonia/agendamento/login";
const pageHref = "/solucoes/organizacao-em-harmonia/tucxa/filho-da-corrente/painel/atendimento/agendamento-piloto";
const PERSONAL_REGISTRATION_HREF = "/solucoes/organizacao-em-harmonia/tucxa/filho-da-corrente/painel/atualizar-dados";

type ViewMode = "entity_day" | "day_entity" | "both";
type TriageDisplayOrder = "booking" | "alphabetical";
type ModalKind = "agendar" | "acolhimento" | "painel" | "consultar" | "encaminhamento" | "gestao" | "entidades" | "cadastros" | "configuracoes" | "diagnostico" | "ajuda" | null;
type BookingMode = "date" | "entity";
type ConsultStatus = "requested" | "confirmed" | "unconfirmed" | "arrived" | "absent" | "cancelled";
const ALL_CONSULT_STATUSES: ConsultStatus[] = ["requested", "confirmed", "unconfirmed", "arrived", "absent", "cancelled"];
type DateOption = { date: string; weekday: "segunda" | "terca"; monthOccurrence: number; label: string };
type Medium = { personId: string; name: string; whatsapp: string; whatsappUrl: string };
type Entity = { id: string; name: string; slug: string; capacity: number; booked: number; available: number; isAvailable: boolean; suspendedReason: string; mediums: Medium[] };
type EntityCatalogItem = {
  id: string;
  name: string;
  line: string;
  displayOrder: number;
  displayOrderMonday: number;
  displayOrderTuesday: number;
  slug: string;
  description: string;
  capacity: number;
  active: boolean;
  appointmentEnabled: boolean;
  cavalinhoWhatsappEnabled: boolean;
  acceptsFirstTimeTransfers: boolean;
  allowsNondefaultBooking: boolean;
  allowsSameDayBooking: boolean;
  mondayOccurrences: number[];
  tuesdayOccurrences: number[];
  mediums: Medium[];
};
type EntityAvailableDate = { date: string; label: string; available: number; capacity: number };
type EntityOverview = { entityId: string; name: string; nextDate: string; nextLabel: string; available: number; capacity: number };
type EntityCalendarState = { entity: EntityCatalogItem; dates: EntityAvailableDate[] };

type Appointment = {
  id: string;
  personId: string;
  entityId: string;
  entityName: string;
  consulenteName: string;
  whatsapp: string;
  appointmentDate: string;
  appointmentTime: string;
  status: string;
  historicalMovement?: string;
  targetEntityName?: string;
  confirmationStatus: string;
  confirmationExpiresAt: string;
  createdAt: string;
  order: number | null;
  arrivalStatus: string;
  arrivalOrder: number | null;
  forwardedAt: string;
  forwardedByPersonId: string;
  cancelledAt: string;
  cancellationReason: string;
  previousEntityId: string;
  previousEntityName: string;
  entityChangeReason: string;
  entityChangeMode: string;
  entityChangedAt: string;
  isFirstTimeAppointment: boolean;
  firstTimeIndicatorActive: boolean;
  excessAuthorizationLabel?: string;
  priorityFirstService: boolean;
  servicePriority: number | null;
  firstTimeOriginalEntityId: string;
  firstTimeOriginalEntityName: string;
};
type PendingLinkRequest = {
  id: string;
  requester_person_id: string;
  requested_name: string;
  requested_whatsapp: string | null;
  relationship: string;
  first_time: boolean;
  usual_entity: string | null;
};

function isPendingLinkRequest(value: unknown): value is PendingLinkRequest {
  if (!value || typeof value !== "object") return false;
  const item = value as Record<string, unknown>;
  return typeof item.id === "string"
    && typeof item.requester_person_id === "string"
    && typeof item.requested_name === "string"
    && (item.requested_whatsapp === null || typeof item.requested_whatsapp === "string")
    && typeof item.relationship === "string"
    && typeof item.first_time === "boolean"
    && (item.usual_entity === null || typeof item.usual_entity === "string");
}

type RelatedConsulente = {
  relationshipId: string;
  historyAppointmentId: string;
  relatedPersonId: string;
  fullName: string;
  relationship: string;
  whatsapp: string;
  active: boolean;
  defaultEntityId: string;
  defaultEntityName: string;
  allowDifferentEntity: boolean;
};

function relatedConsulenteKey(item: RelatedConsulente) {
  if (item.relationshipId) return `relationship:${item.relationshipId}`;
  if (item.historyAppointmentId) return `history:${item.historyAppointmentId}`;
  if (item.relatedPersonId) return `person:${item.relatedPersonId}`;
  return `snapshot:${item.fullName}|${item.relationship}`;
}

type Settings = {
  confirmationCutoff: string;
  autoCancelExpiredConfirmations: boolean;
  enforceArrivalWindow: boolean;
  appointmentTime: string;
  arrivalWindow: string;
  doorClosesAt: string;
  doorReopensAt: string;
  endTime: string;
  daysAhead: number;
  smsEnabled: boolean;
  selfServiceViewMode: ViewMode;
  useDefaultEntity: boolean;
  allowDifferentEntity: boolean;
  serviceOrderMode: "booking" | "arrival";
  triageDisplayOrder: TriageDisplayOrder;
  triageEntityPaginationEnabled: boolean;
  triageConsulentePaginationEnabled: boolean;
  triageCadernoPaginationEnabled: boolean;
  forwardingPaginationEnabled: boolean;
  confirmationReminderOffsetsHours: number[];
  cavalinhoDailyWhatsappEnabled: boolean;
  cavalinhoDailyWhatsappTime: string;
  receptionDailyWhatsappEnabled: boolean;
  receptionDailyWhatsappTime: string;
  automaticDispatchWeekdays: number[];
  cavalinhoNoticeEntityIds: string[];
};
type ReceptionPreferences = { linkPageSize?:number; showViews?:boolean; showLetters?:boolean; showForwardingLetters?:boolean; paginateLinks?:boolean; receptionLinkRequestChannels: string[]; receptionEntityChangeChannels: string[]; receptionRescheduleChannels: string[]; receptionCancellationChannels: string[]; receptionNewBookingChannels: string[]; receptionSummaryChannels: string[]; receptionSummaryViewMode: ViewMode; receptionEntityOrderMode: "alphabetical" | "custom"; receptionOpenAcolhimentoOnLogin: boolean };
type Payload = {
  profile: { fullName: string; whatsapp?: string; canManage: boolean; excessRole?: "recepcao" | "coordenacao" | null };
  settings: Settings;
  dates: DateOption[];
  selectedDate: string;
  entities: Entity[];
  entityCatalog: EntityCatalogItem[];
  cavalinhos: Array<{ id: string; name: string; whatsapp: string }>;
  appointments: Appointment[];
  dayClosures: Array<{ stage: string; finalizedAt: string }>;
  receptionPreferences: ReceptionPreferences;
  summary: SummaryCounts;
};
type FoundPerson = { firstTimeOnly?: boolean; contact?:string; recipient?:{recipient_name:string;phone:string;origin:string}; id: string; fullName: string; whatsapp: string; email: string; defaultEntityId?: string; defaultEntityName?: string; allowDifferentEntity?: boolean; allowFilhoCorrenteBooking?: boolean; relatedConsulentes?: RelatedConsulente[] };
type AccessInfo = { login?: string; temporaryPassword?: string; loginUrl?: string; whatsappUrl?: string; emailSent?: boolean };
type BookingResult = { notificationName?:string; notificationPhone?:string;
  appointment?: { id: string; personName: string; appointmentDate: string; appointmentTime: string; entityName: string; order: number | null; confirmationDeadline: string };
  confirmation?: { url: string; whatsapp: { sent: boolean; provider: string; error?: string } };
};
type CompletedBooking = BookingResult & { whatsapp: string; contactName?: string; alternateContact?: boolean };
type SuccessNotice = { title: string; message: string };
type RescheduleOption = { entityId: string; name: string; line: string; dates: Array<{ date: string; label: string; available: number }> };
type RescheduleRequest = { appointmentId: string; consulenteName: string; currentEntityId: string; selectedEntityId: string; selectedDate: string; options: RescheduleOption[]; otherEntityAllowed: boolean };
type ErrorNotice = { title: string; message: string };
type CancelRequest = { appointmentId: string; consulenteName: string; reason: string; attachment: File | null };
type EntityChangeOptions = {
  appointmentDate: string;
  firstTimeCount: number;
  authorizedCount: number;
  scheduledCount: number;
  availableCount: number;
  requiredCapacity: number;
  entities: Entity[];
};
type EntityChangeRequest = {
  mode: "individual" | "bulk";
  appointmentIds: string[];
  consulenteName: string;
  currentEntityId: string;
  currentEntityName: string;
  firstTimeCount: number;
  newEntityId: string;
  reason: string;
  notify: boolean;
  attachment: File | null;
};
type AlphabetPickerState = { letter: string; people: FoundPerson[] };
type EntityAlphabetPickerState = { letter: string; entities: EntityCatalogItem[] };
type SummaryMode = "date" | "future" | "period" | "before";
type SummaryCounts = {
  mode: SummaryMode;
  date: string;
  fromDate: string;
  scheduled: number;
  confirmed: number;
  unconfirmed: number;
  arrived: number;
};

type SettingsDraft = {
  serviceOrderMode: "booking" | "arrival";
  triageDisplayOrder: TriageDisplayOrder;
  confirmationCutoff: string;
  autoCancelExpiredConfirmations: boolean;
  enforceArrivalWindow: boolean;
  triageEntityPaginationEnabled: boolean;
  triageConsulentePaginationEnabled: boolean;
  triageCadernoPaginationEnabled: boolean;
  forwardingPaginationEnabled: boolean;
  reminderOffsets: string;
  summaryEmail: boolean;
  summaryWhatsapp: boolean;
  newBookingEmail: boolean;
  newBookingWhatsapp: boolean;
  linkRequestEmail: boolean;
  linkRequestWhatsapp: boolean;
  entityChangeEmail: boolean;
  entityChangeWhatsapp: boolean;
  rescheduleEmail: boolean;
  rescheduleWhatsapp: boolean;
  cancellationEmail: boolean;
  cancellationWhatsapp: boolean;
  summaryViewMode: ViewMode;
  entityOrderMode: "alphabetical" | "custom";
  openAcolhimentoOnLogin: boolean;
  linkPageSize:number; showViews:boolean; showLetters:boolean; showForwardingLetters:boolean; paginateLinks:boolean;
  cavalinhoDailyWhatsappEnabled: boolean;
  cavalinhoDailyWhatsappTime: string;
  receptionDailyWhatsappEnabled: boolean;
  receptionDailyWhatsappTime: string;
  automaticDispatchWeekdays: number[];
  cavalinhoNoticeEntityIds: string[];
};

function shortDate(value: string) {
  if (!value) return "";
  return new Date(`${value}T12:00:00Z`).toLocaleDateString("pt-BR", { timeZone: "UTC", weekday: "short", day: "2-digit", month: "2-digit" });
}

function formatDateInputPtBr(value: string) {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : value;
}

function parseDateInputPtBr(value: string) {
  const digits = value.replace(/\D/g, "").slice(0, 8);
  if (digits.length !== 8) return value;
  return `${digits.slice(4, 8)}-${digits.slice(2, 4)}-${digits.slice(0, 2)}`;
}

/** Agrupa datas civis por mês, mantendo o value ISO e a seleção existente. */
function groupedDateOptions(dates: ReadonlyArray<{ date: string; label: string }>) {
  const groups = new Map<string, Array<{ date: string; label: string }>>();
  for (const item of dates) {
    const key = item.date.slice(0, 7);
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  return [...groups].map(([key, items]) => (
    <optgroup key={key} label={monthYearLabel(`${key}-01`)}>
      {items.map((item) => <option key={item.date} value={item.date}>{item.label}</option>)}
    </optgroup>
  ));
}

function monthYearLabel(value: string) {
  if (!value) return "";
  const label = new Date(`${value.slice(0, 7)}-01T12:00:00Z`).toLocaleDateString("pt-BR", {
    timeZone: "UTC",
    month: "long",
    year: "numeric",
  });
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function todaySaoPaulo() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function statusLabel(item: Appointment) {
  if (item.status === "cancelado") return item.historicalMovement === "reschedule" ? "Reagendado" : item.historicalMovement === "entity_change" ? "Trocou de Entidade" : "Cancelado";
  if (item.arrivalStatus === "arrived") return item.arrivalOrder ? `Chegou · chegada ${item.arrivalOrder}` : "Chegou";
  if (item.arrivalStatus === "absent") return "Não Chegou";
  if (item.confirmationStatus === "confirmed") return "Confirmado";
  if (item.confirmationStatus === "expired") return "Prazo encerrado";
  if (item.confirmationStatus === "declined") return "Não comparecerá";
  if (item.status === "solicitado") return "Solicitado";
  return "Não Confirmado";
}

function statusClasses(item: Appointment) {
  if (item.status === "cancelado") return "bg-red-50 text-red-700 ring-red-200";
  if (item.arrivalStatus === "arrived") return "bg-blue-50 text-blue-800 ring-blue-200";
  if (item.arrivalStatus === "absent") return "bg-orange-50 text-orange-800 ring-orange-200";
  if (item.confirmationStatus === "confirmed") return "bg-emerald-50 text-emerald-800 ring-emerald-200";
  if (item.confirmationStatus === "expired") return "bg-slate-100 text-slate-700 ring-slate-200";
  if (item.confirmationStatus === "declined") return "bg-rose-50 text-rose-800 ring-rose-200";
  if (item.status === "solicitado") return "bg-amber-50 text-amber-900 ring-amber-200";
  return "bg-violet-50 text-violet-800 ring-violet-200";
}

function cancellationDisplayReason(reason: string) {
  const normalized = reason
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
  if (normalized === "informou pelo link de confirmacao que nao podera comparecer") {
    return "consulente não poderá comparecer";
  }
  return reason.trim();
}

function compareTriageAppointments(
  left: Appointment,
  right: Appointment,
  displayOrder: TriageDisplayOrder,
) {
  if (displayOrder === "alphabetical") {
    const personOrder = left.consulenteName.localeCompare(right.consulenteName, "pt-BR", { sensitivity: "base" });
    if (personOrder !== 0) return personOrder;
  }

  const leftBookingOrder = left.order ?? Number.MAX_SAFE_INTEGER;
  const rightBookingOrder = right.order ?? Number.MAX_SAFE_INTEGER;
  if (leftBookingOrder !== rightBookingOrder) return leftBookingOrder - rightBookingOrder;

  const createdOrder = left.createdAt.localeCompare(right.createdAt);
  if (createdOrder !== 0) return createdOrder;

  return left.id.localeCompare(right.id);
}

function normalizeSearchText(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLocaleLowerCase("pt-BR");
}

function FirstTimeBadge({ visible }: { visible: boolean }) {
  if (!visible) return null;
  return (
    <span className="mt-1 inline-flex rounded-full bg-fuchsia-50 px-2 py-0.5 text-[9px] font-black uppercase tracking-[0.08em] text-fuchsia-800 ring-1 ring-fuchsia-200">
      Primeira vez
    </span>
  );
}

function entityDirectoryKey(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLocaleUpperCase("pt-BR");
}

// Telefone local sem DDD não pode identificar uma pessoa nem abrir cadastro sem WhatsApp.
function phoneWithoutDdd(value: string) {
  const typed = value.trim();
  const digits = typed.replace(/\D/g, "");
  return /^[+()\d\s.\-]+$/.test(typed) && (digits.length === 8 || digits.length === 9);
}

function incompleteNumericPhone(value: string) {
  const typed = value.trim();
  const digits = typed.replace(/\D/g, "");
  return /^[+()\d\s.\-]+$/.test(typed) && digits.length > 0 && digits.length < 8;
}

function displayWhatsapp(phone: string) {
  const digits = phone.replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "");
  if (digits.length === 11) return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
  if (digits.length === 10) return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  return phone;
}

function whatsappHref(phone: string, message: string) {
  const digits = phone.replace(/\D/g, "");
  if (!digits) return "";
  const normalized = digits.startsWith("55") ? digits : `55${digits}`;
  return `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`;
}

async function authToken() {
  const { data } = await supabaseBrowser.auth.getSession();
  return data.session?.access_token || "";
}

function eligiblePilotExceptionDates(mondays: number[], tuesdays: number[], start: string): string[] {
  const dates: string[] = [];
  for (let offset = 0; offset < 120; offset += 1) {
    const date = new Date(`${start}T12:00:00`);
    date.setDate(date.getDate() + offset);
    const occurrence = Math.floor((date.getDate() - 1) / 7) + 1;
    if ((date.getDay() === 1 && mondays.includes(occurrence)) || (date.getDay() === 2 && tuesdays.includes(occurrence))) {
      dates.push(`${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`);
    }
  }
  return dates;
}

export default function AgendamentoPilotoRecepcaoPage() {
  const [payload, setPayload] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const {ask:askAg61,dialog:ag61Dialog}=useAg61Confirmation();
  const [modal, setModal] = useState<ModalKind>(null);
  const [gestaoView, setGestaoView] = useState<"inicio" | "envios" | "relatorios" | "historico" | "agendamentos">("inicio");
  const [gestaoResetKey, setGestaoResetKey] = useState(0);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [phone, setPhone] = useState("");
  const [needsDdd, setNeedsDdd] = useState(false);
  const [phoneDdd, setPhoneDdd] = useState("");
  const [searchResults, setSearchResults] = useState<FoundPerson[]>([]);
  const [bookingMode, setBookingMode] = useState<BookingMode>("date");
  const [bookingEntityLookupId, setBookingEntityLookupId] = useState("");
  const [bookingEntityDateLabel, setBookingEntityDateLabel] = useState("");
  const [bookingEntityAvailable, setBookingEntityAvailable] = useState<number | null>(null);
  const [bookingEntityDates, setBookingEntityDates] = useState<EntityAvailableDate[]>([]);
  const [bookingContextLocked, setBookingContextLocked] = useState(false);
  const [alphabetLetters, setAlphabetLetters] = useState<string[]>(() => "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split(""));
  const [alphabetPicker, setAlphabetPicker] = useState<AlphabetPickerState | null>(null);
  const [alphabetReturnLetter, setAlphabetReturnLetter] = useState("");
  const [alphabetLoading, setAlphabetLoading] = useState(false);
  const [entityDirectoryQuery, setEntityDirectoryQuery] = useState("");
  const [entityDirectorySearch, setEntityDirectorySearch] = useState("");
  const [entityAlphabetPicker, setEntityAlphabetPicker] = useState<EntityAlphabetPickerState | null>(null);
  const [entityReturnLetter, setEntityReturnLetter] = useState("");
  const [entityEditorOpen, setEntityEditorOpen] = useState(false);
  const [entityEditorSection, setEntityEditorSection] = useState<"permissoes" | "dias" | "indisponibilidades" | "extraordinario" | null>(null);
  const [entityExceptionDate, setEntityExceptionDate] = useState(() => todaySaoPaulo());
  const [extraordinaryDate, setExtraordinaryDate] = useState("");
  const [extraordinaryEligibleDates, setExtraordinaryEligibleDates] = useState<DateOption[]>([]);
  const extraordinaryRequest = useRef(0);
  const [extraordinaryCapacity, setExtraordinaryCapacity] = useState("4");
  const [extraordinaryDates, setExtraordinaryDates] = useState<Array<{ id: string; starts_on: string; capacity: number | null }>>([]);

  const [entityExceptions, setEntityExceptions] = useState<Array<{ id: string; date: string; reason: string }>>([]);
  const [entityExceptionReason, setEntityExceptionReason] = useState("");
  const [foundPerson, setFoundPerson] = useState<FoundPerson | null>(null);
  const [personNotFound, setPersonNotFound] = useState(false);
  const [entityId, setEntityId] = useState("");
  const [notes, setNotes] = useState("");
  const [contactMode, setContactMode] = useState<"consulente" | "alternate">("consulente");
  const [alternateContact, setAlternateContact] = useState({ name: "", relationship: "", whatsapp: "", relatedPersonId: "", relationshipId: "", historyAppointmentId: "" });
  const [selectedRelatedKey, setSelectedRelatedKey] = useState("");
  const [relatedPreferenceKey, setRelatedPreferenceKey] = useState("");
  const [relatedPreferenceDraft, setRelatedPreferenceDraft] = useState({ defaultEntityId: "", allowDifferentEntity: true });
  const [pendingLinksOpen, setPendingLinksOpen] = useState(false);
  const [pendingLinks, setPendingLinks] = useState<PendingLinkRequest[]>([]);
  const [pendingLinksLoading, setPendingLinksLoading] = useState(false);
  const directoryBack=useRef<()=>boolean>(null);
  const [contactChoice,setContactChoice]=useState("auto");
  const [contactPopup,setContactPopup]=useState(false);
  const [directoryLinks,setDirectoryLinks]=useState<Array<{id:string;fullName:string;whatsapp:string;relationship?:string}>>([]);
  const [directoryOwner,setDirectoryOwner]=useState<{id:string;fullName:string;whatsapp:string}|null>(null);
  const [visit,setVisit]=useState<Ag62Visit>(AG62_EMPTY_VISIT);
  const [responsibleVisit,setResponsibleVisit]=useState<Ag62Visit>(AG62_EMPTY_VISIT);
  const [directory,setDirectory]=useState<Array<{id:string;fullName:string;whatsapp:string}>|null>(null);
  const [review,setReview]=useState(false);
  const [includeOwner,setIncludeOwner]=useState(true);
  const [linkedChoices,setLinkedChoices]=useState<Record<string,{entityId:string;date:string}>>({});
  const [linkedDate,setLinkedDate]=useState("");
  const [dayOptions,setDayOptions]=useState<(Existing & {available:number})[]>([]);
  const [dayPrior,setDayPrior]=useState<Existing[]>([]);
  const [dayNotice,setDayNotice]=useState("");
  const daySequence=useRef(0);
  const [editingLinked,setEditingLinked]=useState<RelatedConsulente|null>(null);
  const [linkedEntity,setLinkedEntity]=useState("");
  const confirming=useRef(false);
  const [linkedEditorOpen, setLinkedEditorOpen] = useState(false);
  const [linkedFormPopupOpen, setLinkedFormPopupOpen] = useState(false);
  const [linkedWhatsappListOpen, setLinkedWhatsappListOpen] = useState(false);
  const [linkedLookupCompleted, setLinkedLookupCompleted] = useState(false);
  const [linkedLookupFound, setLinkedLookupFound] = useState(false);
  const [linkedLookupDefaultEntity, setLinkedLookupDefaultEntity] = useState("");
  const [linkedLookupLoading, setLinkedLookupLoading] = useState(false);
  const [linkedFirstTime, setLinkedFirstTime] = useState<boolean | null>(null);
  const [linkedDefaultEntityId, setLinkedDefaultEntityId] = useState("");
  const [linkedMode, setLinkedMode] = useState<"whatsapp" | "sem-whatsapp">("whatsapp");
  const [linkedForm, setLinkedForm] = useState({ relationshipId: "", relatedPersonId: "", fullName: "", whatsapp: "", relationship: "" });

  const [newPerson, setNewPerson] = useState({ fullName: "", email: "", password: "", privacyAccepted: false });
  const [showNewPersonPassword, setShowNewPersonPassword] = useState(false);
  const [accessInfo, setAccessInfo] = useState<AccessInfo | null>(null);
  const [bookingResult, setBookingResult] = useState<CompletedBooking | null>(null);
  const [bookingReturnToTriagem, setBookingReturnToTriagem] = useState(false);
  const [bookingReturnModal, setBookingReturnModal] = useState<ModalKind>(null);
  const [successNotice, setSuccessNotice] = useState<SuccessNotice | null>(null);
  const [errorNotice, setErrorNotice] = useState<ErrorNotice | null>(null);
  const [cancelRequest, setCancelRequest] = useState<CancelRequest | null>(null);
  const [entityChangeRequest, setEntityChangeRequest] = useState<EntityChangeRequest | null>(null);
  const [entityChangeOptions, setEntityChangeOptions] = useState<EntityChangeOptions | null>(null);
  const [entityChangeOptionsLoading, setEntityChangeOptionsLoading] = useState(false);
  const [entityChangeOptionsError, setEntityChangeOptionsError] = useState("");
  const entityChangeOptionsSequence = useRef(0);
  const [rescheduleRequest, setRescheduleRequest] = useState<RescheduleRequest | null>(null);
  const [rescheduleConfirmationUrl, setRescheduleConfirmationUrl] = useState("");
  const [rescheduleLoading, setRescheduleLoading] = useState(false);
  const [summaryMode, setSummaryMode] = useState<SummaryMode>("date");
  const [summaryDate, setSummaryDate] = useState("");
  const [summaryDateTo, setSummaryDateTo] = useState("");
  const [summaryOverride, setSummaryOverride] = useState<SummaryCounts | null>(null);
  const [, setSummaryLoading] = useState(false);
  const [entityOverview, setEntityOverview] = useState<Record<string, EntityOverview>>({});
  const [entityOverviewLoading, setEntityOverviewLoading] = useState(false);
  const [entityPage, setEntityPage] = useState(1);
  const [entityAvailabilityQuery, setEntityAvailabilityQuery] = useState("");
  const [entityAvailabilityLetter, setEntityAvailabilityLetter] = useState("");
  const [entitiesReturnToBooking, setEntitiesReturnToBooking] = useState(false);
  const [entityCalendar, setEntityCalendar] = useState<EntityCalendarState | null>(null);
  const [consultStatuses, setConsultStatuses] = useState<ConsultStatus[]>(ALL_CONSULT_STATUSES);
  const [consultPage, setConsultPage] = useState(1);
  const [consultSearch, setConsultSearch] = useState("");
  const [consultEntitySearch, setConsultEntitySearch] = useState("");
  const [consultEntityLetter, setConsultEntityLetter] = useState("");
  const [consultLetter, setConsultLetter] = useState("");
  const [showConsultStatusFilter, setShowConsultStatusFilter] = useState(false);
  const [consultDisplayMode, setConsultDisplayMode] = useState<"lista" | "lista_consulente" | "caderno" | "caderno_amplo">("caderno");
  const [forwardingView, setForwardingView] = useState<"entity" | "consulente">("entity");
  const [forwardingWide, setForwardingWide] = useState(false);
  const [forwardingStage, setForwardingStage] = useState<"pending" | "completed">("pending");
  const [finalizingStage, setFinalizingStage] = useState<"triage" | "forwarding" | null>(null);
  const [forwardingPage, setForwardingPage] = useState(1);
  const [forwardingSearch, setForwardingSearch] = useState("");
  const [selectedForwardingLetter, setForwardingLetter] = useState("");
  const [cadernoOrders, setCadernoOrders] = useState<Record<string, string>>({});
  const [openAppointmentActions, setOpenAppointmentActions] = useState<Record<string, boolean>>({});
  const [settingsDraft, setSettingsDraft] = useState<SettingsDraft | null>(null);
  const [settingsSection, setSettingsSection] = useState<string | null>(null);
  const [showCavalinhoPicker, setShowCavalinhoPicker] = useState(false);
  const [cavalinhoPickerPage, setCavalinhoPickerPage] = useState(1);
  const [editPerson, setEditPerson] = useState({ fullName: "", whatsapp: "", email: "", defaultEntityId: "", allowDifferentEntity: true, allowFilhoCorrenteBooking: false });
  const [editEntity, setEditEntity] = useState({
    entityId: "",
    name: "",
    description: "",
    capacity: "4",
    displayOrder: "1000",
    displayOrderMonday: "1000",
    displayOrderTuesday: "1000",
    cavalinhoPersonId: "",
    mondayOccurrences: [] as number[],
    tuesdayOccurrences: [] as number[],
    active: true,
    cavalinhoWhatsappEnabled: false,
    acceptsFirstTimeTransfers: false,
    allowsNondefaultBooking: false,
    allowsSameDayBooking: false,
  });
  const [cadastroMode, setCadastroMode] = useState<"menu" | "consulentes" | "entidades">("menu");
  const [showCreateConsulente, setShowCreateConsulente] = useState(false);
  const [newPersonWhatsapp, setNewPersonWhatsapp] = useState("");
  const [assistedStep, setAssistedStep] = useState<"identity" | "contact">("identity");
  const [assistedEmailError, setAssistedEmailError] = useState("");
  const assistedEmailCheck = useRef(0);
  const [assistedEmailBusy, setAssistedEmailBusy] = useState(false);
  const [responsibleMatches, setResponsibleMatches] = useState<Array<{ id: string; fullName: string; whatsapp: string; selectable: boolean }>>([]);
  const [responsibleMissing, setResponsibleMissing] = useState(false);
  const [newContactMode, setNewContactMode] = useState<Ag57Mode | "">("");
  const [newContact, setNewContact] = useState<{ id: string; fullName: string; whatsapp: string } | null>(null);
  const [responsiblePopup, setResponsiblePopup] = useState(false);
  const [responsibleQuery, setResponsibleQuery] = useState("");
  const [responsibleMissingPhone, setResponsibleMissingPhone] = useState("");
  const [responsibleBusy, setResponsibleBusy] = useState(false);
  const [responsibleError, setResponsibleError] = useState("");
  const [responsibleRelationship, setResponsibleRelationship] = useState("");
  const [responsibleDraft, setResponsibleDraft] = useState({ fullName: "", password: "", privacyAccepted: false });
  const [responsibleAccess, setResponsibleAccess] = useState<AccessInfo | null>(null);
  const canChooseReception = payload?.profile.excessRole === "recepcao";

  const autoOpenAcolhimentoHandled = useRef(false);

  const load = useCallback(async (date?: string) => {
    setLoading(true);
    setError("");
    try {
      const token = await authToken();
      if (!token) {
        window.location.replace(`${UNIFIED_LOGIN}?returnTo=${encodeURIComponent(pageHref)}`);
        return;
      }
      const query = date ? `?date=${encodeURIComponent(date)}` : "";
      const response = await fetch(`${API_PATH}${query}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
      const data = (await response.json().catch(() => ({}))) as Payload & { error?: string; requestId?: string };
      if (!response.ok) throw new Error(data.error || "Não foi possível carregar o piloto.");
      setPayload(data);
      // A ordem exibida no Caderno sempre acompanha a ordem confirmada pela API.
      // Evita rascunhos vazios/antigos apos "Chegou", "Salvar" ou troca de data.
      setCadernoOrders(Object.fromEntries((data.appointments ?? []).map((item) => [
        item.id,
        item.arrivalOrder != null && item.arrivalOrder > 0 ? String(item.arrivalOrder) : "",
      ])));
      return data;
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Não foi possível carregar o piloto.");
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  const neighbors = triageNeighbors(payload?.dates ?? [], payload?.selectedDate ?? "");
  function changeTriageDate(date?: string) {
    if (!date || loading || saving || date === payload?.selectedDate) return;
    setConsultPage(1);
    setConsultEntityLetter("");
    setConsultLetter("");
    setOpenAppointmentActions({});
    void load(date);
  }

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const currentUrl = new URL(window.location.href);
      const requestedDate = currentUrl.searchParams.get("date") || undefined;
      if (currentUrl.searchParams.get("modal") === "cadastros") {
        setCadastroMode("menu");
        setModal("cadastros");
      }
      void load(requestedDate);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const open = new URL(window.location.href).searchParams.get("abrir");
      if (["agendar", "consultar", "entidades", "cadastros", "configuracoes", "acolhimento"].includes(open || "")) setModal(open as ModalKind);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!payload || autoOpenAcolhimentoHandled.current) return;
    autoOpenAcolhimentoHandled.current = true;

    const timer = window.setTimeout(() => {
      const url = new URL(window.location.href);
      const justLoggedIn = url.searchParams.get("login") === "1";
      const explicitlyOpened = Boolean(url.searchParams.get("abrir"));

      if (justLoggedIn) {
        url.searchParams.delete("login");
        window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
      }

      if (justLoggedIn && !explicitlyOpened && payload.receptionPreferences.receptionOpenAcolhimentoOnLogin) {
        setConsultPage(1);
        setOpenAppointmentActions({});
        setModal("consultar");
      }
    }, 0);

    return () => window.clearTimeout(timer);
  }, [payload]);

  useEffect(() => {
    if (!modal) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previous; };
  }, [modal]);

  const canAuthorizeExcess = payload?.profile.excessRole === "recepcao";
  const usableEntities = useMemo(() => (payload?.entities ?? []).filter((item) => item.isAvailable && (item.available > 0 || canAuthorizeExcess)), [payload?.entities, canAuthorizeExcess]);
  const selectedRelatedForBooking = useMemo(
    () => foundPerson?.relatedConsulentes?.find((item) => relatedConsulenteKey(item) === selectedRelatedKey) ?? null,
    [foundPerson?.relatedConsulentes, selectedRelatedKey],
  );
  const relatedFirstTimeOnly = Boolean(selectedRelatedForBooking?.defaultEntityId &&
    ag62FirstEntity(payload?.entityCatalog.find(e=>e.id===selectedRelatedForBooking.defaultEntityId) || {name:selectedRelatedForBooking.defaultEntityName}));
  const selectedRelatedDefaultAvailable = useMemo(
    () => Boolean(
      selectedRelatedForBooking?.defaultEntityId
      && usableEntities.some((entity) => entity.id === selectedRelatedForBooking.defaultEntityId),
    ),
    [selectedRelatedForBooking, usableEntities],
  );
  const selectedRelatedForPreferences = useMemo(
    () => foundPerson?.relatedConsulentes?.find((item) => relatedConsulenteKey(item) === relatedPreferenceKey) ?? null,
    [foundPerson?.relatedConsulentes, relatedPreferenceKey],
  );
  const activeEntityCatalog = useMemo(
    () => (payload?.entityCatalog ?? []).filter((entity) => entity.active && entity.appointmentEnabled),
    [payload?.entityCatalog],
  );
  const directFirstVisit = ag66DirectFirstVisit(
    activeEntityCatalog.find(entity => entity.id === entityId),
    modal === "agendar" && (bookingContextLocked || bookingMode === "entity"),
  );
  const assistedVisit = ag66AssistedVisit(visit, directFirstVisit);
  const entityDirectoryLetters = useMemo(
    () => Array.from(new Set(
      (payload?.entityCatalog ?? [])
        .map((entity) => entityDirectoryKey(entity.name).charAt(0))
        .filter((letter) => /^[A-Z]$/.test(letter)),
    )).sort((left, right) => left.localeCompare(right, "pt-BR")),
    [payload?.entityCatalog],
  );
  const entityDirectoryResults = useMemo(() => {
    const query = entityDirectoryKey(entityDirectorySearch);
    if (!query) return [];
    return (payload?.entityCatalog ?? [])
      .filter((entity) => {
        const haystack = entityDirectoryKey([
          entity.name,
          entity.slug,
          ...entity.mediums.map((medium) => medium.name),
        ].join(" "));
        return haystack.includes(query);
      })
      .sort((left, right) => left.name.localeCompare(right.name, "pt-BR"));
  }, [entityDirectorySearch, payload?.entityCatalog]);
  const filteredAvailabilityEntities = useMemo(() => {
    const query = entityDirectoryKey(entityAvailabilityQuery);
    return activeEntityCatalog.filter((entity) => {
      if (entityAvailabilityLetter && !entityDirectoryKey(entity.name).startsWith(entityAvailabilityLetter)) return false;
      if (!query) return true;
      return entityDirectoryKey([entity.name, entity.slug, ...entity.mediums.map((medium) => medium.name)].join(" ")).includes(query);
    });
  }, [activeEntityCatalog, entityAvailabilityQuery, entityAvailabilityLetter]);
  const availabilityLetters = useMemo(() => Array.from(new Set(activeEntityCatalog.map((entity) => entityDirectoryKey(entity.name).charAt(0)).filter((letter) => /^[A-Z]$/.test(letter)))).sort(), [activeEntityCatalog]);
  const entityPageSize = 4;
  const entityPageCount = Math.max(1, Math.ceil(filteredAvailabilityEntities.length / entityPageSize));
  const effectiveEntityPage = Math.min(entityPage, entityPageCount);
  const paginatedEntityCatalog = useMemo(
    () => filteredAvailabilityEntities.slice((effectiveEntityPage - 1) * entityPageSize, effectiveEntityPage * entityPageSize),
    [filteredAvailabilityEntities, effectiveEntityPage],
  );
  const entityCalendarMonths = useMemo(() => {
    const groups = new Map<string, EntityAvailableDate[]>();
    for (const item of entityCalendar?.dates ?? []) {
      if (!item.date || (item.available < 1 && !canAuthorizeExcess)) continue;
      const monthKey = item.date.slice(0, 7);
      const current = groups.get(monthKey) ?? [];
      current.push(item);
      groups.set(monthKey, current);
    }
    return Array.from(groups.entries())
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([month, dates]) => ({
        month,
        label: monthYearLabel(`${month}-01`),
        dates: [...dates].sort((left, right) => left.date.localeCompare(right.date)),
      }));
  }, [entityCalendar?.dates, canAuthorizeExcess]);
  const effectiveSummaryDate = summaryDate || payload?.selectedDate || todaySaoPaulo();
  const displayedSummary = summaryOverride ?? payload?.summary ?? {
    mode: "date" as const,
    date: effectiveSummaryDate,
    fromDate: effectiveSummaryDate,
    scheduled: 0,
    confirmed: 0,
    unconfirmed: 0,
    arrived: 0,
  };
  const consultLetters = useMemo(() => {
    const letters = new Set<string>();
    for (const item of payload?.appointments ?? []) {
      if (item.status === "cancelado") continue;
      const first = entityDirectoryKey(item.consulenteName).charAt(0);
      if (/^[A-Z]$/.test(first)) letters.add(first);
    }
    return [...letters].sort((a, b) => a.localeCompare(b, "pt-BR", { sensitivity: "base" }));
  }, [payload?.appointments]);
  // AG44: a inicial da Entidade também existe quando a escala ainda está vazia.
  const consultEntityLetters = useMemo(() => {
    const letters = new Set<string>();
    for (const entity of payload?.entities ?? []) {
      if (!entity.isAvailable) continue;
      const first = entityDirectoryKey(entity.name).charAt(0);
      if (/^[A-Z]$/.test(first)) letters.add(first);
    }
    for (const appointment of payload?.appointments ?? []) {
      const first = appointment.entityName.trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").charAt(0).toLocaleUpperCase("pt-BR");
      if (/^[A-Z]$/.test(first)) letters.add(first);
    }
    return [...letters].sort((a, b) => a.localeCompare(b, "pt-BR"));
  }, [payload?.appointments, payload?.entities]);
  const selectedStatusLabel = useMemo(() => {
    if (consultStatuses.length === ALL_CONSULT_STATUSES.length) return "todos";
    if (consultStatuses.length === 0) return "nenhum status";
    const labels: Record<ConsultStatus, string> = {
      requested: "Solicitados",
      confirmed: "Confirmados",
      unconfirmed: "Não confirmados",
      arrived: "Chegaram",
      absent: "Não chegaram",
      cancelled: "Cancelados",
    };
    return consultStatuses.map((status) => labels[status]).join(" + ");
  }, [consultStatuses]);

  function entityHeading(entityName: string, entityId?: string) {
    const baseName = entityName.replace(/\s*\([^)]*\)\s*$/, "").trim();
    const entity = entityId
      ? payload?.entities.find((item) => item.id === entityId)
      : payload?.entities.find((item) => item.name === entityName)
        ?? payload?.entities.find((item) => item.name.replace(/\s*\([^)]*\)\s*$/, "").trim() === baseName);
    const catalogEntity = entityId
      ? payload?.entityCatalog.find((item) => item.id === entityId)
      : payload?.entityCatalog.find((item) => item.id === entity?.id)
        ?? payload?.entityCatalog.find((item) => item.name === baseName);
    const cavalinho = catalogEntity?.mediums?.[0]?.name?.trim()
      || entity?.mediums?.[0]?.name?.trim()
      || entityName.match(/\(([^)]+)\)\s*$/)?.[1]?.trim()
      || "";
    const cleanEntityName = catalogEntity?.name || baseName || entityName;
    const line = catalogEntity?.line?.trim() === "ATENDIMENTO FILHO DE FORA" ? "" : (catalogEntity?.line?.trim() || "");
    const firstMediumName = cavalinho.split(/\s+/)[0] || "";
    const title = `${cleanEntityName.toLocaleUpperCase("pt-BR")} (${line})${firstMediumName ? ` (${firstMediumName})` : ""}`;
    const booked = entity?.booked ?? (payload?.appointments ?? []).filter((item) => item.entityId === catalogEntity?.id && item.status !== "cancelado").length;
    const capacity = entity?.capacity ?? catalogEntity?.capacity ?? 0;
    return `${title} ${booked}/${capacity}${entity?.isAvailable === false ? " · INDISPONÍVEL" : ""}`;
  }

  function entityWithLine(name: string) {
    const base = name.replace(/\s*\([^)]*\)\s*$/, "").trim();
    const entity = payload?.entityCatalog.find((item) => item.name === name || item.name.replace(/\s*\([^)]*\)\s*$/, "").trim() === base);
    const line = entity?.line?.trim();
    return `${base}${line && line.toLocaleUpperCase("pt-BR") !== "ATENDIMENTO FILHO DE FORA" ? ` (${line})` : ""}`;
  }

  const dualLabels = useMemo(() => dualAttendanceLabels(payload?.appointments ?? [], payload?.entityCatalog ?? []), [payload]);
  function dualLabel(appointment: Appointment) {
    const label = dualLabels.get(appointment.id);
    return label ? <span className="ml-1 text-[10px] font-semibold text-emerald-800">({label})</span> : null;
  }

  const filteredAppointments = useMemo(() => {
    const appointments = payload?.appointments ?? [];
    if (!consultStatuses.length) return [];
    const normalizedSearch = consultSearch.trim().toLocaleLowerCase("pt-BR");
    const normalizedEntitySearch = consultDisplayMode === "caderno_amplo" ? consultEntitySearch.trim().toLocaleLowerCase("pt-BR") : "";
    return appointments.filter((item) => {
      const statusBucket: ConsultStatus = item.status === "cancelado"
        ? "cancelled"
        : item.arrivalStatus === "arrived"
          ? "arrived"
          : item.arrivalStatus === "absent"
            ? "absent"
            : item.confirmationStatus === "confirmed"
              ? "confirmed"
              : item.status === "solicitado" && item.confirmationStatus === "pending"
                ? "requested"
                : "unconfirmed";
      const statusMatches = consultStatuses.includes(statusBucket);
      if (!statusMatches) return false;
      if (consultDisplayMode === "caderno_amplo" && consultEntityLetter) {
        if (entityDirectoryKey(item.entityName).charAt(0) !== consultEntityLetter) return false;
      }
      if (consultLetter && entityDirectoryKey(item.consulenteName).charAt(0) !== consultLetter) {
        return false;
      }
      if (normalizedSearch) {
        if (consultDisplayMode === "caderno" || consultDisplayMode === "caderno_amplo") {
          if (!cadernoSearchMatches(consultSearch, item.consulenteName, item.entityName)) return false;
        } else {
          const haystack = `${item.consulenteName} ${item.whatsapp}`.toLocaleLowerCase("pt-BR");
          if (!haystack.includes(normalizedSearch)) return false;
        }
      }
      if (normalizedEntitySearch && !entityMatchesOperationalFilter(item.entityName, normalizedEntitySearch)) return false;
      return true;
    });
  }, [consultDisplayMode, consultEntityLetter, consultEntitySearch, consultLetter, consultSearch, consultStatuses, payload?.appointments]);
  const orderedConsultAppointments = useMemo(() => {
    const displayOrder = payload?.settings.triageDisplayOrder ?? "booking";
    return [...filteredAppointments].sort((a, b) => {
      const entityOrder = a.entityName.localeCompare(b.entityName, "pt-BR", { sensitivity: "base" });
      if (entityOrder !== 0) return entityOrder;
      return compareTriageAppointments(a, b, displayOrder);
    });
  }, [filteredAppointments, payload?.settings.triageDisplayOrder]);
  const orderedConsulenteAppointments = useMemo(
    () => [...filteredAppointments].sort((a, b) => {
      const personOrder = a.consulenteName.localeCompare(b.consulenteName, "pt-BR", { sensitivity: "base" });
      if (personOrder !== 0) return personOrder;
      const entityOrder = a.entityName.localeCompare(b.entityName, "pt-BR", { sensitivity: "base" });
      if (entityOrder !== 0) return entityOrder;
      return a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);
    }),
    [filteredAppointments],
  );
  const consultPageSize = 2;
  const triagePaginationEnabled = consultDisplayMode === "caderno_amplo" ? false : consultDisplayMode === "lista"
    ? payload?.settings.triageEntityPaginationEnabled !== false
    : consultDisplayMode === "lista_consulente"
      ? payload?.settings.triageConsulentePaginationEnabled !== false
      : payload?.settings.triageCadernoPaginationEnabled === true;
  const compareOperationalGroups = useCallback((a: OperationalGroup<Appointment, Entity>, b: OperationalGroup<Appointment, Entity>) => {
    if (payload?.receptionPreferences.receptionEntityOrderMode === "custom") {
      const weekday = payload.selectedDate ? new Date(`${payload.selectedDate}T12:00:00Z`).getUTCDay() : 1;
      const orderFor = (group: OperationalGroup<Appointment, Entity>) => {
        const id = group.entity?.id || group.appointments[0]?.entityId;
        const item = payload.entityCatalog.find((entry) => entry.id === id);
        return weekday === 2 ? (item?.displayOrderTuesday ?? 1000) : (item?.displayOrderMonday ?? 1000);
      };
      const order = orderFor(a) - orderFor(b);
      if (order) return order;
    }
    return a.entityName.localeCompare(b.entityName, "pt-BR", { sensitivity: "base" }) || a.key.localeCompare(b.key);
  }, [payload]);
  const triageGroups = useMemo(() => {
    const wide = consultDisplayMode === "caderno_amplo";
    const includeEmpty = consultDisplayMode !== "lista_consulente" && !consultLetter
      && consultStatuses.length === ALL_CONSULT_STATUSES.length
      && (wide || consultDisplayMode === "caderno" || !consultSearch.trim())
      && (!wide || !consultSearch.trim());
    const entityQuery = wide ? consultEntitySearch : consultDisplayMode === "caderno" ? consultSearch : "";
    return groupOperationalAppointments(
      orderedConsultAppointments,
      payload?.entities ?? [],
      includeEmpty,
      (entity) => entityMatchesOperationalFilter(entity.name, entityQuery, wide ? consultEntityLetter : ""),
    ).map((group) => ({
      ...group,
      appointments: group.appointments.sort((a, b) => compareTriageAppointments(a, b, payload?.settings.triageDisplayOrder ?? "booking")),
    })).sort(compareOperationalGroups);
  }, [compareOperationalGroups, consultDisplayMode, consultEntityLetter, consultEntitySearch, consultLetter, consultSearch, consultStatuses.length, orderedConsultAppointments, payload?.entities, payload?.settings.triageDisplayOrder]);
  const triageGroupPage = useMemo(() => paginateOperationalGroups(triageGroups, consultPage, consultPageSize, triagePaginationEnabled), [triageGroups, consultPage, triagePaginationEnabled]);
  const consulenteView = consultDisplayMode === "lista_consulente";
  const consultPageCount = consulenteView
    ? (triagePaginationEnabled ? Math.max(1, Math.ceil(orderedConsulenteAppointments.length / consultPageSize)) : 1)
    : triageGroupPage.pageCount;
  const effectiveConsultPage = Math.min(consultPage, consultPageCount);
  const visibleConsultAppointments = triagePaginationEnabled
    ? orderedConsulenteAppointments.slice((effectiveConsultPage - 1) * consultPageSize, effectiveConsultPage * consultPageSize)
    : orderedConsulenteAppointments;
  const visibleTriageGroups = triageGroupPage.groups;
  // Ajuste 12: a indisponibilidade e um estado da escala, independente de
  // haver consulentes agendados. O alerta usa IDs unicos das Entidades
  // escaladas para a data e nao altera totais, vagas ou filtros de pessoas.
  const unavailableTriageEntities = useMemo(() => {
    const entities = payload?.entities ?? [];
    return [...new Map(entities.filter((entity) => !entity.isAvailable).map((entity) => [entity.id, entity])).values()]
      .sort((left, right) => left.name.localeCompare(right.name, "pt-BR", { sensitivity: "base" }));
  }, [payload?.entities]);

  const serviceBookingMode = payload?.settings.serviceOrderMode === "booking";
  const forwardingAppointments = useMemo(
    () => (payload?.appointments ?? []).filter(
      (item) => item.status === "cancelado"
        ? serviceBookingMode && forwardingStage === "pending"
        : serviceBookingMode
        ? bookingForwardingVisible(item, forwardingStage === "completed")
        : item.status !== "cancelado" && item.arrivalStatus === "arrived" && (serviceOrder("arrival", item) !== null || (item.servicePriority ?? 0) > 0) && (forwardingStage === "completed" ? Boolean(item.forwardedAt) : !item.forwardedAt),
    ),
    [payload?.appointments, forwardingStage, serviceBookingMode],
  );
  const forwardingLetters = useMemo(() => {
    const letters = new Set<string>();
    for (const item of forwardingAppointments) {
      const first = item.consulenteName.trim().charAt(0).toLocaleUpperCase("pt-BR");
      if (first) letters.add(first);
    }
    return [...letters].sort((a, b) => a.localeCompare(b, "pt-BR", { sensitivity: "base" }));
  }, [forwardingAppointments]);
  const showForwardingLetters = payload?.receptionPreferences.showForwardingLetters !== false;
  const forwardingLetter = effectiveForwardingLetter(showForwardingLetters, selectedForwardingLetter, forwardingLetters);
  const filteredForwardingAppointments = useMemo(() => {
    const normalizedSearch = forwardingSearch.trim().toLocaleLowerCase("pt-BR");
    return forwardingAppointments.filter((item) => {
      if (forwardingLetter && item.consulenteName.trim().charAt(0).toLocaleUpperCase("pt-BR") !== forwardingLetter) return false;
      if (normalizedSearch) {
        if (!cadernoSearchMatches(normalizedSearch, item.consulenteName, item.entityName)) return false;
      }
      return true;
    });
  }, [forwardingAppointments, forwardingLetter, forwardingSearch]);
  const orderedForwardingAppointments = useMemo(
    () => [...filteredForwardingAppointments].sort((a, b) => {
      const priorityOrder = (a.servicePriority ?? Number.MAX_SAFE_INTEGER) - (b.servicePriority ?? Number.MAX_SAFE_INTEGER);
      if (priorityOrder !== 0) return priorityOrder;
      const arrivalOrder = (serviceOrder(serviceBookingMode ? "booking" : "arrival", a) ?? Number.MAX_SAFE_INTEGER) - (serviceOrder(serviceBookingMode ? "booking" : "arrival", b) ?? Number.MAX_SAFE_INTEGER);
      if (arrivalOrder !== 0) return arrivalOrder;
      return a.consulenteName.localeCompare(b.consulenteName, "pt-BR", { sensitivity: "base" });
    }),
    [filteredForwardingAppointments, serviceBookingMode],
  );
  const forwardingPageSize = 2;
  const forwardingPaginationEnabled = !forwardingWide && payload?.settings.forwardingPaginationEnabled !== false;
  const allForwardingGroups = useMemo(() => groupOperationalAppointments(
    orderedForwardingAppointments,
    payload?.entities ?? [],
    forwardingStage === "pending" && !forwardingLetter,
    (entity) => entityMatchesOperationalFilter(entity.name, forwardingSearch),
  ).sort(compareOperationalGroups), [compareOperationalGroups, forwardingLetter, forwardingSearch, forwardingStage, orderedForwardingAppointments, payload?.entities]);
  const forwardingGroupPage = useMemo(() => paginateOperationalGroups(
    allForwardingGroups, forwardingPage, forwardingPageSize, forwardingPaginationEnabled,
  ), [allForwardingGroups, forwardingPage, forwardingPaginationEnabled]);
  const forwardingEntityView = forwardingWide || forwardingView === "entity";
  const forwardingPageCount = forwardingEntityView
    ? forwardingGroupPage.pageCount
    : (forwardingPaginationEnabled ? Math.max(1, Math.ceil(orderedForwardingAppointments.length / forwardingPageSize)) : 1);
  const effectiveForwardingPage = Math.min(forwardingPage, forwardingPageCount);
  const visibleForwardingAppointments = forwardingPaginationEnabled
    ? orderedForwardingAppointments.slice((effectiveForwardingPage - 1) * forwardingPageSize, effectiveForwardingPage * forwardingPageSize)
    : orderedForwardingAppointments;
  const forwardingGroups = forwardingGroupPage.groups;

  const triageFinalized = (payload?.dayClosures ?? []).some((item) => item.stage === "triage");
  const forwardingFinalized = (payload?.dayClosures ?? []).some((item) => item.stage === "forwarding");

  const showDddPrompt = needsDdd || (personNotFound && phoneWithoutDdd(phone));

  async function postPilot(body: Record<string, unknown>) {
    const token = await authToken();
    if (!token) throw new Error("Sessão expirada. Entre novamente.");
    let requestBody = { ...body };
    // Retry ONLY on an explicit transactional confirmation response, never on an unknown failure.
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const response = await fetch(API_PATH, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(requestBody),
      });
      const data = (await response.json().catch(() => ({}))) as Record<string, unknown> & { error?: string; requestId?: string };
      if (response.ok) return data;
      const impact=ag61Impact(data.ag61Impact);
      if (response.status===409 && impact && attempt<2) {
        const accepted=await askAg61(impact);
        if (!accepted) throw new Error(impact.blocked ? "Inativação não realizada: há consulentes sem alternativa elegível." : "Inativação cancelada. Nenhuma alteração realizada.");
        requestBody={...body,ag61Confirmation:impact.fingerprint};
        continue;
      }
      const confirmation = data.excessConfirmation as { required?: number; capacity?: number; booked?: number; moving?: number; date?: string; role?: string; entityId?: string; appointmentIds?: string[]; challenge?: string } | undefined;
      if (response.status === 409 && confirmation && Number.isSafeInteger(confirmation.required) && Number(confirmation.required) > 0 && typeof confirmation.challenge === "string" && attempt < 2) {
        const destination = payload?.entityCatalog.find((item) => item.id === confirmation.entityId)?.name || "Entidade selecionada";
        const role = confirmation.role === "coordenacao" ? "Coordenação" : "Recepção";
        const accepted = window.confirm(`ATENDIMENTO ACIMA DO LIMITE\n\n${destination} — ${formatDateInputPtBr(confirmation.date || "")}\nLimite previsto: ${confirmation.capacity}\nOcupação atual: ${confirmation.booked}\nApós a operação: ${Number(confirmation.booked) + Number(confirmation.moving)}\nNovos excedentes: ${confirmation.required}\n\nAutorizar como ${role}? A capacidade normal não será alterada; a autorização ficará registrada.`);
        if (!accepted) throw new Error("Autorização excepcional cancelada. Nenhum agendamento foi concluído.");
        requestBody = { ...body, maxConfirmedExcess: confirmation.required, excessAppointmentIds: confirmation.appointmentIds || [], excessChallenge: confirmation.challenge };
        continue;
      }
      throw new Error(`${data.error || "Não foi possível concluir a ação."}${data.requestId ? ` Código: ${data.requestId}` : ""}`);
    }
    throw new Error("A ocupação mudou. Atualize a tela e tente novamente.");
  }

  async function postLegacy(body: Record<string, unknown>) {
    const token = await authToken();
    if (!token) throw new Error("Sessão expirada. Entre novamente.");
    const response = await fetch(LEGACY_BOOKING_API, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
    const data = (await response.json().catch(() => ({}))) as Record<string, unknown> & { error?: string; requestId?: string };
    if (!response.ok) throw new Error(`${data.error || "Não foi possível concluir a ação."}${data.requestId ? ` Código: ${data.requestId}` : ""}`);
    return data;
  }

  async function refreshSummary(mode: SummaryMode, date = effectiveSummaryDate, dateTo = summaryDateTo) {
    setSummaryLoading(true);
    try {
      const result = await postPilot({ action: "summary", mode, date, dateTo });
      const summary = result.summary && typeof result.summary === "object" ? result.summary as SummaryCounts : null;
      if (!summary) throw new Error("Resumo não retornado pelo servidor.");
      setSummaryMode(mode);
      if (mode === "date" || mode === "period") setSummaryDate(summary.date || date);
      if (mode === "period" || mode === "before") setSummaryDateTo(dateTo);
      setSummaryOverride(summary);
    } catch (summaryError) {
      setErrorNotice({ title: "Não foi possível atualizar os indicadores", message: summaryError instanceof Error ? summaryError.message : "Tente novamente em instantes." });
    } finally { setSummaryLoading(false); }
  }

  function resetAssistedContact() {
    assistedEmailCheck.current += 1;
    setAssistedEmailBusy(false);
    setAssistedEmailError("");
    setVisit(AG62_EMPTY_VISIT);setResponsibleVisit(AG62_EMPTY_VISIT);
    setAssistedStep("identity");
    setResponsibleMatches([]);
    setResponsibleMissing(false);
    setNewPersonWhatsapp("");
    setNewContactMode("");
    setNewContact(null);
    setResponsiblePopup(false);
    setResponsibleQuery("");
    setResponsibleMissingPhone("");
    setResponsibleError("");
    setResponsibleRelationship("");
    setResponsibleDraft({ fullName: "", password: "", privacyAccepted: false });
    setResponsibleAccess(null);
  }

  async function resolveFixedContact(mode: "self" | "reception") {
    setResponsibleBusy(true);
    setNewContact(null);
    setError("");
    try {
      const result = await postPilot({ action: "ag59-contact-lookup", mode, query: mode === "reception" ? AG57_RECEPTION_PHONE : "" });
      if (!result.person || typeof result.person !== "object") throw new Error("Contato não localizado.");
      setNewContact(result.person as { id: string; fullName: string; whatsapp: string });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível validar o contato.");
    } finally { setResponsibleBusy(false); }
  }

  function chooseNewContact(mode: Ag57Mode) {
    setNewContactMode(mode);
    setNewContact(null);
    setResponsibleMatches([]);
    setResponsibleMissing(false);
    setResponsibleMissingPhone("");
    setResponsibleQuery("");
    setResponsibleError("");
    setResponsibleAccess(null);
    setError("");
    if (mode === "own") setNewPersonWhatsapp(current => current || ag57Phone(phone));
    else if (mode === "responsible") setResponsiblePopup(true);
    else void resolveFixedContact(mode);
  }

  function openResponsibleLookup() {
    setResponsibleQuery(newContact?.whatsapp || "");
    setResponsibleMissingPhone("");
    setResponsibleMissing(false);
    setResponsibleMatches([]);
    setResponsibleError("");
    setNewContact(null);
    setResponsiblePopup(true);
  }

  async function lookupNewResponsible() {
    setResponsibleBusy(true);
    setResponsibleError("");
    setNewContact(null);
    setResponsibleMissingPhone("");
    setResponsibleMissing(false);
    setResponsibleMatches([]);
    try {
      const result = await postPilot({ action: "ag59-contact-lookup", mode: newContactMode, query: responsibleQuery });
      if (result.person && typeof result.person === "object") {
        setNewContact(result.person as { id: string; fullName: string; whatsapp: string });
      } else if (Array.isArray(result.matches) && result.matches.length) {
        setResponsibleMatches(result.matches as typeof responsibleMatches);
      } else if (newContactMode === "responsible" && result.found === false) {
        setResponsibleMissing(true);
        setResponsibleMissingPhone(typeof result.phone === "string" ? result.phone : "");
        setResponsibleVisit(AG62_EMPTY_VISIT);
        setResponsibleDraft({ fullName: typeof result.name === "string" ? result.name : "", password: "", privacyAccepted: false });
      }
    } catch (e) {
      setResponsibleError(e instanceof Error ? e.message : "Não foi possível localizar o responsável.");
    } finally {
      setResponsibleBusy(false);
    }
  }

  async function registerNewResponsible() {
    if (!ag62Visit(responsibleVisit)) { setResponsibleError(AG62_VISIT_ERROR); return; }
    if (!ag57Phone(responsibleMissingPhone) || ag57Phone(responsibleMissingPhone) === AG57_RECEPTION_PHONE || !ag57Name(responsibleDraft.fullName) || responsibleDraft.password.length < 8 || !responsibleDraft.privacyAccepted) {
      setResponsibleError("Informe nome completo sem números, senha temporária e ciência do Aviso de Privacidade do responsável.");
      return;
    }
    setResponsibleBusy(true);
    setResponsibleError("");
    try {
      const result = await postLegacy({
        action: "create-consulente", ag57Assisted: true, ag57Responsible: true, ...responsibleVisit,
        fullName: responsibleDraft.fullName.trim(), whatsapp: ag57Phone(responsibleMissingPhone),
        email: "", password: responsibleDraft.password, privacyAccepted: responsibleDraft.privacyAccepted,
      });
      if (!result.person || typeof result.person !== "object") throw new Error("Cadastro do responsável sem identificação. Pesquise antes de repetir.");
      const person = result.person as FoundPerson;
      setNewContact({ id: person.id, fullName: person.fullName, whatsapp: person.whatsapp });
      setResponsibleAccess(result.access && typeof result.access === "object" ? result.access as AccessInfo : null);
      setResponsibleMissingPhone("");
      setResponsibleMissing(false);
    } catch (e) {
      setResponsibleError((e instanceof Error ? e.message : "Falha ao cadastrar responsável.") + " Pesquise o número novamente antes de repetir.");
    } finally {
      setResponsibleBusy(false);
    }
  }

  function clearPersonSearch() {
    clearGroup();
    setNeedsDdd(false);
    setPhoneDdd("");
    setFoundPerson(null);
    setSearchResults([]);
    setPersonNotFound(false);
    setAccessInfo(null);
    setEditPerson({ fullName: "", whatsapp: "", email: "", defaultEntityId: "", allowDifferentEntity: true, allowFilhoCorrenteBooking: false });
    setNewPerson({ fullName: "", email: "", password: "", privacyAccepted: false });
    resetAssistedContact();
    setShowCreateConsulente(false);
    setShowNewPersonPassword(false);
    setRelatedPreferenceKey("");
    setRelatedPreferenceDraft({ defaultEntityId: "", allowDifferentEntity: true });
  }

  function openNewConsulenteEditor() {
    setAlphabetReturnLetter("");
    setAlphabetPicker(null);
    setPhone("");
    clearPersonSearch();
    setShowCreateConsulente(true);
  }

  function resetBookingForm() {
    setPhone("");
    setNeedsDdd(false);
    setPhoneDdd("");
    setSearchResults([]);
    setFoundPerson(null);
    setPersonNotFound(false);
    setEntityId("");
    setNotes("");
    setContactMode("consulente");
    setAlternateContact({ name: "", relationship: "", whatsapp: "", relatedPersonId: "", relationshipId: "", historyAppointmentId: "" });
    setSelectedRelatedKey("");
    setNewPerson({ fullName: "", email: "", password: "", privacyAccepted: false });
    resetAssistedContact();
    setShowNewPersonPassword(false);
    setAccessInfo(null);
    setBookingMode("date");
    setBookingEntityLookupId("");
    setBookingEntityDateLabel("");
    setBookingEntityAvailable(null);
    setBookingEntityDates([]);
    setBookingContextLocked(false);
    setAlphabetPicker(null);
  }

  function openBookingModal(returnToTriagem = false) {
    resetBookingForm();
    setAlphabetReturnLetter("");
    setBookingResult(null);
    setBookingReturnToTriagem(returnToTriagem);
    setBookingReturnModal(null);
    setError("");
    setEntitiesReturnToBooking(false);
    setModal("agendar");
    void load();
    // As iniciais já estão disponíveis localmente; a consulta ocorre ao selecionar uma letra.
  }

  function openBookingFromCurrentModal() {
    const origin = modal;
    openBookingModal(false);
    setBookingReturnModal(origin);
  }

  async function loadEntityOverview() {
    setEntityOverviewLoading(true);
    setError("");
    try {
      const result = await postPilot({ action: "entity-overview" });
      const items = Array.isArray(result.entities)
        ? result.entities.filter((item): item is EntityOverview => Boolean(item && typeof item === "object"))
        : [];
      setEntityOverview(Object.fromEntries(items.map((item) => [item.entityId, item])));
    } catch (overviewError) {
      setError(overviewError instanceof Error ? overviewError.message : "Não foi possível carregar a disponibilidade das Entidades.");
    } finally {
      setEntityOverviewLoading(false);
    }
  }

  function openEntitiesModal(fromBooking = false) {
    setEntitiesReturnToBooking(fromBooking);
    setEntityAvailabilityQuery("");
    setEntityAvailabilityLetter("");
    setEntityPage(1);
    setModal("entidades");
    setEntityOverview({});
    void loadEntityOverview();
  }

  function openEntityCadastro(entityId: string) {
    openExistingEntityEditor(entityId);
    setCadastroMode("entidades");
    setModal("cadastros");
  }

  async function openEntityBookingCalendar(entity: EntityCatalogItem) {
    setSaving(true);
    setError("");
    try {
      const result = await postPilot({ action: "entity-available-dates", entityId: entity.id });
      const dates = Array.isArray(result.dates)
        ? result.dates.filter((item): item is EntityAvailableDate => Boolean(item && typeof item === "object" && typeof (item as EntityAvailableDate).date === "string"))
        : [];
      if (!dates.length) {
        throw new Error("Não há datas futuras com vagas para esta Entidade no período disponível.");
      }
      setEntityCalendar({ entity, dates });
    } catch (calendarError) {
      setError(calendarError instanceof Error ? calendarError.message : "Não foi possível carregar o calendário da Entidade.");
    } finally {
      setSaving(false);
    }
  }

  async function chooseEntityCalendarDate(date: string) {
    const entity = entityCalendar?.entity;
    if (!entity) return;
    setEntityCalendar(null);
    resetBookingForm();
    setBookingMode("entity");
    setBookingContextLocked(true);
    setBookingEntityLookupId(entity.id);
    setBookingEntityDateLabel(shortDate(date));
    setModal("agendar");
    void loadConsulenteAlphabet();
    await load(date);
    setEntityId(entity.id);
  }

  // Ajuste 09: o botao da Triagem reutiliza o formulario existente, com
  // a Entidade e a data travadas. A API valida novamente capacidade e escala.
  function openBookingFromTriage(entity: Entity, origin: "consultar" | "encaminhamento" = "consultar") {
    const stageClosed = triageFinalized || (origin === "encaminhamento" && (forwardingFinalized || forwardingStage !== "pending"));
    if (!payload || loading || saving || !operationalBookingAllowed(entity, canAuthorizeExcess, stageClosed)) return;
    const selectedDate = payload.selectedDate;
    resetBookingForm();
    setBookingResult(null);
    setBookingReturnToTriagem(origin === "consultar");
    setBookingReturnModal(origin === "encaminhamento" ? origin : null);
    setError("");
    setErrorNotice(null);
    setEntitiesReturnToBooking(false);
    setBookingMode("entity");
    setBookingContextLocked(true);
    setBookingEntityLookupId(entity.id);
    setBookingEntityDateLabel(operationalServiceDateLabel(selectedDate));
    setBookingEntityAvailable(entity.available);
    setEntityId(entity.id);
    setModal("agendar");
    void loadConsulenteAlphabet();
  }

  function renderOperationalBooking(entity: Entity | undefined, origin: "consultar" | "encaminhamento") {
    const stageClosed = triageFinalized || (origin === "encaminhamento" && (forwardingFinalized || forwardingStage !== "pending"));
    if(!entity)return null;
    const meta=payload?.entityCatalog.find(e=>e.id===entity.id);
    const label=meta && firstTimeLabel(meta.name,meta.acceptsFirstTimeTransfers);
    const badge=origin==="consultar" && meta && label ?
      <span className={"rounded-lg px-2 py-1 text-[11px] font-bold "+(meta.acceptsFirstTimeTransfers?"bg-emerald-100 text-emerald-950":"bg-white text-slate-700")}>{label}</span>:null;
    if (!operationalBookingAllowed(entity, canAuthorizeExcess, stageClosed)) return badge;
    return <span className="flex flex-wrap items-center gap-1"><button type="button" disabled={saving || loading}
      onClick={() => openBookingFromTriage(entity, origin)}
      aria-label={`Agendar para ${entity.name} em ${operationalServiceDateLabel(payload?.selectedDate || "")}`}
      className="shrink-0 rounded-lg bg-[#123D2C] px-3 py-2 text-xs font-black text-white disabled:opacity-50">
      {entity.available > 0 ? `Agendar · ${entity.available} vaga(s)` : "Agendar excedente"}
    </button>{badge}</span>;
  }

  async function selectPerson(person: FoundPerson) {
    setSaving(true);
    setError("");
    setSearchResults([]);

    try {
      const details = await postPilot({ action: "get-consulente", personId: person.id, purpose: modal === "cadastros" ? "cadastro" : "agendamento" });
      const detailedPerson = details.person && typeof details.person === "object"
        ? details.person as FoundPerson
        : person;

      const defaultEntityId = detailedPerson.defaultEntityId || "";
      const allowDifferentEntity = !detailedPerson.firstTimeOnly && detailedPerson.allowDifferentEntity !== false;

      setContactChoice(detailedPerson.contact||"auto");
      setContactPopup(false);
      const hasLinks = detailedPerson.relatedConsulentes?.some(p=>p.active!==false && p.relationshipId && p.relatedPersonId);
      // A selected responsible may still book for linked people; the backend validates the actual attended person.
      if (modal === "agendar" && detailedPerson.firstTimeOnly && !hasLinks &&
          (bookingContextLocked || bookingMode === "entity") && entityId &&
          (defaultEntityId ? entityId !== defaultEntityId : !ag62FirstEntity(activeEntityCatalog.find(e => e.id === entityId) || {}))) {
        setFoundPerson(null);
        setErrorNotice({ title: "Primeira Vez", message: ag67FirstBooking(detailedPerson.fullName || person.fullName) });
        return;
      }
      clearGroup();
      setFoundPerson(detailedPerson);
      setContactMode("consulente");
      setAlternateContact({ name: "", relationship: "", whatsapp: "", relatedPersonId: "", relationshipId: "", historyAppointmentId: "" });
      setEditPerson({
        fullName: detailedPerson.fullName || person.fullName,
        whatsapp: detailedPerson.whatsapp || person.whatsapp,
        email: detailedPerson.email || person.email,
        defaultEntityId,
        allowDifferentEntity,
        allowFilhoCorrenteBooking: detailedPerson.allowFilhoCorrenteBooking === true,
      });

      if (modal === "agendar" && detailedPerson.firstTimeOnly && bookingMode === "date" && !bookingContextLocked) {
        setEntityId(usableEntities.find(entity=>ag62FirstEntity(entity) && (!defaultEntityId || entity.id===defaultEntityId))?.id || "");
      } else if (modal === "agendar" && bookingMode === "date" && !bookingContextLocked) {
        const defaultEntityAvailable = defaultEntityId
          ? usableEntities.some((entity) => entity.id === defaultEntityId)
          : false;
        setEntityId(defaultEntityAvailable ? defaultEntityId : "");
      }
    } catch (selectError) {
      setError(selectError instanceof Error ? selectError.message : "Não foi possível selecionar o cadastro.");
    } finally {
      setSaving(false);
    }
  }

  async function loadPendingLinkRequests() {
    setPendingLinksOpen(true); setPendingLinksLoading(true);
    try {
      const data = await postPilot({ action: "list-link-requests" });
      const requests = Array.isArray(data.requests)
        ? data.requests.filter(isPendingLinkRequest)
        : [];
      setPendingLinks(requests);
    } catch (e) { setErrorNotice({ title: "Solicitações indisponíveis", message: e instanceof Error ? e.message : "Falha na consulta." }); }
    finally { setPendingLinksLoading(false); }
  }

  async function openLinkRequestOwner(personId: string) {
    setSaving(true);
    try {
      const result = await postPilot({ action: "get-consulente", personId });
      if (!result.person) throw new Error("Responsável não localizado.");
      const owner=result.person as FoundPerson;
      setFoundPerson(owner);
      setDirectory(null);
      setContactChoice(owner.contact||"auto");
      setEditPerson({fullName:owner.fullName,whatsapp:owner.whatsapp,email:owner.email,defaultEntityId:owner.defaultEntityId||"",allowDifferentEntity:owner.allowDifferentEntity!==false,allowFilhoCorrenteBooking:owner.allowFilhoCorrenteBooking===true});
      setPendingLinksOpen(false);
      setModal("cadastros");
      setCadastroMode("consulentes");
      await openDirectory(owner);
    } catch (e) { setErrorNotice({ title: "Não foi possível abrir o responsável", message: e instanceof Error ? e.message : "Falha na consulta." }); }
    finally { setSaving(false); }
  }

  async function resolvePendingRequest(requestId: string, status: "reviewed" | "resolved" | "rejected") {
    setSaving(true);
    try {
      await postPilot({ action: "resolve-link-request", requestId, status });
      setPendingLinks((items) => items.filter((item) => item.id !== requestId));
    } catch (e) { setErrorNotice({ title: "Solicitação não atualizada", message: e instanceof Error ? e.message : "Falha ao salvar." }); }
    finally { setSaving(false); }
  }

  async function openDirectory(owner?: {id:string;fullName:string;whatsapp:string}){
    setSaving(true);
    try{
      const data=await postPilot({action:"ag48-directory"});
      const links=owner?await postPilot({action:"ag48-links",ownerPersonId:owner.id}):null;
      setDirectoryLinks(links?links.links as typeof directoryLinks:[]);
      setDirectoryOwner(owner || null);
      setDirectory(data.people as NonNullable<typeof directory>);
    }catch(e){setErrorNotice({title:"Lista indisponível",message:e instanceof Error?e.message:"Tente novamente."});}
    finally{setSaving(false);}
  }
  function clearGroup(){
    daySequence.current++;setLinkedChoices({});setIncludeOwner(true);setReview(false);setEditingLinked(null);
  }
  function bookingLabel(id:string){
    const item=payload?.entityCatalog.find(e=>e.id===id);
    const day=payload?.entities.find(e=>e.id===id);
    const name=item?.name || day?.name || "Escolha uma Entidade";
    const medium=(item?.mediums?.[0]?.name || day?.mediums?.[0]?.name || "").trim().split(/\s+/)[0];
    return medium && !name.endsWith("("+medium+")") ? name+" ("+medium+")" : name;
  }
  async function editLinkedDate(person:RelatedConsulente,date:string,preferred:string) {
    if(!foundPerson)return;
    const seq=++daySequence.current;
    setEditingLinked(person);setLinkedDate(date);setLinkedEntity("");
    setDayOptions([]);setDayPrior([]);setDayNotice("Conferindo agendamentos e vagas…");
    try{
      const result=await postPilot({action:"ag49-options",owner:foundPerson.id,personId:person.relatedPersonId,date});
      if(seq!==daySequence.current)return;
      const options=result.entities as typeof dayOptions;
      setDayOptions(options);setDayPrior(result.prior as Existing[]);
      setLinkedEntity(options.some(e=>e.id===preferred)?preferred:"");
      setDayNotice(options.length?"":"Não há entidades disponíveis. Escolha outra data.");
    }catch(e){if(seq===daySequence.current)setDayNotice(e instanceof Error?e.message:"Falha ao conferir data.");}
  }
  const dayChoice=dayOptions.find(e=>e.id===linkedEntity);
  const dayConflict=editingLinked && dayChoice ? conflict(editingLinked.fullName,linkedDate,dayPrior,linkedEntity,dayChoice.allows):"";
  const suggestions=(foundPerson?.whatsapp ? foundPerson.relatedConsulentes??[] : []).filter((p,i,all)=>p.active!==false && p.relationshipId && p.relatedPersonId && p.relatedPersonId!==foundPerson?.id &&
    all.findIndex(q=>q.active!==false && q.relationshipId && q.relatedPersonId===p.relatedPersonId)===i);
  const selection=[
    ...(includeOwner && foundPerson?[{personId:foundPerson.id,name:foundPerson.fullName,entityId,date:payload?.selectedDate||""}]:[]),
    ...suggestions.filter(p=>linkedChoices[p.relatedPersonId]).map(p=>({personId:p.relatedPersonId,name:p.fullName,...linkedChoices[p.relatedPersonId]}))
  ];
  async function confirmSelection(){
    if(!payload||!foundPerson||!selection.length||saving||confirming.current)return;
    confirming.current=true;
    setReview(false);
    try{
      if(selection.length===1){
        const only=selection[0];
        await book(only.entityId,only.date,suggestions.find(p=>p.relatedPersonId===only.personId));
        return;
      }
      setSaving(true);
      const response=await postPilot({action:"ag48-batch",appointmentDate:payload.selectedDate,targetPersonId:foundPerson.id,
        items:selection.map(({personId,entityId,date})=>({personId,entityId,date})),notes});
      const results=response.results as Array<{name:string;order:number;notified:boolean;warning?:boolean}>;
      const destination=bookingReturnToTriagem?"consultar":bookingReturnModal;
      resetBookingForm();setBookingReturnToTriagem(false);setBookingReturnModal(null);setModal(destination);
      setSuccessNotice({title:"Agendamentos registrados",message:results.map((r,index)=>r.name+" · "+shortDate(selection[index].date)+" · ordem "+r.order+(r.warning?" (verifique preferências e avisos)":!r.notified?" (confira o envio)":"")).join(" | ")});
      await load(payload.selectedDate);
    }catch(e){
      setErrorNotice({title:"Confira a Triagem antes de repetir",message:e instanceof Error?e.message:"Verifique as reservas."});
    }finally{confirming.current=false;setSaving(false);}
  }

  function startLinkedEditor(related?: RelatedConsulente) {
    // O botao no cadastro abre primeiro a lista; Editar abre o formulario separado.
    setLinkedEditorOpen(true);
    setLinkedFormPopupOpen(Boolean(related));
    setLinkedForm(related ? { relationshipId: related.relationshipId, relatedPersonId: related.relatedPersonId,
      fullName: related.fullName, whatsapp: related.whatsapp, relationship: related.relationship } :
      { relationshipId: "", relatedPersonId: "", fullName: "", whatsapp: "", relationship: "" });
    setLinkedMode(related?.whatsapp ? "whatsapp" : "sem-whatsapp");
    setLinkedLookupCompleted(Boolean(related));
    setLinkedLookupFound(Boolean(related?.relatedPersonId));
    setLinkedLookupDefaultEntity(related?.defaultEntityName || "");
    setLinkedFirstTime(null);
    setLinkedDefaultEntityId(related?.defaultEntityId || "");
  }

  async function lookupLinkedWhatsapp() {
    if (!foundPerson) return;
    const whatsapp = linkedForm.whatsapp.replace(/\D/g, "");
    if (whatsapp.length !== 11 && !(whatsapp.startsWith("55") && whatsapp.length === 13)) {
      setErrorNotice({ title: "WhatsApp incompleto", message: "Informe WhatsApp com DDD antes de consultar." });
      return;
    }
    setLinkedLookupLoading(true);
    try {
      const result = await postPilot({ action: "lookup-linked-whatsapp", whatsapp });
      const matched = result.found === true && result.person && typeof result.person === "object"
        ? result.person as { id: string; fullName: string; whatsapp: string; defaultEntityId?: string; defaultEntityName?: string; declaredFirstTime?: boolean }
        : null;
      if (matched?.id === foundPerson.id) throw new Error("Não é possível vincular a própria pessoa.");
      setLinkedLookupCompleted(true);
      setLinkedLookupFound(Boolean(matched));
      setLinkedLookupDefaultEntity(matched?.defaultEntityName || "");
      setLinkedFirstTime(matched?.declaredFirstTime === true ? true : null);
      setLinkedDefaultEntityId(matched?.defaultEntityId || "");
      setLinkedForm((current) => ({ ...current,
        relatedPersonId: matched?.id || "", fullName: matched?.fullName || "",
        whatsapp: matched?.whatsapp || whatsapp }));
    } catch (error) {
      setErrorNotice({ title: "Consulta indisponível", message: error instanceof Error ? error.message : "Confira o WhatsApp." });
    } finally { setLinkedLookupLoading(false); }
  }

  async function saveLinkedPerson() {
    if (!foundPerson) return;
    setSaving(true);
    try {
      const result = await postPilot({ action: "manage-linked-person", operation: "save", ownerPersonId: foundPerson.id,
        ...linkedForm, whatsapp: linkedMode === "whatsapp" ? linkedForm.whatsapp : "",
        firstTime: linkedFirstTime, defaultEntityId: linkedDefaultEntityId });
      const relatedConsulentes = Array.isArray(result.relatedConsulentes)
        ? result.relatedConsulentes.filter((item): item is RelatedConsulente => Boolean(item && typeof item === "object"))
        : [];
      setFoundPerson((current) => current ? { ...current, relatedConsulentes } : current);
      setLinkedForm({ relationshipId: "", relatedPersonId: "", fullName: "", whatsapp: "", relationship: "" });
      setLinkedFormPopupOpen(false);
      setSuccessNotice({ title: "Vínculo salvo", message: "Cadastro atualizado pela Recepção." });
    } catch (error) { setErrorNotice({ title: "Vínculo não atualizado", message: error instanceof Error ? error.message : "Confira os dados." }); }
    finally { setSaving(false); }
  }

  async function toggleLinkedPerson(related: RelatedConsulente, operation: "set-active" | "delete", active = false) {
    if (!foundPerson || !related.relationshipId) return;
    setSaving(true);
    try {
      const result = await postPilot({ action: "manage-linked-person", operation,
        ownerPersonId: foundPerson.id, relationshipId: related.relationshipId, active });
      const relatedConsulentes = Array.isArray(result.relatedConsulentes)
        ? result.relatedConsulentes.filter((item): item is RelatedConsulente => Boolean(item && typeof item === "object"))
        : [];
      setFoundPerson((current) => current ? { ...current, relatedConsulentes } : current);
      setSuccessNotice({ title: "Vínculo atualizado", message: operation === "delete" ?
        "Vínculo excluído. Histórico dos atendimentos preservado." : "Situação do vínculo atualizada." });
    } catch (error) { setErrorNotice({ title: "Não foi possível alterar o vínculo", message: error instanceof Error ? error.message : "Tente novamente." }); }
    finally { setSaving(false); }
  }

  async function saveRelatedConsulentePreferences() {
    if (!foundPerson || !relatedPreferenceKey) return;

    const related = foundPerson.relatedConsulentes?.find((item) => relatedConsulenteKey(item) === relatedPreferenceKey);
    if (!related) return;
    if (!relatedPreferenceDraft.defaultEntityId) {
      setErrorNotice({
        title: "Entidade padrão obrigatória",
        message: "Selecione a Entidade padrão desta pessoa vinculada antes de salvar.",
      });
      return;
    }

    setSaving(true);
    setError("");
    setErrorNotice(null);

    try {
      const result = await postPilot({
        action: "update-related-consulente",
        ownerPersonId: foundPerson.id,
        relationshipId: related.relationshipId,
        historyAppointmentId: related.historyAppointmentId,
        defaultEntityId: relatedPreferenceDraft.defaultEntityId,
        allowDifferentEntity: relatedPreferenceDraft.allowDifferentEntity,
      });

      const relatedConsulentes = Array.isArray(result.relatedConsulentes)
        ? result.relatedConsulentes.filter((item): item is RelatedConsulente => Boolean(item && typeof item === "object"))
        : foundPerson.relatedConsulentes ?? [];

      setFoundPerson((current) => current ? { ...current, relatedConsulentes } : current);
      setRelatedPreferenceKey("");
      setRelatedPreferenceDraft({ defaultEntityId: "", allowDifferentEntity: true });
      setSuccessNotice({
        title: "Pessoa vinculada atualizada",
        message: typeof result.message === "string" ? result.message : "Preferências da pessoa vinculada atualizadas.",
      });
    } catch (saveError) {
      setErrorNotice({
        title: "Não foi possível salvar a pessoa vinculada",
        message: saveError instanceof Error ? saveError.message : "Não foi possível atualizar a pessoa vinculada.",
      });
    } finally {
      setSaving(false);
    }
  }

  async function selectBookingEntity(value: string) {
    setBookingEntityLookupId(value);
    setEntityId("");
    setBookingEntityDateLabel("");
    setBookingEntityAvailable(null);
    setBookingEntityDates([]);
    if (!value) return;
    setSaving(true);
    setError("");
    try {
      // A mesma API alimenta o calendario de disponibilidade da Entidade.
      // Nao confundir o primeiro dia com a unica data permitida.
      const result = await postPilot({ action: "entity-available-dates", entityId: value });
      const dates = (Array.isArray(result.dates) ? result.dates : [])
        .filter((item): item is EntityAvailableDate => Boolean(
          item && typeof item === "object" &&
          typeof (item as EntityAvailableDate).date === "string" &&
          typeof (item as EntityAvailableDate).available === "number" &&
          ((item as EntityAvailableDate).available > 0 || canAuthorizeExcess) &&
          (item as EntityAvailableDate).date >= todaySaoPaulo(),
        ))
        .sort((left, right) => left.date.localeCompare(right.date));
      if (!dates.length) throw new Error("Não há datas futuras com vaga nesta Entidade.");
      setBookingEntityDates(dates);
      const chosen = dates[0];
      const loaded = await load(chosen.date);
      const actualEntity = loaded?.entities.find((entity) => entity.id === value);
      if (loaded?.selectedDate !== chosen.date || !actualEntity?.isAvailable || (actualEntity.available < 1 && !canAuthorizeExcess)) {
        throw new Error("A disponibilidade mudou. Escolha novamente a Entidade e a data.");
      }
      setBookingEntityDateLabel(chosen.label || shortDate(chosen.date));
      setBookingEntityAvailable(actualEntity.available);
      setEntityId(value);
    } catch (lookupError) {
      setBookingEntityDates([]);
      setBookingEntityDateLabel("");
      setBookingEntityAvailable(null);
      setEntityId("");
      setError(lookupError instanceof Error ? lookupError.message : "Não foi possível consultar as datas da Entidade.");
    } finally {
      setSaving(false);
    }
  }

  async function selectBookingEntityDate(date: string) {
    const selectedEntityId = bookingEntityLookupId;
    const chosen = bookingEntityDates.find((item) => item.date === date);
    if (!selectedEntityId || !chosen) return;
    setSaving(true);
    setEntityId("");
    setError("");
    try {
      const loaded = await load(date);
      const actualEntity = loaded?.entities.find((entity) => entity.id === selectedEntityId);
      if (loaded?.selectedDate !== date || !actualEntity?.isAvailable || (actualEntity.available < 1 && !canAuthorizeExcess)) {
        throw new Error("A Entidade não está mais disponível nesta data. Escolha uma data com vaga.");
      }
      setBookingEntityDateLabel(chosen.label || shortDate(date));
      setBookingEntityAvailable(actualEntity.available);
      setEntityId(selectedEntityId);
    } catch (dateError) {
      setBookingEntityDateLabel("");
      setBookingEntityAvailable(null);
      setError(dateError instanceof Error ? dateError.message : "Não foi possível atualizar a data.");
    } finally {
      setSaving(false);
    }
  }

  async function loadConsulenteAlphabet(letter = "") {
    setAlphabetLoading(true);
    try {
      const result = await postPilot({ action: "consulente-alphabet", letter, appointmentDate: modal === "cadastros" ? "" : payload?.selectedDate || "", purpose: modal === "cadastros" ? "cadastro" : "agendamento" });
      const letters = Array.isArray(result.letters)
        ? result.letters.filter((item): item is string => typeof item === "string" && /^[A-Z]$/.test(item))
        : [];
      setAlphabetLetters(letters.length ? letters : "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split(""));

      if (letter) {
        const people = Array.isArray(result.people)
          ? result.people.filter((item): item is FoundPerson => Boolean(item && typeof item === "object"))
          : [];
        setAlphabetPicker({ letter, people });
        if (modal === "cadastros" && cadastroMode === "consulentes") {
          setAlphabetReturnLetter(letter);
        }
      }
    } catch (alphabetError) {
      setErrorNotice({
        title: "Não foi possível abrir a lista alfabética",
        message: alphabetError instanceof Error ? alphabetError.message : "Tente novamente em instantes.",
      });
    } finally {
      setAlphabetLoading(false);
    }
  }

  async function selectAlphabetPerson(person: FoundPerson) {
    if (alphabetPicker?.letter && modal === "cadastros" && cadastroMode === "consulentes") {
      setAlphabetReturnLetter(alphabetPicker.letter);
    }
    setAlphabetPicker(null);
    setPhone(person.fullName);
    await selectPerson(person);
  }

  async function searchConsulenteByPhoneOrName(query: string) {
    setSaving(true);
    setError("");
    setAlphabetReturnLetter("");
    clearPersonSearch();
    try {
      const result = await postLegacy({ action: "search-consulente", query, whatsapp: query, ag57Assisted: true });
      const people = Array.isArray(result.people) ? result.people.filter((item): item is FoundPerson => Boolean(item && typeof item === "object")) : [];
      if (people.length > 1) {
        setSearchResults(people);
        return;
      }
      const selected = people[0] ?? (result.found === true && result.person && typeof result.person === "object" ? result.person as FoundPerson : null);
      if (selected) {
        await selectPerson(selected);
      } else {
        const mobile = ag57Phone(query);
        setNewPerson((current) => ({ ...current, fullName: mobile ? "" : query.trim() }));
        setNewPersonWhatsapp(mobile);
        setNewContactMode(mobile ? "own" : "");
        setPersonNotFound(true);
      }
    } catch (searchError) {
      // Uma pesquisa recebida sem DDD deve voltar para o complemento dentro do modal.
      // Nunca criar um cadastro sem WhatsApp ou deixar o erro no painel principal.
      if (phoneWithoutDdd(query)) {
        setPersonNotFound(false);
        setNeedsDdd(true);
        setError("");
      } else {
        setError(searchError instanceof Error ? searchError.message : "Não foi possível pesquisar.");
      }
    } finally {
      setSaving(false);
    }
  }

  async function searchPerson(event: FormEvent) {
    event.preventDefault();
    if (phoneWithoutDdd(phone)) {
      clearPersonSearch();
      setError("");
      setNeedsDdd(true);
      return;
    }
    if (incompleteNumericPhone(phone)) {
      clearPersonSearch();
      setError("Informe o número completo do celular, incluindo o DDD.");
      return;
    }
    await searchConsulenteByPhoneOrName(phone);
  }

  async function completePhoneDdd(event: FormEvent) {
    event.preventDefault();
    const ddd = phoneDdd.replace(/\D/g, "");
    if (!/^[1-9]\d$/.test(ddd) || !phoneWithoutDdd(phone)) {
      setError("Informe um DDD válido com dois dígitos para continuar a busca.");
      return;
    }
    const fullNumber = `${ddd}${phone.replace(/\D/g, "")}`;
    setPhone(displayWhatsapp(fullNumber));
    // Busca novamente com o número COMPLETO antes de oferecer novo cadastro.
    await searchConsulenteByPhoneOrName(fullNumber);
  }

  async function createPerson(event: FormEvent) {
    event.preventDefault();
    if (!ag62Visit(assistedVisit)) { setError(AG62_VISIT_ERROR); return; }
    if (!ag57Name(newPerson.fullName) || !newPerson.privacyAccepted) {
      setError("Informe nome completo sem números e confirme o Aviso de Privacidade.");
      return;
    }
    const email = ag63Email(newPerson.email);
    if (email && !ag59ValidEmail(email)) { setAssistedEmailError(AG63_EMAIL_INVALID); setAssistedStep("identity"); return; }
    if (assistedStep === "identity") {
      if (saving || assistedEmailBusy) return;
      setError("");
      setAssistedEmailError("");
      // Aguarda resposta explicita; falha de rede ou backend mantem etapa 1.
      if (email) {
        const check = ++assistedEmailCheck.current;
        setAssistedEmailBusy(true);
        try {
          const result = await postPilot({ action: "ag63-check-email", email });
          if (check !== assistedEmailCheck.current) return;
          if (result.available !== true) throw new Error(AG63_EMAIL_UNAVAILABLE);
        } catch (validationError) {
          if (check === assistedEmailCheck.current) {
            const detail = validationError instanceof Error ? validationError.message : "";
            setAssistedEmailError(detail.includes(AG63_EMAIL_OCCUPIED) ? AG63_EMAIL_OCCUPIED : AG63_EMAIL_UNAVAILABLE);
          }
          return;
        } finally {
          if (check === assistedEmailCheck.current) setAssistedEmailBusy(false);
        }
      }
      // AG64: e-mail e WhatsApp sao canais independentes. Exigir escolha
      // explicita mesmo ao voltar da etapa de contato para editar os dados.
      setNewContactMode("");
      setNewContact(null);
      setResponsiblePopup(false);
      setResponsibleQuery("");
      setResponsibleMatches([]);
      setResponsibleMissing(false);
      setResponsibleMissingPhone("");
      setResponsibleError("");
      setResponsibleRelationship("");
      setResponsibleAccess(null);
      setNewPersonWhatsapp("");
      setNewPerson(current => ({ ...current, password: "" }));
      setAssistedStep("contact");
      setError("");
      return;
    }
    if (!newContactMode || !ag59Modes(canChooseReception).includes(newContactMode)) {
      setError("Escolha como o consulente receberá os avisos.");
      return;
    }
    const ownPhone = ag57Phone(newPersonWhatsapp);
    if (newContactMode === "own" && (!ownPhone || ownPhone === AG57_RECEPTION_PHONE || newPerson.password.length < 8)) {
      setError("Informe WhatsApp próprio com DDD, diferente do institucional, e senha temporária.");
      return;
    }
    if (newContactMode !== "own" && !newContact) {
      setError("Localize e confirme o responsável antes de cadastrar.");
      return;
    }
    if (newContactMode === "responsible" && !responsibleRelationship.trim()) {
      setError("Informe o tipo de vínculo do consulente com o responsável.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const result = newContactMode === "own" ? await postLegacy({
        action: "create-consulente", ag57Assisted: true, ...assistedVisit, fullName: newPerson.fullName.trim(),
        whatsapp: ownPhone, email,
        password: newPerson.password, privacyAccepted: newPerson.privacyAccepted,
      }) : await postPilot({
        action: "ag59-create-dependent", ...assistedVisit, emailChannelsConfirmed: !!email, mode: newContactMode, fullName: newPerson.fullName.trim(),
        email, privacyAccepted: newPerson.privacyAccepted,
        contactId: newContact?.id || "", contactPhone: newContact?.whatsapp || "", relationship: responsibleRelationship,
      });
      if (!result.person || typeof result.person !== "object") throw new Error("Cadastro criado sem identificação. Pesquise antes de repetir.");
      const person = result.person as FoundPerson;
      setPersonNotFound(false);
      setShowCreateConsulente(false);
      await selectPerson(person);
      setAccessInfo(result.access && typeof result.access === "object" ? result.access as AccessInfo : null);
      resetAssistedContact();
    } catch (createError) {
      const detail = createError instanceof Error ? createError.message : "";
      if (detail.includes(AG63_EMAIL_OCCUPIED) || detail.includes(AG63_EMAIL_UNAVAILABLE)) {
        setAssistedStep("identity");
        setNewContactMode(""); setNewContact(null);
        setAssistedEmailError(detail.includes(AG63_EMAIL_OCCUPIED) ? AG63_EMAIL_OCCUPIED : AG63_EMAIL_UNAVAILABLE);
        setError("");
      } else {
        setError((detail || "Não foi possível criar o cadastro.") + " Confira a busca antes de repetir.");
      }
    } finally {
      setSaving(false);
    }
  }

  async function book(chosen:string, day:string, linked?:RelatedConsulente) {
    if (!payload || !foundPerson || !chosen) {
      setError("");
      setErrorNotice({
        title: "Não foi possível criar o agendamento",
        message: "Escolha a Entidade e confirme a pessoa antes de agendar.",
      });
      return;
    }
    setSaving(true);
    setError("");
    setErrorNotice(null);
    try {
      const bookingWhatsapp = foundPerson.whatsapp;
      const result = await postPilot({
        action: "book",
        targetPersonId: foundPerson.id,
        entityId:chosen,
        appointmentDate: day,
        notes,
        contactMode:linked?"alternate":contactMode,
        contactName: contactMode === "alternate" ? alternateContact.name : "",
        contactRelationship: contactMode === "alternate" ? alternateContact.relationship : "",
        relatedPersonId: linked?.relatedPersonId || (contactMode === "alternate" ? alternateContact.relatedPersonId : ""),
        relatedRelationshipId: linked?.relationshipId || (contactMode === "alternate" ? alternateContact.relationshipId : ""),
        relatedHistoryAppointmentId: contactMode === "alternate" ? alternateContact.historyAppointmentId : "",
        contactWhatsapp: "",
      }) as BookingResult;
      const selectedDate = day;
      await load(selectedDate);
      await refreshSummary(summaryMode, summaryMode === "date" ? effectiveSummaryDate : selectedDate);
      setBookingResult({ ...result, whatsapp: result.notificationPhone || linked?.whatsapp || bookingWhatsapp, contactName: result.notificationName || (linked?.whatsapp ? linked.fullName : foundPerson.fullName), alternateContact: !!linked || contactMode === "alternate" });
      resetBookingForm();
      const returnToTriagem = bookingReturnToTriagem;
      setBookingReturnToTriagem(false);
      setModal(returnToTriagem ? "consultar" : bookingReturnModal);
      setBookingReturnModal(null);
    } catch (bookError) {
      setError("");
      setErrorNotice({
        title: "Não foi possível criar o agendamento",
        message: bookError instanceof Error ? bookError.message : "Não foi possível criar o agendamento.",
      });
    } finally {
      setSaving(false);
    }
  }

  function toggleConsultStatus(status: ConsultStatus) {
    setConsultStatuses((current) => (
      current.includes(status)
        ? current.filter((item) => item !== status)
        : [...current, status]
    ));
    setConsultPage(1);
    setOpenAppointmentActions({});
  }

  async function appointmentAction(action: "confirm-manual", appointmentId: string) {
    setSaving(true);
    setError("");
    try {
      const result = await postPilot({ action, appointmentId });
      setMessage(typeof result.message === "string" ? result.message : "Atualização concluída.");
      await load(payload?.selectedDate);
      await refreshSummary(summaryMode, summaryMode === "date" ? effectiveSummaryDate : payload?.selectedDate);
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "Não foi possível atualizar o agendamento.");
    } finally {
      setSaving(false);
    }
  }

  function openCancelAppointment(appointment: Appointment) {
    setCancelRequest({
      appointmentId: appointment.id,
      consulenteName: appointment.consulenteName,
      reason: "",
      attachment: null,
    });
  }

  async function fileToBase64(file: File) {
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const value = typeof reader.result === "string" ? reader.result : "";
        resolve(value.includes(",") ? value.split(",", 2)[1] : value);
      };
      reader.onerror = () => reject(new Error("Não foi possível ler o anexo."));
      reader.readAsDataURL(file);
    });
  }

  async function submitCancellation(event: FormEvent) {
    event.preventDefault();
    if (!cancelRequest) return;

    const reason = cancelRequest.reason.trim();
    if (!reason) {
      setErrorNotice({
        title: "Informe o motivo do cancelamento",
        message: "O motivo é obrigatório para cancelar um agendamento e preservar o histórico da Recepção.",
      });
      return;
    }

    setSaving(true);
    setError("");
    try {
      const attachment = cancelRequest.attachment;
      if (attachment && attachment.size > 5 * 1024 * 1024) {
        throw new Error("O anexo deve ter no máximo 5 MB.");
      }
      if (attachment && !(attachment.type.startsWith("image/") || attachment.type === "application/pdf")) {
        throw new Error("O anexo deve ser uma imagem ou arquivo PDF.");
      }
      const result = await postPilot({
        action: "cancel",
        appointmentId: cancelRequest.appointmentId,
        reason,
        attachmentName: attachment?.name || "",
        attachmentType: attachment?.type || "",
        attachmentBase64: attachment ? await fileToBase64(attachment) : "",
      });
      const successMessage = typeof result.message === "string"
        ? result.message
        : "Agendamento cancelado e vaga liberada.";
      setCancelRequest(null);
      setOpenAppointmentActions({});
      setMessage("");
      setSuccessNotice({ title: "Agendamento cancelado", message: successMessage });
      await load(payload?.selectedDate);
      await refreshSummary(summaryMode, summaryMode === "date" ? effectiveSummaryDate : payload?.selectedDate);
    } catch (actionError) {
      setErrorNotice({
        title: "Não foi possível cancelar o agendamento",
        message: actionError instanceof Error ? actionError.message : "Não foi possível cancelar o agendamento.",
      });
    } finally {
      setSaving(false);
    }
  }

  async function markArrival(appointmentId: string, arrivalStatus: "arrived" | "absent" | "pending", fromForwarding = false) {
    setSaving(true);
    setError("");
    setErrorNotice(null);
    try {
      const result = await postPilot({ action: fromForwarding ? "mark-forwarding-arrival" : "mark-arrival", appointmentId, arrivalStatus, forwardNow: fromForwarding, expectedDate: payload?.selectedDate });
      const successMessage = typeof result.message === "string" ? result.message : "Chegada atualizada.";
      setMessage("");
      setOpenAppointmentActions({});
      setSuccessNotice({
        title: fromForwarding ? "Chegada e encaminhamento registrados" : arrivalStatus === "arrived" ? "Chegada registrada" : arrivalStatus === "absent" ? "Ausência registrada" : "Situação de chegada atualizada",
        message: successMessage,
      });
      await load(payload?.selectedDate);
      await refreshSummary(summaryMode, summaryMode === "date" ? effectiveSummaryDate : payload?.selectedDate);
    } catch (actionError) {
      if (fromForwarding) await load(payload?.selectedDate);
      setMessage("");
      setErrorNotice({
        title: arrivalStatus === "arrived" ? "Não foi possível registrar a chegada" : "Não foi possível atualizar a chegada",
        message: actionError instanceof Error ? actionError.message : "Não foi possível registrar a chegada.",
      });
    } finally {
      setSaving(false);
    }
  }

  async function saveCadernoArrival(appointmentId: string) {
    if (serviceBookingMode) return;
    if (triageFinalized) {
      setErrorNotice({ title: "Triagem finalizada", message: "A ordem não pode ser alterada após a finalização da Triagem." });
      return;
    }
    const prioritizedAppointment = payload?.appointments.find((item) => item.id === appointmentId);
    if ((prioritizedAppointment?.servicePriority ?? 0) > 0) {
      setErrorNotice({ title: "Ordem não permitida", message: "Atendimentos prioritários mantêm Chegou, mas não entram na ordem comum do Caderno." });
      return;
    }
    const raw = (cadernoOrders[appointmentId] ?? (prioritizedAppointment?.arrivalOrder ? String(prioritizedAppointment.arrivalOrder) : "")).trim();
    const arrivalOrder = raw === "" ? "" : Number(raw);
    if (arrivalOrder !== "" && (!Number.isInteger(arrivalOrder) || arrivalOrder < 0)) {
      setErrorNotice({ title: "Ordem inválida", message: "Informe uma ordem válida ou deixe em branco para desfazer a chegada." });
      return;
    }
    setSaving(true);
    try {
      const result = await postPilot({ action: "set-caderno-arrival", appointmentId, arrivalOrder });
      setSuccessNotice({ title: arrivalOrder === "" || arrivalOrder === 0 ? "Chegada desfeita" : "Chegada registrada", message: typeof result.message === "string" ? result.message : "Ordem atualizada." });
      await load(payload?.selectedDate);
    } catch (actionError) {
      setErrorNotice({ title: "Não foi possível salvar a ordem", message: actionError instanceof Error ? actionError.message : "Não foi possível registrar a chegada." });
    } finally {
      setSaving(false);
    }
  }

  async function finalizeOperationalStage(stage: "triage" | "forwarding") {
    if (!payload) return;
    const label = stage === "triage" ? "Triagem" : "Encaminhamento";
    if (!window.confirm(`FINALIZAR ${label} em ${formatDateInputPtBr(payload.selectedDate)}?\n\nEsta operação é definitiva. Não será possível alterar os registros desta etapa após confirmar.`)) return;
    setFinalizingStage(stage);
    setSaving(true);
    try {
      const result = await postPilot({ action: "finalize-operational-stage", appointmentDate: payload.selectedDate, stage, confirmation: "FINALIZAR" });
      setSuccessNotice({ title: `${label} finalizado`, message: typeof result.message === "string" ? result.message : "Etapa finalizada." });
      await load(payload.selectedDate);
    } catch (actionError) {
      setErrorNotice({ title: `Não foi possível finalizar ${label}`, message: actionError instanceof Error ? actionError.message : "Tente novamente." });
    } finally {
      setSaving(false);
      setFinalizingStage(null);
    }
  }

  async function setServicePriority(appointment: Appointment) {
    const current = appointment.servicePriority ?? 0;
    const raw = window.prompt(`Prioridade de ${firstTwoPersonNames(appointment.consulenteName)}\nInforme 1, 2, 3... (0 para remover):`, String(current));
    if (raw === null) return;
    const priority = Number(raw.trim());
    if (!/^\d+$/.test(raw.trim()) || !Number.isSafeInteger(priority) || priority > 999) {
      setErrorNotice({ title: "Prioridade inválida", message: "Use um número inteiro de 0 a 999. Zero remove a prioridade." });
      return;
    }
    setSaving(true);
    try {
      const result = await postPilot({ action: "set-service-priority", appointmentId: appointment.id, priority });
      setSuccessNotice({ title: "Prioridade de atendimento", message: typeof result.message === "string" ? result.message : "Prioridade atualizada." });
      await load(payload?.selectedDate);
    } catch (actionError) {
      setErrorNotice({ title: "Não foi possível atualizar a prioridade", message: actionError instanceof Error ? actionError.message : "Tente novamente." });
    } finally { setSaving(false); }
  }

  function renderForwardingActions(appointment: Appointment) {
    if (appointment.status === "cancelado") return <span className="rounded-lg bg-red-50 px-2 py-1 text-xs font-black text-red-800">{appointment.historicalMovement ? appointment.cancellationReason : "Cancelado · vaga liberada"}</span>;
    const completed = forwardingStage === "completed";
    const pending = arrivalIsPending(appointment.arrivalStatus);
    const arrived = appointment.arrivalStatus === "arrived";
    const eligible = serviceOrder(serviceBookingMode ? "booking" : "arrival", appointment) !== null || (appointment.servicePriority ?? 0) > 0;
    const canForward = arrived && eligible;
    const action = forwardingAction(appointment, serviceBookingMode, eligible, triageFinalized, forwardingFinalized);
    return (
      <div className="flex min-w-0 flex-wrap items-center gap-1">
        {serviceBookingMode && (pending && !completed ? (
          <>
            <button type="button" disabled={saving || action !== "both"} onClick={() => void markArrival(appointment.id, "arrived", true)} className="rounded-lg bg-emerald-700 px-3 py-2 text-xs font-black text-white disabled:opacity-50">Chegou/Encaminhar</button>
          </>
        ) : <span className={`rounded-lg px-2 py-1 text-xs font-black ${arrived ? "bg-emerald-100 text-emerald-900" : "bg-orange-50 text-orange-900"}`}>{arrived ? "✓ Chegou" : appointment.arrivalStatus === "absent" ? "Não chegou" : "Chegada pendente"}</span>)}
        {(!serviceBookingMode || completed || canForward) && <button type="button" disabled={saving || action !== (completed ? "undo" : "forward")} onClick={() => void markForwarded(appointment.id, !completed)} className="min-h-9 rounded-xl bg-[#123D2C] px-3 py-2 text-xs font-black text-white disabled:opacity-50">{completed ? "Desfazer Encaminhamento" : "Encaminhar"}</button>}
      </div>
    );
  }

  async function markForwarded(appointmentId: string, forwarded: boolean) {
    setSaving(true);
    try {
      const result = await postPilot({ action: "mark-forwarded", appointmentId, forwarded, expectedDate: payload?.selectedDate });
      setSuccessNotice({ title: forwarded ? "Encaminhamento registrado" : "Encaminhamento desfeito", message: typeof result.message === "string" ? result.message : "Situação atualizada." });
      await load(payload?.selectedDate);
    } catch (actionError) {
      await load(payload?.selectedDate);
      setErrorNotice({ title: "Não foi possível atualizar o encaminhamento", message: actionError instanceof Error ? actionError.message : "Tente novamente." });
    } finally {
      setSaving(false);
    }
  }

  async function openReschedule(appointment: Appointment) {
    setRescheduleLoading(true);
    setRescheduleConfirmationUrl("");
    try {
      const response = await postPilot({ action: "reschedule-options", appointmentId: appointment.id });
      const options = Array.isArray(response.options) ? response.options as RescheduleOption[] : [];
      const preferred = options.find((item) => item.entityId === appointment.entityId) ?? options[0];
      if (!preferred?.dates.length) throw new Error("Nenhuma data com vaga foi encontrada para este agendamento.");
      setRescheduleRequest({ appointmentId: appointment.id, consulenteName: appointment.consulenteName,
        currentEntityId: appointment.entityId, selectedEntityId: preferred.entityId,
        selectedDate: preferred.dates[0].date, options, otherEntityAllowed: response.otherEntityAllowed === true });
    } catch (actionError) {
      setErrorNotice({ title: "Não foi possível consultar reagendamento", message: actionError instanceof Error ? actionError.message : "Tente novamente." });
    } finally {
      setRescheduleLoading(false);
    }
  }

  async function saveReschedule() {
    if (!rescheduleRequest) return;
    const option = rescheduleRequest.options.find((item) => item.entityId === rescheduleRequest.selectedEntityId);
    if (!option?.dates.some((item) => item.date === rescheduleRequest.selectedDate)) return;
    const confirmed = window.confirm(`Reagendar ${rescheduleRequest.consulenteName} para ${formatDateInputPtBr(rescheduleRequest.selectedDate)}?\n\nO link anterior deixará de funcionar. O novo envio será tentado automaticamente quando o canal estiver habilitado.`);
    if (!confirmed) return;
    setSaving(true);
    try {
      const result = await postPilot({ action: "reschedule-appointment", appointmentId: rescheduleRequest.appointmentId,
        entityId: rescheduleRequest.selectedEntityId, appointmentDate: rescheduleRequest.selectedDate, confirmation: "REAGENDAR" });
      const notice = result.notification && typeof result.notification === "object"
        ? result.notification as { sent?: boolean; status?: string; error?: string } : null;
      // Em falha, deixa o link disponivel para contingencia manual, sem repetir reserva.
      setRescheduleConfirmationUrl(notice?.sent ? "" : typeof result.confirmationUrl === "string" ? result.confirmationUrl : "");
      setRescheduleRequest(null);
      setOpenAppointmentActions({});
      setSuccessNotice({ title: "Agendamento reagendado", message: notice?.sent
        ? "O fluxo de reagendamento foi acionado no BotConversa. Confira a entrega no provedor."
        : `Vaga atualizada. O envio automatico nao foi confirmado. ${notice?.error || "Use o novo link em contato manual."}` });
      await load(payload?.selectedDate);
    } catch (actionError) {
      setErrorNotice({ title: "Não foi possível reagendar", message: actionError instanceof Error ? actionError.message : "Tente novamente." });
    } finally {
      setSaving(false);
    }
  }

  async function loadEntityChangeOptions(request: EntityChangeRequest) {
    const sequence = ++entityChangeOptionsSequence.current;
    setEntityChangeOptions(null);
    setEntityChangeOptionsError("");
    setEntityChangeOptionsLoading(true);
    try {
      // Use the real date and the current permissions/slots from the server,
      // never a cached catalog or a date previously selected in the screen.
      const result = await postPilot({
        action: "entity-change-options",
        mode: request.mode,
        appointmentId: request.appointmentIds[0],
        sourceEntityId: request.currentEntityId,
        appointmentDate: payload?.selectedDate ?? "",
      });
      if (sequence !== entityChangeOptionsSequence.current) return;
      const options = result.options as EntityChangeOptions | undefined;
      if (!options || !Array.isArray(options.entities)) throw new Error("A consulta não retornou destinos válidos.");
      setEntityChangeOptions(options);
      // The API reads the historical first-time marker directly from Supabase.
      setEntityChangeRequest((current) => current && current.appointmentIds[0] === request.appointmentIds[0]
        ? { ...current, firstTimeCount: options.firstTimeCount }
        : current);
    } catch (error) {
      if (sequence !== entityChangeOptionsSequence.current) return;
      setEntityChangeOptionsError(error instanceof Error ? error.message : "Não foi possível consultar os destinos da troca.");
    } finally {
      if (sequence === entityChangeOptionsSequence.current) setEntityChangeOptionsLoading(false);
    }
  }

  function openIndividualEntityChange(appointment: Appointment) {
    const request: EntityChangeRequest = {
      mode: "individual",
      appointmentIds: [appointment.id],
      consulenteName: appointment.consulenteName,
      currentEntityId: appointment.entityId,
      currentEntityName: appointment.entityName,
      firstTimeCount: appointment.isFirstTimeAppointment || appointment.firstTimeIndicatorActive || normalizeSearchText(appointment.entityName).includes("primeira vez") ? 1 : 0,
      newEntityId: "",
      reason: "",
      notify: true,
      attachment: null,
    };
    setEntityChangeRequest(request);
    void loadEntityChangeOptions(request);
  }

  function openBulkEntityChange(entity: Entity) {
    const active = (payload?.appointments ?? []).filter(
      (item) => item.entityId === entity.id && item.status !== "cancelado",
    );
    if (!active.length) return;
    const request: EntityChangeRequest = {
      mode: "bulk",
      appointmentIds: active.map((item) => item.id),
      consulenteName: `${active.length} agendamento(s)`,
      currentEntityId: entity.id,
      currentEntityName: entity.name,
      firstTimeCount: active.filter((item) => item.isFirstTimeAppointment || item.firstTimeIndicatorActive || normalizeSearchText(item.entityName).includes("primeira vez")).length,
      newEntityId: "",
      reason: "",
      notify: true,
      attachment: null,
    };
    setEntityChangeRequest(request);
    void loadEntityChangeOptions(request);
  }


  async function submitEntityChange(event: FormEvent) {
    event.preventDefault();
    if (!entityChangeRequest) return;
    const reason = entityChangeRequest.reason.trim() || "Troca realizada pela Recepção.";
    if (!entityChangeRequest.newEntityId) {
      setErrorNotice({ title: "Escolha a nova Entidade", message: "Selecione a Entidade de destino antes de confirmar a troca." });
      return;
    }
    if (entityChangeOptionsLoading || !entityChangeOptions?.entities.some((entity) => entity.id === entityChangeRequest.newEntityId)) {
      setErrorNotice({ title: "Destino não disponível", message: "Reabra a troca e escolha uma Entidade autorizada com vagas na data do atendimento." });
      return;
    }

    setSaving(true);
    setError("");
    try {
      const attachment = entityChangeRequest.attachment;
      if (attachment && attachment.size > 5 * 1024 * 1024) throw new Error("O anexo deve ter no máximo 5 MB.");
      if (attachment && !(attachment.type.startsWith("image/") || attachment.type === "application/pdf")) {
        throw new Error("O anexo deve ser uma imagem ou arquivo PDF.");
      }
      const result = await postPilot({
        action: entityChangeRequest.mode === "bulk" ? "change-entity-bulk" : "change-entity",
        appointmentId: entityChangeRequest.appointmentIds[0],
        appointmentIds: entityChangeRequest.appointmentIds,
        sourceEntityId: entityChangeRequest.currentEntityId,
        appointmentDate: payload?.selectedDate ?? "",
        entityId: entityChangeRequest.newEntityId,
        reason,
        notify: entityChangeRequest.notify,
        attachmentName: attachment?.name || "",
        attachmentType: attachment?.type || "",
        attachmentBase64: attachment ? await fileToBase64(attachment) : "",
      });
      const failures = Array.isArray(result.notificationFailures) ? result.notificationFailures as string[] : [];
      const baseMessage = typeof result.message === "string" ? result.message : "Entidade atualizada.";
      const message = failures.length
        ? `${baseMessage} Atenção: ${failures.length} aviso(s) não foram enviados.`
        : baseMessage;
      setEntityChangeRequest(null);
      setOpenAppointmentActions({});
      setSuccessNotice({ title: entityChangeRequest.mode === "bulk" ? "Troca em massa concluída" : "Entidade alterada", message });
      await load(payload?.selectedDate);
      await refreshSummary(summaryMode, summaryMode === "date" ? effectiveSummaryDate : payload?.selectedDate);
    } catch (actionError) {
      setErrorNotice({
        title: "Não foi possível trocar a Entidade",
        message: actionError instanceof Error ? actionError.message : "Não foi possível trocar a Entidade.",
      });
    } finally {
      setSaving(false);
    }
  }

  async function sendConfirmationReminder(appointment: Appointment) {
    setSaving(true);
    setError("");
    try {
      const result = await postPilot({ action: "send-confirmation-reminder", appointmentId: appointment.id });
      setSuccessNotice({ title: "Lembrete enviado", message: typeof result.message === "string" ? result.message : `Lembrete enviado para ${firstTwoPersonNames(appointment.consulenteName)}.` });
      await load(payload?.selectedDate);
    } catch (actionError) {
      setErrorNotice({ title: "Não foi possível enviar o lembrete", message: actionError instanceof Error ? actionError.message : "Tente novamente em instantes." });
    } finally {
      setSaving(false);
    }
  }

  function openSettings() {
    if (!payload) return;
    setSettingsDraft({
      serviceOrderMode: payload.settings.serviceOrderMode,
      triageDisplayOrder: payload.settings.triageDisplayOrder,
      confirmationCutoff: payload.settings.confirmationCutoff,
      autoCancelExpiredConfirmations: payload.settings.autoCancelExpiredConfirmations,
      enforceArrivalWindow: payload.settings.enforceArrivalWindow,
      triageEntityPaginationEnabled: payload.settings.triageEntityPaginationEnabled,
      triageConsulentePaginationEnabled: payload.settings.triageConsulentePaginationEnabled,
      triageCadernoPaginationEnabled: payload.settings.triageCadernoPaginationEnabled,
      forwardingPaginationEnabled: payload.settings.forwardingPaginationEnabled,
      reminderOffsets: payload.settings.confirmationReminderOffsetsHours.join(", "),
      newBookingEmail: payload.receptionPreferences.receptionNewBookingChannels?.includes("email") === true,
      newBookingWhatsapp: payload.receptionPreferences.receptionNewBookingChannels?.includes("whatsapp") === true,
      linkRequestEmail: payload.receptionPreferences.receptionLinkRequestChannels?.includes("email") === true,
      linkRequestWhatsapp: payload.receptionPreferences.receptionLinkRequestChannels?.includes("whatsapp") === true,
      entityChangeEmail: payload.receptionPreferences.receptionEntityChangeChannels?.includes("email") === true,
      entityChangeWhatsapp: payload.receptionPreferences.receptionEntityChangeChannels?.includes("whatsapp") === true,
      cancellationEmail: payload.receptionPreferences.receptionCancellationChannels?.includes("email") === true,
      cancellationWhatsapp: payload.receptionPreferences.receptionCancellationChannels?.includes("whatsapp") === true,
      rescheduleEmail: payload.receptionPreferences.receptionRescheduleChannels?.includes("email") === true,
      rescheduleWhatsapp: payload.receptionPreferences.receptionRescheduleChannels?.includes("whatsapp") === true,
      summaryEmail: payload.receptionPreferences.receptionSummaryChannels.includes("email"),
      summaryWhatsapp: payload.receptionPreferences.receptionSummaryChannels.includes("whatsapp"),
      summaryViewMode: payload.receptionPreferences.receptionSummaryViewMode,
      entityOrderMode: payload.receptionPreferences.receptionEntityOrderMode,
      openAcolhimentoOnLogin: payload.receptionPreferences.receptionOpenAcolhimentoOnLogin,
      linkPageSize:payload.receptionPreferences.linkPageSize??10,
      showViews:payload.receptionPreferences.showViews!==false,
      showForwardingLetters:payload.receptionPreferences.showForwardingLetters!==false,
      showLetters:payload.receptionPreferences.showLetters!==false,
      paginateLinks:payload.receptionPreferences.paginateLinks!==false,
      cavalinhoDailyWhatsappEnabled: payload.settings.cavalinhoDailyWhatsappEnabled,
      cavalinhoDailyWhatsappTime: payload.settings.cavalinhoDailyWhatsappTime,
      receptionDailyWhatsappEnabled: payload.settings.receptionDailyWhatsappEnabled,
      receptionDailyWhatsappTime: payload.settings.receptionDailyWhatsappTime,
      automaticDispatchWeekdays: payload.settings.automaticDispatchWeekdays,
      cavalinhoNoticeEntityIds: payload.entityCatalog.filter((entity) => entity.cavalinhoWhatsappEnabled).map((entity) => entity.id),
    });
    setSettingsSection(null);
    setModal("configuracoes");
  }

  async function saveSettings(event: FormEvent) {
    event.preventDefault();
    if (!settingsDraft) return;
    if(settingsSection==="minha-triagem"){
      setSaving(true);
      try {
        const {showViews,showLetters,showForwardingLetters,paginateLinks,linkPageSize}=settingsDraft;
        if(!validSize(linkPageSize))throw new Error("Use um número inteiro de 1 a 100.");
        await postPilot({action:"ag48-views",showViews,showLetters,showForwardingLetters,paginateLinks,linkPageSize});
        setPayload(current=>current?{...current,receptionPreferences:{...current.receptionPreferences,showViews,showLetters,showForwardingLetters,paginateLinks,linkPageSize}}:current);
        if(!showForwardingLetters){setForwardingLetter("");setForwardingPage(1);}
        if(!showLetters){setConsultLetter("");setConsultEntityLetter("");}
        if(!showViews)setConsultDisplayMode("caderno");
        setConsultPage(1);setSettingsSection(null);
        setSuccessNotice({title:"Preferências salvas",message:"Exibição atualizada para o seu acesso."});
      }catch(e){setErrorNotice({title:"Erro ao salvar",message:e instanceof Error?e.message:"Tente novamente."});}
      finally{setSaving(false);}
      return;
    }
    const personalNoticeSection = settingsSection === "resumo" || settingsSection?.startsWith("aviso-");
    if (!personalNoticeSection && settingsDraft.cavalinhoDailyWhatsappEnabled && settingsDraft.cavalinhoNoticeEntityIds.length === 0) {
      setErrorNotice({ title: "Selecione uma Entidade/Cavalinho", message: "Para ativar o envio aos Cavalinhos, selecione pelo menos uma Entidade/Cavalinho." });
      return;
    }
    setSaving(true);
    setError("");
    try {
      if (!personalNoticeSection) await postPilot({
        action: "save-settings",
        serviceOrderMode: settingsDraft.serviceOrderMode,
        triageDisplayOrder: settingsDraft.triageDisplayOrder,
        confirmationCutoff: settingsDraft.confirmationCutoff,
        autoCancelExpiredConfirmations: settingsDraft.autoCancelExpiredConfirmations,
        enforceArrivalWindow: settingsDraft.enforceArrivalWindow,
        triageEntityPaginationEnabled: settingsDraft.triageEntityPaginationEnabled,
        triageConsulentePaginationEnabled: settingsDraft.triageConsulentePaginationEnabled,
        triageCadernoPaginationEnabled: settingsDraft.triageCadernoPaginationEnabled,
        forwardingPaginationEnabled: settingsDraft.forwardingPaginationEnabled,
        confirmationReminderOffsetsHours: settingsDraft.reminderOffsets,
        cavalinhoDailyWhatsappEnabled: settingsDraft.cavalinhoDailyWhatsappEnabled,
        cavalinhoDailyWhatsappTime: settingsDraft.cavalinhoDailyWhatsappTime,
        receptionDailyWhatsappEnabled: settingsDraft.receptionDailyWhatsappEnabled,
        receptionDailyWhatsappTime: settingsDraft.receptionDailyWhatsappTime,
        automaticDispatchWeekdays: settingsDraft.automaticDispatchWeekdays,
        cavalinhoNoticeEntityIds: settingsDraft.cavalinhoNoticeEntityIds,
      });
      await postPilot({
        action: "save-reception-preferences",
        channels: [settingsDraft.summaryEmail ? "email" : "", settingsDraft.summaryWhatsapp ? "whatsapp" : ""].filter(Boolean),
        newBookingChannels: [settingsDraft.newBookingEmail ? "email" : "", settingsDraft.newBookingWhatsapp ? "whatsapp" : ""].filter(Boolean),
        linkRequestChannels: [settingsDraft.linkRequestEmail ? "email" : "", settingsDraft.linkRequestWhatsapp ? "whatsapp" : ""].filter(Boolean),
        entityChangeChannels: [settingsDraft.entityChangeEmail ? "email" : "", settingsDraft.entityChangeWhatsapp ? "whatsapp" : ""].filter(Boolean),
        cancellationChannels: [settingsDraft.cancellationEmail ? "email" : "", settingsDraft.cancellationWhatsapp ? "whatsapp" : ""].filter(Boolean),
        rescheduleChannels: [settingsDraft.rescheduleEmail ? "email" : "", settingsDraft.rescheduleWhatsapp ? "whatsapp" : ""].filter(Boolean),
        viewMode: settingsDraft.summaryViewMode,
        entityOrderMode: settingsDraft.entityOrderMode,
        openAcolhimentoOnLogin: settingsDraft.openAcolhimentoOnLogin,
      });
      setMessage("");
      await load(payload?.selectedDate);
      setSettingsSection(null);
      setSuccessNotice({
        title: "Configurações salvas",
        message: "Configurações do piloto atualizadas com sucesso.",
      });
    } catch (saveError) {
      setError("");
      setErrorNotice({ title: "Não foi possível salvar as configurações", message: saveError instanceof Error ? saveError.message : "Não foi possível salvar as configurações." });
    } finally {
      setSaving(false);
    }
  }

  async function retirePerson(){
    if(!foundPerson||saving)return;
    setSaving(true);
    try{
      const check=await postPilot({action:"ag54-check",personId:foundPerson.id});
      const mode=check.mode;
      if(mode!=="delete"&&mode!=="retire")throw new Error(String(check.reason||"Cadastro protegido."));
      if(!window.confirm((mode==="delete"?"Excluir definitivamente ":"Inativar ")+foundPerson.fullName+"?\n\n"+String(check.reason||"")+(mode==="delete"?"\n\nEsta ação não pode ser desfeita.":"")))return;
      const applied=await postPilot({action:"ag54-apply",personId:foundPerson.id,mode,confirm:"CONFIRMO"});
      if(applied.ok!==true)throw new Error(String(applied.reason||"As dependências mudaram. Consulte novamente."));
      clearPersonSearch();setPhone("");setAlphabetPicker(null);setAlphabetReturnLetter("");
      await loadConsulenteAlphabet();
      setSuccessNotice({title:mode==="delete"?"Cadastro excluído":"Cadastro inativado",message:"Consulente retirado da lista."});
    }catch(e){setErrorNotice({title:"Cadastro preservado",message:e instanceof Error?e.message:"Verifique as dependências."});}
    finally{setSaving(false);}
  }

  async function updateConsulente(event: FormEvent) {
    event.preventDefault();
    if (!foundPerson) return;
    setSaving(true);
    setError("");
    try {
      const result = await postPilot({ action: "update-consulente", personId: foundPerson.id, ...editPerson,contact:contactChoice });
      const successMessage = typeof result.message === "string" ? result.message : "Cadastro de Consulente atualizado com sucesso.";
      setMessage("");
      setFoundPerson({
        ...foundPerson,
        fullName: editPerson.fullName,
        whatsapp: editPerson.whatsapp,
        email: editPerson.email,
        defaultEntityId: editPerson.defaultEntityId,
        defaultEntityName: payload?.entityCatalog.find((entity) => entity.id === editPerson.defaultEntityId)?.name || "",
        allowDifferentEntity: editPerson.allowDifferentEntity,
        allowFilhoCorrenteBooking: editPerson.allowFilhoCorrenteBooking,
      });

      if (alphabetReturnLetter) {
        const returnLetter = alphabetReturnLetter;
        clearPersonSearch();
        setPhone("");
        await loadConsulenteAlphabet(returnLetter);
      } else {
        setModal(null);
        setCadastroMode("menu");
      }

      setSuccessNotice({ title: "Cadastro de Consulente salvo", message: successMessage });
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Não foi possível atualizar o Consulente.");
    } finally {
      setSaving(false);
    }
  }

  function resetEntityDraft() {
    setEditEntity({
      entityId: "",
      name: "",
      description: "",
      capacity: "4",
      displayOrder: "1000",
    displayOrderMonday: "1000",
    displayOrderTuesday: "1000",
      cavalinhoPersonId: "",
      mondayOccurrences: [],
      tuesdayOccurrences: [],
      active: true,
      cavalinhoWhatsappEnabled: false,
      acceptsFirstTimeTransfers: false,
    allowsNondefaultBooking: false,
    allowsSameDayBooking: false,
    });
  }

  function entitiesForInitial(letter: string) {
    const normalizedLetter = entityDirectoryKey(letter).charAt(0);
    return (payload?.entityCatalog ?? [])
      .filter((entity) => entityDirectoryKey(entity.name).startsWith(normalizedLetter))
      .sort((left, right) => left.name.localeCompare(right.name, "pt-BR"));
  }

  function openEntityAlphabet(letter: string) {
    setEntityAlphabetPicker({ letter, entities: entitiesForInitial(letter) });
  }

  function openNewEntityEditor() {
    setEntityReturnLetter("");
    setEntityAlphabetPicker(null);
    resetEntityDraft();
    setEntityEditorOpen(true);
  }

  async function loadExtraordinaryDates(entityId: string) {
    const sequence = ++extraordinaryRequest.current;
    setExtraordinaryDate("");
    setExtraordinaryEligibleDates([]);
    setExtraordinaryDates([]);
    try {
      const result = await postPilot({ action: "list-extraordinary-dates", entityId });
      if (sequence !== extraordinaryRequest.current) return;
      setExtraordinaryEligibleDates(Array.isArray(result.eligibleDates) ? result.eligibleDates as DateOption[] : []);
      setExtraordinaryDates(Array.isArray(result.dates) ? result.dates as Array<{ id: string; starts_on: string; capacity: number | null }> : []);
    } catch (err) { setError(err instanceof Error ? err.message : "Falha na consulta de datas extraordinárias."); }
  }

  async function saveExtraordinaryDate() {
    if (!editEntity.entityId || !extraordinaryDate) return;
    setSaving(true);
    try {
      await postPilot({ action: "save-extraordinary-date", entityId: editEntity.entityId, date: extraordinaryDate, capacity: Number(extraordinaryCapacity) });
      setExtraordinaryDate("");
      await loadExtraordinaryDates(editEntity.entityId);
      await load(payload?.selectedDate);
      setSuccessNotice({ title: "Atendimento extraordinário", message: "Data excepcional cadastrada para esta Entidade." });
    } catch (err) { setError(err instanceof Error ? err.message : "Falha ao cadastrar data extraordinária."); }
    finally { setSaving(false); }
  }

  async function deleteExtraordinaryDate(date: string) {
    if (!editEntity.entityId || !window.confirm(`Remover o atendimento extraordinário de ${date}?`)) return;
    setSaving(true);
    try {
      await postPilot({ action: "delete-extraordinary-date", entityId: editEntity.entityId, date });
      await loadExtraordinaryDates(editEntity.entityId);
      await load(payload?.selectedDate);
    } catch (err) { setError(err instanceof Error ? err.message : "Falha ao remover data extraordinária."); }
    finally { setSaving(false); }
  }

  async function loadEntityExceptions(entityId: string) {
    try {
      const result = await postPilot({ action: "list-entity-exceptions", entityId });
      setEntityExceptions(Array.isArray(result.exceptions) ? result.exceptions as Array<{ id: string; date: string; reason: string }> : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível consultar as exceções da Entidade.");
    }
  }

  async function removeEntityException(exceptionId: string) {
    if (!editEntity.entityId || !window.confirm("Excluir a indisponibilidade desta Entidade e reabrir esta data?")) return;
    setSaving(true);
    try {
      await postPilot({ action: "delete-entity-exception", entityId: editEntity.entityId, exceptionId });
      await loadEntityExceptions(editEntity.entityId);
      await load(payload?.selectedDate);
      setSuccessNotice({ title: "Exceção excluída", message: "A data voltou a seguir o calendário normal desta Entidade." });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao excluir a exceção.");
    } finally { setSaving(false); }
  }

  function openExistingEntityEditor(entityId: string, returnLetter = "") {
    setEntityReturnLetter(returnLetter);
    setEntityAlphabetPicker(null);
    selectEntityForEdit(entityId);
    setEntityEditorOpen(true);
    setEntityExceptions([]);
    void loadEntityExceptions(entityId);
    void loadExtraordinaryDates(entityId);
  }

  function closeEntityEditor() {
    const returnLetter = entityReturnLetter;
    setEntityEditorOpen(false);
    setEntityEditorSection(null);
    setEntityReturnLetter("");
    resetEntityDraft();

    if (returnLetter) {
      setEntityAlphabetPicker({ letter: returnLetter, entities: entitiesForInitial(returnLetter) });
    }
  }

  function selectEntityForEdit(value: string) {
    const entity = payload?.entityCatalog.find((item) => item.id === value);
    setEditEntity({
      entityId: value,
      name: entity?.name || "",
      description: entity?.description || "",
      capacity: String(entity?.capacity ?? 4),
      displayOrder: String(entity?.displayOrder ?? 1000),
      displayOrderMonday: String(entity?.displayOrderMonday ?? entity?.displayOrder ?? 1000),
      displayOrderTuesday: String(entity?.displayOrderTuesday ?? entity?.displayOrder ?? 1000),
      cavalinhoPersonId: entity?.mediums[0]?.personId || "",
      mondayOccurrences: entity?.mondayOccurrences ?? [],
      tuesdayOccurrences: entity?.tuesdayOccurrences ?? [],
      active: entity?.active !== false,
      cavalinhoWhatsappEnabled: entity?.cavalinhoWhatsappEnabled === true,
      acceptsFirstTimeTransfers: entity?.acceptsFirstTimeTransfers === true,
      allowsNondefaultBooking: entity?.allowsNondefaultBooking === true,
      allowsSameDayBooking: entity?.allowsSameDayBooking === true,
    });
  }

  function toggleEntityOccurrence(day: "mondayOccurrences" | "tuesdayOccurrences", occurrence: number) {
    setEditEntity((current) => {
      const values = current[day];
      return {
        ...current,
        [day]: values.includes(occurrence)
          ? values.filter((item) => item !== occurrence)
          : [...values, occurrence].sort((a, b) => a - b),
      };
    });
  }

  async function saveEntity(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      const result = await postPilot({
        action: "save-entity",
        entityId: editEntity.entityId,
        name: editEntity.name,
        description: editEntity.description,
        cavalinhoPersonId: editEntity.cavalinhoPersonId,
        capacity: Number(editEntity.capacity),
        displayOrder: Number(editEntity.displayOrderMonday),
        displayOrderMonday: Number(editEntity.displayOrderMonday),
        displayOrderTuesday: Number(editEntity.displayOrderTuesday),
        mondayOccurrences: editEntity.mondayOccurrences,
        tuesdayOccurrences: editEntity.tuesdayOccurrences,
        active: editEntity.active,
        cavalinhoWhatsappEnabled: editEntity.cavalinhoWhatsappEnabled,
        acceptsFirstTimeTransfers: editEntity.acceptsFirstTimeTransfers,
        allowsNondefaultBooking: editEntity.allowsNondefaultBooking,
        allowsSameDayBooking: editEntity.allowsSameDayBooking,
      });
      if (editEntity.entityId && entityExceptionDate && entityExceptionReason.trim()) {
        await postPilot({
          action: "save-entity-exception",
          entityId: editEntity.entityId,
          date: entityExceptionDate,
          reason: entityExceptionReason.trim(),
        });
        setEntityExceptionReason("");
      }
      const successMessage = typeof result.message === "string" ? result.message : "Cadastro e calendário da Entidade atualizados com sucesso.";
      setMessage("");
      const returnLetter = entityReturnLetter;
      setEntityEditorOpen(false);
      setEntityReturnLetter("");
      resetEntityDraft();
      await load(payload?.selectedDate);
      setModal("cadastros");
      setCadastroMode("entidades");
      if (returnLetter) {
        setEntityAlphabetPicker({ letter: returnLetter, entities: entitiesForInitial(returnLetter) });
      }
      setSuccessNotice({ title: "Cadastro de Entidade salvo", message: successMessage });
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Não foi possível salvar a Entidade.");
    } finally {
      setSaving(false);
    }
  }

  const assistedRegistrationForm = (
    <div className="grid gap-2">
      <form onSubmit={createPerson} className="grid gap-3 rounded-2xl bg-amber-50 p-3 ring-1 ring-amber-200">
        <p className="font-black text-amber-950">Cadastro assistido de Consulente</p>
        {assistedStep === "identity" ? <fieldset disabled={saving || assistedEmailBusy} className="grid min-w-0 gap-3">
        <label className="grid gap-1 text-sm font-semibold text-amber-950">Nome completo
          <input value={newPerson.fullName} onChange={(e) => setNewPerson(current => ({ ...current, fullName: e.target.value.replace(/\p{N}/gu, "") }))} required maxLength={160} className="min-w-0 rounded-xl border border-amber-200 bg-white p-3" />
        </label>
        <label className="grid gap-1 text-sm font-semibold text-amber-950">E-mail opcional do consulente
          <input value={newPerson.email} onChange={e => { assistedEmailCheck.current += 1; setAssistedEmailError(""); setNewPerson(current => ({ ...current, email: e.target.value })); setNewContactMode(""); setNewContact(null); }} type="email" maxLength={254} aria-invalid={!!assistedEmailError} aria-describedby={assistedEmailError ? "ag63-email-error" : undefined} className={`min-w-0 rounded-xl border bg-white p-3 ${assistedEmailError ? "border-red-600" : "border-amber-200"}`} />
          {assistedEmailError && <span id="ag63-email-error" role="alert" className="rounded-lg bg-red-50 p-2 text-sm font-semibold text-red-800">{assistedEmailError}</span>}
        </label>
        {!directFirstVisit && <Ag62VisitFields value={visit} onChange={setVisit} entities={activeEntityCatalog}/>}
        <label className="flex gap-2 text-sm font-semibold text-amber-950"><input type="checkbox" checked={newPerson.privacyAccepted} onChange={e => setNewPerson(current => ({ ...current, privacyAccepted: e.target.checked }))} required /> Ciência do Aviso de Privacidade (LGPD)</label>
        </fieldset> : <>
        <div className="rounded-xl bg-white p-3 text-sm text-[#123D2C]"><strong>{newPerson.fullName}</strong>{newPerson.email.trim() && <p>{newPerson.email.trim()}</p>}</div>
        {newPerson.email.trim() && <p className="rounded-xl bg-white p-3 text-sm text-[#123D2C]">Os avisos também serão encaminhados ao e-mail informado. Escolha abaixo o WhatsApp que receberá as comunicações.</p>}
        <fieldset className="grid gap-2" disabled={saving || responsibleBusy}>
          <legend className="mb-1 text-sm font-black text-amber-950">Qual WhatsApp receberá os avisos?</legend>
          {ag59Modes(canChooseReception).map(mode => (
            <label key={mode} className="flex items-start gap-2 rounded-xl bg-white p-3 text-sm font-semibold text-[#123D2C] ring-1 ring-amber-200">
              <input type="radio" name="ag57-contact-mode" checked={newContactMode === mode} onChange={() => chooseNewContact(mode)} required />
              {mode === "own" ? "WhatsApp próprio" : mode === "responsible" ? "WhatsApp de um responsável (parente, amigo etc.)" : mode === "reception" ? "WhatsApp da Recepção do Tucxa" : `WhatsApp da pessoa logada — ${payload?.profile.fullName || ""} · ${displayWhatsapp(payload?.profile.whatsapp || "") || "não disponível"}`}
            </label>
          ))}
        </fieldset>
        {newContactMode === "own" && <>
          <label className="grid gap-1 text-sm font-semibold text-amber-950">WhatsApp próprio com DDD
            <input inputMode="tel" value={newPersonWhatsapp} onChange={e => setNewPersonWhatsapp(e.target.value)} required className="rounded-xl border border-amber-200 bg-white p-3" />
          </label>
          <label className="grid gap-1 text-sm font-semibold text-amber-950">Senha temporária (mínimo 8 caracteres)
            <span className="flex gap-2"><input value={newPerson.password} onChange={e => setNewPerson(current => ({ ...current, password: e.target.value }))} type={showNewPersonPassword ? "text" : "password"} minLength={8} required className="min-w-0 flex-1 rounded-xl border border-amber-200 bg-white p-3" /><button type="button" onClick={() => setShowNewPersonPassword(current => !current)} className="rounded-xl bg-white px-2 text-xs font-black ring-1 ring-amber-200">{showNewPersonPassword ? "Ocultar" : "Mostrar"}</button></span>
          </label>
          <p className="text-xs text-amber-950">Informe uma senha individual, a ser trocada no primeiro acesso.</p>
        </>}
        {newContactMode === "responsible" && <>
          <button type="button" onClick={openResponsibleLookup} disabled={saving || responsibleBusy} className="rounded-xl bg-white p-3 text-left font-black text-[#123D2C] ring-1 ring-amber-200">
            {newContact ? `${newContact.fullName} · ${displayWhatsapp(newContact.whatsapp)} — Alterar` : "Localizar responsável"}
          </button>
          {newContactMode === "responsible" && <label className="grid gap-1 text-sm font-semibold text-amber-950">Vínculo (ex.: filho(a), amigo(a))
            <input value={responsibleRelationship} onChange={e => setResponsibleRelationship(e.target.value)} maxLength={80} required className="rounded-xl border border-amber-200 bg-white p-3" />
          </label>}
        </>}
        {(newContactMode === "self" || newContactMode === "reception") && <div className="rounded-xl bg-white p-3 text-sm text-[#123D2C]">{newContact ? <strong>{newContact.fullName} · {displayWhatsapp(newContact.whatsapp)}</strong> : <button type="button" disabled={responsibleBusy} onClick={() => void resolveFixedContact(newContactMode === "reception" ? "reception" : "self")} className="rounded-xl border p-2">Validar WhatsApp</button>}</div>}
        </> }
        <div className="grid grid-cols-2 gap-2">
          <button type="button" disabled={saving || assistedEmailBusy || responsibleBusy} onClick={() => { if (assistedStep === "contact") setAssistedStep("identity"); else { clearPersonSearch(); setPhone(""); } }} className="rounded-xl bg-white p-3 font-black text-amber-950 ring-1 ring-amber-200">Voltar</button>
          <button disabled={saving || assistedEmailBusy || responsibleBusy || responsiblePopup || (assistedStep === "contact" && (!newContactMode || (newContactMode !== "own" && !newContact)))} className="rounded-xl bg-amber-900 p-3 font-black text-white disabled:opacity-50">{assistedEmailBusy && assistedStep === "identity" ? "Validando…" : assistedStep === "identity" ? "Continuar" : "Cadastrar Consulente"}</button>
        </div>
      </form>
      {responsiblePopup && <div className="fixed inset-0 z-[270] grid place-items-center bg-[#10251C]/75 p-3" role="dialog" aria-modal="true" aria-label="Localizar responsável">
        <section className="grid w-full max-w-md max-h-[85dvh] gap-3 overflow-y-auto rounded-2xl bg-white p-4">
          <h3 className="text-lg font-black text-[#123D2C]">{newContactMode === "reception" ? "Recepção do Tucxa" : "Localizar responsável"}</h3>
          <label className="grid gap-1 text-sm font-semibold">Nome ou WhatsApp com DDD
            <input disabled={responsibleBusy} value={responsibleQuery} onChange={e => { setResponsibleQuery(e.target.value); setNewContact(null); setResponsibleMissingPhone(""); setResponsibleMissing(false); setResponsibleMatches([]); setResponsibleAccess(null); setResponsibleError(""); }} placeholder={newContactMode === "reception" ? "Recepção do Tucxa ou (19) 98904-5150" : "Nome ou (DDD) 9XXXX-XXXX"} className="min-w-0 rounded-xl border border-[#123D2C]/20 p-3" />
          </label>
          <button type="button" disabled={responsibleBusy || !responsibleQuery.trim()} onClick={() => void lookupNewResponsible()} className="rounded-xl bg-[#123D2C] p-3 font-black text-white disabled:opacity-50">Buscar</button>
          {responsibleError && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-900">{responsibleError}</p>}
          {responsibleMatches.map(match => <button key={match.id} type="button" disabled={!match.selectable || responsibleBusy} onClick={() => { setNewContact(match); setResponsibleMatches([]); }} className="rounded-xl border p-3 text-left disabled:opacity-60">{match.fullName} · {match.selectable ? displayWhatsapp(match.whatsapp) : "Cadastro indisponível: revisar na Base Única"}</button>)}
          {responsibleMissing && <>
            <p className="text-sm font-semibold text-[#123D2C]">Responsável não localizado. Cadastre-o com WhatsApp próprio antes de fazer o vínculo.</p>
            <label className="grid gap-1 text-sm font-semibold">WhatsApp próprio com DDD
              <input inputMode="tel" disabled={responsibleBusy} value={responsibleMissingPhone} onChange={e => setResponsibleMissingPhone(e.target.value)} className="rounded-xl border border-[#123D2C]/20 p-3" />
            </label>
            <label className="grid gap-1 text-sm font-semibold">Nome completo do responsável
              <input disabled={responsibleBusy} value={responsibleDraft.fullName} onChange={e => setResponsibleDraft(current => ({ ...current, fullName: e.target.value.replace(/\p{N}/gu, "") }))} maxLength={160} className="rounded-xl border border-[#123D2C]/20 p-3" />
            </label>
            <label className="grid gap-1 text-sm font-semibold">Senha temporária individual
              <input disabled={responsibleBusy} value={responsibleDraft.password} onChange={e => setResponsibleDraft(current => ({ ...current, password: e.target.value }))} type="password" minLength={8} className="rounded-xl border border-[#123D2C]/20 p-3" />
            </label>
            <Ag62VisitFields value={responsibleVisit} onChange={setResponsibleVisit} entities={activeEntityCatalog}/>
          <label className="flex gap-2 text-sm font-semibold"><input disabled={responsibleBusy} type="checkbox" checked={responsibleDraft.privacyAccepted} onChange={e => setResponsibleDraft(current => ({ ...current, privacyAccepted: e.target.checked }))} /> Ciência do Aviso de Privacidade pelo responsável</label>
            <button type="button" disabled={responsibleBusy} onClick={() => void registerNewResponsible()} className="rounded-xl bg-[#123D2C] p-3 font-black text-white disabled:opacity-50">Cadastrar responsável</button>
          </>}
          {newContact && <div className="grid gap-2 rounded-xl bg-[#E9F2E7] p-3 text-sm text-[#123D2C]"><strong>{newContact.fullName}</strong><span>{displayWhatsapp(newContact.whatsapp)}</span>
            {responsibleAccess?.loginUrl && <p>Responsável cadastrado. Login: {responsibleAccess.login}. Oriente a troca da senha temporária fornecida.</p>}
            <button type="button" disabled={responsibleBusy} onClick={() => setResponsiblePopup(false)} className="rounded-xl bg-[#123D2C] p-3 font-black text-white">Confirmar responsável</button>
          </div>}
          <button type="button" disabled={responsibleBusy} onClick={() => { setResponsiblePopup(false); setNewContact(null); }} className="rounded-xl bg-white p-3 font-black text-[#123D2C] ring-1 ring-[#123D2C]/15">Cancelar</button>
        </section>
      </div>}
    </div>
  );

  return (
    <main className="min-h-screen bg-[#F7FAF2] text-[#10251C]">
      <FilhoCorrentePanelHeader
        navLabel="Agendamento · Recepção"
        showSupport={false}
        actions={[filhoAgendamentoSignOutAction, filhoSupportAction]}
        mobileActionColumns={2}
        compactMobileActions
        autoHighlightCurrent={false}
      />

      <section className="mx-auto max-w-5xl px-3 py-3 sm:px-6 sm:py-5 lg:px-8">
        <section className="rounded-[1.8rem] bg-[#123D2C] p-4 text-white shadow-xl sm:p-6">
          <p className="text-[10px] font-black uppercase tracking-[0.2em] text-[#CFE2C7] sm:text-xs">Recepção</p>
          <h1 className="mt-1 text-2xl font-black sm:text-4xl">
            Olá, {payload?.profile.fullName?.trim().split(/\s+/)[0] || "Recepção"}, aqui você agenda, confirma e organiza os atendimentos do Tucxa.
          </h1>
        </section>

        {loading && <p className="mt-3 rounded-2xl bg-white p-4 font-bold text-slate-600 ring-1 ring-[#123D2C]/10">Carregando...</p>}
        {error && !modal && <p role="alert" className="mt-3 rounded-2xl bg-red-50 p-4 font-bold text-red-700 ring-1 ring-red-100">{error}</p>}
        {message && <p className="mt-3 rounded-2xl bg-emerald-50 p-4 font-bold text-emerald-800 ring-1 ring-emerald-100">{message}</p>}

        {payload && (
          <>
            <section className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3">
              <ActionButton title="Como funciona" subtitle="Resumo do fluxo de atendimentos" onClick={() => setModal("ajuda")} />
              <ActionButton title="Configurações" subtitle="Ordem, lembretes e resumos" onClick={openSettings} />
              <ActionButton title="Cadastros" subtitle="Consulentes, Entidades e dados pessoais" onClick={() => { setError(""); setCadastroMode("menu"); setModal("cadastros"); }} />
              <ActionButton title="Entidades" subtitle="Próximas datas, cadastro e agendamento" onClick={openEntitiesModal} />
              <ActionButton title="Agendar" subtitle="Localizar ou cadastrar Consulente" onClick={openBookingModal} />
              <ActionButton title="Acolhimento" subtitle="Painel, Triagem e Gestão" onClick={() => setModal("acolhimento")} />
            </section>
          </>
        )}
      </section>

      {modal && payload && (
        <Modal
          subtitle={modal==="consultar" && payload ? "Total de vagas para agendamento: "+totalCapacity(payload.entities):undefined}
          title={modal === "cadastros" && cadastroMode === "entidades" ? "Cadastros · Entidades" : modal === "cadastros" && cadastroMode === "consulentes" ? "Cadastros · Consulentes" : modalTitle(modal)}
          wide={(modal === "consultar" && consultDisplayMode === "caderno_amplo") || (modal === "encaminhamento" && forwardingWide)}
          headerAction={modal === "agendar" ? (
            <button type="button" onClick={() => openEntitiesModal(true)} className="shrink-0 rounded-xl bg-[#E9F2E7] px-2 py-1 text-center text-[#123D2C] ring-1 ring-[#123D2C]/15"><span className="block text-[10px] font-black uppercase leading-tight">Disponibilidades</span><span className="block text-[8px] font-black uppercase leading-tight">Toque para abrir</span></button>
          ) : modal === "consultar" ? (
            <button type="button" onClick={() => {
              setForwardingView("entity");
              setForwardingWide(false);
              setForwardingPage(1);
              setForwardingSearch("");
              setForwardingLetter("");
              setModal("encaminhamento");
            }} className="shrink-0 rounded-xl bg-[#E9F2E7] px-2 py-1 text-center text-[#123D2C] ring-1 ring-[#123D2C]/15" aria-label="Abrir Encaminhamento"><span className="block text-[10px] font-black leading-tight">Encaminhamento</span><span className="block text-[7px] font-black uppercase leading-tight">Toque para abrir</span></button>
          ) : ["ajuda", "configuracoes", "cadastros", "entidades", "acolhimento", "painel", "gestao", "diagnostico"].includes(modal) ? (
            <button type="button" onClick={openBookingFromCurrentModal} className="shrink-0 rounded-xl bg-[#E9F2E7] px-2 py-1 text-center text-[#123D2C] ring-1 ring-[#123D2C]/15" aria-label="Abrir Agendamento"><span className="block text-[10px] font-black leading-tight">Agendar</span><span className="block text-[8px] font-black uppercase leading-tight">Toque para abrir</span></button>
          ) : undefined}
          onClose={() => {
            setError("");
            // Na Triagem ampliada, FECHAR retorna ao Caderno Compacto e nao sai da Triagem.
            if (modal === "consultar" && consultDisplayMode === "caderno_amplo") {
              setConsultDisplayMode("caderno");
              setConsultEntityLetter("");
              setConsultPage(1);
              return;
            }
            if (modal === "encaminhamento" && forwardingWide) {
              setForwardingWide(false);
              setForwardingPage(1);
              return;
            }
            if (modal === "diagnostico") {
              setModal("configuracoes");
              setSettingsSection(null);
              return;
            }
            if (modal === "configuracoes" && settingsSection) {
              setSettingsSection(settingsSection.startsWith("aviso-") ? "resumo" : null);
              return;
            }
            if (modal === "cadastros" && cadastroMode === "consulentes" && foundPerson && alphabetReturnLetter) {
              const returnLetter = alphabetReturnLetter;
              clearPersonSearch();
              setPhone("");
              void loadConsulenteAlphabet(returnLetter);
              return;
            }
            if (modal === "cadastros" && cadastroMode === "entidades" && entityEditorOpen) {
              closeEntityEditor();
              return;
            }
            if (modal === "cadastros" && cadastroMode !== "menu") {
              clearPersonSearch();
              setPhone("");
              setAlphabetReturnLetter("");
              setCadastroMode("menu");
              return;
            }
            if (["painel", "consultar", "encaminhamento"].includes(modal)) {
              setModal("acolhimento");
              return;
            }
            if (modal === "entidades" && entitiesReturnToBooking) {
              setEntitiesReturnToBooking(false);
              setModal("agendar");
              return;
            }
            if (modal === "agendar") {
              resetBookingForm();
              if (bookingReturnModal) {
                const returnModal = bookingReturnModal;
                setBookingReturnModal(null);
                setModal(returnModal);
                return;
              }
              if (bookingReturnToTriagem) {
                setBookingReturnToTriagem(false);
                setModal("consultar");
                return;
              }
            }
            if (modal === "gestao") {
              if (gestaoView !== "inicio") {
                setGestaoResetKey((current) => current + 1);
                setGestaoView("inicio");
              } else {
                setModal("acolhimento");
              }
              return;
            }
            setModal(null);
          }}
        >
          {error && (
            <p role="alert" aria-live="assertive" className="mb-3 rounded-2xl bg-red-50 p-3 text-sm font-bold text-red-800 ring-1 ring-red-200">
              {error}
            </p>
          )}
          {modal === "diagnostico" && <TucxaDiagnosticoEnviosContent />}
          {modal === "acolhimento" && (
            <div className="grid gap-3">
              <button type="button" onClick={() => setModal("painel")} className="rounded-2xl bg-[#E9F2E7] p-4 text-left ring-1 ring-[#123D2C]/10">
                <span className="block text-lg font-black text-[#123D2C]">Painel</span><span className="text-sm font-semibold text-slate-600">Indicadores dos atendimentos e acesso à Triagem.</span>
              </button>
              <button type="button" onClick={() => { setConsultPage(1); setOpenAppointmentActions({}); setModal("consultar"); void load(); }} className="rounded-2xl bg-white p-4 text-left ring-1 ring-[#123D2C]/10">
                <span className="block text-lg font-black text-[#123D2C]">Triagem</span><span className="text-sm font-semibold text-slate-600">Consultar agendamentos e registrar chegada, ausência e demais ações do atendimento.</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setForwardingView("entity");
                  setForwardingWide(false);
                  setForwardingPage(1);
                  setForwardingSearch("");
                  setForwardingLetter("");
                  setModal("encaminhamento");
                }}
                className="rounded-2xl bg-white p-4 text-left ring-1 ring-[#123D2C]/10"
              >
                <span className="block text-lg font-black text-[#123D2C]">Encaminhamento</span>
                <span className="text-sm font-semibold text-slate-600">Controlar quem já foi encaminhado da Recepção para o atendimento da Entidade.</span>
              </button>
              <button type="button" onClick={() => setModal("gestao")} className="rounded-2xl bg-white p-4 text-left ring-1 ring-[#123D2C]/10">
                <span className="block text-lg font-black text-[#123D2C]">Gestão</span><span className="text-sm font-semibold text-slate-600">Envios WhatsApp e relatórios de Atendimentos, Consulentes e Entidades/Cavalinhos.</span>
              </button>
            </div>
          )}

          {modal === "gestao" && (
            <TucxaGestaoContent key={gestaoResetKey} embedded onViewChange={setGestaoView} onAppointmentsChanged={() => { void load(payload?.selectedDate); }} />
          )}

          {modal === "painel" && (
            <div className="grid gap-3">
              <section className="grid gap-2 rounded-2xl bg-[#F7FAF2] p-3 ring-1 ring-[#123D2C]/10">
                <label className="grid gap-1 text-sm font-black text-[#123D2C]">Período dos indicadores
                  <select value={summaryMode} onChange={(event) => setSummaryMode(event.target.value as SummaryMode)} className="rounded-xl border border-[#123D2C]/15 bg-white p-3 font-semibold">
                    <option value="date">Data específica</option><option value="future">Todos a partir da data atual</option><option value="period">Período específico</option><option value="before">Somente anteriores à data específica</option>
                  </select>
                </label>
                {summaryMode === "date" && <label className="grid gap-1 text-sm font-black text-[#123D2C]">Data de atendimento<select value={payload.dates.some((item) => item.date === summaryDate) ? summaryDate : ""} onChange={(event) => setSummaryDate(event.target.value)} className="rounded-xl border border-[#123D2C]/15 bg-white p-3"><option value="">Selecione uma data prevista</option>{groupedDateOptions(payload.dates)}</select></label>}
                {summaryMode === "period" && <label className="grid gap-1 text-sm font-black text-[#123D2C]">{summaryMode === "period" ? "Data inicial" : "Data"}<div className="grid grid-cols-[1fr_auto] gap-2"><input value={summaryDate ? formatDateInputPtBr(summaryDate) : ""} onChange={(event) => setSummaryDate(parseDateInputPtBr(event.target.value))} placeholder="dd/mm/aaaa" inputMode="numeric" maxLength={10} className="min-w-0 rounded-xl border border-[#123D2C]/15 bg-white p-3 font-semibold" /><span className="relative flex min-w-[8.5rem] cursor-pointer items-center justify-center rounded-xl border border-[#123D2C]/15 bg-white p-3 font-semibold text-[#123D2C]">
                      <span aria-hidden="true">{formatDateInputPtBr(summaryDate || effectiveSummaryDate)}</span>
                      <input type="date" value={summaryDate || effectiveSummaryDate} onChange={(event) => setSummaryDate(event.target.value)} aria-label="Escolher data inicial no calendário" className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
                    </span></div></label>}
                {(summaryMode === "period" || summaryMode === "before") && <label className="grid gap-1 text-sm font-black text-[#123D2C]">{summaryMode === "period" ? "Data final" : "Anteriores a"}<div className="grid grid-cols-[1fr_auto] gap-2"><input value={summaryDateTo ? formatDateInputPtBr(summaryDateTo) : ""} onChange={(event) => setSummaryDateTo(parseDateInputPtBr(event.target.value))} placeholder="dd/mm/aaaa" inputMode="numeric" maxLength={10} className="min-w-0 rounded-xl border border-[#123D2C]/15 bg-white p-3 font-semibold" /><span className="relative flex min-w-[8.5rem] cursor-pointer items-center justify-center rounded-xl border border-[#123D2C]/15 bg-white p-3 font-semibold text-[#123D2C]">
                      <span aria-hidden="true">{formatDateInputPtBr(summaryDateTo)}</span>
                      <input type="date" value={summaryDateTo} onChange={(event) => setSummaryDateTo(event.target.value)} aria-label="Escolher data final no calendário" className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
                    </span></div></label>}
                <button type="button" disabled={summaryMode === "date" && !payload.dates.some((item) => item.date === summaryDate)} onClick={() => void refreshSummary(summaryMode, summaryDate || payload.selectedDate, summaryDateTo)} className="rounded-xl bg-[#123D2C] px-4 py-3 font-black text-white">Atualizar indicadores</button>
              </section>
              <p className="rounded-xl bg-[#E9F2E7] px-3 py-2 text-center text-xs font-black text-[#123D2C]">Indicadores considerando: {summaryMode === "date" ? formatDateInputPtBr(displayedSummary.date || effectiveSummaryDate) : summaryMode === "future" ? `a partir de ${formatDateInputPtBr(displayedSummary.fromDate)}` : summaryMode === "period" ? `${formatDateInputPtBr(displayedSummary.date)} a ${formatDateInputPtBr(summaryDateTo)}` : `anteriores a ${formatDateInputPtBr(summaryDateTo)}`}</p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <Summary label="Agendados" value={displayedSummary.scheduled} onClick={() => { setConsultStatuses(["confirmed", "unconfirmed", "arrived", "absent"]); setConsultDisplayMode("caderno"); setConsultPage(1); setModal("consultar"); }} />
                <Summary label="Confirmados" value={displayedSummary.confirmed} onClick={() => { setConsultStatuses(["confirmed"]); setConsultDisplayMode("caderno"); setConsultPage(1); setModal("consultar"); }} />
                <Summary label="Não Confirmados" value={displayedSummary.unconfirmed} onClick={() => { setConsultStatuses(["unconfirmed"]); setConsultDisplayMode("lista"); setConsultPage(1); setModal("consultar"); }} />
                <Summary label="Chegaram" value={displayedSummary.arrived} onClick={() => { setConsultStatuses(["arrived"]); setConsultDisplayMode("caderno"); setConsultPage(1); setModal("consultar"); }} />
              </div>
              <button type="button" onClick={() => { setModal("consultar"); void load(); }} className="rounded-xl bg-[#123D2C] px-4 py-3 font-black text-white">Abrir Triagem</button>
            </div>
          )}

          {modal === "agendar" && (
            <div className="grid gap-1.5">
              {!bookingContextLocked && (
                <div className="grid grid-cols-2 gap-2 rounded-2xl bg-[#F7FAF2] p-1.5 ring-1 ring-[#123D2C]/10">
                  <button type="button" onClick={() => { setBookingMode("date"); setBookingEntityLookupId(""); setBookingEntityDateLabel(""); setBookingEntityDates([]); setBookingEntityAvailable(null); setEntityId(""); }} className={`rounded-xl px-3 py-2 text-sm font-black ${bookingMode === "date" ? "bg-[#123D2C] text-white" : "bg-white text-[#123D2C]"}`}>Por data</button>
                  <button type="button" onClick={() => { setBookingMode("entity"); setEntityId(""); setBookingEntityLookupId(""); setBookingEntityDateLabel(""); setBookingEntityAvailable(null); setBookingEntityDates([]); }} className={`rounded-xl px-3 py-2 text-sm font-black ${bookingMode === "entity" ? "bg-[#123D2C] text-white" : "bg-white text-[#123D2C]"}`}>Por Entidade</button>
                </div>
              )}

              {bookingContextLocked ? (
                <section className="rounded-xl bg-[#E9F2E7] px-3 py-2 text-sm text-[#123D2C]">
                  <strong>Entidade:</strong> {bookingLabel(entityId)}
                </section>
              ) : bookingMode === "date" ? (
                <label className="grid gap-1 text-sm font-black text-[#123D2C]">Data
                  <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
                    <select value={payload.selectedDate} onChange={(event) => { setEntityId(""); void load(event.target.value); }} className="rounded-xl border border-[#123D2C]/15 bg-white p-3 font-semibold">
                      {groupedDateOptions(payload.dates)}
                    </select>
                  </div>
                </label>
              ) : (
                <div className="grid gap-2">
                  <label className="grid gap-1 text-sm font-black text-[#123D2C]">Entidade
                    <select value={bookingEntityLookupId} disabled={saving} onChange={(event) => void selectBookingEntity(event.target.value)} className="rounded-xl border border-[#123D2C]/15 bg-white p-3 font-semibold disabled:opacity-50">
                      <option value="">Escolha uma Entidade</option>
                      {payload.entityCatalog.filter((entity) => entity.active && entity.appointmentEnabled).map((entity) => <option key={entity.id} value={entity.id}>{entity.name}{entity.mediums.length ? ` (${entity.mediums.map((medium) => firstTwoPersonNames(medium.name)).join(", ")})` : ""}</option>)}
                    </select>
                  </label>
                  {bookingEntityDates.length > 0 && (
                    <label className="grid gap-1 text-sm font-black text-[#123D2C]">Data do agendamento · escolha entre as datas com vaga
                      <select
                        value={entityId ? payload.selectedDate : ""}
                        disabled={saving}
                        onChange={(event) => void selectBookingEntityDate(event.target.value)}
                        className="rounded-xl border border-[#123D2C]/15 bg-white p-3 font-semibold disabled:opacity-50"
                        aria-label="Escolher data do agendamento para a Entidade"
                      >
                        <option value="" disabled>Escolha uma data disponível</option>
                        {groupedDateOptions(bookingEntityDates.map((item) => ({ date: item.date, label: `${item.label || formatDateInputPtBr(item.date)} · ${item.available > 0 ? `${item.available} vaga(s)` : "Lotada — autorização necessária"}` })))}
                      </select>
                    </label>
                  )}
                  {bookingEntityDateLabel && <p className="rounded-xl bg-[#E9F2E7] px-3 py-2 text-sm font-black text-[#123D2C]">Data escolhida: {bookingEntityDateLabel}{bookingEntityAvailable !== null ? ` · ${bookingEntityAvailable} vaga(s) disponível(is)` : ""}</p>}
                </div>
              )}

              {!foundPerson && (!personNotFound || phoneWithoutDdd(phone)) && (<>
              <form onSubmit={searchPerson} className="grid grid-cols-[1fr_auto] gap-2">
                <input value={phone} onChange={(event) => { setPhone(event.target.value); setNeedsDdd(false); setPhoneDdd(""); setError(""); }} placeholder="WhatsApp ou nome do Consulente" className="min-w-0 rounded-xl border border-[#123D2C]/15 p-3 font-semibold" required />
                <button disabled={saving} className="rounded-xl bg-[#123D2C] px-3 py-2 font-black text-white">Buscar</button>
              </form>

              {showDddPrompt && (
                <form onSubmit={completePhoneDdd} className="grid gap-2 rounded-2xl bg-amber-50 p-3 ring-1 ring-amber-200">
                  <p className="text-sm font-black text-amber-950">Informe o DDD do celular</p>
                  <p className="text-xs font-semibold text-amber-900">O número {phone} está sem DDD. Informe os dois dígitos para continuar a busca e, se necessário, abrir o cadastro normal com WhatsApp. O DDD não será presumido.</p>
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
                    <input aria-label="DDD do celular" value={phoneDdd} onChange={(event) => { setPhoneDdd(event.target.value.replace(/\D/g, "").slice(0, 2)); setError(""); }} inputMode="numeric" type="text" pattern="[1-9][0-9]" minLength={2} maxLength={2} placeholder="DDD (ex.: 19)" autoComplete="off" className="min-w-0 rounded-xl border border-amber-300 bg-white p-3 font-semibold" required />
                    <button disabled={saving} type="submit" className="rounded-xl bg-[#123D2C] px-3 py-2 text-sm font-black text-white disabled:opacity-50">Continuar busca</button>
                  </div>
                </form>
              )}

              <section className="rounded-2xl bg-[#F7FAF2] p-3 ring-1 ring-[#123D2C]/10">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-black uppercase tracking-[0.08em] text-[#2F6B43]">Ou escolha pela inicial</p>
                  {alphabetLoading && <span className="text-[11px] font-bold text-slate-500">Carregando...</span>}
                </div>
                {alphabetLetters.length > 0 ? (
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {alphabetLetters.map((letter) => (
                      <button
                        key={letter}
                        type="button"
                        disabled={alphabetLoading}
                        onClick={() => void loadConsulenteAlphabet(letter)}
                        className="flex h-8 min-w-8 items-center justify-center rounded-lg bg-white px-2 text-xs font-black text-[#123D2C] ring-1 ring-[#123D2C]/15 disabled:opacity-50"
                      >
                        {letter}
                      </button>
                    ))}
                  </div>
                ) : (
                  <button type="button" disabled={alphabetLoading} onClick={() => void loadConsulenteAlphabet()} className="mt-2 rounded-xl bg-white px-3 py-2 text-xs font-black text-[#123D2C] ring-1 ring-[#123D2C]/15 disabled:opacity-50">
                    Carregar lista alfabética
                  </button>
                )}
              </section>

              {searchResults.length > 1 && (
                <section className="grid gap-2 rounded-2xl bg-[#F7FAF2] p-3 ring-1 ring-[#123D2C]/10">
                  <p className="text-sm font-black text-[#123D2C]">Encontramos mais de um cadastro. Escolha a pessoa:</p>
                  {searchResults.map((person) => (
                    <button key={person.id} type="button" onClick={() => void selectPerson(person)} className="rounded-xl bg-white p-3 text-left ring-1 ring-[#123D2C]/10">
                      <span className="block font-black text-[#123D2C]">{disambiguatedPersonDisplayNames(searchResults).get(person.id) || firstTwoPersonNames(person.fullName)}</span>
                      <span className="mt-1 block text-sm font-semibold text-slate-600">{person.whatsapp ? displayWhatsapp(person.whatsapp) : "WhatsApp não informado"}</span>
                    </button>
                  ))}
                </section>
              )}

              </>)}

              {personNotFound && !phoneWithoutDdd(phone) && !foundPerson && assistedRegistrationForm}
              {foundPerson?.firstTimeOnly && <p className="rounded-xl bg-emerald-50 p-2 text-sm font-bold">A Recepção definirá a Entidade do atendimento.</p>}
              {foundPerson && (
                <div className="grid gap-2 rounded-2xl bg-[#F7FAF2] p-3 ring-1 ring-[#123D2C]/10">
                  <div className="flex min-w-0 flex-wrap items-center justify-between gap-1 text-xs text-[#123D2C]">
                    <strong className="break-words">{firstTwoPersonNames(foundPerson.fullName)}</strong>
                    {foundPerson.whatsapp ? <><span>{displayWhatsapp(foundPerson.whatsapp)}</span>
                    <a href={whatsappHref(foundPerson.whatsapp, "Olá! Estou falando pela Recepção do Tucxa sobre seu agendamento.")} target="_blank" rel="noreferrer" className="font-black text-[#176A3A] underline">Falar no WhatsApp</a></> : <span>Avisos para {foundPerson.recipient?.recipient_name||"Recepção TUCXA"} · {displayWhatsapp(foundPerson.recipient?.phone||"19989045150")}</span>}
                  </div>
                  {foundPerson.email && <small className="break-all">{foundPerson.email}</small>}
                  {bookingMode === "date" ? (
                    <label className="grid gap-1 text-sm font-black text-[#123D2C]">Entidade
                      <select
                        value={entityId}
                        onChange={(event) => { setEntityId(event.target.value); setSelectedRelatedKey(""); setAlternateContact({ name: "", relationship: "", whatsapp: "", relatedPersonId: "", relationshipId: "", historyAppointmentId: "" }); }}
                        disabled={Boolean(
                          (contactMode !== "alternate" && foundPerson.defaultEntityId && foundPerson.firstTimeOnly)
                          || (
                            contactMode === "alternate"
                            && selectedRelatedForBooking?.defaultEntityId
                            && relatedFirstTimeOnly
                            && selectedRelatedDefaultAvailable
                          )
                        )}
                        className="rounded-xl border border-[#123D2C]/15 bg-white p-3 font-semibold disabled:bg-slate-100 disabled:text-slate-500"
                      >
                        <option value="">Escolha uma Entidade</option>
                        {usableEntities.filter(entity=>contactMode==="alternate" ? (!relatedFirstTimeOnly || entity.id===selectedRelatedForBooking?.defaultEntityId) : (!foundPerson?.firstTimeOnly || (ag62FirstEntity(entity) && (!foundPerson.defaultEntityId || entity.id===foundPerson.defaultEntityId)))).map((entity) => <option key={entity.id} value={entity.id}>{bookingLabel(entity.id)} · {entity.available > 0 ? `${entity.available} vaga(s)` : "Lotada — autorização necessária"}</option>)}
                      </select>
                      {contactMode !== "alternate" && foundPerson.defaultEntityId && foundPerson.firstTimeOnly && (
                        <span className="text-xs font-semibold text-slate-500">Entidade definida pelo cadastro deste Consulente.</span>
                      )}
                      {contactMode === "alternate" && selectedRelatedForBooking?.defaultEntityId && relatedFirstTimeOnly && selectedRelatedDefaultAvailable && (
                        <span className="text-xs font-semibold text-slate-500">Entidade definida pelo cadastro da pessoa que será atendida.</span>
                      )}
                      {contactMode === "alternate" && selectedRelatedForBooking?.defaultEntityId && relatedFirstTimeOnly && !selectedRelatedDefaultAvailable && (
                        <span className="text-xs font-semibold text-amber-700">{relatedFirstTimeOnly ? "Primeira Vez não está disponível nesta data. Selecione outra data." : "A Entidade padrão desta pessoa não atende ou não possui vaga nesta data. Se houver vaga, a Recepção pode selecionar Passe."}</span>
                      )}
                    </label>
                  ) : (
                    <p className="rounded-xl bg-white px-3 py-2 text-sm font-bold text-[#123D2C] ring-1 ring-[#123D2C]/10">{bookingLabel(entityId)}{bookingEntityDateLabel ? ` · ${bookingEntityDateLabel}` : ""}</p>
                  )}
                  {!!suggestions.length && <section className="grid gap-2 rounded-xl bg-white p-2 text-sm">
                    <strong>Para quem deseja agendar?</strong>
                    <label><input type="checkbox" checked={includeOwner} onChange={e=>setIncludeOwner(e.target.checked)}/> {foundPerson.fullName}</label>
                    {suggestions.map(person=><div key={person.relatedPersonId} className="flex items-center justify-between gap-1 rounded-lg bg-[#E9F2E7] p-2">
                      <button type="button" className="min-w-0 flex-1 break-words text-left" onClick={()=>{
                        const prev=linkedChoices[person.relatedPersonId];
                        void editLinkedDate(person,prev?.date||payload.selectedDate,prev?.entityId||person.defaultEntityId||entityId);
                      }}>
                        <strong>{person.fullName}</strong> · {person.relationship}
                        <small className="block">{linkedChoices[person.relatedPersonId] ? "✓ "+shortDate(linkedChoices[person.relatedPersonId].date)+" · "+bookingLabel(linkedChoices[person.relatedPersonId].entityId)+" • Editar" : "Selecionar • Toque para abrir"}</small>
                      </button>
                      {linkedChoices[person.relatedPersonId] && <button type="button" className="p-1 text-xs text-red-800" onClick={()=>setLinkedChoices(current=>{const next={...current};delete next[person.relatedPersonId];return next;})}>Retirar</button>}
                    </div>)}
                  </section>}
                  <textarea value={notes} onChange={(event) => setNotes(event.target.value)} rows={2} placeholder="Observação opcional" className="rounded-xl border border-[#123D2C]/15 p-2.5" />
                  <button type="button" onClick={() => setReview(true)} disabled={saving || loading || !selection.length || selection.some(item=>!item.entityId)} className="rounded-xl bg-[#123D2C] px-4 py-3 font-black text-white disabled:opacity-50">{saving ? "Salvando..." : "Criar agendamento"}</button>
                </div>
              )}

              {accessInfo?.loginUrl && <p className="rounded-2xl bg-blue-50 p-3 text-sm font-semibold text-blue-900">Cadastro criado. Login: {accessInfo.login || "WhatsApp/e-mail informado"}.</p>}
            </div>
          )}

          {modal === "consultar" && (
            <div className="grid gap-3">
              <div className="sticky top-0 z-20 -mx-1 grid gap-1 bg-white px-1 pb-1">
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-stretch gap-1.5">
                  <ServiceDatePicker compact label="Data da Triagem" value={payload.selectedDate} dates={payload.dates.map(item=>item.date)} disabled={loading || saving} onChange={changeTriageDate} allowClear={false}/>
                  {serviceBookingMode ? <button type="button" onClick={() => setShowConsultStatusFilter(true)} className="min-h-[3.5rem] rounded-xl bg-[#E9F2E7] px-2 py-2 text-xs font-black text-[#123D2C]">Status<span className="block text-[8px] uppercase">TOQUE PARA ABRIR</span></button> : <button type="button" disabled={saving || triageFinalized} onClick={() => void finalizeOperationalStage("triage")} className="rounded-xl bg-amber-800 px-3 py-2.5 text-xs font-black text-white disabled:opacity-55">{triageFinalized ? "Finalizada" : finalizingStage === "triage" ? "Finalizando..." : "FINALIZAR"}</button>}
                  <div className="grid grid-cols-2 gap-1">
                      {([["Anterior", neighbors.previous], ["Próxima", neighbors.next]] as const).map(([label, date]) => (
                        <button key={label} type="button" aria-label={label + " data de atendimento"} disabled={loading || saving || !date}
                          onClick={() => changeTriageDate(date)}
                          className="min-h-8 rounded-lg bg-[#E9F2E7] text-xs font-black text-[#123D2C] disabled:opacity-40">
                          {label === "Anterior" ? "← Anterior" : "Próxima →"}
                        </button>
                      ))}
                    </div>
                </div>

                <div className="flex items-center justify-between gap-2 rounded-xl bg-[#E9F2E7] px-3 py-2">
                  <span className="text-sm font-black text-[#123D2C]">Total na data · {selectedStatusLabel}</span>
                  <span className="text-sm font-black text-[#123D2C]">{appointmentTotal(filteredAppointments)}</span>
                </div>

                {payload.receptionPreferences.showViews !== false && consultDisplayMode !== "caderno_amplo" && <div className="grid grid-cols-3 gap-2">
                  <button type="button" onClick={() => { setConsultDisplayMode("lista"); setConsultPage(1); setOpenAppointmentActions({}); }} className={`min-w-0 rounded-xl px-0.5 py-2 text-[11px] sm:px-2 font-black ring-1 ${consultDisplayMode === "lista" ? "bg-[#123D2C] text-white ring-[#123D2C]" : "bg-white text-[#123D2C] ring-[#123D2C]/15"}`}>
                    <span className="block">Entidade</span>
                    <span className={`mt-0.5 block text-[8px] font-black uppercase tracking-[0.08em] ${consultDisplayMode === "lista" ? "text-white/80" : "text-[#2F6B43]"}`}>{consultDisplayMode === "lista" ? "SELECIONADA" : "TOQUE PARA VER"}</span>
                  </button>
                  <button type="button" onClick={() => { setConsultDisplayMode("lista_consulente"); setConsultPage(1); setOpenAppointmentActions({}); }} className={`min-w-0 rounded-xl px-0.5 py-2 text-[11px] sm:px-2 font-black ring-1 ${consultDisplayMode === "lista_consulente" ? "bg-[#123D2C] text-white ring-[#123D2C]" : "bg-white text-[#123D2C] ring-[#123D2C]/15"}`}>
                    <span className="block">Consulente</span>
                    <span className={`mt-0.5 block text-[8px] font-black uppercase tracking-[0.08em] ${consultDisplayMode === "lista_consulente" ? "text-white/80" : "text-[#2F6B43]"}`}>{consultDisplayMode === "lista_consulente" ? "SELECIONADA" : "TOQUE PARA VER"}</span>
                  </button>
                  <button type="button" onClick={() => { setConsultDisplayMode("caderno"); setConsultPage(1); setCadernoOrders(Object.fromEntries((payload.appointments ?? []).map((item) => [item.id, item.arrivalOrder ? String(item.arrivalOrder) : ""]))); }} className={`min-w-0 rounded-xl px-0.5 py-2 text-[11px] sm:px-2 font-black ring-1 ${consultDisplayMode === "caderno" ? "bg-[#123D2C] text-white ring-[#123D2C]" : "bg-white text-[#123D2C] ring-[#123D2C]/15"}`}>
                    <span className="block">Caderno</span>
                    <span className={`mt-0.5 block text-[8px] font-black uppercase tracking-[0.08em] ${consultDisplayMode === "caderno" ? "text-white/80" : "text-[#2F6B43]"}`}>{consultDisplayMode === "caderno" ? "SELECIONADA" : "TOQUE PARA VER"}</span>
                  </button>
                </div>}

                {consultDisplayMode !== "caderno_amplo" && <button
                  type="button"
                  onClick={() => { setConsultDisplayMode("caderno_amplo"); setConsultEntityLetter(""); setConsultPage(1); setOpenAppointmentActions({}); setCadernoOrders(Object.fromEntries((payload.appointments ?? []).map((item) => [item.id, item.arrivalOrder ? String(item.arrivalOrder) : ""]))); }}
                  className="hidden rounded-xl bg-[#E9F2E7] px-3 py-2 text-left text-xs font-black text-[#123D2C] ring-1 ring-[#123D2C]/15 md:block"
                >
                  Abrir Triagem em Caderno — tablet/notebook
                </button>}
                {consultDisplayMode === "caderno_amplo" ? (
                  <div className={`grid gap-2 ${serviceBookingMode ? "md:grid-cols-2" : "md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"}`} aria-label="Filtros independentes da Triagem em Caderno">
                    <div className="grid min-w-0 content-start gap-1.5">
                      <input aria-label="Buscar Consulente ou Entidade" value={consultSearch} onChange={(event) => { setConsultSearch(event.target.value); setConsultPage(1); }} placeholder="Busca por nome: Consulente ou Entidade" className="min-w-0 w-full rounded-xl border border-[#123D2C]/15 p-2.5 text-sm font-semibold" />
                      {payload.receptionPreferences.showLetters !== false && <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Filtrar Consulentes por inicial">
                        <span className="mr-1 text-[10px] font-bold text-[#123D2C]">Consulentes:</span>
                        <button type="button" aria-pressed={!consultLetter} onClick={() => { setConsultLetter(""); setConsultPage(1); }} className={`flex min-h-7 min-w-7 items-center justify-center rounded-lg px-1.5 text-[10px] font-black ring-1 ${!consultLetter ? "bg-[#123D2C] text-white ring-[#123D2C]" : "bg-white text-[#123D2C] ring-[#123D2C]/15"}`}>Todos</button>
                        {consultLetters.map((letter) => (
                          <button key={`consulente-amplo-${letter}`} type="button" aria-pressed={consultLetter === letter} onClick={() => { setConsultLetter(letter); setConsultPage(1); }} className={`flex min-h-7 min-w-7 items-center justify-center rounded-lg px-1.5 text-[10px] font-black ring-1 ${consultLetter === letter ? "bg-[#123D2C] text-white ring-[#123D2C]" : "bg-white text-[#123D2C] ring-[#123D2C]/15"}`}>{letter}</button>
                        ))}
                      </div>}
                    </div>
                    <div className="grid min-w-0 content-start gap-1.5">
                      <input aria-label="Buscar entidade" value={consultEntitySearch} onChange={(event) => { setConsultEntitySearch(event.target.value); setConsultPage(1); }} placeholder="Buscar pelo nome da Entidade" className="min-w-0 w-full rounded-xl border border-[#123D2C]/15 p-2.5 text-sm font-semibold" />
                      {payload.receptionPreferences.showLetters !== false && <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Filtrar Entidades com atendimentos por inicial">
                        <span className="mr-1 text-[10px] font-bold text-[#123D2C]">Entidades:</span>
                        <button type="button" aria-pressed={!consultEntityLetter} onClick={() => { setConsultEntityLetter(""); setConsultPage(1); }} className={`flex min-h-7 min-w-7 items-center justify-center rounded-lg px-1.5 text-[10px] font-black ring-1 ${!consultEntityLetter ? "bg-[#123D2C] text-white ring-[#123D2C]" : "bg-white text-[#123D2C] ring-[#123D2C]/15"}`}>Todos</button>
                        {consultEntityLetters.map((letter) => (
                          <button key={`entidade-ampla-${letter}`} type="button" aria-pressed={consultEntityLetter === letter} onClick={() => { setConsultEntityLetter(letter); setConsultPage(1); }} className={`flex min-h-7 min-w-7 items-center justify-center rounded-lg px-1.5 text-[10px] font-black ring-1 ${consultEntityLetter === letter ? "bg-[#123D2C] text-white ring-[#123D2C]" : "bg-white text-[#123D2C] ring-[#123D2C]/15"}`}>{letter}</button>
                        ))}
                      </div>}
                    </div>
                    {!serviceBookingMode && <button type="button" onClick={() => setShowConsultStatusFilter(true)} className="h-10 rounded-xl bg-white px-3 py-2 text-xs font-black text-[#123D2C] ring-1 ring-[#123D2C]/15">Status</button>}
                  </div>
                ) : (
                  <>
                    <div className={`grid gap-2 ${serviceBookingMode ? "grid-cols-1" : "grid-cols-[1fr_auto]"}`}>
                      <input aria-label={consultDisplayMode === "caderno" ? "Buscar Consulente ou Entidade" : "Buscar consulente"} value={consultSearch} onChange={(event) => { setConsultSearch(event.target.value); setConsultPage(1); }} placeholder={consultDisplayMode === "caderno" ? "Busca por nome: Consulente ou Entidade" : "Buscar por nome ou WhatsApp"} className="min-w-0 rounded-xl border border-[#123D2C]/15 p-2.5 text-sm font-semibold" />
                      {!serviceBookingMode && <button type="button" onClick={() => setShowConsultStatusFilter(true)} className="rounded-xl bg-white px-3 py-2 text-xs font-black text-[#123D2C] ring-1 ring-[#123D2C]/15">Status</button>}
                    </div>
                    {payload.receptionPreferences.showLetters !== false && <div className="flex flex-wrap gap-1" role="group" aria-label="Filtrar Consulentes pela letra inicial">
                      <button type="button" onClick={() => { setConsultLetter(""); setConsultPage(1); }} className={`flex h-8 min-w-8 items-center justify-center rounded-lg px-2 text-xs font-black ring-1 ${!consultLetter ? "bg-[#123D2C] text-white ring-[#123D2C]" : "bg-white text-[#123D2C] ring-[#123D2C]/15"}`}>Todos</button>
                      {consultLetters.map((letter) => (
                        <button key={letter} type="button" onClick={() => { setConsultLetter(letter); setConsultPage(1); }} className={`flex h-8 min-w-8 items-center justify-center rounded-lg px-2 text-xs font-black ring-1 ${consultLetter === letter ? "bg-[#123D2C] text-white ring-[#123D2C]" : "bg-white text-[#123D2C] ring-[#123D2C]/15"}`}>{letter}</button>
                      ))}
                    </div>}
                  </>
                )}
              </div>

              {/* Ajuste 12: aviso independente do numero de agendamentos, tanto no
                  Caderno ampliado (notebook/tablet) quanto no Caderno do celular. */}
              {(consultDisplayMode === "caderno_amplo" || consultDisplayMode === "caderno") && unavailableTriageEntities.length > 0 && (
                <section aria-label="Entidades sem atendimento na data selecionada" className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-amber-950">
                  <div className="flex justify-end">
                    <span className="rounded-full bg-amber-200 px-2 py-1 text-[10px] font-black">
                      {unavailableTriageEntities.length} {unavailableTriageEntities.length === 1 ? "Entidade" : "Entidades"}
                    </span>
                  </div>
                  <div className="mt-2 grid gap-2 md:grid-cols-2 2xl:grid-cols-3">
                    {unavailableTriageEntities.map((entity) => (
                      <div key={`triagem-indisponivel-${entity.id}`} className="rounded-lg border border-amber-300 bg-white px-3 py-2">
                        <p className="text-xs font-black text-amber-950">{entityHeading(entity.name, entity.id)}</p>
                        <p className="mt-1 text-xs font-bold text-amber-900">Sem atendimento em {shortDate(payload.selectedDate)}</p>
                        <p className="mt-1 text-xs text-amber-950"><strong>Motivo:</strong> {entity.suspendedReason.trim() || "Motivo não informado no cadastro."}</p>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {consultDisplayMode === "caderno_amplo" && (
                <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3" aria-label="Triagem em formato de Caderno para tablet e notebook">
                  {visibleTriageGroups.map(({ key, entityName, entity, appointments }) => {
                    return (
                      <section key={`triagem-caderno-amplo-${key}`} className="min-w-0 self-start overflow-hidden rounded-xl border border-[#123D2C]/25 bg-white">
                        <div className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 ${entity?.isAvailable === false ? "bg-red-50 text-red-800" : "bg-[#E9F2E7] text-[#123D2C]"}`}>
                          <h3 className="min-w-0 text-xs font-black uppercase">{entityHeading(entityName, entity?.id || appointments[0]?.entityId)}</h3>
                          {renderOperationalBooking(entity, "consultar")}
                        </div>
                        {entity?.isAvailable === false && <p className="bg-red-50 px-3 py-1 text-xs font-semibold text-red-800">{entity.suspendedReason || "Entidade indisponível nesta data"}</p>}
                        <div className="divide-y divide-[#123D2C]/10">
                          {appointments.length === 0 && <p className="px-3 py-2 text-xs font-semibold text-slate-500">Nenhum agendamento neste filtro.</p>}
                          {[...appointments].sort((a, b) => compareTriageAppointments(a, b, payload.settings.triageDisplayOrder)).map((appointment) => (
                            <div key={`triagem-ampla-${appointment.id}`} className={`grid gap-1 px-2 py-2 ${appointment.status === "cancelado" ? "bg-red-50" : ""}`}>
                              <div className="flex flex-wrap items-center justify-between gap-1">
                                <span className={`text-sm font-black leading-snug ${appointment.status === "cancelado" ? "text-slate-500 line-through" : "text-[#123D2C]"}`}>{firstTwoPersonNames(appointment.consulenteName)}{dualLabel(appointment)}</span>
                                <TriageStatus item={appointment} />
                              </div>
                              <div className="flex flex-wrap items-center gap-1">
                                <FirstTimeBadge visible={appointment.firstTimeIndicatorActive} />{appointment.excessAuthorizationLabel && <span className="ml-1 inline-flex rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-black text-amber-900">{appointment.excessAuthorizationLabel}</span>}
                                {(appointment.servicePriority ?? 0) > 0 && <span className="rounded bg-amber-100 px-1 text-[9px] font-black text-amber-900">Prioridade {appointment.servicePriority}</span>}
                              </div>
                              <MovementNote item={appointment} />
                              {appointment.status !== "cancelado" && (
                                <div className="flex flex-wrap gap-1" aria-label={`Ações para ${appointment.consulenteName}`}>
                                  {appointment.arrivalStatus !== "arrived" && <button type="button" disabled={saving || triageFinalized} onClick={() => void markArrival(appointment.id, "arrived")} className="rounded-md bg-emerald-700 px-2 py-1 text-[10px] font-bold text-white disabled:opacity-50">Chegou</button>}
                                  <button type="button" disabled={saving} onClick={() => openIndividualEntityChange(appointment)} className="rounded-md bg-[#E9F2E7] px-2 py-1 text-[10px] font-bold text-[#123D2C] disabled:opacity-50">Trocar Entidade</button>
                                  <div className={`grid min-w-0 gap-1 ${appointment.arrivalStatus === "arrived" ? "grid-cols-1" : "grid-cols-2"}`}>
                                    <button type="button" disabled={saving} onClick={() => openCancelAppointment(appointment)} className="rounded-md bg-red-50 px-2 py-1 text-[10px] font-bold text-red-700 disabled:opacity-50">Cancelar</button>
                                    {appointment.arrivalStatus !== "arrived" && <button type="button" disabled={saving || rescheduleLoading || triageFinalized} onClick={() => void openReschedule(appointment)} className="rounded-md bg-blue-50 px-2 py-1 text-[10px] font-bold text-blue-800 disabled:opacity-50">Reagendar</button>}
                                  </div>
                                  <button type="button" disabled={saving || forwardingFinalized} onClick={() => void setServicePriority(appointment)} className="rounded-md bg-amber-100 px-2 py-1 text-[10px] font-bold text-amber-900 disabled:opacity-50">{appointment.servicePriority ? `Prioridade ${appointment.servicePriority} · Alterar` : "Definir Prioridade"}</button>
                                  {!serviceBookingMode && <button type="button" disabled={saving || triageFinalized} onClick={() => void markArrival(appointment.id, "absent")} className="rounded-md bg-orange-50 px-2 py-1 text-[10px] font-bold text-orange-900 disabled:opacity-50">Não Chegou</button>}
                                </div>
                              )}
                              {appointment.status !== "cancelado" && (
                                <div className="mt-1 grid grid-cols-[minmax(0,1fr)_5rem_auto] items-center gap-2" aria-label={`Definir ordem de chegada de ${appointment.consulenteName}`}>
                                  <span className="text-[11px] font-black text-[#123D2C]">{serviceBookingMode ? "Ordem de agendamento" : "Ordem de chegada"}</span>
                                  <input
                                    type="text"
                                    inputMode="numeric"
                                    pattern="[0-9]*"
                                    aria-label={`Ordem de ${serviceBookingMode ? "agendamento" : "chegada"} de ${firstTwoPersonNames(appointment.consulenteName)}`}
                                    disabled={serviceBookingMode || saving || triageFinalized || (appointment.servicePriority ?? 0) > 0}
                                    value={serviceBookingMode ? String(appointment.order ?? "") : (cadernoOrders[appointment.id] ?? (appointment.arrivalOrder ? String(appointment.arrivalOrder) : ""))}
                                    onChange={(event) => setCadernoOrders((current) => ({ ...current, [appointment.id]: event.target.value.replace(/\D/g, "") }))}
                                    placeholder="Ordem"
                                    className="min-w-0 rounded-lg border border-[#123D2C]/20 p-2 text-center text-xs font-black disabled:bg-slate-100 disabled:opacity-50"
                                  />
                                  <button
                                    type="button"
                                    disabled={serviceBookingMode || saving || triageFinalized || (appointment.servicePriority ?? 0) > 0}
                                    onClick={() => void saveCadernoArrival(appointment.id)}
                                    className="rounded-lg bg-[#123D2C] px-3 py-2 text-[11px] font-black text-white disabled:opacity-50"
                                  >{serviceBookingMode ? "Automática" : "Salvar"}</button>
                                </div>
                              )}
                              {appointment.status === "cancelado" && appointment.order && <p className="text-[10px] font-semibold text-red-700">Ordem {appointment.order}</p>}
                            </div>
                          ))}
                        </div>
                      </section>
                    );
                  })}
                </div>
              )}

              {consultDisplayMode === "caderno" && (
                <div className="grid gap-3">
                  {visibleTriageGroups.map(({ key, entityName, entity, appointments }) => (
                    <section key={`caderno-${key}`} className="overflow-hidden rounded-2xl ring-1 ring-[#123D2C]/15">
                      {(() => {
                        return (
                          <>
                            <div className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 ${entity?.isAvailable === false ? "bg-red-50 text-red-800" : "bg-[#E9F2E7] text-[#123D2C]"}`}>
                              <h3 className="text-sm font-black uppercase">{entityHeading(entityName, entity?.id || appointments[0]?.entityId)}</h3>
                              {renderOperationalBooking(entity, "consultar")}
                            </div>
                            {entity?.isAvailable === false && <p className="bg-red-50 px-3 pb-2 text-center text-[10px] font-bold text-red-800">⚠ {entity.suspendedReason || "Atendimento suspenso para esta data."}</p>}
                          </>
                        );
                      })()}
                      <div className="divide-y divide-[#123D2C]/10 bg-white">
                        {appointments.length === 0 && <p className="px-3 py-2 text-xs font-semibold text-slate-500">Nenhum agendamento neste filtro.</p>}
                        {[...appointments].sort((a, b) => compareTriageAppointments(a, b, payload.settings.triageDisplayOrder)).map((appointment) => (
                          <div key={`caderno-row-${appointment.id}`} data-triage-row={appointment.id} className={`grid min-w-0 gap-1.5 px-3 py-2 ${appointment.status === "cancelado" ? "bg-red-50/50" : ""}`}>
                            <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-start gap-2 [overflow-wrap:anywhere]">
                              <p className={`min-w-0 text-[13px] font-black ${appointment.status === "cancelado" ? "text-slate-500 line-through" : "text-[#123D2C]"}`}>{firstTwoPersonNames(appointment.consulenteName)}{dualLabel(appointment)}</p>
                              <div className="text-right"><MovementNote item={appointment} /></div>
                            </div>
                            <div className="flex flex-wrap items-center gap-1 empty:hidden">
                              {appointment.status !== "cancelado" && (appointment.arrivalStatus === "arrived" || appointment.arrivalStatus === "absent") && (
                                <TriageStatus item={appointment} />
                              )}
                              <FirstTimeBadge visible={appointment.firstTimeIndicatorActive} />{appointment.excessAuthorizationLabel && <span className="ml-1 inline-flex rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-black text-amber-900">{appointment.excessAuthorizationLabel}</span>}
                              {(appointment.servicePriority ?? 0) > 0 && <span className="rounded-md bg-amber-100 px-2 py-1 text-[10px] font-black text-amber-900">PRIORIDADE {appointment.servicePriority}</span>}
                            </div>
                            {appointment.status !== "cancelado" && (
                              <div data-triage-actions className={`grid min-w-0 gap-1.5 text-[13px] font-bold ${appointment.arrivalStatus === "arrived" ? "grid-cols-1" : "grid-cols-2"}`}>
                                <button type="button" disabled={saving} onClick={() => openIndividualEntityChange(appointment)} className="min-h-8 min-w-0 rounded-md bg-[#E9F2E7] px-1 py-1 font-black text-[#123D2C] disabled:opacity-50">Trocar Entidade</button>
                                {appointment.arrivalStatus !== "arrived" && <button type="button" disabled={saving || rescheduleLoading || triageFinalized} onClick={() => void openReschedule(appointment)} className="min-h-8 min-w-0 rounded-md bg-blue-50 px-1 py-1 font-black text-blue-800 disabled:opacity-50">Reagendar</button>}
                              </div>
                            )}
                            <div data-triage-order className="grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(3.25rem,22%)_minmax(4.5rem,26%)] items-center gap-1.5 text-[13px] font-bold">
                              {appointment.status === "cancelado" ? (
                                <div className="min-w-0"><TriageStatus item={appointment} /></div>
                              ) : (
                                <button type="button" disabled={saving || triageFinalized} onClick={() => openCancelAppointment(appointment)} className="min-h-8 min-w-0 rounded-md bg-red-50 px-1 py-1 font-black text-red-700 disabled:opacity-50">Cancelar</button>
                              )}
                              <input disabled={serviceBookingMode || triageFinalized || appointment.status === "cancelado" || (appointment.servicePriority ?? 0) > 0} aria-label={`Ordem de ${serviceBookingMode ? "agendamento" : "chegada"} de ${firstTwoPersonNames(appointment.consulenteName)}`} inputMode="numeric" value={serviceBookingMode ? String(appointment.order ?? "") : (cadernoOrders[appointment.id] ?? (appointment.arrivalOrder ? String(appointment.arrivalOrder) : ""))} onChange={(event) => setCadernoOrders((current) => ({ ...current, [appointment.id]: event.target.value.replace(/\D/g, "") }))} className="h-8 min-w-0 w-full rounded-md border border-[#123D2C]/20 px-1 py-0 text-center text-sm font-black disabled:bg-slate-100 disabled:opacity-50" placeholder="Ordem" />
                              {serviceBookingMode ? (
                                <button type="button" disabled={saving || triageFinalized || appointment.status === "cancelado" || appointment.arrivalStatus === "arrived"} onClick={() => void markArrival(appointment.id, "arrived")} className="min-h-8 min-w-0 rounded-md bg-emerald-700 px-1 py-1 font-bold text-white disabled:opacity-50">Chegou</button>
                              ) : (
                                <button type="button" disabled={saving || triageFinalized || appointment.status === "cancelado" || (appointment.servicePriority ?? 0) > 0} onClick={() => void saveCadernoArrival(appointment.id)} className="min-h-8 min-w-0 rounded-md bg-[#123D2C] px-1 py-1 font-black text-white disabled:opacity-50">Salvar</button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </section>
                  ))}
                </div>
              )}

              {consultDisplayMode === "lista" && visibleTriageGroups.map((group) => (
                <section key={group.key} className="grid gap-2">
                  <h3 className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#E9F2E7] px-3 py-2 font-black text-[#123D2C]">
                    <span>{entityHeading(group.entityName, group.entity?.id || group.appointments[0]?.entityId)}</span>
                    {(() => {
                      const entity = group.entity;
                      if (!entity) return null;
                      const activeEntityAppointments = (payload.appointments ?? []).filter(
                        (item) => item.entityId === entity.id && item.status !== "cancelado",
                      );
                      return (
                        <span className="flex flex-wrap items-center justify-end gap-2">
                          {renderOperationalBooking(entity, "consultar")}
                          {activeEntityAppointments.length > 0 && <button
                            type="button"
                            disabled={saving || loading}
                            onClick={() => openBulkEntityChange(entity)}
                            className="rounded-lg bg-white px-2 py-1 text-[10px] font-black text-[#123D2C] ring-1 ring-[#123D2C]/15 disabled:opacity-40"
                            title={activeEntityAppointments.length > 0 ? "Trocar todos os atendimentos ativos desta Entidade" : "Nenhum atendimento ativo para trocar"}
                          >
                            Trocar todos
                          </button>}
                        </span>
                      );
                    })()}
                  </h3>
                  {group.appointments.length === 0 && <p className="px-3 py-2 text-xs font-semibold text-slate-500">Nenhum agendamento neste filtro.</p>}
                  {group.appointments.map((appointment) => {
                    const detail = appointment.order ? `Ordem de agendamento ${appointment.order}` : "";
                    const actionsOpen = openAppointmentActions[appointment.id] === true;
                    return (
                      <article key={appointment.id} className="min-w-0 rounded-2xl bg-[#F7FAF2] p-3 ring-1 ring-[#123D2C]/10">
                        <MovementNote item={appointment} />
                        <div className="flex min-w-0 items-start justify-between gap-2">
                          <div className="min-w-0">
                            <h4 className={`break-words font-black ${appointment.status === "cancelado" ? "line-through text-slate-500" : "text-[#123D2C]"}`}>{firstTwoPersonNames(appointment.consulenteName)}{dualLabel(appointment)}</h4>
                            {detail && <p className="mt-1 text-sm font-semibold text-slate-600">{detail}</p>}
                          </div>
                          <div className="flex max-w-full shrink-0 flex-col items-end">
                            <div className="flex max-w-full flex-wrap items-center justify-end gap-1">
                              <TriageStatus item={appointment} />
                              {appointment.status !== "cancelado" && appointment.arrivalStatus !== "arrived" && (
                                <button type="button" disabled={saving || triageFinalized} onClick={() => void markArrival(appointment.id, "arrived")} className="shrink-0 rounded-lg bg-emerald-700 px-2 py-1 text-[10px] font-black text-white disabled:opacity-50" aria-label={`Registrar chegada de ${appointment.consulenteName}`}>Chegou</button>
                              )}
                            </div>
                            <FirstTimeBadge visible={appointment.firstTimeIndicatorActive} />{appointment.excessAuthorizationLabel && <span className="ml-1 inline-flex rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-black text-amber-900">{appointment.excessAuthorizationLabel}</span>}
                        {(appointment.servicePriority ?? 0) > 0 && <span className="rounded-md bg-amber-100 px-2 py-1 text-[10px] font-black text-amber-900">PRIORIDADE {appointment.servicePriority}</span>}
                          </div>
                        </div>

                        {!appointment.historicalMovement && <button type="button" onClick={() => setOpenAppointmentActions((current) => ({ ...current, [appointment.id]: !current[appointment.id] }))} className="mt-2 w-full rounded-xl bg-white px-3 py-2 text-xs font-black text-[#123D2C] ring-1 ring-[#123D2C]/15">{actionsOpen ? "Fechar ações" : "Ações"}</button>}
                        {actionsOpen && !appointment.historicalMovement && (
                          <div className="mt-2 grid gap-2 rounded-xl bg-white p-2 ring-1 ring-[#123D2C]/10">
                            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                              {appointment.confirmationStatus !== "confirmed" && appointment.status !== "cancelado" && <button type="button" disabled={saving} onClick={() => void appointmentAction("confirm-manual", appointment.id)} className="rounded-xl bg-[#123D2C] px-3 py-2 text-xs font-black text-white">Confirmar</button>}
                              {appointment.confirmationStatus !== "confirmed" && appointment.status !== "cancelado" && <button type="button" disabled={saving} onClick={() => void sendConfirmationReminder(appointment)} className="rounded-xl bg-blue-50 px-3 py-2 text-xs font-black text-blue-800 ring-1 ring-blue-100">Enviar lembrete</button>}
                              {!serviceBookingMode && appointment.status !== "cancelado" && <button type="button" disabled={saving || triageFinalized} onClick={() => void markArrival(appointment.id, "absent")} className="rounded-xl bg-amber-50 px-3 py-2 text-xs font-black text-amber-900 ring-1 ring-amber-100">Não chegou</button>}
                              {appointment.whatsapp && <a href={whatsappHref(appointment.whatsapp, `Olá, ${firstTwoPersonNames(appointment.consulenteName)}. Estou falando pela Recepção do Tucxa sobre seu agendamento.`)} target="_blank" rel="noreferrer" className="rounded-xl bg-white px-3 py-2 text-center text-xs font-black text-[#176A3A] ring-1 ring-[#123D2C]/15">WhatsApp</a>}
                              {appointment.status !== "cancelado" && <div className={`grid min-w-0 gap-1 ${appointment.arrivalStatus === "arrived" ? "grid-cols-1" : "col-span-2 grid-cols-2"}`}>
                                <button type="button" disabled={saving} onClick={() => openCancelAppointment(appointment)} className="rounded-xl bg-red-50 px-3 py-2 text-xs font-black text-red-700 ring-1 ring-red-100">Cancelar</button>
                                {appointment.arrivalStatus !== "arrived" && <button type="button" disabled={saving || rescheduleLoading || triageFinalized} onClick={() => void openReschedule(appointment)} className="rounded-xl bg-blue-50 px-3 py-2 text-xs font-black text-blue-800 ring-1 ring-blue-100 disabled:opacity-50">Reagendar</button>}
                              </div>}
                              {appointment.status !== "cancelado" && <button type="button" disabled={saving || forwardingFinalized} onClick={() => void setServicePriority(appointment)} className="rounded-xl bg-amber-100 px-3 py-2 text-xs font-black text-amber-900 disabled:opacity-50">{appointment.servicePriority ? `Prioridade ${appointment.servicePriority} · Alterar` : "Definir prioridade"}</button>}
                              {appointment.status !== "cancelado" && <button type="button" disabled={saving} onClick={() => openIndividualEntityChange(appointment)} className="rounded-xl bg-white px-3 py-2 text-xs font-black text-[#123D2C] ring-1 ring-[#123D2C]/15 disabled:opacity-50">Trocar Entidade</button>}
                            </div>
                          </div>
                        )}
                      </article>
                    );
                  })}
                </section>
              ))}

              {consultDisplayMode === "lista_consulente" && (
                <section className="grid gap-2">
                  {visibleConsultAppointments.map((appointment) => {
                    const actionsOpen = openAppointmentActions[appointment.id] === true;
                    return (
                      <article key={`lista-consulente-${appointment.id}`} className="min-w-0 rounded-2xl bg-[#F7FAF2] p-3 ring-1 ring-[#123D2C]/10">
                        <MovementNote item={appointment} />
                        <div className="flex min-w-0 items-start justify-between gap-2">
                          <div className="min-w-0">
                            <h4 className={`break-words font-black ${appointment.status === "cancelado" ? "line-through text-slate-500" : "text-[#123D2C]"}`}>{firstTwoPersonNames(appointment.consulenteName)}{dualLabel(appointment)} · {entityWithLine(appointment.entityName)}</h4>
                            {appointment.order && <p className="mt-1 text-sm font-semibold text-slate-600">Ordem de agendamento {appointment.order}</p>}
                          </div>
                          <div className="flex max-w-full shrink-0 flex-col items-end">
                            <div className="flex max-w-full flex-wrap items-center justify-end gap-1">
                              <TriageStatus item={appointment} />
                              {appointment.status !== "cancelado" && appointment.arrivalStatus !== "arrived" && (
                                <button type="button" disabled={saving || triageFinalized} onClick={() => void markArrival(appointment.id, "arrived")} className="shrink-0 rounded-lg bg-emerald-700 px-2 py-1 text-[10px] font-black text-white disabled:opacity-50" aria-label={`Registrar chegada de ${appointment.consulenteName}`}>Chegou</button>
                              )}
                            </div>
                            <FirstTimeBadge visible={appointment.firstTimeIndicatorActive} />{appointment.excessAuthorizationLabel && <span className="ml-1 inline-flex rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-black text-amber-900">{appointment.excessAuthorizationLabel}</span>}
                        {(appointment.servicePriority ?? 0) > 0 && <span className="rounded-md bg-amber-100 px-2 py-1 text-[10px] font-black text-amber-900">PRIORIDADE {appointment.servicePriority}</span>}
                          </div>
                        </div>

                        {!appointment.historicalMovement && <button type="button" onClick={() => setOpenAppointmentActions((current) => ({ ...current, [appointment.id]: !current[appointment.id] }))} className="mt-2 w-full rounded-xl bg-white px-3 py-2 text-xs font-black text-[#123D2C] ring-1 ring-[#123D2C]/15">{actionsOpen ? "Fechar ações" : "Ações"}</button>}
                        {actionsOpen && !appointment.historicalMovement && (
                          <div className="mt-2 grid gap-2 rounded-xl bg-white p-2 ring-1 ring-[#123D2C]/10">
                            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                              {appointment.confirmationStatus !== "confirmed" && appointment.status !== "cancelado" && <button type="button" disabled={saving} onClick={() => void appointmentAction("confirm-manual", appointment.id)} className="rounded-xl bg-[#123D2C] px-3 py-2 text-xs font-black text-white">Confirmar</button>}
                              {appointment.confirmationStatus !== "confirmed" && appointment.status !== "cancelado" && <button type="button" disabled={saving} onClick={() => void sendConfirmationReminder(appointment)} className="rounded-xl bg-blue-50 px-3 py-2 text-xs font-black text-blue-800 ring-1 ring-blue-100">Enviar lembrete</button>}
                              {!serviceBookingMode && appointment.status !== "cancelado" && <button type="button" disabled={saving || triageFinalized} onClick={() => void markArrival(appointment.id, "absent")} className="rounded-xl bg-amber-50 px-3 py-2 text-xs font-black text-amber-900 ring-1 ring-amber-100">Não chegou</button>}
                              {appointment.whatsapp && <a href={whatsappHref(appointment.whatsapp, `Olá, ${firstTwoPersonNames(appointment.consulenteName)}. Estou falando pela Recepção do Tucxa sobre seu agendamento.`)} target="_blank" rel="noreferrer" className="rounded-xl bg-white px-3 py-2 text-center text-xs font-black text-[#176A3A] ring-1 ring-[#123D2C]/15">WhatsApp</a>}
                              {appointment.status !== "cancelado" && <div className={`grid min-w-0 gap-1 ${appointment.arrivalStatus === "arrived" ? "grid-cols-1" : "col-span-2 grid-cols-2"}`}>
                                <button type="button" disabled={saving} onClick={() => openCancelAppointment(appointment)} className="rounded-xl bg-red-50 px-3 py-2 text-xs font-black text-red-700 ring-1 ring-red-100">Cancelar</button>
                                {appointment.arrivalStatus !== "arrived" && <button type="button" disabled={saving || rescheduleLoading || triageFinalized} onClick={() => void openReschedule(appointment)} className="rounded-xl bg-blue-50 px-3 py-2 text-xs font-black text-blue-800 ring-1 ring-blue-100 disabled:opacity-50">Reagendar</button>}
                              </div>}
                              {appointment.status !== "cancelado" && <button type="button" disabled={saving || forwardingFinalized} onClick={() => void setServicePriority(appointment)} className="rounded-xl bg-amber-100 px-3 py-2 text-xs font-black text-amber-900 disabled:opacity-50">{appointment.servicePriority ? `Prioridade ${appointment.servicePriority} · Alterar` : "Definir prioridade"}</button>}
                              {appointment.status !== "cancelado" && <button type="button" disabled={saving} onClick={() => openIndividualEntityChange(appointment)} className="rounded-xl bg-white px-3 py-2 text-xs font-black text-[#123D2C] ring-1 ring-[#123D2C]/15 disabled:opacity-50">Trocar Entidade</button>}
                            </div>
                          </div>
                        )}
                      </article>
                    );
                  })}
                </section>
              )}

              {!filteredAppointments.length && (consulenteView || visibleTriageGroups.length === 0) && <p className="rounded-2xl bg-slate-50 p-4 text-sm font-bold text-slate-500">Nenhum agendamento para este filtro.</p>}

              {triagePaginationEnabled && consultPageCount > 1 && (
                <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                  <button type="button" disabled={effectiveConsultPage <= 1} onClick={() => { setConsultPage((current) => Math.max(1, current - 1)); setOpenAppointmentActions({}); }} className="rounded-xl bg-white px-3 py-2 text-xs font-black text-[#123D2C] ring-1 ring-[#123D2C]/15 disabled:opacity-40">Anterior</button>
                  <span className="text-xs font-black text-[#123D2C]">{effectiveConsultPage} / {consultPageCount}</span>
                  <button type="button" disabled={effectiveConsultPage >= consultPageCount} onClick={() => { setConsultPage((current) => Math.min(consultPageCount, current + 1)); setOpenAppointmentActions({}); }} className="rounded-xl bg-white px-3 py-2 text-xs font-black text-[#123D2C] ring-1 ring-[#123D2C]/15 disabled:opacity-40">Próxima</button>
                </div>
              )}
            </div>
          )}

          {modal === "encaminhamento" && (
            <div className="grid gap-3">
              <div className="sticky top-0 z-20 -mx-1 grid gap-2 bg-white px-1 pb-3">
                <div className={`grid items-center gap-2 ${serviceBookingMode ? "grid-cols-1" : "grid-cols-[minmax(0,1fr)_auto]"}`}>
                  <select
                    value={payload.selectedDate}
                    disabled={loading || saving}
                    onChange={(event) => {
                      setForwardingPage(1);
                      setForwardingLetter("");
                      void load(event.target.value);
                    }}
                    className="min-w-0 rounded-xl border border-[#123D2C]/15 bg-white p-2.5 text-sm font-bold text-[#123D2C]"
                  >
                    {groupedDateOptions(payload.dates.map((item) => ({ date: item.date, label: operationalServiceDateLabel(item.date) })))}
                  </select>
                  {!serviceBookingMode && <button type="button" disabled={saving || forwardingFinalized || !triageFinalized} onClick={() => void finalizeOperationalStage("forwarding")} className="rounded-xl bg-amber-800 px-3 py-2.5 text-xs font-black text-white disabled:opacity-55">{forwardingFinalized ? "Finalizado" : "FINALIZAR"}</button>}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button type="button" onClick={() => { setForwardingStage("pending"); setForwardingPage(1); }} className={`rounded-xl px-3 py-2 text-xs font-black ${forwardingStage === "pending" ? "bg-[#123D2C] text-white" : "bg-[#E9F2E7] text-[#123D2C]"}`}><span className="block">Encaminhar</span><span className="block text-[8px] uppercase">{forwardingStage === "pending" ? "SELECIONADO" : "TOQUE PARA VER"}</span></button>
                  <button type="button" onClick={() => { setForwardingStage("completed"); setForwardingPage(1); }} className={`rounded-xl px-3 py-2 text-xs font-black ${forwardingStage === "completed" ? "bg-[#123D2C] text-white" : "bg-[#E9F2E7] text-[#123D2C]"}`}><span className="block">Encaminhados</span><span className="block text-[8px] uppercase">{forwardingStage === "completed" ? "SELECIONADO" : "TOQUE PARA VER"}</span></button>
                </div>

                {!forwardingWide && (
                  <button
                    type="button"
                    onClick={() => { setForwardingWide(true); setForwardingView("entity"); setForwardingPage(1); }}
                    className="hidden rounded-xl bg-[#E9F2E7] px-3 py-2 text-left text-xs font-black text-[#123D2C] ring-1 ring-[#123D2C]/15 md:block"
                  >
                    Abrir Encaminhamento em Caderno — tablet/notebook
                  </button>
                )}

                {!forwardingWide && <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setForwardingView("entity");
                      setForwardingPage(1);
                    }}
                    className={`rounded-xl px-2 py-2 text-[11px] font-black ring-1 ${forwardingView === "entity" ? "bg-[#123D2C] text-white ring-[#123D2C]" : "bg-white text-[#123D2C] ring-[#123D2C]/15"}`}
                  >
                    <span className="block">Entidade</span>
                    <span className="block text-[8px] uppercase">{forwardingView === "entity" ? "SELECIONADO" : "TOQUE PARA VER"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setForwardingView("consulente");
                      setForwardingPage(1);
                    }}
                    className={`rounded-xl px-2 py-2 text-[11px] font-black ring-1 ${forwardingView === "consulente" ? "bg-[#123D2C] text-white ring-[#123D2C]" : "bg-white text-[#123D2C] ring-[#123D2C]/15"}`}
                  >
                    <span className="block">Consulente</span>
                    <span className="block text-[8px] uppercase">{forwardingView === "consulente" ? "SELECIONADO" : "TOQUE PARA VER"}</span>
                  </button>
                </div>}

                <input
                  value={forwardingSearch}
                  onChange={(event) => {
                    setForwardingSearch(event.target.value);
                    setForwardingPage(1);
                  }}
                  placeholder="Busca por nome: Consulente ou Entidade"
                  className="w-full rounded-xl border border-[#123D2C]/15 p-2.5 text-sm font-semibold"
                />

                {showForwardingLetters && <div role="group" aria-label="Filtrar Encaminhamento por inicial" className="flex flex-wrap gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setForwardingLetter("");
                      setForwardingPage(1);
                    }}
                    className={`flex h-8 min-w-8 items-center justify-center rounded-lg px-2 text-xs font-black ring-1 ${!forwardingLetter ? "bg-[#123D2C] text-white ring-[#123D2C]" : "bg-white text-[#123D2C] ring-[#123D2C]/15"}`}
                  >
                    Todos
                  </button>
                  {forwardingLetters.map((letter) => (
                    <button
                      key={`enc-letter-${letter}`}
                      type="button"
                      onClick={() => {
                        setForwardingLetter(letter);
                        setForwardingPage(1);
                      }}
                      className={`flex h-8 min-w-8 items-center justify-center rounded-lg px-2 text-xs font-black ring-1 ${forwardingLetter === letter ? "bg-[#123D2C] text-white ring-[#123D2C]" : "bg-white text-[#123D2C] ring-[#123D2C]/15"}`}
                    >
                      {letter}
                    </button>
                  ))}
                </div>}
              </div>

              {forwardingWide && (
                <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3" aria-label="Encaminhamento em formato de Caderno para tablet e notebook">
                  {forwardingGroups.map((group) => (
                    <section key={`enc-amplo-${group.key}`} className="min-w-0 self-start overflow-hidden rounded-xl border border-[#123D2C]/25 bg-white">
                      <h3 className="flex flex-wrap items-center justify-between gap-2 bg-[#E9F2E7] px-3 py-2 text-xs font-black uppercase text-[#123D2C]"><span>{entityHeading(group.entityName, group.entity?.id || group.appointments[0]?.entityId)}</span>{renderOperationalBooking(group.entity, "encaminhamento")}</h3>
                      {group.appointments.length === 0 && <p className="px-3 py-2 text-xs font-semibold text-slate-500">Nenhum Consulente aguardando encaminhamento neste filtro.</p>}
                      <div className="divide-y divide-[#123D2C]/10">
                        {group.appointments.map((appointment) => (
                          <article key={`enc-amplo-person-${appointment.id}`} className="grid gap-2 px-3 py-3">
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="min-w-0 flex-1">
                                <h4 className="text-sm font-black text-[#123D2C]" title={appointment.consulenteName}>{firstLastName(appointment.consulenteName)}</h4>
                                <p className="text-[11px] font-semibold text-slate-600">
                                  {appointment.status !== "cancelado" && (appointment.servicePriority ?? 0) > 0 ? `Prioridade ${appointment.servicePriority}` : `${serviceBookingMode ? "Agendamento" : "Chegada"} ${serviceOrder(serviceBookingMode ? "booking" : "arrival", appointment) ?? "-"}`}
                                </p>
                                <FirstTimeBadge visible={appointment.firstTimeIndicatorActive} />{appointment.excessAuthorizationLabel && <span className="ml-1 inline-flex rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-black text-amber-900">{appointment.excessAuthorizationLabel}</span>}
                              </div>
                              {renderForwardingActions(appointment)}
                            </div>
                          </article>
                        ))}
                      </div>
                    </section>
                  ))}
                </div>
              )}

              {!forwardingWide && forwardingView === "entity" && forwardingGroups.map((group) => (
                <section key={`enc-group-${group.key}`} className="grid gap-2">
                  <h3 className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#E9F2E7] px-3 py-2 text-sm font-black uppercase text-[#123D2C]">
                    <span>{entityHeading(group.entityName, group.entity?.id || group.appointments[0]?.entityId)}</span>
                    {renderOperationalBooking(group.entity, "encaminhamento")}
                  </h3>
                  {group.appointments.length === 0 && <p className="px-3 py-2 text-xs font-semibold text-slate-500">Nenhum Consulente aguardando encaminhamento neste filtro.</p>}
                  {group.appointments.map((appointment) => (
                    <article key={`enc-${appointment.id}`} className="flex flex-wrap items-center gap-2 rounded-2xl bg-[#F7FAF2] p-3 ring-1 ring-[#123D2C]/10">
                      <div className="min-w-0 flex-1">
                        <h4 className="font-black text-[#123D2C]" title={appointment.consulenteName}>{firstLastName(appointment.consulenteName)}</h4>
                        <p className="mt-1 text-sm font-semibold text-slate-600">{appointment.status !== "cancelado" && appointment.servicePriority ? `Prioridade ${appointment.servicePriority}` : `${serviceBookingMode ? "Agendamento" : "Chegada"} ${serviceOrder(serviceBookingMode ? "booking" : "arrival", appointment) ?? "-"}`}</p>
                        <FirstTimeBadge visible={appointment.firstTimeIndicatorActive} />{appointment.excessAuthorizationLabel && <span className="ml-1 inline-flex rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-black text-amber-900">{appointment.excessAuthorizationLabel}</span>}
                      </div>
                      {renderForwardingActions(appointment)}
                    </article>
                  ))}
                </section>
              ))}

              {!forwardingWide && forwardingView === "consulente" && visibleForwardingAppointments.map((appointment) => (
                <article key={`enc-person-${appointment.id}`} className="flex flex-wrap items-center gap-2 rounded-2xl bg-[#F7FAF2] p-3 ring-1 ring-[#123D2C]/10">
                  <div className="min-w-0 flex-1">
                    <h4 className="font-black text-[#123D2C]" title={appointment.consulenteName}>{firstLastName(appointment.consulenteName)}</h4>
                    <p className="mt-1 text-sm font-semibold text-slate-600">
                      {appointment.entityName} · {appointment.status !== "cancelado" && appointment.servicePriority ? `Prioridade ${appointment.servicePriority}` : `${serviceBookingMode ? "Agendamento" : "Chegada"} ${serviceOrder(serviceBookingMode ? "booking" : "arrival", appointment) ?? "-"}`}
                    </p>
                    <FirstTimeBadge visible={appointment.firstTimeIndicatorActive} />{appointment.excessAuthorizationLabel && <span className="ml-1 inline-flex rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-black text-amber-900">{appointment.excessAuthorizationLabel}</span>}
                  </div>
                  {renderForwardingActions(appointment)}
                </article>
              ))}

              {!orderedForwardingAppointments.length && (!forwardingEntityView || forwardingGroups.length === 0) && (
                <p className="rounded-2xl bg-slate-50 p-4 text-sm font-bold text-slate-500">
                  Nenhum Consulente aguardando encaminhamento para este filtro.
                </p>
              )}

              {forwardingPaginationEnabled && forwardingPageCount > 1 && (
                <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                  <button
                    type="button"
                    disabled={effectiveForwardingPage <= 1}
                    onClick={() => setForwardingPage((current) => Math.max(1, current - 1))}
                    className="rounded-xl bg-white px-3 py-2 text-xs font-black text-[#123D2C] ring-1 ring-[#123D2C]/15 disabled:opacity-40"
                  >
                    Anterior
                  </button>
                  <span className="text-xs font-black text-[#123D2C]">
                    {effectiveForwardingPage} / {forwardingPageCount}
                  </span>
                  <button
                    type="button"
                    disabled={effectiveForwardingPage >= forwardingPageCount}
                    onClick={() => setForwardingPage((current) => Math.min(forwardingPageCount, current + 1))}
                    className="rounded-xl bg-white px-3 py-2 text-xs font-black text-[#123D2C] ring-1 ring-[#123D2C]/15 disabled:opacity-40"
                  >
                    Próxima
                  </button>
                </div>
              )}
            </div>
          )}

          {rescheduleRequest && (
            <div className="fixed inset-0 z-[260] grid place-items-center bg-[#10251C]/75 p-3" role="dialog" aria-modal="true" aria-label="Reagendar Consulente">
              <section className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-3xl bg-white p-4 shadow-xl">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-lg font-black text-[#123D2C]">Reagendar {firstTwoPersonNames(rescheduleRequest.consulenteName)}</h3>
                  <button type="button" disabled={saving} onClick={() => setRescheduleRequest(null)} className="rounded-xl bg-[#123D2C] px-3 py-2 text-xs font-black text-white">Fechar</button>
                </div>
                <p className="mt-2 text-xs font-semibold text-slate-600">Selecione uma data com vaga. A troca de Entidade só aparece quando o cadastro individual permitir.</p>
                <label className="mt-4 grid gap-1 text-sm font-black text-[#123D2C]">Entidade
                  <select value={rescheduleRequest.selectedEntityId} disabled={!rescheduleRequest.otherEntityAllowed || saving} onChange={(event) => {
                    const next = rescheduleRequest.options.find((item) => item.entityId === event.target.value);
                    setRescheduleRequest((current) => current ? { ...current, selectedEntityId: event.target.value, selectedDate: next?.dates[0]?.date ?? "" } : current);
                  }} className="min-w-0 rounded-xl border border-[#123D2C]/15 bg-white p-3 text-sm">
                    {rescheduleRequest.options.map((item) => <option key={item.entityId} value={item.entityId}>{item.name}{item.line ? ` (${item.line})` : ""}</option>)}
                  </select>
                </label>
                <label className="mt-3 grid gap-1 text-sm font-black text-[#123D2C]">Nova data
                  <select value={rescheduleRequest.selectedDate} disabled={saving} onChange={(event) => setRescheduleRequest((current) => current ? { ...current, selectedDate: event.target.value } : current)} className="min-w-0 rounded-xl border border-[#123D2C]/15 bg-white p-3 text-sm">
                    {(rescheduleRequest.options.find((item) => item.entityId === rescheduleRequest.selectedEntityId)?.dates ?? []).map((item) => <option key={item.date} value={item.date}>{item.label} · {item.available > 0 ? `${item.available} vaga(s)` : "Lotada — autorização necessária"}</option>)}
                  </select>
                </label>
                <button type="button" disabled={saving || !rescheduleRequest.selectedDate} onClick={() => void saveReschedule()} className="mt-4 w-full rounded-xl bg-[#123D2C] px-4 py-3 text-sm font-black text-white disabled:opacity-50">{saving ? "Salvando..." : "Confirmar reagendamento"}</button>
              </section>
            </div>
          )}
          {rescheduleConfirmationUrl && (
            <div className="fixed inset-0 z-[260] grid place-items-center bg-[#10251C]/75 p-3" role="dialog" aria-modal="true" aria-label="Novo link de confirmação">
              <section className="w-full max-w-lg rounded-3xl bg-white p-4 shadow-xl">
                <h3 className="text-lg font-black text-[#123D2C]">Novo link de confirmação</h3>
                <p className="mt-2 break-all text-xs text-slate-600">{rescheduleConfirmationUrl}</p>
                <button type="button" onClick={() => void navigator.clipboard.writeText(rescheduleConfirmationUrl)} className="mt-3 w-full rounded-xl bg-[#123D2C] p-3 text-sm font-black text-white">Copiar link</button>
                <button type="button" onClick={() => setRescheduleConfirmationUrl("")} className="mt-2 w-full rounded-xl bg-slate-100 p-3 text-sm font-black text-[#123D2C]">Fechar</button>
              </section>
            </div>
          )}

          {showConsultStatusFilter && (
            <div className="fixed inset-0 z-[80] grid place-items-center bg-black/45 p-4">
              <div className="w-full max-w-sm rounded-3xl bg-white p-4 shadow-2xl">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="text-lg font-black text-[#123D2C]">Filtrar por status</h3>
                  <button type="button" onClick={() => setShowConsultStatusFilter(false)} className="rounded-xl bg-[#123D2C] px-3 py-2 text-xs font-black text-white">Fechar</button>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button type="button" onClick={() => { setConsultStatuses(ALL_CONSULT_STATUSES); setConsultPage(1); }} className="rounded-xl bg-[#E9F2E7] px-3 py-2 text-xs font-black text-[#123D2C] ring-1 ring-[#2F6B43]/30">Selecionar tudo</button>
                  <button type="button" onClick={() => { setConsultStatuses([]); setConsultPage(1); }} className="rounded-xl bg-white px-3 py-2 text-xs font-black text-[#123D2C] ring-1 ring-[#123D2C]/15">Desselecionar tudo</button>
                  {([
                    ["requested", "Solicitado"],
                    ["confirmed", "Confirmado"],
                    ["unconfirmed", "Não Confirmado"],
                    ["arrived", "Chegou"],
                    ["absent", "Não Chegou"],
                    ["cancelled", "Cancelado"],
                  ] as Array<[ConsultStatus, string]>).map(([status, label]) => (
                    <label key={status} className={`flex items-center gap-2 rounded-xl px-3 py-3 text-xs font-black ring-1 ${consultStatuses.includes(status) ? "bg-[#E9F2E7] text-[#123D2C] ring-[#2F6B43]/30" : "bg-white text-slate-500 ring-[#123D2C]/10"}`}>
                      <input type="checkbox" checked={consultStatuses.includes(status)} onChange={() => { toggleConsultStatus(status); setConsultPage(1); }} className="h-4 w-4" />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>
              </div>
            </div>
          )}

          {modal === "entidades" && (
            <div className="grid gap-2">
              <div className="grid gap-2 rounded-xl bg-[#F7FAF2] p-3 ring-1 ring-[#123D2C]/10">
                <input type="search" value={entityAvailabilityQuery} onChange={(event) => { setEntityAvailabilityQuery(event.target.value); setEntityPage(1); }} placeholder="Buscar Entidade ou Cavalinho" aria-label="Buscar Entidade ou Cavalinho" className="w-full rounded-xl border border-[#123D2C]/15 bg-white p-2.5 text-sm font-semibold" />
                <div className="flex flex-wrap gap-1">
                  <button type="button" onClick={() => { setEntityAvailabilityLetter(""); setEntityPage(1); }} className={`rounded-lg px-2 py-1.5 text-xs font-black ${!entityAvailabilityLetter ? "bg-[#123D2C] text-white" : "bg-white text-[#123D2C]"}`}>Todas</button>
                  {availabilityLetters.map((letter) => <button type="button" key={letter} onClick={() => { setEntityAvailabilityLetter(letter); setEntityPage(1); }} className={`rounded-lg px-2 py-1.5 text-xs font-black ${entityAvailabilityLetter === letter ? "bg-[#123D2C] text-white" : "bg-white text-[#123D2C]"}`}>{letter}</button>)}
                </div>
              </div>
              {entityOverviewLoading && (
                <p className="rounded-2xl bg-[#F7FAF2] p-3 text-sm font-bold text-slate-600 ring-1 ring-[#123D2C]/10">Carregando próximas disponibilidades...</p>
              )}
              {paginatedEntityCatalog
                .map((entity) => {
                  const overview = entityOverview[entity.id];
                  return (
                    <article key={entity.id} className="rounded-2xl bg-[#F7FAF2] px-3 py-2.5 ring-1 ring-[#123D2C]/10">
                      <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2">
                        <div className="min-w-0">
                          <h3 className="break-words text-sm font-black text-[#123D2C]">{entityWithLine(entity.name)}</h3>
                          <p className="truncate text-[10px] font-semibold text-slate-600">
                            {overview?.nextDate ? `${shortDate(overview.nextDate)} · ${overview.available} vaga(s)` : entityOverviewLoading ? "carregando..." : "sem vaga no período"}
                          </p>
                        </div>
                        <button type="button" onClick={() => openEntityCadastro(entity.id)} className="rounded-xl bg-white px-2.5 py-2 text-[11px] font-black text-[#123D2C] ring-1 ring-[#123D2C]/15">Cadastro</button>
                        <button type="button" disabled={saving || (!overview?.nextDate && !entityOverviewLoading)} onClick={() => void openEntityBookingCalendar(entity)} className="rounded-xl bg-[#123D2C] px-2.5 py-2 text-[11px] font-black text-white disabled:opacity-40">Agendar</button>
                      </div>
                      {entity.mediums.length > 0 && (
                        <div className="mt-1 flex flex-wrap gap-1.5">
                          {entity.mediums.map((medium) => (
                            <a key={`${entity.id}-${medium.personId}`} href={medium.whatsappUrl} target="_blank" rel="noreferrer" className="rounded-full bg-[#E9F2E7] px-2 py-0.5 text-[10px] font-black text-[#176A3A]">
                              {medium.name} · WhatsApp
                            </a>
                          ))}
                        </div>
                      )}
                    </article>
                  );
                })}
              {filteredAvailabilityEntities.length === 0 && <p className="rounded-xl bg-[#F7FAF2] p-3 text-sm font-semibold text-slate-600">Nenhuma Entidade encontrada.</p>}
              {entityPageCount > 1 && (
                <div className="mt-1 flex items-center justify-between gap-2 rounded-xl bg-white px-2 py-1.5 ring-1 ring-[#123D2C]/10">
                  <button type="button" disabled={effectiveEntityPage <= 1} onClick={() => setEntityPage((current) => Math.max(1, current - 1))} className="rounded-lg px-3 py-1.5 text-xs font-black text-[#123D2C] disabled:opacity-40">Anterior</button>
                  <span className="text-xs font-black text-[#123D2C]">{effectiveEntityPage} / {entityPageCount}</span>
                  <button type="button" disabled={effectiveEntityPage >= entityPageCount} onClick={() => setEntityPage((current) => Math.min(entityPageCount, current + 1))} className="rounded-lg px-3 py-1.5 text-xs font-black text-[#123D2C] disabled:opacity-40">Próxima</button>
                </div>
              )}
            </div>
          )}

          {modal === "cadastros" && (
            <div className="grid gap-4">
              {cadastroMode === "menu" && (
                <div className="grid grid-cols-2 gap-3 [overflow-wrap:anywhere]">
                  <button type="button" disabled={saving} onClick={()=>void openDirectory()} className="rounded-xl bg-[#E9F2E7] p-3 text-left text-[#123D2C]">
                    <span className="block text-lg font-black">Vincular Consulentes</span>
                    <span className="mt-1 block text-sm font-semibold">Vincular ou desvincular pessoas para agendamento.</span>
                  </button>
                  <button type="button" onClick={() => { clearPersonSearch(); setPhone(""); setAlphabetReturnLetter(""); setCadastroMode("consulentes"); void loadConsulenteAlphabet(); }} className="rounded-2xl bg-[#E9F2E7] p-5 text-left ring-1 ring-[#123D2C]/10">
                    <span className="block text-lg font-black text-[#123D2C]">Consulentes</span>
                    <span className="mt-1 block text-sm font-semibold text-slate-600">Buscar, atualizar ou cadastrar Filho de Fora/Consulente.</span>
                  </button>
                  <button type="button" onClick={() => { setEntityDirectoryQuery(""); setEntityDirectorySearch(""); setEntityAlphabetPicker(null); setEntityReturnLetter(""); setEntityEditorOpen(false); resetEntityDraft(); setCadastroMode("entidades"); }} className="rounded-2xl bg-white p-5 text-left ring-1 ring-[#123D2C]/10">
                    <span className="block text-lg font-black text-[#123D2C]">Entidades</span>
                    <span className="mt-1 block text-sm font-semibold text-slate-600">Cadastrar, atualizar calendário, vagas e Cavalinho.</span>
                  </button>
                  <a href={`${PERSONAL_REGISTRATION_HREF}?returnTo=${encodeURIComponent(`${pageHref}?modal=cadastros`)}`} className="min-w-0 rounded-2xl bg-white p-4 text-left ring-1 ring-[#123D2C]/10 transition hover:-translate-y-0.5 hover:shadow">
                    <span className="block text-lg font-black text-[#123D2C]">Cadastro pessoal</span>
                    <span className="mt-1 block text-sm font-semibold text-slate-600">Revisar meus dados, familiares, funções, Entidades e agenda e enviar alterações para validação do Tucxa.</span>
                  </a>
                </div>
              )}

              {cadastroMode === "consulentes" && (
                <section className="grid gap-2">
                  {!showCreateConsulente && !foundPerson && (<>
                  <form onSubmit={searchPerson} className="grid grid-cols-[1fr_auto] gap-2">
                    <input value={phone} onChange={(event) => { setPhone(event.target.value); setNeedsDdd(false); setPhoneDdd(""); setError(""); }} placeholder="Nome ou WhatsApp" className="min-w-0 rounded-xl border border-[#123D2C]/15 p-2" required />
                    <button disabled={saving} className="rounded-xl bg-[#123D2C] px-4 font-black text-white">Buscar</button>
                  </form>

              {showDddPrompt && (
                <form onSubmit={completePhoneDdd} className="grid gap-2 rounded-2xl bg-amber-50 p-3 ring-1 ring-amber-200">
                  <p className="text-sm font-black text-amber-950">Informe o DDD do celular</p>
                  <p className="text-xs font-semibold text-amber-900">O número {phone} está sem DDD. Informe os dois dígitos para continuar a busca e, se necessário, abrir o cadastro normal com WhatsApp. O DDD não será presumido.</p>
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
                    <input aria-label="DDD do celular" value={phoneDdd} onChange={(event) => { setPhoneDdd(event.target.value.replace(/\D/g, "").slice(0, 2)); setError(""); }} inputMode="numeric" type="text" pattern="[1-9][0-9]" minLength={2} maxLength={2} placeholder="DDD (ex.: 19)" autoComplete="off" className="min-w-0 rounded-xl border border-amber-300 bg-white p-3 font-semibold" required />
                    <button disabled={saving} type="submit" className="rounded-xl bg-[#123D2C] px-3 py-2 text-sm font-black text-white disabled:opacity-50">Continuar busca</button>
                  </div>
                </form>
              )}

                  <section className="rounded-xl bg-[#F7FAF2] p-2 ring-1 ring-[#123D2C]/10">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-black uppercase tracking-[0.08em] text-[#2F6B43]">Ou escolha pela inicial</p>
                      {alphabetLoading && <span className="text-[11px] font-bold text-slate-500">Carregando...</span>}
                    </div>
                    {alphabetLetters.length > 0 ? (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {alphabetLetters.map((letter) => (
                          <button
                            key={`cadastro-${letter}`}
                            type="button"
                            disabled={alphabetLoading}
                            onClick={() => void loadConsulenteAlphabet(letter)}
                            className="flex h-9 min-w-9 items-center justify-center rounded-lg bg-white px-2 text-sm font-black text-[#123D2C] ring-1 ring-[#123D2C]/15 disabled:opacity-50"
                          >
                            {letter}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <button type="button" disabled={alphabetLoading} onClick={() => void loadConsulenteAlphabet()} className="mt-2 rounded-xl bg-white px-3 py-2 text-xs font-black text-[#123D2C] ring-1 ring-[#123D2C]/15 disabled:opacity-50">
                        Carregar lista alfabética
                      </button>
                    )}
                  </section>

                  </>)}

                  {!showCreateConsulente && !foundPerson && (
                    <button
                      type="button"
                      onClick={openNewConsulenteEditor}
                      className="rounded-2xl bg-[#123D2C] px-4 py-3.5 text-base font-black text-white shadow-sm"
                    >
                      Novo Consulente
                    </button>
                  )}

                  {searchResults.length > 1 && (
                    <div className="grid gap-2 rounded-2xl bg-[#F7FAF2] p-3 ring-1 ring-[#123D2C]/10">
                      <p className="text-sm font-black text-[#123D2C]">Encontramos mais de um cadastro. Escolha a pessoa:</p>
                      {searchResults.map((person) => (
                        <button key={person.id} type="button" onClick={() => void selectPerson(person)} className="rounded-xl bg-white p-3 text-left ring-1 ring-[#123D2C]/10">
                          <span className="block font-black text-[#123D2C]">{disambiguatedPersonDisplayNames(searchResults).get(person.id) || firstTwoPersonNames(person.fullName)}</span>
                          <span className="mt-1 block text-sm font-semibold text-slate-600">{person.whatsapp ? displayWhatsapp(person.whatsapp) : "WhatsApp não informado"}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {personNotFound && !showCreateConsulente && !phoneWithoutDdd(phone) && (
                    <div className="rounded-2xl bg-amber-50 p-3 ring-1 ring-amber-100">
                      <p className="text-sm font-semibold text-amber-950">Nenhum cadastro encontrado. Deseja cadastrar um novo Consulente?</p>
                      <button
                        type="button"
                        onClick={() => {
                          const typedDigits = phone.replace(/\D/g, "");
                          const mobile = ag57Phone(phone);
                          setNewPersonWhatsapp(mobile);
                          setNewContactMode(mobile ? "own" : "");
                          setNewPerson((current) => ({ ...current, fullName: typedDigits.length >= 10 ? current.fullName : phone }));
                          setShowCreateConsulente(true);
                        }}
                        className="mt-2 rounded-xl bg-amber-900 px-4 py-2 text-sm font-black text-white"
                      >
                        Cadastrar novo Consulente
                      </button>
                    </div>
                  )}

                  {showCreateConsulente && !foundPerson && assistedRegistrationForm}

                  {foundPerson && (
                    <form onSubmit={updateConsulente} className="grid gap-1.5 rounded-xl bg-[#F7FAF2] p-2 ring-1 ring-[#123D2C]/10">
                      <p className="text-sm font-black text-[#123D2C]">Atualizar Consulente</p>
                      <label className="grid gap-1 text-xs font-black text-[#123D2C]">Nome
                        <input value={editPerson.fullName} onChange={(event) => setEditPerson((current) => ({ ...current, fullName: event.target.value }))} className="rounded-lg border border-[#123D2C]/15 p-2" required />
                      </label>
                      <button type="button" className="grid gap-1 rounded-lg bg-white p-2 text-left text-xs text-[#123D2C] ring-1 ring-black/10" onClick={()=>setContactPopup(true)}>
                        <strong>WhatsApp, responsável e e-mail · Editar</strong>
                        <span>{editPerson.whatsapp?"Próprio: "+displayWhatsapp(editPerson.whatsapp):contactChoice==="recepcao"?"Responsável: Recepção TUCXA · (19) 98904-5150":
                          contactChoice==="auto"?"Responsável: "+(foundPerson.recipient && foundPerson.recipient.origin!=="proprio" ?foundPerson.recipient.recipient_name+" "+displayWhatsapp(foundPerson.recipient.phone):"Recepção ou vínculo ativo"):
                          "Responsável: "+(foundPerson.relatedConsulentes?.find(r=>r.relatedPersonId===contactChoice)?.fullName||"Revisar responsável")}</span>
                      </button>
                      <label className="grid gap-1 text-xs font-black text-[#123D2C]">Entidade padrão
                        <select value={editPerson.defaultEntityId} disabled={Boolean(foundPerson.firstTimeOnly && foundPerson.defaultEntityId)} onChange={(event) => setEditPerson((current) => ({ ...current, defaultEntityId: event.target.value }))} className="rounded-lg border border-[#123D2C]/15 p-2">
                          <option value="">Selecione a Entidade padrão</option>
                          {payload.entityCatalog.filter((entity) => entity.active && entity.appointmentEnabled).map((entity) => <option key={entity.id} value={entity.id}>{entityWithLine(entity.name)}</option>)}
                        </select>
                      </label>
                      {foundPerson.firstTimeOnly && foundPerson.defaultEntityId ? <p className="rounded-lg bg-amber-50 p-2 text-xs font-bold">Primeira Vez: a Recepção definirá a Entidade padrão na troca do agendamento.</p> : <Toggle checked={!editPerson.allowDifferentEntity} onChange={(checked) => setEditPerson((current) => ({ ...current, allowDifferentEntity: !checked }))} label={ag66IsPasse(activeEntityCatalog.find(e=>e.id===editPerson.defaultEntityId)) ? "Não permitir que este Consulente escolha Entidade diferente da padrão pela terceira vez" : "Não permitir que este Consulente escolha Entidade diferente da padrão pela segunda vez"} />}
                       <Toggle checked={editPerson.allowFilhoCorrenteBooking} onChange={(allowFilhoCorrenteBooking) => setEditPerson((current) => ({ ...current, allowFilhoCorrenteBooking }))} label="Permitir agendamento de segunda/terça mesmo sendo Filho da Corrente" />
                       <p className="text-[11px] text-slate-600">Exceção individual desativada por padrão; não libera cadastros vinculados a Entidades/Cavalinhos.</p>
                      <p className="text-[11px] font-semibold leading-4 text-slate-500">Com o limite marcado, é permitido um agendamento fora da padrão, ou dois se a padrão for Passe.</p>

                      <button type="button" onClick={() => void openDirectory(foundPerson)} className="w-full rounded-xl bg-[#E9F2E7] p-3 text-left text-sm font-black text-[#123D2C] ring-1 ring-[#123D2C]/10">
                        Pessoas vinculadas a este cadastro
                        <span className="block text-[10px] font-black uppercase tracking-wide">TOQUE PARA ABRIR</span>
                      </button>

                      <button disabled={saving} className="rounded-xl bg-[#123D2C] px-4 py-2.5 font-black text-white">Salvar Consulente</button>
                      <button type="button" disabled={saving} onClick={()=>void retirePerson()} className="rounded-lg border border-red-200 p-2 text-xs font-bold text-red-800">{canChooseReception?"Excluir/Inativar Consulente":"Consultar possibilidade de exclusão"}</button>
                    </form>
                  )}
                </section>
              )}

              {cadastroMode === "entidades" && (
                <section className="grid gap-3">
                  {!entityEditorOpen ? (
                    <>
                      <form
                        onSubmit={(event) => {
                          event.preventDefault();
                          setEntityDirectorySearch(entityDirectoryQuery.trim());
                        }}
                        className="grid grid-cols-[1fr_auto] gap-2"
                      >
                        <input
                          value={entityDirectoryQuery}
                          onChange={(event) => setEntityDirectoryQuery(event.target.value)}
                          placeholder="Nome da Entidade ou Cavalinho"
                          className="min-w-0 rounded-xl border border-[#123D2C]/15 p-2"
                        />
                        <button type="submit" disabled={!entityDirectoryQuery.trim()} className="rounded-xl bg-[#123D2C] px-4 py-2 font-black text-white disabled:opacity-40">
                          Buscar
                        </button>
                      </form>

                      <section className="rounded-2xl bg-[#F7FAF2] p-3 ring-1 ring-[#123D2C]/10">
                        <p className="mb-2 text-[10px] font-black uppercase tracking-[0.12em] text-[#2F6B43]">Ou escolha pela inicial</p>
                        {entityDirectoryLetters.length > 0 ? (
                          <div className="flex flex-wrap gap-1.5">
                            {entityDirectoryLetters.map((letter) => (
                              <button
                                key={letter}
                                type="button"
                                onClick={() => openEntityAlphabet(letter)}
                                className="flex h-10 min-w-10 items-center justify-center rounded-lg bg-white px-2 text-xs font-black text-[#123D2C] ring-1 ring-[#123D2C]/10"
                              >
                                {letter}
                              </button>
                            ))}
                          </div>
                        ) : (
                          <p className="rounded-xl bg-white p-3 text-xs font-bold text-slate-500 ring-1 ring-[#123D2C]/10">Nenhuma Entidade cadastrada.</p>
                        )}
                      </section>

                      {entityDirectorySearch && (
                        <section className="grid gap-2">
                          {entityDirectoryResults.length === 0 ? (
                            <p className="rounded-xl bg-amber-50 p-3 text-sm font-bold text-amber-900">Nenhuma Entidade encontrada para esta busca.</p>
                          ) : (
                            entityDirectoryResults.map((entity) => (
                              <button
                                key={entity.id}
                                type="button"
                                onClick={() => openExistingEntityEditor(entity.id)}
                                className="rounded-xl bg-white p-3 text-left ring-1 ring-[#123D2C]/10"
                              >
                                <span className="block font-black text-[#123D2C]">{entity.name}</span>
                                <span className="mt-1 block text-xs font-semibold text-slate-600">
                                  {entity.mediums[0]?.name ? `Cavalinho: ${entity.mediums[0].name}` : "Sem Cavalinho associado"}
                                  {entity.active && entity.appointmentEnabled ? "" : " · inativa"}
                                </span>
                              </button>
                            ))
                          )}
                        </section>
                      )}

                      <button type="button" onClick={openNewEntityEditor} className="rounded-xl bg-[#123D2C] px-4 py-3 font-black text-white">
                        Nova Entidade
                      </button>
                    </>
                  ) : (
                    <form onSubmit={saveEntity} className="grid gap-1.5">
                      <section className="mb-1 rounded-xl bg-[#E9F2E7] p-3 ring-1 ring-[#123D2C]/10">
                        <p className="text-[10px] font-black uppercase tracking-[0.1em] text-[#2F6B43]">{editEntity.entityId ? "Atualizar Entidade" : "Nova Entidade"}</p>
                        <p className="mt-1 text-sm font-black text-[#123D2C]">{editEntity.entityId ? editEntity.name : "Preencha os dados da nova Entidade"}</p>
                      </section>
                      <label className="grid gap-1 text-xs font-black text-[#123D2C]">Nome da Entidade
                        <input value={editEntity.name} onChange={(event) => setEditEntity((current) => ({ ...current, name: event.target.value }))} className="rounded-lg border border-[#123D2C]/15 p-2" required />
                      </label>

                      <label className="grid gap-1 text-xs font-black text-[#123D2C]">Descrição
                        <textarea value={editEntity.description} onChange={(event) => setEditEntity((current) => ({ ...current, description: event.target.value }))} rows={1} className="rounded-lg border border-[#123D2C]/15 p-2" placeholder="Como esta Entidade atua no atendimento." />
                      </label>
                      <label className="grid gap-1 text-xs font-black text-[#123D2C]">Quantidade de vagas por dia de atendimento
                        <input type="number" min={1} value={editEntity.capacity} onChange={(event) => setEditEntity((current) => ({ ...current, capacity: event.target.value }))} className="rounded-lg border border-[#123D2C]/15 p-2" required />
                      </label>
                      <label className="grid gap-1 text-xs font-black text-[#123D2C]">Cavalinho associado
                        <select value={editEntity.cavalinhoPersonId} onChange={(event) => setEditEntity((current) => ({ ...current, cavalinhoPersonId: event.target.value }))} className="rounded-lg border border-[#123D2C]/15 p-2">
                          <option value="">Sem Cavalinho associado</option>
                          {payload.cavalinhos.map((person) => <option key={person.id} value={person.id}>{person.name}{person.whatsapp ? ` · ${displayWhatsapp(person.whatsapp)}` : ""}</option>)}
                        </select>
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        <button type="button" onClick={() => setEntityEditorSection("permissoes")} className="rounded-xl bg-[#E9F2E7] px-3 py-3 text-left text-xs font-black text-[#123D2C]">Permissões e avisos · abrir</button>
                        <button type="button" onClick={() => setEntityEditorSection("dias")} className="rounded-xl bg-[#F7FAF2] px-3 py-3 text-left text-xs font-black text-[#123D2C]">Dias de atendimento · abrir</button>
                        {editEntity.entityId && <button type="button" onClick={() => setEntityEditorSection("indisponibilidades")} className="rounded-xl bg-amber-50 px-3 py-3 text-left text-xs font-black text-amber-950">Indisponibilidades · abrir</button>}
                        {editEntity.entityId && <button type="button" onClick={() => setEntityEditorSection("extraordinario")} className="rounded-xl bg-emerald-50 px-3 py-3 text-left text-xs font-black text-[#123D2C]">Data extraordinária · abrir</button>}
                      </div>
                      {entityEditorSection && (
                        <div className="fixed inset-0 z-[140] flex items-center justify-center bg-black/60 p-3" role="dialog" aria-modal="true" aria-label="Configurações da Entidade">
                          <div className="max-h-[min(90dvh,800px)] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-4 shadow-2xl">
                            <div className="mb-3 flex items-center justify-between gap-2">
                              <h3 className="font-black text-[#123D2C]">Configurar Entidade</h3>
                              <button type="button" onClick={() => setEntityEditorSection(null)} className="rounded-xl bg-[#123D2C] px-4 py-2 font-black text-white">Fechar</button>
                            </div>
                            {entityEditorSection === "permissoes" && <section className="grid gap-2">                      {editEntity.entityId && <Toggle checked={editEntity.active} onChange={(active) => setEditEntity((current) => ({ ...current, active }))} label="Entidade ativa para atendimento/agendamento" />}
                      <Toggle checked={editEntity.cavalinhoWhatsappEnabled} onChange={(cavalinhoWhatsappEnabled) => setEditEntity((current) => ({ ...current, cavalinhoWhatsappEnabled }))} label="Cavalinho recebe avisos de atendimentos previstos pelo WhatsApp" />
                      <div className="rounded-xl border border-[#123D2C]/10 bg-[#F7FAF2] p-2.5">
                      <Toggle checked={editEntity.acceptsFirstTimeTransfers} onChange={(acceptsFirstTimeTransfers) => setEditEntity((current) => ({ ...current, acceptsFirstTimeTransfers }))} label="Pode receber troca de Entidade de consulentes Primeira Vez" />
                      <p className="px-2 text-[11px] font-semibold text-slate-600">Habilita apenas a realocação feita pela Recepção. Não altera as regras de agendamento inicial de Primeira Vez.</p>
                      </div>
                      <Toggle checked={editEntity.allowsNondefaultBooking} onChange={(allowsNondefaultBooking) => setEditEntity((current) => ({ ...current, allowsNondefaultBooking }))} label="Permitir que um consulente agende com esta Entidade mesmo não sendo sua Entidade padrão" />
                      <Toggle checked={editEntity.allowsSameDayBooking} onChange={(allowsSameDayBooking) => setEditEntity((current) => ({ ...current, allowsSameDayBooking }))} label="Permitir agendamento com esta Entidade e outra Entidade na mesma data" />
                      <p className="px-2 text-[11px] font-semibold text-slate-600">Desativado por padrão. Quando habilitado, permite dois agendamentos da mesma pessoa no dia, desde que sejam com Entidades diferentes e pelo menos uma delas tenha esta permissão. Nunca permite repetir a mesma Entidade, nem fazer um terceiro agendamento na data.</p>
                            </section>}
                            {entityEditorSection === "dias" && <section>                      <section className="rounded-xl border border-[#123D2C]/10 bg-[#F7FAF2] p-2.5">
                        <h3 className="text-sm font-black text-[#123D2C]">Dias de atendimento</h3>
                        <div className="mt-3 grid gap-2">
                          <EntityOccurrencePicker label="Segunda-feira" values={editEntity.mondayOccurrences} onToggle={(occurrence) => toggleEntityOccurrence("mondayOccurrences", occurrence)} />
                          <label className="grid gap-1 text-xs font-black">Ordem de exibição — segunda-feira (0 a 9999)
                            <input type="number" min={0} max={9999} required value={editEntity.displayOrderMonday} onChange={(event) => setEditEntity((current) => ({ ...current, displayOrderMonday: event.target.value }))} className="rounded-lg border bg-white p-2" />
                          </label>
                          <EntityOccurrencePicker label="Terça-feira" values={editEntity.tuesdayOccurrences} onToggle={(occurrence) => toggleEntityOccurrence("tuesdayOccurrences", occurrence)} />
                          <label className="grid gap-1 text-xs font-black">Ordem de exibição — terça-feira (0 a 9999)
                            <input type="number" min={0} max={9999} required value={editEntity.displayOrderTuesday} onChange={(event) => setEditEntity((current) => ({ ...current, displayOrderTuesday: event.target.value }))} className="rounded-lg border bg-white p-2" />
                          </label>
                          <p className="text-[11px] font-semibold leading-4 text-slate-500">Marque as ocorrências do mês. Salvar substitui o calendário do piloto desta Entidade.</p>
                        </div>
                      </section>
                            </section>}
                            {entityEditorSection === "indisponibilidades" && <section>                      {editEntity.entityId && (
                        <section className="mt-1 rounded-xl border border-amber-200 bg-amber-50 p-3">
                          <h3 className="text-sm font-black text-amber-950">Indisponibilidades</h3>
                          <div className="mt-3 grid gap-2">
                          <label className="grid gap-1 text-xs font-black text-amber-950">
                            Data prevista da Entidade
                            <select value={eligiblePilotExceptionDates(editEntity.mondayOccurrences, editEntity.tuesdayOccurrences, todaySaoPaulo()).includes(entityExceptionDate) ? entityExceptionDate : ""} onChange={(event) => setEntityExceptionDate(event.target.value)} className="w-full rounded-lg border border-amber-200 bg-white p-2">
                              <option value="">Sem nova indisponibilidade</option>
                              {eligiblePilotExceptionDates(editEntity.mondayOccurrences, editEntity.tuesdayOccurrences, todaySaoPaulo()).map((date) => <option key={date} value={date}>{date.split("-").reverse().join("/")}</option>)}
                            </select>
                          </label>
                          <label className="grid gap-1 text-xs font-black text-amber-950">Motivo da nova indisponibilidade
                            <input value={entityExceptionReason} onChange={(event) => setEntityExceptionReason(event.target.value)} placeholder="Preencha somente se desejar bloquear a data" className="rounded-lg border border-amber-200 bg-white p-2" />
                          </label>
                          <p className="text-xs font-semibold text-amber-900">Se ja existirem atendimentos na data, o sistema impedira o bloqueio. Primeiro abra o Acolhimento da data e use a troca de Entidade em massa para confirmar a realocacao e avisar os Consulentes; depois volte aqui e salve a indisponibilidade.</p>
                          {entityExceptions.filter((exception) => exception.date >= todaySaoPaulo()).map((exception) => (
                            <div key={exception.id} className="flex items-center justify-between gap-2 rounded-lg bg-white p-2 text-xs text-amber-950">
                              <span>{exception.date.split("-").reverse().join("/")} — {exception.reason || "Sem motivo"}</span>
                              <div className="flex gap-2">
                                <button type="button" disabled={saving} onClick={() => { setEntityExceptionDate(exception.date); setEntityExceptionReason(exception.reason); }} className="font-black text-amber-900">Editar</button>
                                <button type="button" disabled={saving} onClick={() => void removeEntityException(exception.id)} className="font-black text-red-700">Reativar</button>
                              </div>
                            </div>
                          ))}
                          </div>
                        </section>
                      )}
                            </section>}
                            {entityEditorSection === "extraordinario" && <section>                      {editEntity.entityId && (
                        <section className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
                          <h3 className="text-sm font-black text-[#123D2C]">Atendimento extraordinário</h3>
                          <p className="mt-2 text-xs text-[#123D2C]">Somente segundas ou terças-feiras. Não modifica a escala mensal.</p>
                          <label className="mt-2 grid gap-1 text-xs font-black">Data<select value={extraordinaryDate} onChange={(event) => setExtraordinaryDate(event.target.value)} className="min-w-0 rounded-lg border p-2"><option value="">{extraordinaryEligibleDates.length ? "Selecione uma data fora da escala" : "Nenhuma data elegível"}</option>{extraordinaryEligibleDates.map((item) => <option key={item.date} value={item.date}>{item.label}</option>)}</select></label>
                          <label className="mt-2 grid gap-1 text-xs font-black">Vagas<input type="number" min={1} max={200} value={extraordinaryCapacity} onChange={(event) => setExtraordinaryCapacity(event.target.value)} className="rounded-lg border p-2" /></label>
                          <button type="button" disabled={saving || !extraordinaryDate} onClick={() => void saveExtraordinaryDate()} className="mt-2 rounded-lg bg-[#123D2C] px-4 py-2 text-xs font-black text-white disabled:opacity-50">Adicionar data excepcional</button>
                          {extraordinaryDates.map((special) => <div key={special.id} className="mt-2 flex items-center justify-between gap-2 rounded-lg bg-white p-2 text-xs"><span>{special.starts_on.split("-").reverse().join("/")} · {special.capacity ?? "—"} vagas</span><button type="button" disabled={saving} onClick={() => void deleteExtraordinaryDate(special.starts_on)} className="font-black text-red-700">Remover</button></div>)}
                        </section>
                      )}
                            </section>}
                            <p className="mt-3 text-xs font-semibold text-slate-600">As opções de cadastro são gravadas ao clicar em Salvar Entidade na tela anterior. Datas extraordinárias e reativações são ações imediatas.</p>
                            <button type="button" onClick={() => setEntityEditorSection(null)} className="mt-3 w-full rounded-xl bg-[#123D2C] p-3 font-black text-white">Concluir edição</button>
                          </div>
                        </div>
                      )}
                      <div className="grid grid-cols-2 gap-2">
                        <button type="button" disabled={saving} onClick={closeEntityEditor} className="rounded-xl bg-white px-4 py-2.5 font-black text-[#123D2C] ring-1 ring-[#123D2C]/15">Voltar à lista</button>
                        <button disabled={saving} className="rounded-xl bg-[#123D2C] px-4 py-2.5 font-black text-white">{editEntity.entityId ? "Salvar Entidade" : "Cadastrar Entidade"}</button>
                      </div>
                    </form>
                  )}
                </section>
              )}
            </div>
          )}

          {modal === "configuracoes" && settingsDraft && (
            <form onSubmit={saveSettings} className="grid gap-3">
              {!settingsSection ? (
                <div className="grid grid-cols-2 gap-1.5 sm:gap-2">
                  {[
                    ["minha-triagem", "Minha Triagem, Encaminhamento e vínculos", "Exibição e paginação pessoais"],
                    ["ordem", "Ordem dos agendamentos e exibição", "Agendamento, chegada, Entidade e Caderno"],
                    ["confirmacao", "Prazo de confirmação", `Limite atual: ${settingsDraft.confirmationCutoff}`],
                    ["chegada", "Registro de chegada", "Regra do botão Chegou"],
                    ["visualizacao", "Visualização", "Paginação da Triagem e Encaminhamento"],
                    ["lembretes", "Lembretes e confirmações", `Antecedência: ${settingsDraft.reminderOffsets || "não definida"} h`],
                    ["envios", "Dias dos envios automáticos", "Escolha os dias da semana"],
                    ["entrada", "Ao entrar no sistema", "Abertura automática do Acolhimento"],
                    ["resumo", "Receber resumo de agendamentos", "Canais e ordenação"],
                    ["avisos", "Avisos operacionais pelo WhatsApp", "Cavalinhos e Recepção"],
                    ["diagnostico", "Diagnóstico dos envios automáticos", "Simulação segura, escala e destinatários por data"],
                  ].map(([key, title, subtitle]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => key === "diagnostico" ? setModal("diagnostico") : setSettingsSection(key)}
                      className="flex min-h-[68px] items-center justify-between gap-1.5 rounded-xl bg-[#F7FAF2] px-2.5 py-2 text-left ring-1 ring-[#123D2C]/10 sm:min-h-[76px] sm:gap-3 sm:rounded-2xl sm:p-3"
                    >
                      <span className="min-w-0">
                        <strong className="block text-xs leading-4 text-[#123D2C] sm:text-sm">{title}</strong>
                        <span className="mt-0.5 block text-[10px] font-semibold leading-3 text-slate-500 sm:text-xs sm:leading-4">
                          {subtitle} · TOQUE PARA ABRIR
                        </span>
                      </span>
                      <span className="shrink-0 text-lg font-black text-[#2F6B43] sm:text-xl">›</span>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="grid gap-3">

                  {settingsSection === "ordem" && <label className="grid gap-1 text-sm font-black text-[#123D2C]">Ordem dos atendimentos<select value={settingsDraft.serviceOrderMode} onChange={(event) => setSettingsDraft((current) => current ? { ...current, serviceOrderMode: event.target.value as "booking" | "arrival" } : current)} className="rounded-xl border border-[#123D2C]/15 p-3"><option value="booking">Ordem de agendamento</option><option value="arrival">Ordem de chegada</option></select></label>}

                  {settingsSection === "ordem" && (
                    <section className="rounded-2xl bg-[#F7FAF2] p-3 ring-1 ring-[#123D2C]/10">
                      <p className="font-black text-[#123D2C]">Ordem de exibição na Triagem</p>
                      <label className="mt-2 grid gap-1 text-sm font-black text-[#123D2C]">
                        Exibir Consulentes nas visões Entidade e Caderno por
                        <select
                          value={settingsDraft.triageDisplayOrder}
                          onChange={(event) => setSettingsDraft((current) => current ? {
                            ...current,
                            triageDisplayOrder: event.target.value as TriageDisplayOrder,
                          } : current)}
                          className="rounded-xl border border-[#123D2C]/15 bg-white p-3"
                        >
                          <option value="booking">Ordem de Agendamento</option>
                          <option value="alphabetical">Ordem Alfabética</option>
                        </select>
                      </label>
                      <p className="mt-2 text-xs font-semibold leading-5 text-slate-500">
                        Esta opção altera somente a ordem visual nas abas Entidade e Caderno.
                        A ordem de agendamento gravada e a ordem de chegada continuam inalteradas.
                      </p>
                    </section>
                  )}

                  {settingsSection === "ordem" && (
                    <section className="rounded-xl bg-white p-3 ring-1 ring-[#123D2C]/10">
                      <label className="grid gap-1 text-sm font-black text-[#123D2C]">Ordenação das Entidades (preferência individual da Recepção)
                        <select value={settingsDraft.entityOrderMode} onChange={(event) => setSettingsDraft((current) => current ? { ...current, entityOrderMode: event.target.value as "alphabetical" | "custom" } : current)} className="rounded-xl border border-[#123D2C]/15 p-3">
                          <option value="alphabetical">Ordem alfabética</option>
                          <option value="custom">Ordem definida no cadastro da Entidade</option>
                        </select>
                      </label>
                      <p className="mt-1 text-xs text-slate-600">A preferência fica vinculada ao seu cadastro; não modifica a ordem salva por outras pessoas.</p>
                    </section>
                  )}

                  {settingsSection === "confirmacao" && <section className="rounded-2xl bg-[#F7FAF2] p-3 ring-1 ring-[#123D2C]/10"><p className="font-black text-[#123D2C]">Prazo de confirmação</p><label className="mt-2 grid gap-1 text-sm font-black text-[#123D2C]">Horário-limite no dia do atendimento<input type="time" value={settingsDraft.confirmationCutoff} onChange={(event) => setSettingsDraft((current) => current ? { ...current, confirmationCutoff: event.target.value } : current)} className="rounded-xl border border-[#123D2C]/15 bg-white p-3" required /></label><p className="mt-2 text-xs font-semibold leading-5 text-slate-500">Este horário limita a confirmação do Consulente. A Recepção continua podendo criar novos agendamentos depois dele.</p><div className="mt-3"><Toggle checked={settingsDraft.autoCancelExpiredConfirmations} onChange={(checked) => setSettingsDraft((current) => current ? { ...current, autoCancelExpiredConfirmations: checked } : current)} label="Cancelar automaticamente agendamentos não confirmados após o prazo" /></div></section>}

                  {settingsSection === "chegada" && <section className="rounded-2xl bg-[#F7FAF2] p-3 ring-1 ring-[#123D2C]/10"><p className="font-black text-[#123D2C]">Registro de chegada</p><div className="mt-2"><Toggle checked={settingsDraft.enforceArrivalWindow} onChange={(checked) => setSettingsDraft((current) => current ? { ...current, enforceArrivalWindow: checked } : current)} label="Restringir o botão ‘Chegou’ ao dia e horário previstos" /></div></section>}

                  {settingsSection==="minha-triagem" && <section className="grid gap-3 rounded-xl bg-[#F7FAF2] p-3">
                    <strong>Preferências do meu acesso</strong>
                    <Toggle checked={settingsDraft.showViews} onChange={checked=>setSettingsDraft({...settingsDraft,showViews:checked})} label="Exibir Entidade, Consulente e Caderno"/>
                    <small>Com os botões ocultos, a Triagem abre no Caderno.</small>
                    <Toggle checked={settingsDraft.showLetters} onChange={checked=>setSettingsDraft({...settingsDraft,showLetters:checked})} label="Triagem — Exibir Todos e filtros por iniciais"/>
                    <Toggle checked={settingsDraft.showForwardingLetters} onChange={checked=>setSettingsDraft({...settingsDraft,showForwardingLetters:checked})} label="Encaminhamento — Exibir Todos e filtros por iniciais"/>
                    <Toggle checked={settingsDraft.paginateLinks} onChange={checked=>setSettingsDraft({...settingsDraft,paginateLinks:checked})} label="Paginar Vincular Consulentes"/>
                    {settingsDraft.paginateLinks && <label className="flex flex-wrap items-center justify-between gap-2 text-sm font-semibold">Pessoas por página (1 a 100)
                      <input className="w-20 rounded-lg border bg-white p-2" type="number" min={1} max={100} step={1} required value={settingsDraft.linkPageSize||""}
                        onChange={e=>setSettingsDraft({...settingsDraft,linkPageSize:Number(e.target.value)})}/>
                    </label>}
                  </section>}
                  {settingsSection === "visualizacao" && <section className="rounded-2xl bg-[#F7FAF2] p-3 ring-1 ring-[#123D2C]/10"><p className="font-black text-[#123D2C]">Visualização</p><div className="mt-2 grid gap-2"><Toggle checked={settingsDraft.triageEntityPaginationEnabled} onChange={(checked) => setSettingsDraft((current) => current ? { ...current, triageEntityPaginationEnabled: checked } : current)} label="Paginar a visão Entidade da Triagem" /><Toggle checked={settingsDraft.triageConsulentePaginationEnabled} onChange={(checked) => setSettingsDraft((current) => current ? { ...current, triageConsulentePaginationEnabled: checked } : current)} label="Paginar a visão Consulente da Triagem" /><Toggle checked={settingsDraft.triageCadernoPaginationEnabled} onChange={(checked) => setSettingsDraft((current) => current ? { ...current, triageCadernoPaginationEnabled: checked } : current)} label="Paginar a visão Caderno da Triagem" /><Toggle checked={settingsDraft.forwardingPaginationEnabled} onChange={(checked) => setSettingsDraft((current) => current ? { ...current, forwardingPaginationEnabled: checked } : current)} label="Paginar a tela Encaminhamento" /></div><p className="mt-2 text-xs font-semibold leading-5 text-slate-500">Quando a paginação estiver desativada, todos os atendimentos do filtro atual aparecem em uma única rolagem.</p></section>}

                  {settingsSection === "lembretes" && <section className="rounded-2xl bg-[#F7FAF2] p-3 ring-1 ring-[#123D2C]/10"><p className="font-black text-[#123D2C]">Lembretes e confirmações</p><label className="mt-2 grid gap-1 text-sm font-black text-[#123D2C]">Antecedência em horas<input value={settingsDraft.reminderOffsets} onChange={(event) => setSettingsDraft((current) => current ? { ...current, reminderOffsets: event.target.value } : current)} className="rounded-xl border border-[#123D2C]/15 p-3" placeholder="Ex.: 68, 24, 4" /></label><p className="mt-2 text-xs font-semibold leading-5 text-slate-500">A antecedência é calculada a partir do início do atendimento ({payload.settings.appointmentTime}). Como o scheduler gratuito executa uma vez ao dia, cada limiar pendente é enviado na primeira execução diária em que entrar na janela, sem duplicidade.</p></section>}

                  {settingsSection === "envios" && <section className="rounded-2xl bg-[#F7FAF2] p-3 ring-1 ring-[#123D2C]/10"><p className="font-black text-[#123D2C]">Dias dos envios automáticos</p><p className="mt-1 text-xs font-semibold leading-5 text-slate-500">Escolha em quais dias da semana a execução diária poderá enviar lembretes e avisos.</p><div className="mt-3 flex flex-wrap gap-2"><button type="button" onClick={() => setSettingsDraft((current) => current ? { ...current, automaticDispatchWeekdays: [0,1,2,3,4,5,6] } : current)} className="rounded-lg bg-[#E9F2E7] px-3 py-2 text-xs font-black text-[#123D2C]">Selecionar tudo</button><button type="button" onClick={() => setSettingsDraft((current) => current ? { ...current, automaticDispatchWeekdays: [] } : current)} className="rounded-lg bg-white px-3 py-2 text-xs font-black text-[#123D2C] ring-1 ring-[#123D2C]/15">Deselecionar tudo</button></div><div className="mt-3 grid grid-cols-2 gap-2">{[[0,"Domingo"],[1,"Segunda"],[2,"Terça"],[3,"Quarta"],[4,"Quinta"],[5,"Sexta"],[6,"Sábado"]].map(([value,label]) => { const day=Number(value); const checked=settingsDraft.automaticDispatchWeekdays.includes(day); return <label key={day} className="flex items-center gap-2 rounded-xl bg-white p-3 text-sm font-bold text-[#123D2C] ring-1 ring-[#123D2C]/10"><input type="checkbox" checked={checked} onChange={(event) => setSettingsDraft((current) => current ? { ...current, automaticDispatchWeekdays: event.target.checked ? Array.from(new Set([...current.automaticDispatchWeekdays, day])).sort((a,b)=>a-b) : current.automaticDispatchWeekdays.filter((item)=>item!==day) } : current)} />{String(label)}</label>; })}</div></section>}

                  {settingsSection === "entrada" && <section className="rounded-2xl bg-[#F7FAF2] p-3 ring-1 ring-[#123D2C]/10"><p className="font-black text-[#123D2C]">Ao entrar no sistema</p><div className="mt-2"><Toggle checked={settingsDraft.openAcolhimentoOnLogin} onChange={(checked) => setSettingsDraft((current) => current ? { ...current, openAcolhimentoOnLogin: checked } : current)} label="Abrir Acolhimento automaticamente na próxima data de atendimento" /></div><p className="mt-2 text-xs font-semibold leading-5 text-slate-500">Esta preferência é pessoal para cada integrante da Recepção.</p></section>}

                  {settingsSection === "resumo" && <section className="rounded-2xl bg-[#F7FAF2] p-3 ring-1 ring-[#123D2C]/10"><p className="font-black text-[#123D2C]">Receber resumo agendamentos</p><div className="mt-2 grid grid-cols-2 gap-2"><Toggle checked={settingsDraft.summaryEmail} onChange={(checked) => setSettingsDraft((current) => current ? { ...current, summaryEmail: checked } : current)} label="E-mail" /><Toggle checked={settingsDraft.summaryWhatsapp} onChange={(checked) => setSettingsDraft((current) => current ? { ...current, summaryWhatsapp: checked } : current)} label="WhatsApp" /></div><div className="mt-3 grid grid-cols-2 gap-2">{([
                      ["novo", "Novo agendamento"], ["vinculo", "Solicitação de vínculo"], ["troca", "Troca de Entidade"],
                      ["reagendamento", "Reagendamento"], ["cancelamento", "Cancelamento"]
                    ] as const).map(([key, label]) => <button key={key} type="button" onClick={() => setSettingsSection("aviso-" + key)} className="rounded-xl bg-white p-3 text-sm font-black text-[#123D2C] ring-1 ring-[#123D2C]/15">{label}</button>)}</div><p className="mt-3 text-xs font-black uppercase tracking-[0.12em] text-[#2F6B43]">Ordenação</p><select value={settingsDraft.summaryViewMode === "both" ? "entity_day" : settingsDraft.summaryViewMode} onChange={(event) => setSettingsDraft((current) => current ? { ...current, summaryViewMode: event.target.value as ViewMode } : current)} className="mt-1 w-full rounded-xl border border-[#123D2C]/15 p-3"><option value="entity_day">Entidade</option><option value="day_entity">Dia</option></select></section>}


                  {settingsSection === "aviso-novo" && <section className="rounded-2xl bg-[#F7FAF2] p-3 ring-1 ring-[#123D2C]/10"><p className="font-black text-[#123D2C]">Novo agendamento</p><div className="mt-2 grid grid-cols-2 gap-2"><Toggle checked={settingsDraft.newBookingEmail} onChange={(v) => setSettingsDraft((p) => p ? { ...p, newBookingEmail: v } : p)} label="E-mail" /><Toggle checked={settingsDraft.newBookingWhatsapp} onChange={(v) => setSettingsDraft((p) => p ? { ...p, newBookingWhatsapp: v } : p)} label="WhatsApp" /></div><button type="button" onClick={() => setSettingsSection("resumo")} className="mt-3 w-full rounded-xl bg-white p-2 font-bold text-[#123D2C]">Voltar aos avisos</button></section>}
                  {settingsSection === "aviso-vinculo" && <section className="rounded-2xl bg-[#F7FAF2] p-3 ring-1 ring-[#123D2C]/10"><p className="font-black text-[#123D2C]">Solicitação de vínculo</p><div className="mt-2 grid grid-cols-2 gap-2"><Toggle checked={settingsDraft.linkRequestEmail} onChange={(v) => setSettingsDraft((p) => p ? { ...p, linkRequestEmail: v } : p)} label="E-mail" /><Toggle checked={settingsDraft.linkRequestWhatsapp} onChange={(v) => setSettingsDraft((p) => p ? { ...p, linkRequestWhatsapp: v } : p)} label="WhatsApp" /></div><button type="button" onClick={() => setSettingsSection("resumo")} className="mt-3 w-full rounded-xl bg-white p-2 font-bold text-[#123D2C]">Voltar aos avisos</button></section>}
                  {settingsSection === "aviso-troca" && <section className="rounded-2xl bg-[#F7FAF2] p-3 ring-1 ring-[#123D2C]/10"><p className="font-black text-[#123D2C]">Troca de Entidade</p><div className="mt-2 grid grid-cols-2 gap-2"><Toggle checked={settingsDraft.entityChangeEmail} onChange={(v) => setSettingsDraft((p) => p ? { ...p, entityChangeEmail: v } : p)} label="E-mail" /><Toggle checked={settingsDraft.entityChangeWhatsapp} onChange={(v) => setSettingsDraft((p) => p ? { ...p, entityChangeWhatsapp: v } : p)} label="WhatsApp" /></div><button type="button" onClick={() => setSettingsSection("resumo")} className="mt-3 w-full rounded-xl bg-white p-2 font-bold text-[#123D2C]">Voltar aos avisos</button></section>}
                  {settingsSection === "aviso-reagendamento" && <section className="rounded-2xl bg-[#F7FAF2] p-3 ring-1 ring-[#123D2C]/10"><p className="font-black text-[#123D2C]">Reagendamento</p><div className="mt-2 grid grid-cols-2 gap-2"><Toggle checked={settingsDraft.rescheduleEmail} onChange={(v) => setSettingsDraft((p) => p ? { ...p, rescheduleEmail: v } : p)} label="E-mail" /><Toggle checked={settingsDraft.rescheduleWhatsapp} onChange={(v) => setSettingsDraft((p) => p ? { ...p, rescheduleWhatsapp: v } : p)} label="WhatsApp" /></div><button type="button" onClick={() => setSettingsSection("resumo")} className="mt-3 w-full rounded-xl bg-white p-2 font-bold text-[#123D2C]">Voltar aos avisos</button></section>}
                  {settingsSection === "aviso-cancelamento" && <section className="rounded-2xl bg-[#F7FAF2] p-3 ring-1 ring-[#123D2C]/10"><p className="font-black text-[#123D2C]">Cancelamento</p><div className="mt-2 grid grid-cols-2 gap-2"><Toggle checked={settingsDraft.cancellationEmail} onChange={(v) => setSettingsDraft((p) => p ? { ...p, cancellationEmail: v } : p)} label="E-mail" /><Toggle checked={settingsDraft.cancellationWhatsapp} onChange={(v) => setSettingsDraft((p) => p ? { ...p, cancellationWhatsapp: v } : p)} label="WhatsApp" /></div><button type="button" onClick={() => setSettingsSection("resumo")} className="mt-3 w-full rounded-xl bg-white p-2 font-bold text-[#123D2C]">Voltar aos avisos</button></section>}
                  {settingsSection === "avisos" && <section className="rounded-2xl bg-[#F7FAF2] p-3 ring-1 ring-[#123D2C]/10"><p className="font-black text-[#123D2C]">Avisos operacionais pelo WhatsApp</p><div className="mt-3 rounded-xl bg-white p-3 text-sm ring-1 ring-[#123D2C]/10"><p className="font-black text-[#123D2C]">Lembretes dos Consulentes</p></div><div className="mt-3"><Toggle checked={settingsDraft.cavalinhoDailyWhatsappEnabled} onChange={(checked) => { setSettingsDraft((current) => current ? { ...current, cavalinhoDailyWhatsappEnabled: checked } : current); if (checked) { setCavalinhoPickerPage(1); setShowCavalinhoPicker(true); } }} label="Enviar aos Cavalinhos a lista dos próprios Consulentes" /></div><button type="button" onClick={() => { setCavalinhoPickerPage(1); setShowCavalinhoPicker(true); }} className="mt-3 w-full rounded-xl bg-white px-3 py-2 text-sm font-black text-[#123D2C] ring-1 ring-[#123D2C]/15">Selecionar Entidades/Cavalinhos ({settingsDraft.cavalinhoNoticeEntityIds.length})</button><label className="mt-3 grid gap-1 text-sm font-black text-[#123D2C]">Horário do envio aos Cavalinhos<input type="time" value={settingsDraft.cavalinhoDailyWhatsappTime} onChange={(event) => setSettingsDraft((current) => current ? { ...current, cavalinhoDailyWhatsappTime: event.target.value } : current)} className="rounded-xl border border-[#123D2C]/15 bg-white p-3" /></label><div className="mt-4"><Toggle checked={settingsDraft.receptionDailyWhatsappEnabled} onChange={(checked) => setSettingsDraft((current) => current ? { ...current, receptionDailyWhatsappEnabled: checked } : current)} label="Enviar à Recepção o resumo por Entidade/Cavalinho" /></div><label className="mt-2 grid gap-1 text-sm font-black text-[#123D2C]">Horário do envio à Recepção<input type="time" value={settingsDraft.receptionDailyWhatsappTime} onChange={(event) => setSettingsDraft((current) => current ? { ...current, receptionDailyWhatsappTime: event.target.value } : current)} className="rounded-xl border border-[#123D2C]/15 bg-white p-3" /></label></section>}
                </div>
              )}
              {settingsSection && (
                <button disabled={saving || (!(settingsSection === "minha-triagem" || settingsSection === "resumo" || settingsSection?.startsWith("aviso-")) && settingsDraft.automaticDispatchWeekdays.length === 0)} className="rounded-xl bg-[#123D2C] px-4 py-3 font-black text-white disabled:opacity-50">
                  {saving ? "Salvando..." : "Salvar configurações"}
                </button>
              )}
            </form>
          )}

          {modal === "ajuda" && (
            <div className="grid gap-2 text-[13px] font-semibold leading-5 text-slate-700 sm:text-sm">
              <Info title="Agendamento">A Recepção localiza ou cadastra o Consulente, cria a reserva por Data ou Entidade.</Info>
              <Info title="Confirmação">O Consulente pode confirmar pelo link que recebe. O prazo padrão é as {payload.settings.confirmationCutoff} no dia do atendimento.</Info>
              <Info title="Chegada">Chegada orientada: {payload.settings.arrivalWindow}. A porta fecha às {payload.settings.doorClosesAt}.</Info>
              <Info title="Ordem">O acolhimento pode ser por ordem de agendamento ou por ordem de chegada. Quando a ordem de chegada estiver ativa, use o botão “Chegou”.</Info>
              <Info title="Contato">É possível contactar pelo WhatsApp o Consulente ou Cavalinho ligado a Entidade nos agendamentos.</Info>
            </div>
          )}
        </Modal>
      )}

      {contactPopup && foundPerson && modal==="cadastros" && <Modal title="Contato para avisos" onClose={()=>setContactPopup(false)}>
        <div className="grid gap-3 text-sm">
          <strong>{foundPerson.fullName}</strong>
          <label>WhatsApp próprio com DDD<input value={editPerson.whatsapp} inputMode="tel" placeholder="Em branco se não possuir" onChange={e=>setEditPerson({...editPerson,whatsapp:e.target.value})} className="block w-full rounded-lg border p-2"/></label>
          {!editPerson.whatsapp.trim() && <>
            <label>Receber avisos por<select value={contactChoice} className="block w-full rounded-lg border p-2" onChange={e=>setContactChoice(e.target.value)}>
              <option value="auto">Automático pelo histórico ou vínculo</option>
              <option value="recepcao">Recepção TUCXA · (19) 98904-5150</option>
              {foundPerson.relatedConsulentes?.filter(r=>r.active&&r.relationshipId&&r.whatsapp).map(r=><option key={r.relatedPersonId} value={r.relatedPersonId}>{r.fullName} · {displayWhatsapp(r.whatsapp)}</option>)}
            </select></label>
            <small>Se não houver um único contato autorizado, a Recepção receberá os avisos. Para adicionar um responsável, use Vincular Consulentes.</small>
          </>}
          <label>E-mail opcional<input value={editPerson.email} type="email" className="block w-full rounded-lg border p-2" onChange={e=>setEditPerson({...editPerson,email:e.target.value})}/></label>
          <button className="rounded-xl bg-[#123D2C] p-3 font-bold text-white" onClick={()=>setContactPopup(false)}>Voltar para salvar o cadastro</button>
        </div>
      </Modal>}
      {directory && payload && <Modal title="Vincular Consulentes" onClose={()=>{if(!directoryBack.current?.()){setDirectory(null);setDirectoryOwner(null);if(directoryOwner && foundPerson?.id===directoryOwner.id)void selectPerson(foundPerson);}}}>
        <LinkDirectory key={directoryOwner?.id||"directory"} initialOwner={directoryOwner} initialLinks={directoryLinks} back={directoryBack} onRequests={()=>void loadPendingLinkRequests()} size={payload.receptionPreferences.linkPageSize??10} initial={directory} paginate={payload.receptionPreferences.paginateLinks!==false} entities={activeEntityCatalog} post={postPilot}/>
      </Modal>}
      {pendingLinksOpen && (
        <Modal title="Solicitações de vínculo à Recepção" onClose={() => setPendingLinksOpen(false)}>
          <div className="grid gap-2">
            {pendingLinksLoading && <p className="text-sm">Carregando solicitações...</p>}
            {!pendingLinksLoading && !pendingLinks.length && <p className="text-sm text-slate-600">Nenhuma solicitação pendente.</p>}
            {pendingLinks.map((item) => <div key={item.id} className="grid gap-2 rounded-xl bg-[#F7FAF2] p-3 text-sm ring-1 ring-[#123D2C]/10">
              <strong>{item.requested_name}</strong>
              <p>WhatsApp: {item.requested_whatsapp || "Sem WhatsApp"}</p>
              <p>Relação: {item.relationship} · Primeira vez: {item.first_time ? "Sim" : "Não"}</p>
              {!item.first_time && <p>Entidade habitual: {item.usual_entity || "Não informada"}</p>}
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => void openLinkRequestOwner(item.requester_person_id)} className="rounded-lg bg-[#123D2C] px-3 py-2 text-xs font-black text-white">Abrir cadastro do responsável</button>
                <button type="button" disabled={saving} onClick={() => void resolvePendingRequest(item.id, "resolved")} className="rounded-lg border px-3 py-2 text-xs font-black">Marcar resolvida</button>
                <button type="button" disabled={saving} onClick={() => void resolvePendingRequest(item.id, "rejected")} className="rounded-lg border border-red-200 px-3 py-2 text-xs font-black text-red-800">Recusar</button>
              </div>
            </div>)}
            <p className="text-xs text-slate-600">Confira a identidade e registre o vínculo no cadastro antes de marcar a solicitação resolvida.</p>
          </div>
        </Modal>
      )}

      {editingLinked && payload && <Modal title="Agendamento da pessoa vinculada" onClose={()=>setEditingLinked(null)}>
        <div className="grid gap-3 text-sm">
          <strong>{editingLinked.fullName} · {editingLinked.relationship}</strong>
          <p>{editingLinked.whatsapp?displayWhatsapp(editingLinked.whatsapp):"Contato pelo responsável"}</p>
          <label>Data do atendimento<select value={linkedDate} className="block w-full rounded-lg border p-2"
            onChange={e=>void editLinkedDate(editingLinked,e.target.value,linkedEntity||editingLinked.defaultEntityId||entityId)}>
            {groupedDateOptions(payload.dates.map((item) => ({ date: item.date, label: operationalServiceDateLabel(item.date) })))}
          </select></label>
          {dayNotice && <p role="status">{dayNotice}</p>}
          {!!dayPrior.length && !dayConflict && <p className="rounded-xl bg-amber-50 p-2">Já agendado com {dayPrior.map(e=>e.name).join(" e ")}. {dayPrior.length>=2?"Limite de dois atendimentos atingido. Escolha outra data.":dayPrior[0].allows?"Escolha outra entidade.":"Somente outra entidade que permita combinar atendimentos."}</p>}
          <label>Entidade<select className="block w-full min-w-0 rounded-lg border p-2" value={linkedEntity} onChange={e=>setLinkedEntity(e.target.value)}>
            <option value="">Escolha a entidade</option>
            {dayOptions.map(e=><option value={e.id} key={e.id}>{bookingLabel(e.id)} · {e.available} vaga(s){e.allows?" · permite combinar":""}</option>)}
          </select></label>
          {dayConflict && <p role="alert" className="rounded-lg bg-red-50 p-3 text-red-900">{dayConflict}</p>}
          {dayChoice && dayChoice.available<1 && !dayConflict && <p>Sem vaga regular. Excedente somente em agendamento individual autorizado.</p>}
          {editingLinked.defaultEntityName && <p>Entidade habitual: {editingLinked.defaultEntityName}</p>}
          <button type="button" disabled={!dayChoice||!!dayConflict||!!dayNotice||(dayChoice.available<1&&!canAuthorizeExcess)} className="rounded-xl bg-[#123D2C] p-3 font-bold text-white disabled:opacity-40" onClick={()=>{
            setLinkedChoices(current=>({...current,[editingLinked.relatedPersonId]:{entityId:linkedEntity,date:linkedDate}}));setEditingLinked(null);
          }}>Incluir no resumo</button>
        </div>
      </Modal>}
      {review && payload && foundPerson && <Modal title="Resumo dos agendamentos" onClose={()=>setReview(false)}>
        <div className="grid gap-3 text-sm">
          <strong>{selection.length} agendamento(s)</strong>
          {selection.map(item=><div className="rounded-lg bg-[#F7FAF2] p-3" key={item.personId}><strong>{item.name}</strong><p>{shortDate(item.date)} · {bookingLabel(item.entityId)}</p></div>)}
          {notes && <p className="break-words">Observação para as reservas: {notes}</p>}
          {selection.length>1 && <small>Vagas regulares. Para autorizar excedente, agende individualmente.</small>}
          <button type="button" className="rounded-xl bg-[#123D2C] p-3 font-bold text-white" disabled={saving||loading||!selection.length} onClick={()=>void confirmSelection()}>Confirmar agendamento</button>
          <button type="button" onClick={()=>setReview(false)}>Revisar seleção</button>
        </div>
      </Modal>}

      {linkedEditorOpen && !linkedFormPopupOpen && !linkedWhatsappListOpen && foundPerson && (
        <Modal title="Pessoas vinculadas a este cadastro" onClose={() => { setLinkedEditorOpen(false); setLinkedWhatsappListOpen(false); }}>
          <div className="grid gap-3">
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => { setLinkedMode("whatsapp"); setLinkedWhatsappListOpen(true); setLinkedLookupCompleted(false); }}
                className="rounded-xl bg-[#123D2C] p-3 text-left text-sm font-black text-white">Pessoa com WhatsApp<span className="block text-[10px]">TOQUE PARA ABRIR</span></button>
              <button type="button" onClick={() => { setLinkedMode("sem-whatsapp"); setLinkedForm({ relationshipId: "", relatedPersonId: "", fullName: "", whatsapp: "", relationship: "" }); setLinkedFormPopupOpen(true); }}
                className="rounded-xl bg-[#E9F2E7] p-3 text-left text-sm font-black text-[#123D2C]">Pessoa sem WhatsApp<span className="block text-[10px]">TOQUE PARA ABRIR</span></button>
            </div>

          </div>
        </Modal>
      )}

      {linkedEditorOpen && linkedWhatsappListOpen && !linkedFormPopupOpen && foundPerson && (
        <Modal title="Pessoas vinculadas — WhatsApp" onClose={() => setLinkedWhatsappListOpen(false)}>
          <div className="grid min-w-0 gap-3">
            <div className="grid gap-2 rounded-xl bg-[#F7FAF2] p-3 ring-1 ring-[#123D2C]/10">
              <p className="text-sm font-black text-[#123D2C]">Pessoas cadastradas</p>
              {(foundPerson.relatedConsulentes || []).filter((p) => Boolean(p.relationshipId) && p.relatedPersonId !== foundPerson.id).map((p) => (
                <div key={p.relationshipId} className="rounded-xl bg-white p-3 ring-1 ring-[#123D2C]/10">
                  <p className="font-black text-[#123D2C]">{p.fullName} <span className="text-xs font-semibold">{p.active === false ? "(inativo)" : ""}</span></p>
                  <p className="text-xs text-slate-600">{p.relationship}{p.whatsapp ? ` · ${p.whatsapp}` : " · Sem WhatsApp próprio"}</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button type="button" onClick={() => startLinkedEditor(p)} className="rounded-lg border px-3 py-2 text-xs font-black">Editar</button>
                    <button type="button" disabled={saving} onClick={() => void toggleLinkedPerson(p, "set-active", p.active === false)} className="rounded-lg border px-3 py-2 text-xs font-black">{p.active === false ? "Ativar" : "Inativar"}</button>
                    <button type="button" disabled={saving} onClick={() => { if (window.confirm("Excluir definitivamente esta associação? Os agendamentos anteriores serão preservados.")) void toggleLinkedPerson(p, "delete"); }} className="rounded-lg border border-red-200 px-3 py-2 text-xs font-black text-red-800">Excluir vínculo</button>
                  </div>
                </div>
              ))}
              <p className="text-xs text-slate-500">Excluir vínculo remove a associação; os atendimentos anteriores são preservados.</p>
            </div>
            <div className="grid gap-2 rounded-xl border border-[#123D2C]/15 p-3">
              <p className="text-sm font-black text-[#123D2C]">Entidade padrão de pessoa vinculada</p>
              <label className="grid gap-1 text-xs font-black text-[#123D2C]">Escolha uma pessoa vinculada
                <select value={relatedPreferenceKey} onChange={(event) => {
                  const key = event.target.value;
                  setRelatedPreferenceKey(key);
                  const related = foundPerson.relatedConsulentes?.find((item) => relatedConsulenteKey(item) === key);
                  setRelatedPreferenceDraft({ defaultEntityId: related?.defaultEntityId || "", allowDifferentEntity: related?.allowDifferentEntity !== false });
                }} className="rounded-lg border p-3">
                  <option value="">Selecione a pessoa</option>
                  {(foundPerson.relatedConsulentes || []).filter((person) => person.active !== false && person.relatedPersonId).map((person) =>
                    <option key={relatedConsulenteKey(person)} value={relatedConsulenteKey(person)}>{person.fullName}</option>)}
                </select>
              </label>
              {selectedRelatedForPreferences && <>
                <label className="grid gap-1 text-xs font-black text-[#123D2C]">Entidade padrão
                  <select value={relatedPreferenceDraft.defaultEntityId} onChange={(event) => setRelatedPreferenceDraft((current) => ({ ...current, defaultEntityId: event.target.value }))} className="rounded-lg border p-3">
                    <option value="">Selecione a Entidade</option>
                    {(payload?.entityCatalog || []).filter((entity) => entity.active && entity.appointmentEnabled).map((entity) =>
                      <option key={entity.id} value={entity.id}>{entityWithLine(entity.name)}</option>)}
                  </select>
                </label>
                <Toggle checked={!relatedPreferenceDraft.allowDifferentEntity} onChange={(checked) => setRelatedPreferenceDraft((current) => ({ ...current, allowDifferentEntity: !checked }))} label="Limitar escolhas fora da padrão (uma, ou duas para Passe)" />
                <button type="button" disabled={saving} onClick={() => void saveRelatedConsulentePreferences()} className="rounded-xl bg-[#2F6B43] p-3 text-sm font-black text-white disabled:opacity-60">Salvar preferências da pessoa</button>
              </>}
            </div>
            <button type="button" className="w-full rounded-xl bg-[#123D2C] p-3 font-black text-white" onClick={() => {
              setLinkedMode("whatsapp");
              setLinkedForm({ relationshipId: "", relatedPersonId: "", fullName: "", whatsapp: "", relationship: "" });
              setLinkedLookupCompleted(false); setLinkedLookupFound(false); setLinkedFirstTime(null); setLinkedDefaultEntityId(""); setLinkedLookupDefaultEntity("");
              setLinkedFormPopupOpen(true);
            }}>Incluir novo vínculo</button>
          </div>
        </Modal>
      )}

      {linkedFormPopupOpen && foundPerson && (
        <Modal title={linkedForm.relationshipId ? "Editar pessoa vinculada" : linkedMode === "whatsapp" ? "Pessoa com WhatsApp" : "Pessoa sem WhatsApp"}
          onClose={() => setLinkedFormPopupOpen(false)}>
          <div className="grid min-w-0 gap-3">
            <p className="text-sm font-semibold text-[#123D2C]">{linkedForm.relationshipId ? "Atualize a associação" : "Incluir novo vínculo"}</p>
            {linkedMode === "whatsapp" && <label className="grid gap-1 text-xs font-black">WhatsApp com DDD
              <input className="w-full min-w-0 rounded-lg border p-3" inputMode="tel" value={linkedForm.whatsapp} disabled={Boolean(linkedForm.relationshipId)} onChange={(e) => {
                setLinkedForm((v) => ({ ...v, whatsapp: e.target.value, relatedPersonId: "", fullName: "" }));
                setLinkedLookupCompleted(false); setLinkedLookupFound(false); setLinkedFirstTime(null); setLinkedDefaultEntityId("");
              }} />
            </label>}
            {linkedMode === "whatsapp" && !linkedForm.relationshipId && !linkedLookupCompleted &&
              <button type="button" disabled={linkedLookupLoading} onClick={() => void lookupLinkedWhatsapp()}
                className="rounded-xl bg-[#123D2C] p-3 text-sm font-black text-white disabled:opacity-40">{linkedLookupLoading ? "Consultando..." : "Consultar WhatsApp"}</button>}
            {(linkedMode === "sem-whatsapp" || linkedForm.relationshipId || linkedLookupCompleted) && <>
              {linkedMode === "whatsapp" && linkedLookupFound && <p className="rounded-xl bg-[#E9F2E7] p-3 text-xs text-[#123D2C]">Cadastro localizado. A identidade existente será reutilizada.</p>}
              {linkedMode === "whatsapp" && linkedLookupFound && <p className="rounded-xl bg-[#F7FAF2] p-3 text-xs font-semibold">Entidade padrão: {linkedLookupDefaultEntity || "Não cadastrada"}</p>}
              <label className="grid gap-1 text-xs font-black">Nome completo
                <input className="w-full min-w-0 rounded-lg border p-3" value={linkedForm.fullName} onChange={(e) => setLinkedForm((v) => ({ ...v, fullName: e.target.value }))}
                  disabled={Boolean(linkedForm.relatedPersonId)} />
              </label>
              {linkedMode === "whatsapp" && !linkedLookupFound && !linkedForm.relationshipId && <>
                <p className="text-xs font-black text-[#123D2C]">É a primeira vez desta pessoa no TUCXA?</p>
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" onClick={() => { setLinkedFirstTime(true); setLinkedDefaultEntityId(""); }} className={`rounded-lg border p-3 text-xs font-black ${linkedFirstTime === true ? "bg-[#123D2C] text-white" : "bg-white"}`}>Sim</button>
                  <button type="button" onClick={() => setLinkedFirstTime(false)} className={`rounded-lg border p-3 text-xs font-black ${linkedFirstTime === false ? "bg-[#123D2C] text-white" : "bg-white"}`}>Não</button>
                </div>
                {linkedFirstTime === false && <label className="grid gap-1 text-xs font-black">Entidade padrão
                  <select className="w-full min-w-0 rounded-lg border bg-white p-3" value={linkedDefaultEntityId} onChange={(e) => setLinkedDefaultEntityId(e.target.value)}>
                    <option value="">Selecione a Entidade</option>
                    {(payload?.entityCatalog || []).filter((entity) => entity.active && entity.appointmentEnabled).map((entity) => <option key={entity.id} value={entity.id}>{entityWithLine(entity.name)}</option>)}
                  </select>
                </label>}
              </>}
              <label className="grid gap-1 text-xs font-black">Relação / parentesco / amizade
                <input className="w-full min-w-0 rounded-lg border p-3" value={linkedForm.relationship} onChange={(e) => setLinkedForm((v) => ({ ...v, relationship: e.target.value }))} />
              </label>
              <button type="button" disabled={saving || !linkedForm.relationship.trim() || (!linkedForm.relatedPersonId && linkedForm.fullName.trim().length < 3) ||
                (linkedMode === "whatsapp" && !linkedForm.relationshipId && (!linkedLookupCompleted || (!linkedLookupFound && (linkedFirstTime === null || (linkedFirstTime === false && !linkedDefaultEntityId)))))}
                onClick={() => void saveLinkedPerson()} className="rounded-xl bg-[#123D2C] p-3 text-sm font-black text-white disabled:opacity-50">{saving ? "Salvando..." : linkedForm.relationshipId ? "Salvar edição" : "Incluir novo vínculo"}</button>
            </>}
          </div>
        </Modal>
      )}

      {showCavalinhoPicker && settingsDraft && payload && (() => {
        const eligible = payload.entityCatalog.filter((entity) => entity.active);
        const pageSize = 4;
        const pageCount = Math.max(1, Math.ceil(eligible.length / pageSize));
        const page = Math.min(cavalinhoPickerPage, pageCount);
        const visible = eligible.slice((page - 1) * pageSize, page * pageSize);
        return (
          <Modal title="Entidades/Cavalinhos que receberão" onClose={() => setShowCavalinhoPicker(false)}>
            <div className="grid gap-3">
              <p className="rounded-xl bg-[#E9F2E7] p-3 text-xs font-semibold text-[#123D2C]">Selecione pelo menos uma Entidade/Cavalinho para manter o envio automático ativado.</p>
              <div className="grid gap-2">{visible.map((entity) => <label key={`picker-${entity.id}`} className="flex items-center gap-2 rounded-xl bg-white p-3 text-sm font-bold text-[#123D2C] ring-1 ring-[#123D2C]/10"><input type="checkbox" checked={settingsDraft.cavalinhoNoticeEntityIds.includes(entity.id)} disabled={entity.mediums.length === 0} onChange={(event) => setSettingsDraft((current) => current ? { ...current, cavalinhoNoticeEntityIds: event.target.checked ? Array.from(new Set([...current.cavalinhoNoticeEntityIds, entity.id])) : current.cavalinhoNoticeEntityIds.filter((id) => id !== entity.id) } : current)} /><span>{entity.name}{entity.mediums[0]?.name ? ` (${entity.mediums[0].name})` : ""}{entity.mediums.length === 0 ? " · sem Cavalinho associado" : ""}</span></label>)}</div>
              <div className="grid grid-cols-3 items-center gap-2"><button type="button" disabled={page <= 1} onClick={() => setCavalinhoPickerPage((current) => Math.max(1, current - 1))} className="rounded-xl bg-white px-3 py-2 text-xs font-black text-[#123D2C] ring-1 ring-[#123D2C]/15 disabled:opacity-40">Anterior</button><span className="text-center text-xs font-black text-slate-500">{page}/{pageCount}</span><button type="button" disabled={page >= pageCount} onClick={() => setCavalinhoPickerPage((current) => Math.min(pageCount, current + 1))} className="rounded-xl bg-white px-3 py-2 text-xs font-black text-[#123D2C] ring-1 ring-[#123D2C]/15 disabled:opacity-40">Próxima</button></div>
              <button type="button" disabled={settingsDraft.cavalinhoNoticeEntityIds.length === 0} onClick={() => setShowCavalinhoPicker(false)} className="rounded-xl bg-[#123D2C] px-4 py-3 font-black text-white disabled:opacity-40">Concluir seleção</button>
            </div>
          </Modal>
        );
      })()}

      {entityCalendar && (
        <Modal title={`Agendar · ${entityCalendar.entity.name}`} onClose={() => setEntityCalendar(null)}>
          <div className="grid gap-3">
            <p className="rounded-xl bg-[#E9F2E7] px-3 py-2 text-xs font-semibold leading-5 text-[#123D2C]">
              Selecione uma data. O calendário abaixo mostra somente dias em que esta Entidade atende e ainda possui vaga disponível.
            </p>
            {entityCalendarMonths.length === 0 ? (
              <p className="rounded-2xl bg-[#F7FAF2] p-4 text-center text-sm font-bold text-slate-500 ring-1 ring-[#123D2C]/10">
                Nenhuma data com vaga disponível no período.
              </p>
            ) : (
              <div className="grid gap-3">
                {entityCalendarMonths.map((group) => (
                  <section key={group.month} className="rounded-2xl bg-[#F7FAF2] p-3 ring-1 ring-[#123D2C]/10">
                    <h3 className="text-sm font-black text-[#123D2C]">{group.label}</h3>
                    <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {group.dates.map((item) => (
                        <button
                          key={item.date}
                          type="button"
                          onClick={() => void chooseEntityCalendarDate(item.date)}
                          className="rounded-xl bg-white px-3 py-3 text-left ring-1 ring-[#123D2C]/15 transition hover:-translate-y-0.5 hover:shadow"
                        >
                          <span className="block text-sm font-black text-[#123D2C]">{shortDate(item.date)}</span>
                          <span className="mt-1 block text-[11px] font-bold text-[#2F6B43]">{item.available > 0 ? `${item.available} vaga(s) disponível(is)` : "Lotada — autorização necessária"}</span>
                        </button>
                      ))}
                    </div>
                  </section>
                ))}
              </div>
            )}
          </div>
        </Modal>
      )}

      {alphabetPicker && (
        <AlphabetConsulentePopup
          letter={alphabetPicker.letter}
          people={alphabetPicker.people}
          loading={alphabetLoading}
          onClose={() => setAlphabetPicker(null)}
          onSelect={(person) => void selectAlphabetPerson(person)}
        />
      )}

      {entityAlphabetPicker && (
        <AlphabetEntityPopup
          letter={entityAlphabetPicker.letter}
          entities={entityAlphabetPicker.entities}
          onClose={() => setEntityAlphabetPicker(null)}
          onSelect={(entity) => openExistingEntityEditor(entity.id, entityAlphabetPicker.letter)}
        />
      )}

      {cancelRequest && (
        <CancelAppointmentPopup
          request={cancelRequest}
          saving={saving}
          onChangeReason={(reason) => setCancelRequest((current) => current ? { ...current, reason } : current)}
          onChangeAttachment={(attachment) => setCancelRequest((current) => current ? { ...current, attachment } : current)}
          onClose={() => !saving && setCancelRequest(null)}
          onSubmit={submitCancellation}
        />
      )}

      {entityChangeRequest && (
        <EntityChangePopup
          request={entityChangeRequest}
          options={entityChangeOptions}
          loading={entityChangeOptionsLoading}
          loadError={entityChangeOptionsError}
          saving={saving}
          onChange={(patch) => setEntityChangeRequest((current) => current ? { ...current, ...patch } : current)}
          onClose={() => {
            if (saving) return;
            ++entityChangeOptionsSequence.current;
            setEntityChangeRequest(null);
          }}
          onSubmit={submitEntityChange}
        />
      )}

      {successNotice && (
        <SuccessPopup
          title={successNotice.title}
          message={successNotice.message}
          onClose={() => setSuccessNotice(null)}
        />
      )}

      {errorNotice && (
        <ErrorPopup
          title={errorNotice.title}
          message={errorNotice.message}
          onClose={() => setErrorNotice(null)}
        />
      )}

      {bookingResult?.appointment && bookingResult.confirmation?.url && (
        <Modal title="Agendamento criado" onClose={() => setBookingResult(null)}>
          <div className="grid gap-3">
            <section className="rounded-2xl bg-[#E9F2E7] p-4 ring-1 ring-[#123D2C]/10">
              <p className="text-lg font-black text-[#123D2C]">{firstTwoPersonNames(bookingResult.appointment.personName)}</p>
              <p className="mt-1 text-sm font-semibold text-slate-700">{shortDate(bookingResult.appointment.appointmentDate)} · {bookingResult.appointment.entityName}</p>
              {bookingResult.appointment.order && <p className="mt-1 text-sm font-semibold text-slate-700">Ordem de agendamento {bookingResult.appointment.order}</p>}
              {bookingResult.confirmation.whatsapp.sent ? <p className="mt-2 text-sm font-black text-emerald-800">Confirmação enviada automaticamente pelo WhatsApp.</p> : <p className="mt-2 text-sm font-black text-amber-800">Envio automático não concluído{bookingResult.confirmation.whatsapp.error ? `: ${bookingResult.confirmation.whatsapp.error}` : "."} Verifique o celular cadastrado e acompanhe a confirmação na Gestão.</p>}
            </section>
          </div>
        </Modal>
      )}
      {ag61Dialog}
    </main>
  );
}

function AlphabetConsulentePopup({
  letter,
  people,
  loading,
  onClose,
  onSelect,
}: {
  letter: string;
  people: FoundPerson[];
  loading: boolean;
  onClose: () => void;
  onSelect: (person: FoundPerson) => void;
}) {
  const pageSize = 4;
  const [page, setPage] = useState(1);
  const pageCount = Math.max(1, Math.ceil(people.length / pageSize));
  const effectivePage = Math.min(page, pageCount);
  const pagePeople = people.slice((effectivePage - 1) * pageSize, effectivePage * pageSize);
  const displayNames = disambiguatedPersonDisplayNames(people);

  return (
    <div className="fixed inset-0 z-[290] flex items-center justify-center bg-[#10251C]/75 p-3 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label={`Consulentes com a letra ${letter}`}>
      <section className="flex max-h-[calc(100dvh-1.5rem)] w-full max-w-md flex-col overflow-hidden rounded-[2rem] bg-white shadow-2xl">
        <header className="flex min-w-0 shrink-0 items-center justify-between gap-1.5 border-b border-[#123D2C]/10 px-3 py-3 sm:px-5 sm:py-4">
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.14em] text-[#2F6B43]">Seleção alfabética</p>
            <h2 className="text-xl font-black text-[#123D2C]">Consulentes · {letter}</h2>
          </div>
          <button type="button" onClick={onClose} className="shrink-0 rounded-xl bg-[#123D2C] px-2.5 py-2 text-xs font-black text-white sm:px-4 sm:text-sm">Fechar</button>
        </header>
        <div className="min-h-0 overflow-y-auto p-4 sm:p-5">
          {loading ? (
            <p className="rounded-2xl bg-[#F7FAF2] p-4 text-center text-sm font-bold text-slate-500">Carregando cadastros...</p>
          ) : people.length === 0 ? (
            <p className="rounded-2xl bg-amber-50 p-4 text-sm font-bold text-amber-900">Nenhum Consulente ativo encontrado com esta inicial.</p>
          ) : (
            <div className="grid gap-2">
              {pagePeople.map((person) => (
                <button key={person.id} type="button" onClick={() => onSelect(person)} className="rounded-xl bg-[#F7FAF2] p-3 text-left ring-1 ring-[#123D2C]/10">
                  <span className="block font-black text-[#123D2C]">{displayNames.get(person.id) || firstTwoPersonNames(person.fullName)}</span>
                  <span className="mt-1 block text-sm font-semibold text-slate-600">{person.whatsapp ? displayWhatsapp(person.whatsapp) : "WhatsApp não informado"}</span>
                  {person.defaultEntityName && (
                    <span className="mt-1 block text-xs font-black text-[#2F6B43]">
                      Entidade padrão: {person.defaultEntityName}
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}
          {!loading && people.length > pageSize && (
            <div className="mt-3 grid grid-cols-[1fr_auto_1fr] items-center gap-2">
              <button type="button" disabled={effectivePage <= 1} onClick={() => setPage((current) => Math.max(1, current - 1))} className="rounded-xl bg-white px-3 py-2 text-sm font-black text-[#123D2C] ring-1 ring-[#123D2C]/15 disabled:opacity-40">Anterior</button>
              <span className="text-xs font-black text-slate-600">{effectivePage} / {pageCount}</span>
              <button type="button" disabled={effectivePage >= pageCount} onClick={() => setPage((current) => Math.min(pageCount, current + 1))} className="rounded-xl bg-white px-3 py-2 text-sm font-black text-[#123D2C] ring-1 ring-[#123D2C]/15 disabled:opacity-40">Próxima</button>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

function AlphabetEntityPopup({
  letter,
  entities,
  onClose,
  onSelect,
}: {
  letter: string;
  entities: EntityCatalogItem[];
  onClose: () => void;
  onSelect: (entity: EntityCatalogItem) => void;
}) {
  const pageSize = 4;
  const [page, setPage] = useState(1);
  const pageCount = Math.max(1, Math.ceil(entities.length / pageSize));
  const effectivePage = Math.min(page, pageCount);
  const pageEntities = entities.slice((effectivePage - 1) * pageSize, effectivePage * pageSize);

  return (
    <div className="fixed inset-0 z-[290] flex items-center justify-center bg-[#10251C]/75 p-3 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label={`Entidades com a letra ${letter}`}>
      <section className="flex max-h-[calc(100dvh-1.5rem)] w-full max-w-md flex-col overflow-hidden rounded-[2rem] bg-white shadow-2xl">
        <header className="flex min-w-0 shrink-0 items-start justify-between gap-1.5 border-b border-[#123D2C]/10 px-3 py-4 sm:px-5">
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.14em] text-[#2F6B43]">Seleção alfabética</p>
            <h2 className="text-xl font-black text-[#123D2C]">Entidades · {letter}</h2>
          </div>
          <button type="button" onClick={onClose} className="shrink-0 rounded-xl bg-[#123D2C] px-2.5 py-2 text-xs font-black text-white sm:px-4 sm:text-sm">Fechar</button>
        </header>
        <div className="min-h-0 overflow-y-auto p-4 sm:p-5">
          {entities.length === 0 ? (
            <p className="rounded-2xl bg-amber-50 p-4 text-sm font-bold text-amber-900">Nenhuma Entidade encontrada com esta inicial.</p>
          ) : (
            <div className="grid gap-2">
              {pageEntities.map((entity) => (
                <button key={entity.id} type="button" onClick={() => onSelect(entity)} className="rounded-xl bg-[#F7FAF2] p-3 text-left ring-1 ring-[#123D2C]/10">
                  <span className="block font-black text-[#123D2C]">{entity.name}</span>
                  <span className="mt-1 block text-sm font-semibold text-slate-600">
                    {entity.mediums[0]?.name ? `Cavalinho: ${entity.mediums[0].name}` : "Sem Cavalinho associado"}
                  </span>
                  <span className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs font-black text-[#2F6B43]">
                    <span>{entity.capacity} vaga(s) · {entity.active && entity.appointmentEnabled ? "Ativa" : "Inativa"}</span>
                    <span className="text-[10px] uppercase tracking-[0.08em] text-[#123D2C]">Clique para ver/editar</span>
                  </span>
                </button>
              ))}
            </div>
          )}
          {entities.length > pageSize && (
            <div className="mt-3 grid grid-cols-[1fr_auto_1fr] items-center gap-2">
              <button type="button" disabled={effectivePage <= 1} onClick={() => setPage((current) => Math.max(1, current - 1))} className="rounded-xl bg-white px-3 py-2 text-sm font-black text-[#123D2C] ring-1 ring-[#123D2C]/15 disabled:opacity-40">Anterior</button>
              <span className="text-xs font-black text-slate-600">{effectivePage} / {pageCount}</span>
              <button type="button" disabled={effectivePage >= pageCount} onClick={() => setPage((current) => Math.min(pageCount, current + 1))} className="rounded-xl bg-white px-3 py-2 text-sm font-black text-[#123D2C] ring-1 ring-[#123D2C]/15 disabled:opacity-40">Próxima</button>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

function EntityChangePopup({
  request,
  options,
  loading,
  loadError,
  saving,
  onChange,
  onClose,
  onSubmit,
}: {
  request: EntityChangeRequest;
  options: EntityChangeOptions | null;
  loading: boolean;
  loadError: string;
  saving: boolean;
  onChange: (patch: Partial<EntityChangeRequest>) => void;
  onClose: () => void;
  onSubmit: (event: FormEvent) => void;
}) {
  const entities = options?.entities ?? [];
  const target = entities.find((entity) => entity.id === request.newEntityId);
  const noDestinationsMessage = options && !options.entities.length
    ? options.authorizedCount === 0
      ? "Nenhuma Entidade de destino está ativa e autorizada para esta troca. Confira a opção no cadastro das Entidades."
      : options.scheduledCount === 0
        ? `Existem ${options.authorizedCount} Entidade(s) autorizada(s), mas nenhuma atende em ${formatDateInputPtBr(options.appointmentDate)}. Confira a escala e eventuais indisponibilidades.`
        : `Existem ${options.scheduledCount} Entidade(s) autorizada(s) na escala de ${formatDateInputPtBr(options.appointmentDate)}, mas sem vagas suficientes para ${options.requiredCapacity} atendimento(s).`
    : "";
  return (
    <div className="fixed inset-0 z-[320] flex items-center justify-center bg-black/55 p-4">
      <form onSubmit={onSubmit} className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-[28px] bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <h2 className="text-xl font-black text-[#123D2C]">
            {request.mode === "bulk" ? "Trocar Entidade de todos" : "Trocar Entidade"}
          </h2>
          <button type="button" disabled={saving} onClick={onClose} className="shrink-0 rounded-xl bg-[#123D2C] px-2.5 py-2 text-xs font-black text-white sm:px-4 sm:text-sm">Fechar</button>
        </div>
        <div className="grid gap-4 p-5">
          <div className="rounded-2xl bg-[#E9F2E7] p-4 text-sm font-semibold text-[#123D2C]">
            <p><strong>{request.mode === "bulk" ? `${request.appointmentIds.length} agendamento(s)` : firstTwoPersonNames(request.consulenteName)}</strong></p>
            <p className="mt-1">Entidade atual: <strong>{request.currentEntityName}</strong></p>
            {request.mode === "bulk" && <p className="mt-1">A troca será aplicada a todos os agendamentos ativos deste grupo/data.</p>}
          </div>

          <label className="grid gap-1 text-sm font-black text-[#123D2C]">
            Nova Entidade
            <select
              value={request.newEntityId}
              onChange={(event) => onChange({ newEntityId: event.target.value })}
              disabled={loading || Boolean(loadError) || !entities.length || saving}
              className="rounded-xl border border-[#123D2C]/15 bg-white p-3 font-semibold disabled:bg-slate-100"
              required
            >
              <option value="">{loading ? "Consultando vagas e permissões..." : "Selecione..."}</option>
              {entities.filter((entity) => entity.id !== request.currentEntityId).map((entity) => (
                <option key={entity.id} value={entity.id}>{entity.name} · {entity.available > 0 ? `${entity.available} vaga(s)` : "Lotada — autorização necessária"}</option>
              ))}
            </select>
          </label>

          {loadError && <p className="rounded-xl bg-red-50 p-3 text-xs font-semibold text-red-900" role="alert">Falha ao consultar destinos: {loadError}</p>}
          {noDestinationsMessage && <p className="rounded-xl bg-amber-50 p-3 text-xs font-semibold text-amber-950" role="status">{noDestinationsMessage}</p>}
          {options && <p className="text-xs font-semibold text-slate-600">Disponibilidade conferida no servidor para {formatDateInputPtBr(options.appointmentDate)}. {options.entities.length} destino(s) elegíveis.</p>}
          {request.firstTimeCount > 0 && (
            <p className="rounded-xl bg-[#E9F2E7] p-3 text-xs font-semibold text-[#123D2C]">
              {request.firstTimeCount} atendimento(s) com histórico de Primeira Vez. Entidades autorizadas no cadastro e, para a Recepção, Passe podem ser destinos, conforme a disponibilidade.
            </p>
          )}

          {target && target.available < request.appointmentIds.length && (
            <p className="rounded-xl bg-amber-50 p-3 text-sm font-bold text-amber-900">
              Atenção: {request.appointmentIds.length} agendamentos serão movidos, mas {target.name} mostra {target.available} vaga(s).
              O servidor exigirá confirmação excepcional antes de alterar qualquer agendamento.
            </p>
          )}

          <label className="grid gap-1 text-sm font-black text-[#123D2C]">
            Motivo da troca <span className="font-semibold text-slate-500">(opcional)</span>
            <textarea
              value={request.reason}
              onChange={(event) => onChange({ reason: event.target.value })}
              rows={3}
              placeholder="Ex.: A Entidade Frei Francisco não poderá comparecer."
              className="rounded-xl border border-[#123D2C]/15 p-3 font-semibold"
            />
          </label>

          <label className="grid gap-1 text-sm font-black text-[#123D2C]">
            Anexo opcional
            <input
              type="file"
              accept="image/*,application/pdf"
              onChange={(event) => onChange({ attachment: event.target.files?.[0] ?? null })}
              className="rounded-xl border border-[#123D2C]/15 p-3 text-sm font-semibold"
            />
            <span className="text-xs font-semibold text-slate-500">Imagem ou PDF, até 5 MB. O arquivo fica no histórico da troca.</span>
          </label>

          <label className="flex items-start gap-3 rounded-xl bg-slate-50 p-3 text-sm font-bold text-[#123D2C]">
            <input
              type="checkbox"
              checked={request.notify}
              onChange={(event) => onChange({ notify: event.target.checked })}
              className="mt-1"
            />
            Avisar {request.mode === "bulk" ? "todos os Consulentes/contatos" : "o Consulente/contato"} pelo WhatsApp
          </label>

          <button
            type="submit"
            disabled={saving || loading || Boolean(loadError) || !request.newEntityId || !target}
            className="rounded-xl bg-[#176A3A] px-4 py-3 font-black text-white disabled:opacity-50"
          >
            {saving ? "Alterando..." : request.mode === "bulk" ? "Confirmar troca de todos" : "Confirmar troca"}
          </button>
        </div>
      </form>
    </div>
  );
}

function CancelAppointmentPopup({
  request,
  saving,
  onChangeReason,
  onChangeAttachment,
  onClose,
  onSubmit,
}: {
  request: CancelRequest;
  saving: boolean;
  onChangeReason: (reason: string) => void;
  onChangeAttachment: (attachment: File | null) => void;
  onClose: () => void;
  onSubmit: (event: FormEvent) => void;
}) {
  return (
    <div className="fixed inset-0 z-[280] flex items-center justify-center bg-[#10251C]/75 p-3 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Cancelar agendamento">
      <section className="w-full max-w-md overflow-hidden rounded-[2rem] bg-white shadow-2xl">
        <header className="flex items-center justify-between gap-3 border-b border-red-100 px-5 py-4">
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.14em] text-red-600">Cancelamento</p>
            <h2 className="text-xl font-black text-red-800">Cancelar agendamento</h2>
          </div>
          <button type="button" disabled={saving} onClick={onClose} className="rounded-xl bg-[#123D2C] px-4 py-2 text-sm font-black text-white disabled:opacity-50">Fechar</button>
        </header>
        <form onSubmit={onSubmit} className="grid gap-3 p-4 sm:p-5">
          <p className="rounded-2xl bg-red-50 p-3 text-sm font-bold leading-5 text-red-800 ring-1 ring-red-100">
            Você está cancelando o atendimento de {firstTwoPersonNames(request.consulenteName)}. A vaga será liberada e o motivo ficará registrado no histórico.
          </p>
          <label className="grid gap-1 text-sm font-black text-[#123D2C]">
            Motivo do cancelamento
            <textarea
              value={request.reason}
              onChange={(event) => onChangeReason(event.target.value)}
              rows={4}
              maxLength={500}
              placeholder="Ex.: Consulente avisou que não poderá comparecer."
              className="rounded-xl border border-[#123D2C]/15 p-3 font-semibold"
              required
            />
          </label>
          <label className="grid gap-1 text-sm font-black text-[#123D2C]">
            Anexo opcional
            <input
              type="file"
              accept="image/*,application/pdf"
              disabled={saving}
              onChange={(event) => onChangeAttachment(event.target.files?.[0] ?? null)}
              className="rounded-xl border border-[#123D2C]/15 bg-white p-3 text-sm font-semibold"
            />
            <span className="text-xs font-semibold text-slate-500">Imagem ou PDF, até 5 MB.</span>
          </label>
          <button type="submit" disabled={saving || !request.reason.trim()} className="rounded-xl bg-red-700 px-4 py-3 font-black text-white disabled:opacity-50">
            {saving ? "Cancelando..." : "Confirmar cancelamento"}
          </button>
        </form>
      </section>
    </div>
  );
}

function SuccessPopup({ title, message, onClose }: { title: string; message: string; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-[410] flex items-center justify-center bg-[#10251C]/75 p-3 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label={title}>
      <section className="w-full max-w-md overflow-hidden rounded-[2rem] bg-white shadow-2xl">
        <header className="flex items-center justify-between gap-3 border-b border-[#123D2C]/10 px-5 py-4">
          <h2 className="min-w-0 flex-1 break-words text-[11px] font-black leading-tight text-[#123D2C] sm:text-xl">{title}</h2>
          <button type="button" onClick={onClose} className="shrink-0 rounded-xl bg-[#123D2C] px-2.5 py-2 text-xs font-black text-white sm:px-4 sm:text-sm">Fechar</button>
        </header>
        <div className="p-4 sm:p-5">
          <p className="rounded-2xl bg-[#E9F2E7] p-4 font-bold leading-6 text-[#123D2C] ring-1 ring-[#123D2C]/10">{message}</p>
        </div>
      </section>
    </div>
  );
}

function ErrorPopup({ title, message, onClose }: { title: string; message: string; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-[420] flex items-center justify-center bg-[#10251C]/75 p-3 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label={title}>
      <section className="w-full max-w-md overflow-hidden rounded-[2rem] bg-white shadow-2xl">
        <header className="flex items-center justify-between gap-3 border-b border-red-100 px-5 py-4">
          <h2 className="text-xl font-black text-red-800">{title}</h2>
          <button type="button" onClick={onClose} className="shrink-0 rounded-xl bg-[#123D2C] px-2.5 py-2 text-xs font-black text-white sm:px-4 sm:text-sm">Fechar</button>
        </header>
        <div className="p-4 sm:p-5">
          <p className="rounded-2xl bg-red-50 p-4 font-bold leading-6 text-red-800 ring-1 ring-red-100">{message}</p>
        </div>
      </section>
    </div>
  );
}

function ActionButton({ title, subtitle, onClick }: { title: string; subtitle: string; onClick: () => void }) {
  return <button type="button" onClick={onClick} className="rounded-[1.35rem] bg-white p-4 text-left shadow ring-1 ring-[#123D2C]/10 transition hover:-translate-y-0.5 hover:shadow-lg"><span className="block text-base font-black text-[#123D2C] sm:text-lg">{title}</span><span className="mt-1 block text-xs font-bold text-slate-500">{subtitle}</span><span className="mt-2 block text-[10px] font-black uppercase tracking-[0.16em] text-[#2F6B43]">TOQUE PARA ABRIR</span></button>;
}

function Summary({ label, value, onClick }: { label: string; value: number; onClick?: () => void }) {
  const content = <><span className="block text-lg font-black text-[#123D2C]">{value}</span><span className="text-[10px] uppercase tracking-[0.1em] text-slate-500">{label}</span></>;
  return onClick ? <button type="button" onClick={onClick} className="rounded-xl bg-[#F7FAF2] p-2 text-left ring-1 ring-[#123D2C]/10 transition hover:bg-[#E9F2E7]">{content}</button> : <div className="rounded-xl bg-[#F7FAF2] p-2 ring-1 ring-[#123D2C]/10">{content}</div>;
}

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (checked: boolean) => void; label: string }) {
  return <label className="flex items-center gap-2 rounded-xl bg-white p-3 text-sm font-bold text-[#123D2C] ring-1 ring-[#123D2C]/10"><input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} className="h-4 w-4" /><span>{label}</span></label>;
}

function EntityOccurrencePicker({ label, values, onToggle }: { label: string; values: number[]; onToggle: (occurrence: number) => void }) {
  return (
    <fieldset className="rounded-xl bg-[#F7FAF2] p-3 ring-1 ring-[#123D2C]/10">
      <legend className="px-1 text-sm font-black text-[#123D2C]">{label}</legend>
      <div className="mt-1 grid grid-cols-4 gap-2">
        {[1, 2, 3, 4].map((occurrence) => (
          <label key={occurrence} className="flex items-center justify-center gap-1 rounded-lg bg-white px-2 py-2 text-xs font-black text-[#123D2C] ring-1 ring-[#123D2C]/10">
            <input type="checkbox" checked={values.includes(occurrence)} onChange={() => onToggle(occurrence)} />
            {occurrence}ª
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function TriageStatus({ item }: { item: Appointment }) {
  const { destination } = triageMovement(item);
  return (
    <span className={`mt-1 inline-block max-w-full rounded-lg px-2 py-1 text-center text-[10px] font-black [overflow-wrap:anywhere] ring-1 ${statusClasses(item)}`}>
      {statusLabel(item)}
      {destination && <span className="block">{destination}</span>}
    </span>
  );
}

function MovementNote({ item }: { item: Appointment }) {
  const { changed, origin, reason } = triageMovement(item);
  if (item.status === "cancelado") {
    return <p className="text-[11px] font-bold text-red-700 [overflow-wrap:anywhere]">
      Vaga Liberada{!changed && item.cancellationReason ? " · " + cancellationDisplayReason(item.cancellationReason) : ""}
    </p>;
  }
  if (!origin) return null;
  return <p className="text-[11px] font-bold text-blue-800 [overflow-wrap:anywhere]">
    Realocado de {origin}{reason ? " · " + reason : ""}
  </p>;
}

function Modal({ title, subtitle, onClose, children, headerAction, wide = false }: { title: string; subtitle?:string; onClose: () => void; children: React.ReactNode; headerAction?: React.ReactNode; wide?: boolean }) {
  return <div className="fixed inset-0 z-[200] flex items-center justify-center bg-[#10251C]/75 p-3 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label={title} onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section className={`flex max-h-[calc(100dvh-1.5rem)] w-full min-w-0 flex-col overflow-hidden rounded-[2rem] bg-white shadow-2xl ${wide ? "max-w-[95vw]" : "max-w-2xl"}`}><header className={`flex min-w-0 shrink-0 items-start justify-between gap-1.5 border-b border-[#123D2C]/10 px-3 sm:px-5 ${(title === "Triagem" || title === "Agendar Consulente") ? "py-1.5" : "py-4"}`}><h2 className="min-w-0 flex-1 break-words text-[13px] font-black leading-tight text-[#123D2C] sm:text-xl">{title}{subtitle && <small className="mt-1 block text-[11px] leading-tight sm:text-sm">{subtitle}</small>}</h2><div className="flex shrink-0 items-center gap-1.5">{headerAction}<button type="button" onClick={onClose} className="shrink-0 rounded-xl bg-[#123D2C] px-2.5 py-2 text-xs font-black text-white sm:px-4 sm:text-sm">Fechar</button></div></header><div className={`min-h-0 min-w-0 overflow-x-hidden overflow-y-auto ${(title === "Triagem" || title === "Agendar Consulente") ? "px-3 pt-1 pb-3 sm:px-5" : "p-3 sm:p-5"}`}>{children}</div></section></div>;
}

function Info({ title, children }: { title: string; children: React.ReactNode }) {
  return <div className="rounded-2xl bg-[#F7FAF2] px-3 py-2.5 ring-1 ring-[#123D2C]/10"><p className="font-black text-[#123D2C]">{title}</p><p className="mt-0.5">{children}</p></div>;
}

function modalTitle(modal: Exclude<ModalKind, null>) {
  if (modal === "agendar") return "Agendar Consulente";
  if (modal === "acolhimento") return "Acolhimento";
  if (modal === "painel") return "Painel do Acolhimento";
  if (modal === "consultar") return "Triagem";
  if (modal === "encaminhamento") return "Encaminhamento";
  if (modal === "gestao") return "Gestão";
  if (modal === "entidades") return "Disponibilidade das Entidades";
  if (modal === "cadastros") return "Cadastros";
  if (modal === "configuracoes") return "Configurações da Recepção";
  if (modal === "diagnostico") return "Diagnóstico dos Envios Automáticos";
  return "Como funciona";
}
