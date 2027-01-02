"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { TucxaPublicHeader } from "@/components/organizacao-em-harmonia/tucxa-public-header";
import { supabaseBrowser } from "@/lib/supabase-browser";
import {standardSlot,type Summary} from "@/lib/organizacao-em-harmonia/tucxa-doc57";
import {agenda,confirmation,receptionLink} from "@/lib/organizacao-em-harmonia/tucxa-doc56";
import { TUCXA_RECEPTION_WHATSAPP,TUCXA_ADDRESS_SHORT, TUCXA_MAPS_URL } from "@/lib/organizacao-em-harmonia/tucxa-location";

const API = "/api/organizacao-em-harmonia/consulente/agendamento-piloto";
const LOGIN = "/solucoes/organizacao-em-harmonia/agendamento/login";
type EntityOption = { isPass:boolean; id: string; name: string; displayName: string; available: number; isDefault: boolean };
type DateOption = { movable:string[];standard:{capacity:number;booked:number;available:number}|null;alternatives:{id:string;name:string;available:number}[]; date: string; label: string; alreadyBooked: boolean; entities: EntityOption[] };
type RelatedPerson = { phone?:string; personId: string; fullName: string; relationship: string; relationshipId: string; pending?: boolean };
type IncomingLink = { relationshipId: string; ownerName: string; relationship: string };
type Appointment = { editable:boolean;entityId:string; id: string; appointmentDate: string; appointmentTime: string; entityName: string; status: string; confirmationStatus: string; order: number | null; firstTimeIndicatorActive?: boolean };
type Payload = {
  profile: { personId: string; fullName: string; whatsapp: string; email: string };
  preferences: { openUpcomingOnLogin: boolean; defaultEntityChangedAt?: string };
  bookingRule: { mode: "first_time_only" | "default_entity" | "awaiting_default_entity"; defaultEntityId: string };
  defaultEntity: { id: string; name: string };
  dates: DateOption[];
  relatedPeople: RelatedPerson[];
  incomingLinks?: IncomingLink[];
  targetPerson: { personId: string; fullName: string };
  appointments: Appointment[]; canChange:boolean;
};
type Modal = "agendar" | "agendamentos" | "cadastro" | "sucesso" | "familia" | "familiaResultado" | "pessoa" | "tipoCadastro" | "cadastroWhatsapp" | "cadastroSemWhatsapp" | "solicitarVinculo" | null;
type View = "date" | "entity";
type BookingStep = "who" | "dates" | "entities" | "review";
function shortDate(value: string) { const [y, m, d] = value.split("-"); return y && m && d ? `${d}/${m}/${y}` : value; }
function firstName(value: string) { return value.trim().split(/\s+/).filter(Boolean)[0] || "Consulente"; }
function firstAndLastName(value: string) {
  const parts = value.trim().split(/\s+/).filter(Boolean);
  return parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1]}` : (parts[0] || "Consulente");
}
function statusLabel(value: string) { return ({ solicitado: "Solicitado", confirmado: "Confirmado", cancelado: "Cancelado", presente: "Presente", concluido: "Concluído", ausente: "Não Chegou" } as Record<string, string>)[value] || value; }
function statusClasses(value: string) {
  if (["confirmado", "presente", "concluido"].includes(value)) return "bg-emerald-50 text-emerald-800 ring-emerald-200";
  if (value === "cancelado") return "bg-red-50 text-red-700 ring-red-200";
  if (value === "solicitado") return "bg-amber-50 text-amber-900 ring-amber-200";
  return "bg-slate-100 text-slate-700 ring-slate-200";
}

export default function ConsulenteAgendamentoPilotoPage() {
  const [changeEntities,setChangeEntities]=useState<{id:string;name:string}[]>([]);
  const [changeEntity,setChangeEntity]=useState("");
  const [changeOpen,setChangeOpen]=useState(false);
  const [payload, setPayload] = useState<Payload | null>(null);
  const [modal, setModal] = useState<Modal>(null);
  const [selectedDate, setSelectedDate] = useState("");
  const [selectedEntityId, setSelectedEntityId] = useState("");
  const [targetPersonId, setTargetPersonId] = useState("");
  const [bookingFor, setBookingFor] = useState<"self" | "group">("self");
  const [bookingView, setBookingView] = useState<View>("date");
  const [bookingStep, setBookingStep] = useState<BookingStep>("who");
  // AG29: paginacao real nos dois passos, sem rolagem de listas extensas.
  const [datePage, setDatePage] = useState(1);
  const [entityChoicePage, setEntityChoicePage] = useState(1);
  const pageSize = 4;
  const [relatedForm, setRelatedForm] = useState({ fullName: "", relationship: "", whatsapp: "" });
  const [requestFirstTime, setRequestFirstTime] = useState(false);
  const [requestEntity, setRequestEntity] = useState("");
  const [bookingResult, setBookingResult] = useState({ name: "", date: "", entity: "" });
  const [groupDate, setGroupDate] = useState("");
  const [groupPersonIds, setGroupPersonIds] = useState<string[]>([]);
  const [groupOptions, setGroupOptions] = useState<Record<string, EntityOption[]>>({});
  const [groupEntities, setGroupEntities] = useState<Record<string, string>>({});
  const [groupResults, setGroupResults] = useState<Array<{ name: string; ok: boolean; detail: string }>>([]);
  const [profile, setProfile] = useState({ fullName: "", whatsapp: "", email: "" });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const callApi = useCallback(async (body?: Record<string, unknown>, queryTargetId = "") => {
    const { data: sessionData } = await supabaseBrowser.auth.getSession();
    const token = sessionData.session?.access_token;
    if (!token) { window.location.replace(LOGIN); throw new Error("Sessão não encontrada."); }
    const url = queryTargetId ? `${API}?targetPersonId=${encodeURIComponent(queryTargetId)}` : API;
    const response = await fetch(url, {
      method: body ? "POST" : "GET",
      headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined, cache: "no-store",
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Não foi possível concluir a operação.");
    return data;
  }, []);

  const load = useCallback(async (personId = "") => {
    setError("");
    try {
      const data = await callApi(undefined, personId) as Payload;
      setPayload(data); setProfile(data.profile);
      setTargetPersonId(data.targetPerson.personId);
      setSelectedDate(""); setSelectedEntityId("");
    } catch (e) { if(!personId)setPayload(null);setError(e instanceof Error ? e.message : "Não foi possível carregar o painel."); }
    finally { setLoading(false); }
  }, [callApi]);

  useEffect(() => { void Promise.resolve().then(() => load()); }, [load]);

  async function openDefaultChange(){
    setError("");setChangeEntity("");setChangeOpen(false);
    try{
      const response=await fetch("/api/organizacao-em-harmonia/site-tucxa/consulentes?ag62=entities");
      const data=await response.json();
      if(!response.ok||!Array.isArray(data.entities))throw new Error("Não foi possível consultar as Entidades.");
      setChangeEntities(data.entities);setChangeOpen(true);
    }catch(e){setError(e instanceof Error?e.message:"Não foi possível consultar as Entidades.");}
  }
  async function saveDefaultChange(){
    if(saving||!changeEntity||!window.confirm("Confirmar a troca única da Entidade padrão? Esta opção não poderá ser utilizada novamente."))return;
    setSaving(true);setError("");
    try{
      const result=await callApi({action:"change-default-entity",entityId:changeEntity});
      setChangeOpen(false);await load();setMessage(result.message||"Entidade padrão atualizada.");
    }catch(e){setError(e instanceof Error?e.message:"Não foi possível alterar a Entidade.");}
    finally{setSaving(false);}
  }

  async function chooseTarget(personId: string) {
    const nextPersonId = personId || payload?.profile.personId || "";
    setTargetPersonId(nextPersonId); setSelectedDate(""); setSelectedEntityId("");
    // AG27: não repetir a consulta cara de disponibilidade ao escolher
    // novamente a pessoa que já está carregada no painel.
    if (nextPersonId && payload?.targetPerson.personId === nextPersonId) return;
    setLoading(true); await load(personId);
  }

  async function book() {
    if (!selectedDate || !selectedEntityId || !targetPersonId) return;
    setSaving(true); setError(""); setMessage("");
    try {
      await callApi({ action: "book", appointmentDate: selectedDate, entityId: selectedEntityId, targetPersonId });
      setBookingResult({ name: payload?.targetPerson.fullName || "Consulente", date: selectedDate, entity: chosenEntity?.displayName || "Entidade" });
      setBookingStep("who"); setBookingFor("self");
      setModal("sucesso");
      // Não aguardar outra consulta extensa para mostrar o resultado.
      void load();
    } catch (e) { setError(e instanceof Error ? e.message : "Não foi possível agendar."); }
    finally { setSaving(false); }
  }

  // AG28: solicitações de vínculo são enviadas voluntariamente à Recepção.
  async function sendLinkRequest() {
    const name = relatedForm.fullName.trim();
    const relationship = relatedForm.relationship.trim();
    if (name.length < 3 || !relationship || (!requestFirstTime && !requestEntity.trim())) {
      setError("Informe nome completo, relação e Entidade habitual (se não for Primeira Vez)."); return;
    }
    // Abre a janela pelo gesto de clique: bloqueadores impedem aberturas após o fetch.
    const target = window.open("about:blank", "_blank");
    setSaving(true); setError("");
    try {
      const saved = await callApi({ action: "request-link", ...relatedForm,
        firstTime: requestFirstTime, usualEntity: requestEntity });
      const text = ["TUCXA - SOLICITAÇÃO DE VÍNCULO", `Solicitante: ${payload?.profile.fullName || profile.fullName}`,
        `Pessoa: ${name}`, `WhatsApp próprio: ${relatedForm.whatsapp.trim() || "Não possui"}`,
        `Relação: ${relationship}`, `Primeira vez: ${requestFirstTime ? "Sim" : "Não"}`,
        requestFirstTime ? "" : `Entidade habitual: ${requestEntity.trim()}`,
        `Protocolo: ${saved.requestId}`,
        "Solicito à Recepção a validação e a vinculação do cadastro."].filter(Boolean).join("\n");
      const url = `https://wa.me/5519989045150?text=${encodeURIComponent(text)}`;
      if (target) target.location.href = url;
      else window.location.href = url;
      setMessage("Solicitação registrada. Envie a mensagem à Recepção na conversa do WhatsApp.");
    } catch (e) {
      if (target) target.close();
      setError(e instanceof Error ? e.message : "Não foi possível registrar a solicitação.");
    } finally { setSaving(false); }
  }

  async function loadGroupOptions(date: string, personIds: string[]) {
    setGroupDate(date); setGroupPersonIds(personIds); setGroupEntities({}); setGroupOptions({});
    if (!date || !personIds.length) return;
    setLoading(true); setError("");
    try {
      const entries = await Promise.all(personIds.map(async (id) => {
        const data = await callApi(undefined, id) as Payload;
        const day = data.dates.find((item) => item.date === date);
        return [id, day && !day.alreadyBooked ? day.entities : []] as const;
      }));
      setGroupOptions(Object.fromEntries(entries));
    } catch (e) { setError(e instanceof Error ? e.message : "Não foi possível consultar o grupo."); }
    finally { setLoading(false); }
  }

  async function bookGroup() {
    if (!groupDate || !groupPersonIds.length) return;
    setSaving(true); setError("");
    const names = new Map([...(payload?.relatedPeople || []).filter((item) => item.personId)
      .map((item) => [item.personId, item.fullName] as const),
      [payload?.profile.personId || "", payload?.profile.fullName || "Consulente"] as const]);
    const results: Array<{ name: string; ok: boolean; detail: string }> = [];
    try {
      // Reserva individual: falhas parciais são exibidas, nunca reexecutadas automaticamente.
      for (const id of groupPersonIds) {
        const entityId = groupEntities[id];
        if (!entityId) { results.push({ name: names.get(id) || "Consulente", ok: false, detail: "Entidade não selecionada." }); continue; }
        try {
          await callApi({ action: "book", targetPersonId: id, appointmentDate: groupDate, entityId });
          results.push({ name: names.get(id) || "Consulente", ok: true, detail: "Agendamento registrado; confirmação individual." });
        } catch (e) {
          results.push({ name: names.get(id) || "Consulente", ok: false,
            detail: e instanceof Error ? e.message : "Reserva não concluída." });
        }
      }
      setGroupResults(results);
      setModal("familiaResultado");
      void load();
    } finally { setSaving(false); }
  }

  async function saveProfile(event: FormEvent) {
    event.preventDefault(); setSaving(true); setError("");
    try { const data = await callApi({ action: "update-profile", ...profile }); setMessage(data.message || "Dados atualizados."); await load(); setModal(null); }
    catch (e) { setError(e instanceof Error ? e.message : "Não foi possível atualizar."); }
    finally { setSaving(false); }
  }

  async function signOut() { await supabaseBrowser.auth.signOut(); window.location.replace(LOGIN); }

  const entityChoices = useMemo(() => {
    const map = new Map<string, EntityOption>();
    for (const date of payload?.dates ?? []) for (const entity of date.entities) map.set(entity.id, entity);
    return Array.from(map.values()).sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.displayName.localeCompare(b.displayName, "pt-BR"));
  }, [payload]);
  const selected = payload?.dates.find((item) => item.date === selectedDate);
  const chosenEntity = selected?.entities.find((entity) => entity.id === selectedEntityId);
  const defaultEntity = payload?.defaultEntity.name || "a confirmar";
  const dateChoices = (payload?.dates ?? []).filter((date) => date.entities.length > 0 || date.alreadyBooked);
  const entityDateChoices = (payload?.dates ?? []).filter((date) => date.entities.some((entity) => entity.id === selectedEntityId) || date.alreadyBooked);

  function openBookingPath(view: View) {
    setBookingView(view);
    setSelectedDate("");
    setSelectedEntityId("");
    setError("");
    setDatePage(1); setEntityChoicePage(1);
    setBookingStep(view === "date" ? "dates" : "entities");
  }

  function closeCurrentStep() {
    if (saving || loading) return;
    setError("");
    if (modal === "solicitarVinculo" || modal === "familia") { setModal("agendar"); setBookingFor("self"); setBookingStep("who"); return; }
    if (modal !== "agendar" || bookingStep === "who") {
      setModal(null); setBookingStep("who"); return;
    }
    if (bookingStep === "review") setBookingStep(bookingView === "date" ? "entities" : "dates");
    else if (bookingStep === "entities" && bookingView === "date") setBookingStep("dates");
    else if (bookingStep === "dates" && bookingView === "entity") setBookingStep("entities");
    else setBookingStep("who");
  }


  const visibleDates = bookingView === "date" ? dateChoices : entityDateChoices;
  const visibleEntities = bookingView === "date" ? (selected?.entities || []) : entityChoices;
  const datePageCount = Math.max(1, Math.ceil(visibleDates.length / pageSize));
  const entityPageCount = Math.max(1, Math.ceil(visibleEntities.length / pageSize));
  const datePageSafe = Math.min(datePage, datePageCount);
  const entityPageSafe = Math.min(entityChoicePage, entityPageCount);
  const bookingStepTitle = bookingStep === "dates" ? "Escolher data" : bookingStep === "entities" ? "Escolher Entidade" : bookingStep === "review" ? "Confirmar agendamento" : "Agendar atendimento";

  return <main className="doc57-panel min-h-screen bg-[#F7FAF2] text-[#10251C]">
    <style>{`
      .doc57-panel .doc57-row {font-size:clamp(12px,3.42vw,15px);line-height:1.25}
      .doc57-panel .doc57-action {font-size:13px;line-height:1.2;font-weight:700}
      @media(max-width:374px), (max-height:700px) {
        .doc57-panel a[aria-label="Conhecer a Automação Extrema"] span:last-child {display:none}
        .doc57-panel .doc57-welcome {padding:8px 12px}
        .doc57-panel .doc57-welcome h1 {font-size:17px;line-height:21px}
        .doc57-panel .doc57-row {min-height:38px;padding-inline:8px}
      }
      @media(max-width:344px){
        .doc57-panel .doc57-row {font-size:11.5px}
        .doc57-panel .doc57-action {font-size:12px}
      }
      @media(max-height:680px) {
        .doc57-panel .doc57-extra {display:none}
      }
    `}</style>
    <TucxaPublicHeader navLabel="Agendamento · Consulente" hideNavigation showSupport={false}
      consulenteTopBar={{ fullName: payload?.profile.fullName || profile.fullName, onSignOut: () => { void signOut(); } }} />
    <section className="mx-auto max-w-2xl px-2 py-1.5 sm:px-6 sm:py-5">
      <div className="doc57-welcome rounded-[1.5rem] bg-[#123D2C] px-4 py-3 text-white shadow-xl sm:rounded-[2rem] sm:p-7">
        <h1 className="text-xl font-black sm:text-3xl">Olá, consulente {firstName(payload?.profile.fullName || profile.fullName)}.</h1>
        <p className="mt-1 text-xs font-semibold leading-4 text-[#E8F1E5] sm:mt-2 sm:text-base">Aqui você agenda seus atendimentos, de seus familiares e amigos, consulta próximos agendamentos e mantém seus dados atualizados.</p>
      </div>
      {error && <p role="alert" className="mt-3 rounded-2xl bg-red-50 p-3 font-bold text-red-700 ring-1 ring-red-100">{error}</p>}
      {message && <p role="status" className="mt-3 rounded-2xl bg-emerald-50 p-3 font-bold text-emerald-800">{message}</p>}
      {loading ? <p className="mt-6 font-bold">Carregando...</p> : payload && <div className="mt-1.5 grid gap-1.5 sm:gap-2">
        <Dashboard root={payload} call={callApi} refresh={()=>load()}/>
        <button className={rowStyle} onClick={()=>{setChangeOpen(false);setModal("cadastro");void chooseTarget("");}}>
          <strong>Cadastro</strong><strong className={tagStyle}>VER/ATUALIZAR</strong>
        </button>
      </div>}
    </section>

    {modal && payload && <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/50 p-3 sm:p-4"
      role="dialog" aria-modal="true" aria-labelledby="tucxa-consulente-modal-title"
      onMouseDown={(e) => { if (e.currentTarget === e.target) closeCurrentStep(); }}>
      <section className="max-h-[calc(100dvh-1.5rem)] w-full min-w-0 max-w-2xl overflow-x-hidden overflow-y-auto rounded-[2rem] bg-white p-3 shadow-2xl sm:p-6">
        <div className="flex items-center justify-between gap-3">
          <h2 id="tucxa-consulente-modal-title" className="text-xl font-black text-[#123D2C]">
            {modal === "agendar" ? bookingStepTitle : modal === "solicitarVinculo" ? "Solicitar vínculo à Recepção" : modal === "agendamentos" ? "Meus agendamentos" : modal === "sucesso" ? "Agendamento realizado" : modal === "familia" ? "Agendar grupo / família" : modal === "familiaResultado" ? "Resultado dos agendamentos" : "Cadastro"}
          </h2>
          <button type="button" onClick={closeCurrentStep} disabled={saving} className="shrink-0 rounded-xl bg-[#123D2C] px-4 py-2 font-black text-white disabled:opacity-50">Fechar</button>
        </div>
        {error && <p role="alert" className="mt-3 rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-800">{error}</p>}
        {message && <p role="status" className="mt-3 rounded-xl bg-emerald-50 p-3 text-sm font-semibold text-emerald-800">{message}</p>}
        {loading && <p className="mt-3 text-sm font-semibold text-slate-600">Carregando opções de agendamento...</p>}
        {modal === "solicitarVinculo" && <div className="mt-4 grid gap-3 text-sm">
          <p className="rounded-xl bg-[#E9F2E7] p-3 font-semibold">A inclusão e a manutenção de pessoas vinculadas são realizadas somente pela Recepção. Informe os dados para abrir uma conversa com a Recepção no WhatsApp.</p>
          <label className="grid gap-1 font-black">Nome completo
            <input required maxLength={160} value={relatedForm.fullName} onChange={(e) => setRelatedForm((v) => ({ ...v, fullName: e.target.value }))} className="rounded-xl border p-3" />
          </label>
          <label className="grid gap-1 font-black">WhatsApp da pessoa, se possuir
            <input inputMode="tel" value={relatedForm.whatsapp} onChange={(e) => setRelatedForm((v) => ({ ...v, whatsapp: e.target.value }))} className="rounded-xl border p-3" />
          </label>
          <label className="grid gap-1 font-black">Parentesco ou relação (amigo, vizinho etc.)
            <input required maxLength={80} value={relatedForm.relationship} onChange={(e) => setRelatedForm((v) => ({ ...v, relationship: e.target.value }))} className="rounded-xl border p-3" />
          </label>
          <label className="flex items-center gap-2 font-semibold"><input type="checkbox" checked={requestFirstTime} onChange={(e) => setRequestFirstTime(e.target.checked)}/> É a primeira vez no TUCXA</label>
          {!requestFirstTime && <label className="grid gap-1 font-black">Entidade com que costuma ser atendida
            <input value={requestEntity} onChange={(e) => setRequestEntity(e.target.value)} className="rounded-xl border p-3" placeholder="Nome da Entidade (se souber)" />
          </label>}
          <button type="button" disabled={saving} onClick={() => void sendLinkRequest()} className="rounded-xl bg-[#123D2C] p-3 font-black text-white">Enviar solicitação pelo WhatsApp da Recepção</button>
          <p className="text-xs text-slate-600">O envio depende da confirmação da mensagem no WhatsApp. A solicitação não cria nem autoriza o vínculo automaticamente.</p>
        </div>}
        {modal === "familia" && <div className="mt-4 grid min-w-0 w-full max-w-full gap-3 overflow-x-hidden text-sm text-[#123D2C]">

          <div className="rounded-xl bg-[#F7FAF2] p-3"><p className="mb-2 font-black">Pessoas</p>
            {([{ personId: payload.profile.personId, fullName: payload.profile.fullName }]
              .concat(payload.relatedPeople.filter((item) => item.personId && !item.pending)))
              .filter((person, i, rows) => rows.findIndex((item) => item.personId === person.personId) === i)
              .map((person) => <label key={person.personId} className="flex items-center gap-2 py-2"><input type="checkbox" checked={groupPersonIds.includes(person.personId)}
                onChange={(e) => { const next = e.target.checked ? [...groupPersonIds, person.personId] : groupPersonIds.filter((id) => id !== person.personId); void loadGroupOptions(groupDate, next); }} />{firstAndLastName(person.fullName)}</label>)}
          </div>
          <label className="grid gap-1 font-black">Data
            <select className="w-full min-w-0 max-w-full rounded-xl border p-3" value={groupDate} onChange={(e) => void loadGroupOptions(e.target.value, groupPersonIds)}><option value="">Escolha uma data</option>
              {payload.dates.map((day) => <option key={day.date} value={day.date}>{shortDate(day.date)}</option>)}
            </select>
          </label>
          {loading && <p>Consultando disponibilidades individuais...</p>}
          {groupDate && !loading && groupPersonIds.map((id) => {
            const person = id === payload.profile.personId ? payload.profile.fullName : payload.relatedPeople.find((item) => item.personId === id)?.fullName || "Consulente";
            const options = groupOptions[id] || [];
            return <label key={id} className="grid w-full min-w-0 max-w-full gap-1 overflow-hidden rounded-xl border p-3"><strong className="min-w-0 break-words">{firstAndLastName(person)}</strong>
              <select value={groupEntities[id] || ""} disabled={!options.length} onChange={(e) => setGroupEntities((state) => ({ ...state, [id]: e.target.value }))} className="block w-full min-w-0 max-w-full truncate rounded-lg border p-2">
                <option value="">{options.length ? "Selecione a Entidade" : "Sem vagas ou já agendado"}</option>
                {options.map((entity) => <option key={entity.id} value={entity.id}>{entity.displayName} ({entity.available} vagas)</option>)}
              </select>
            </label>;
          })}
          <button type="button" disabled={saving || loading || !groupDate || !groupPersonIds.length || groupPersonIds.some((id) => !groupEntities[id])} onClick={() => void bookGroup()}
            className="w-full min-w-0 max-w-full break-words rounded-xl bg-[#123D2C] p-3 text-center text-xs font-black text-white disabled:opacity-40 sm:text-sm">{saving ? "Agendando..." : "Registrar agendamentos individuais"}</button>
        </div>}
        {modal === "familiaResultado" && <div className="mt-4 grid gap-2 text-sm">
          {groupResults.map((item, index) => <div key={index} className={`rounded-xl p-3 ${item.ok ? "bg-emerald-50" : "bg-amber-50"}`}>
            <strong>{item.name}: {item.ok ? "Registrado" : "Não registrado"}</strong><p>{item.detail}</p>
          </div>)}
          <p>Os registros concluídos permanecem válidos mesmo que outro falhe. Não repita todos sem conferir.</p>
          <button type="button" onClick={() => setModal("agendamentos")} className="rounded-xl bg-[#123D2C] p-3 font-black text-white">Ver meus agendamentos</button>
        </div>}
        {modal === "sucesso" && <div className="mt-4 grid gap-3 rounded-2xl bg-[#E9F2E7] p-4 text-sm text-[#123D2C]" role="status">
          <p className="font-black">Agendamento registrado com sucesso!</p>
          <p><strong>Consulente:</strong> {bookingResult.name}</p>
          <p><strong>Data:</strong> {shortDate(bookingResult.date)}</p>
          <p><strong>Entidade:</strong> {bookingResult.entity}</p>
          <p>A confirmação ou recusa será feita pelo link enviado ao WhatsApp da pessoa atendida. Quando não houver WhatsApp próprio, o link será enviado ao contato responsável pelo agendamento.</p>
          <button type="button" onClick={() => setModal("agendamentos")} className="rounded-xl bg-[#123D2C] p-3 font-black text-white">Meus agendamentos</button>
        </div>}
        {modal === "agendar" && <div className="mt-4 grid gap-3">
          {bookingStep === "who" && <>
            <div className="grid grid-cols-2 gap-2 rounded-xl bg-[#F7FAF2] p-2" role="group" aria-label="Tipo de agendamento">
              <button type="button" aria-pressed={bookingFor === "self"} onClick={() => { setBookingFor("self"); void chooseTarget(""); }} className={`rounded-lg p-2 text-sm font-black ${bookingFor === "self" ? "bg-[#123D2C] text-white" : "bg-white text-[#123D2C]"}`}><span className="block">Para mim</span>{bookingFor === "self" && <span className="block text-[9px] tracking-wider">SELECIONADO</span>}</button>
              <button type="button" aria-pressed={bookingFor === "group"} onClick={() => { setBookingFor("group"); if (payload.relatedPeople.some((p) => p.personId && !p.pending)) { setModal("familia"); setGroupDate(""); setGroupPersonIds([]); setGroupOptions({}); setGroupEntities({}); } else setModal("solicitarVinculo"); }} className={`rounded-lg p-2 text-sm font-black ${bookingFor === "group" ? "bg-[#123D2C] text-white" : "bg-white text-[#123D2C]"}`}><span className="block">Várias pessoas / família</span>{bookingFor === "group" && <span className="block text-[9px] tracking-wider">SELECIONADO</span>}</button>
            </div>
            {!loading && bookingFor === "self" && <>
              <p className="text-sm font-semibold text-[#123D2C]">
                {firstAndLastName(payload.targetPerson.fullName)} — Entidade Padrão: <strong>{defaultEntity}</strong>
              </p>
              {payload.bookingRule.mode === "awaiting_default_entity" && <p className="rounded-xl bg-amber-50 p-3 text-sm font-bold text-amber-900">Sem Entidade padrão definida. São oferecidas apenas Entidades que aceitam agendamentos avulsos. Se não houver opções, consulte a Recepção.</p>}
              {<div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={() => openBookingPath("date")} className="rounded-xl border border-[#123D2C]/20 bg-[#E9F2E7] p-3 text-left"><strong className="block text-sm">Data</strong><span className="text-[10px] font-black uppercase text-[#2F6B43]">Toque para abrir</span></button>
                <button type="button" onClick={() => openBookingPath("entity")} className="rounded-xl border border-[#123D2C]/20 bg-white p-3 text-left"><strong className="block text-sm">Entidade</strong><span className="text-[10px] font-black uppercase text-[#2F6B43]">Toque para abrir</span></button>
              </div>}
            </>}
          </>}
          {!loading && bookingStep === "dates" && <>
            {bookingView === "entity" && selectedEntityId && <p className="text-sm font-semibold text-[#123D2C]">Entidade: {entityChoices.find((item) => item.id === selectedEntityId)?.displayName || "Selecionada"}</p>}
            <div className="grid gap-2">
              {visibleDates.slice((datePageSafe - 1) * pageSize, datePageSafe * pageSize).map((date) => {
                const selectable = !date.alreadyBooked && (bookingView === "date" ? date.entities.length > 0 : date.entities.some((entity) => entity.id === selectedEntityId));
                return <button key={date.date} type="button" disabled={!selectable} onClick={() => { setSelectedDate(date.date); if (bookingView === "date") { setSelectedEntityId(""); setBookingStep("entities"); } else { setBookingStep("review"); } }}
                  className="rounded-xl border border-[#123D2C]/15 bg-white p-3 text-left text-sm disabled:cursor-not-allowed disabled:opacity-65">
                  <strong>{shortDate(date.date)}</strong> {date.alreadyBooked ? <span className="text-amber-800">— Já agendado</span> : <span className="text-slate-600">— {bookingView === "date" ? `${date.entities.length} Entidade(s) com vaga` : `${date.entities.find((entity) => entity.id === selectedEntityId)?.available ?? 0} vaga(s)`}</span>}
                </button>;
              })}
              {!visibleDates.length && <p className="rounded-xl bg-amber-50 p-3 text-sm font-semibold text-amber-900">Não há datas disponíveis neste período.</p>}
              {datePageCount > 1 && <div className="grid grid-cols-3 items-center gap-2" aria-label="Paginação das datas">
                <button type="button" disabled={datePageSafe === 1} onClick={() => setDatePage((page) => Math.max(1, page - 1))} className="rounded-lg border p-2 text-xs font-bold disabled:opacity-40">Anterior</button>
                <span className="text-center text-xs font-semibold">{datePageSafe} / {datePageCount}</span>
                <button type="button" disabled={datePageSafe >= datePageCount} onClick={() => setDatePage((page) => Math.min(datePageCount, page + 1))} className="rounded-lg border p-2 text-xs font-bold disabled:opacity-40">Próxima</button>
              </div>}
            </div>
          </>}
          {!loading && bookingStep === "entities" && <>
            {bookingView === "date" && <p className="text-sm font-semibold text-[#123D2C]">Data: {shortDate(selectedDate)}</p>}
            <div className="grid gap-2">
              {visibleEntities.slice((entityPageSafe - 1) * pageSize, entityPageSafe * pageSize).map((entity) => <button key={entity.id} type="button" onClick={() => { setSelectedEntityId(entity.id); setBookingStep(bookingView === "date" ? "review" : "dates"); }}
                className="rounded-xl border border-[#123D2C]/15 bg-white p-3 text-left text-sm"><strong>{entity.displayName}</strong><span className="block text-xs text-slate-600">{bookingView === "date" ? `${entity.available} vaga(s)` : `${payload.dates.filter((date) => !date.alreadyBooked && date.entities.some((item) => item.id === entity.id)).length} data(s) disponível(is)`}{entity.isDefault ? " · Entidade padrão" : ""}</span></button>)}
              {!visibleEntities.length && <p className="rounded-xl bg-amber-50 p-3 text-sm font-semibold text-amber-900">Não há Entidades disponíveis para esta opção.</p>}
              {entityPageCount > 1 && <div className="grid grid-cols-3 items-center gap-2" aria-label="Paginação das Entidades">
                <button type="button" disabled={entityPageSafe === 1} onClick={() => setEntityChoicePage((page) => Math.max(1, page - 1))} className="rounded-lg border p-2 text-xs font-bold disabled:opacity-40">Anterior</button>
                <span className="text-center text-xs font-semibold">{entityPageSafe} / {entityPageCount}</span>
                <button type="button" disabled={entityPageSafe >= entityPageCount} onClick={() => setEntityChoicePage((page) => Math.min(entityPageCount, page + 1))} className="rounded-lg border p-2 text-xs font-bold disabled:opacity-40">Próxima</button>
              </div>}
            </div>
          </>}
          {!loading && bookingStep === "review" && <div className="grid gap-3">
            <div className="rounded-xl bg-[#F7FAF2] p-4 text-sm text-[#123D2C]">
              <p><strong>Pessoa:</strong> {firstAndLastName(payload.targetPerson.fullName)}</p>
              <p className="mt-2"><strong>Data:</strong> {shortDate(selectedDate)}</p>
              <p className="mt-2"><strong>Entidade:</strong> {chosenEntity?.displayName || "Não disponível"}</p>
            </div>
            {!chosenEntity && <p className="rounded-xl bg-amber-50 p-3 text-sm font-semibold text-amber-900">A vaga selecionada não está mais disponível. Volte e escolha outra opção.</p>}
            <button disabled={!selectedDate || !selectedEntityId || !chosenEntity || saving} type="button" onClick={() => void book()} className="rounded-xl bg-[#123D2C] px-5 py-4 font-black text-white disabled:opacity-50">{saving ? "Agendando..." : "Confirmar agendamento"}</button>
          </div>}
        </div>}
        {modal === "agendamentos" && <div className="mt-3 grid gap-3"><Dashboard initial root={payload} call={callApi} refresh={()=>load()}/></div>}
        {modal === "agendamentos" && Boolean(payload.incomingLinks?.length) && <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm">
          <p className="font-black">Solicitações de vínculo para você</p>
          {payload.incomingLinks?.map((link) => <div key={link.relationshipId} className="mt-2 rounded-lg bg-white p-2">
            <p><strong>{link.ownerName}</strong> solicita gerenciar agendamentos com você ({link.relationship}).</p>
            <a className="mt-2 block font-bold underline" target="_blank" rel="noopener noreferrer" href={"https://wa.me/"+TUCXA_RECEPTION_WHATSAPP}>Revisar vínculo com a Recepção ↗</a>
          </div>)}
        </div>}
        {modal==="cadastro"&&<div className="mt-3 grid gap-2">
          <button className={secondary} onClick={()=>{setModal("agendar");setBookingStep("who");setBookingFor("self");void chooseTarget("");}}>Agendamento por data, Entidade ou grupo familiar</button>
          {!!payload.incomingLinks?.length&&<button className={secondary} onClick={()=>setModal("agendamentos")}>Solicitações de vínculo</button>}
        </div>}
        {modal === "cadastro" && <form onSubmit={(e) => void saveProfile(e)} className="mt-5 grid gap-3"><input value={profile.fullName} onChange={(e) => setProfile((v) => ({ ...v, fullName: e.target.value }))} placeholder="Nome completo" className="rounded-xl border p-3" required/><input value={profile.whatsapp} onChange={(e) => setProfile((v) => ({ ...v, whatsapp: e.target.value }))} placeholder="WhatsApp com DDD" className="rounded-xl border p-3" required/><input value={profile.email} onChange={(e) => setProfile((v) => ({ ...v, email: e.target.value }))} placeholder="E-mail (opcional)" type="email" className="rounded-xl border p-3"/><button disabled={saving} className="rounded-xl bg-[#123D2C] p-3 font-black text-white">Salvar dados pessoais</button></form>}
        {modal==="cadastro" && payload && payload.targetPerson.personId===payload.profile.personId && <section className="mt-4 grid gap-2 rounded-xl border p-3">
          <strong>Entidade padrão: {payload.defaultEntity.name||"a confirmar pela Recepção"}</strong>
          {payload.bookingRule.mode === "first_time_only" ? <p className="text-sm">A Recepção definirá sua Entidade padrão após a troca do atendimento de Primeira Vez.</p> : payload.preferences.defaultEntityChangedAt ? <p className="text-sm">A troca única da Entidade padrão já foi utilizada.</p> : payload.defaultEntity.id ? <>
            <p className="text-sm">A casa permite uma única troca voluntária da Entidade padrão.</p>
            {!changeOpen?<button type="button" disabled={saving} onClick={()=>void openDefaultChange()} className="rounded-xl bg-emerald-50 p-3 font-bold">Trocar Entidade padrão</button>:<>
              <select value={changeEntity} onChange={e=>setChangeEntity(e.target.value)} className="min-w-0 rounded-xl border p-3"><option value="">Escolha a nova Entidade</option>{changeEntities.filter(e=>e.id!==payload.defaultEntity.id).map(e=><option key={e.id} value={e.id}>{e.name}</option>)}</select>
              <button type="button" disabled={saving||!changeEntity} onClick={()=>void saveDefaultChange()} className="rounded-xl bg-[#123D2C] p-3 font-bold text-white disabled:opacity-50">Confirmar troca única</button>
              <button type="button" onClick={()=>setChangeOpen(false)} className="rounded-xl border p-2">Cancelar</button>
            </>}
          </>:null}
        </section>}
      </section>
    </div>}
  </main>;
}

const rowStyle="doc57-row flex w-full min-w-0 min-h-10 items-center justify-between rounded-xl border border-[#DCE8D9] bg-white px-2.5 text-left text-xs text-[#123D2C] disabled:opacity-60 sm:text-sm";
const tagStyle="shrink-0 rounded-lg bg-[#185438] px-2 py-1.5 text-[11px] font-black text-white";

type Operation = {action:"book"|"default"|"move"|"cancel";entityId:string;name:string;destination?:string;item?:Appointment};
const primary="rounded-xl bg-[#123D2C] px-4 py-3 text-sm font-bold text-white disabled:opacity-50";
const secondary="rounded-xl border border-[#C9DDCA] bg-white px-3 py-3 text-sm font-bold text-[#185338] disabled:opacity-50";
const surface="grid min-w-0 content-start gap-2 rounded-2xl border border-[#DCE8D9] bg-white p-4 text-left text-[#123D2C] shadow-sm";

function Dashboard({root,call,refresh,initial=false}:{root:Payload;call:(body?:Record<string,unknown>,person?:string)=>Promise<Payload & {message?:string;summaries?:Summary[]}>;refresh:()=>Promise<void>;initial?:boolean}){
  const [linked,setLinked]=useState<Payload|null>(null);
  const [screen,setScreen]=useState<"upcoming"|"people"|"groups"|"options"|"linked"|"history"|"details"|"change"|"confirm"|null>(null);
  const [selected,setSelected]=useState<Appointment|null>(null);
  const [operation,setOperation]=useState<Operation|null>(null);
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState("");
  const [problem,setProblem]=useState("");
  const data=linked||root;
  const slot=standardSlot(data.dates);
  const {first,next,pass,full}=agenda(data.dates.filter(d=>!slot||d.date>=slot.date));
  const person=data.targetPerson;
  const standard=data.defaultEntity;
  function details(item:Appointment){
    setSelected(item);setScreen("details");setProblem("");setNotice("");
  }
  function ask(op:Operation){
    setOperation(op);setScreen("confirm");setProblem("");setNotice("");
  }
  async function viewLink(id:string){
    setBusy(true);setProblem("");setNotice("");
    try{
      const result=await call(undefined,id);
      if(result.targetPerson.personId!==id)throw new Error("Confira a pessoa vinculada.");
      setLinked(result);setScreen("linked");
    }catch(e){setProblem(e instanceof Error?e.message:"Não foi possível consultar o vínculo.");}
    finally{setBusy(false);}
  }
  function close(){
    if(busy)return;
    setProblem("");setNotice("");
    if(screen==="confirm"&&operation?.item){setScreen("details");return;}
    if(screen==="groups"){setScreen("history");return;}
    if(screen==="details"&&!initial){setScreen("upcoming");return;}
    if(screen==="change"){setScreen("options");return;}
    if(screen==="confirm"&&operation?.action==="default"){setScreen("change");return;}
    if(linked&&screen!=="linked"){setScreen("linked");return;}
    setLinked(null);setScreen(null);
  }
  async function run(){
    if(!operation||busy)return;
    setBusy(true);setProblem("");
    const {action,entityId,item,destination}=operation;
    try{
      const result=await call({action,entityId,targetPersonId:person.personId,appointmentDate:destination,destination,confirm:true,appointmentId:item?.id,original:item?.appointmentDate});
      setScreen(null);setLinked(null);setSelected(null);setOperation(null);
      if(linked){
        try{setLinked(await call(undefined,person.personId));setScreen("linked");}
        catch{setProblem("Operação salva. Consulte novamente a pessoa vinculada.");}
      }else await refresh();
      setNotice((result.message||"Operação concluída.")+" · "+person.fullName);
    }catch(e){setProblem(e instanceof Error?e.message:"Confira a reserva antes de tentar novamente.");}
    finally{setBusy(false);}
  }
  const alerts=<>{problem&&<p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-900">{problem}</p>}{notice&&<p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm font-bold text-emerald-900">{notice}</p>}</>;
  const [summaries,setSummaries]=useState<Summary[]>([]);
  const [summary,setSummary]=useState<Summary|null>(null);
  async function history(){
    if(busy)return;
    setBusy(true);setProblem("");setNotice("");
    try{
      const result=await call({action:"doc57-history"});
      if(!Array.isArray(result.summaries))throw new Error("Atualize a página e tente novamente.");
      setSummaries(result.summaries);setScreen("history");
    }catch(e){setProblem(e instanceof Error?e.message:"Histórico indisponível.");}
    finally{setBusy(false);}
  }
  const list=data.appointments.map(item=><button key={item.id} disabled={busy} onClick={()=>details(item)}
    className={rowStyle+" gap-2"} title={item.entityName}>
      <strong className="shrink-0">{shortDate(item.appointmentDate)}</strong>
      <span className="min-w-0 flex-1 truncate">{item.entityName}</span><strong>Detalhes ›</strong>
  </button>);
  const upcoming=data.appointments.length?
    <button disabled={busy} onClick={()=>setScreen("upcoming")} className={rowStyle+" gap-1"}>
      <strong>Próximos agendamentos</strong><span className="font-bold text-[#266642]">Clique para detalhes</span>
    </button>:<p className={rowStyle}>Nenhum agendamento próximo.</p>;

  const available=slot?.entities.find(e=>e.isDefault);
  const other=!available;
  const offer=<section className="grid gap-1.5 rounded-2xl border border-[#BBDBC0] bg-[#EBF6E9] px-3 py-2 text-[#123D2C]">
    <div className="flex items-center justify-between gap-2">
      <span className="text-[11px] font-bold uppercase tracking-wider text-[#38694B]">Entidade padrão</span>
      {slot?.standard&&<span className="rounded-full bg-white px-2 py-0.5 text-xs font-black tabular-nums">{slot.standard.booked}/{slot.standard.capacity} ocupadas</span>}
    </div>
    <h3 className="text-sm font-black leading-tight sm:text-base">{standard.name||"A definir com a Recepção"}</h3>
    {slot?.standard?<div className="flex items-center justify-between gap-2">
      <span className="text-xs font-bold leading-4">{shortDate(slot.date)+" · "+new Date(slot.date+"T12:00:00").toLocaleDateString("pt-BR",{weekday:"long"}).replace("-feira","")}</span>
      {available?<button disabled={busy} onClick={()=>ask({action:"book",entityId:available.id,name:standard.name,destination:slot.date})}
        className="doc57-action min-h-10 shrink-0 rounded-xl bg-[#123D2C] px-3 py-2 text-xs font-black text-white">Agendar · {available.available} {available.available===1?"vaga":"vagas"}</button>:
        <strong className="shrink-0 rounded-lg bg-amber-100 px-2 py-1 text-xs text-amber-950">Sem vagas</strong>}
    </div>:<p className="text-xs">Sem data disponível para esta Entidade.</p>}
  </section>;
  const options=other&&<button className={rowStyle+" font-bold"} disabled={busy} onClick={()=>setScreen("options")}>Ver outras opções para agendamento <span>›</span></button>;
  const people=root.relatedPeople.filter(p=>p.personId&&!p.pending);
  const personButton=(p:RelatedPerson)=><button key={p.personId} className={rowStyle+" gap-2"} disabled={busy} onClick={()=>void viewLink(p.personId)} aria-label={"Agendar para "+p.fullName+" · "+p.relationship}>
    <strong className="truncate">{firstName(p.fullName)}</strong><span className="min-w-0 flex-1 truncate text-slate-600">{p.relationship}</span>
    <strong className="shrink-0 text-[#1F6840]">Agendar ›</strong>
  </button>;
  const title=screen==="history"?"Histórico de agendamentos":screen==="groups"?"Datas por Entidade":screen==="upcoming"?"Próximos agendamentos":screen==="people"?"Pessoas vinculadas":screen==="options"?"Outras opções":screen==="details"?"Detalhes do agendamento":screen==="change"?"Trocar Entidade padrão":screen==="linked"?"Agendar para pessoa vinculada":"Revisar solicitação";
  const changes=selected?data.dates.filter(d=>d.date!==selected.appointmentDate&&d.movable.includes(selected.entityId)):[];
  return <>
    {!screen&&alerts}
    {busy&&!screen&&<p role="status" className="text-xs">Consultando…</p>}
    {initial?(list.length?list:<p>Nenhum agendamento próximo.</p>):<>
      {upcoming}
      {offer}
      {people.length>0&&<section className="grid gap-1" aria-label="Pessoas vinculadas">
        {personButton(people[0])}
        {people.length>1&&<div className={people.length>2?"doc57-extra":""}>{personButton(people[1])}</div>}
        {people.length>2&&<button className="doc57-action min-h-9 rounded-xl bg-[#DCEEDD] text-xs font-bold text-[#123D2C]" disabled={busy} onClick={()=>setScreen("people")}>Ver todos os vínculos ({people.length}) ›</button>}
      </section>}
      <button disabled={busy} className={rowStyle+" gap-1"} onClick={()=>void history()}>
        <span>Histórico de agendamentos desde 28/09/2026</span><strong className={tagStyle}>VER</strong>
      </button>
      {options}
    </>}
    {screen&&<dialog key={screen} ref={node=>{if(node&&!node.open)node.showModal();}} onCancel={e=>{e.preventDefault();close();}} aria-label={title}
      className="fixed inset-0 m-auto max-h-[92dvh] w-[94vw] max-w-md overflow-y-auto rounded-3xl bg-white p-0 text-[#123D2C] shadow-xl backdrop:bg-black/55">
      <header className="sticky top-0 flex items-center justify-between gap-2 border-b border-[#DCE8D9] bg-white px-4 py-3"><h2 className="font-black">{title}</h2><button className={primary} disabled={busy} onClick={close}>Fechar</button></header>
      <div className="grid min-w-0 gap-3 p-4 text-sm">{!(screen==="history"||screen==="groups"||screen==="people")&&<strong>{person.fullName}</strong>}{alerts}
        {screen==="people"&&people.map(personButton)}
        {screen==="upcoming"&&list}
        {screen==="linked"&&<>{upcoming}{offer}{options}</>}
        {screen==="options"&&<>
          {full&&first&&<>
            <p>{standard.name} · {shortDate(first.date)} · Sem vagas</p>
            {pass&&<button className={secondary} onClick={()=>ask({action:"book",entityId:pass.id,name:pass.name,destination:first.date})}>Agendar Passe em {shortDate(first.date)}</button>}
            {next?<button className={primary} onClick={()=>ask({action:"book",entityId:standard.id,name:standard.name,destination:next.date})}>Próxima vaga · {shortDate(next.date)}</button>:<p>Sem outra vaga na agenda aberta.</p>}
            <a className={secondary+" text-center"} target="_blank" rel="noopener noreferrer" href={receptionLink(TUCXA_RECEPTION_WHATSAPP,standard.name,shortDate(first.date))}>Solicitar excedente à Recepção ↗</a>
            {data.canChange&&first.alternatives.length>0&&<button className={secondary} onClick={()=>setScreen("change")}>Ver Entidades com vaga · apenas uma troca de padrão</button>}
            {data.preferences.defaultEntityChangedAt&&<p>A troca única de Entidade padrão já foi usada.</p>}
          </>}
          {!full&&<>
            {data.dates.filter(d=>d.entities.length).map(d=><div key={d.date} className="grid gap-1"><strong>{d.label}</strong>{d.entities.map(e=><button className={secondary} key={e.id} onClick={()=>ask({action:"book",entityId:e.id,name:e.displayName,destination:d.date})}>{e.displayName} · {e.available} livre(s)</button>)}</div>)}
            <a className={secondary+" text-center"} href={"https://wa.me/"+TUCXA_RECEPTION_WHATSAPP} target="_blank" rel="noopener noreferrer">Falar com a Recepção ↗</a>
          </>}
        </>}
        {screen==="history"&&<>
          <p className="text-xs text-slate-600">De 28/09/2026 até hoje. Inclui cancelamentos e omite registros excluídos.</p>
          {summaries.map(s=><button key={s.id} className={rowStyle+" gap-2 py-2"} onClick={()=>{setSummary(s);setScreen("groups");}}>
            <span><strong className="block">{s.name}</strong>{s.count} {s.count===1?"agendamento":"agendamentos"} · {s.groups.length} {s.groups.length===1?"Entidade":"Entidades"}
            {s.limited&&<small className="block">Somente reservas feitas por você</small>}</span><strong>Detalhes ›</strong>
          </button>)}
        </>}
        {screen==="groups"&&summary&&<>
          <strong>{summary.name}</strong>
          {!summary.count&&<p>Sem agendamentos visíveis desde 28/09/2026.</p>}
          {summary.groups.map(g=><section className={surface} key={g.id}><strong>{g.name} · {g.dates.length}</strong>
          <div className="flex flex-wrap gap-1">{g.dates.map((d,i)=><span key={i} className="rounded-lg bg-[#E9F2E7] px-2 py-1 text-xs font-semibold">{shortDate(d)}</span>)}</div></section>)}
          <button className={secondary} onClick={close}>Voltar ao resumo</button>
        </>}
        {screen==="change"&&first&&<>
          <p className="rounded-xl bg-amber-50 p-3">A casa permite trocar a Entidade padrão <strong>uma única vez</strong>. A troca não reserva a vaga.</p>
          <strong>Disponibilidade em {shortDate(first.date)}</strong>
          {first.alternatives.map(e=><button key={e.id} className={secondary} onClick={()=>ask({action:"default",entityId:e.id,name:e.name,destination:first.date})}>{e.name} · {e.available} livre(s)</button>)}
        </>}
        {screen==="details"&&selected&&<>
          <div className={surface}><strong>{selected.entityName}</strong><p>{shortDate(selected.appointmentDate)} · {selected.appointmentTime.slice(0,5)}</p>
          <span className={"rounded-lg px-2 py-1 font-bold "+statusClasses(selected.status)}>Reserva · {statusLabel(selected.status)}</span>
          {selected.firstTimeIndicatorActive&&<strong>Primeira vez</strong>}<p>{confirmation(selected.confirmationStatus)}</p>{selected.order&&<p>Ordem de agendamento · {selected.order}</p>}</div>
          <a className="underline" href={TUCXA_MAPS_URL} target="_blank" rel="noopener noreferrer">{TUCXA_ADDRESS_SHORT}</a>
          {selected.editable&&<><details><summary className={secondary+" cursor-pointer"}>Reagendar com a mesma Entidade</summary>
          <div className="mt-2 grid gap-2">{changes.length?changes.map(d=><button key={d.date} className={secondary} onClick={()=>ask({action:"move",item:selected,entityId:selected.entityId,name:selected.entityName,destination:d.date})}>{d.label}</button>):<p>Não há outra data livre. Consulte a Recepção.</p>}</div></details>
          <button className="rounded-xl bg-red-50 p-3 font-bold text-red-800" onClick={()=>ask({action:"cancel",item:selected,entityId:selected.entityId,name:selected.entityName})}>Cancelar agendamento</button></>}
        </>}
        {screen==="confirm"&&operation&&<>
          <strong className="text-lg">{operation.name}</strong>
          {operation.item&&<p>Data atual · {shortDate(operation.item.appointmentDate)}</p>}
          {operation.destination&&operation.action!=="default"&&<p>Data escolhida · {shortDate(operation.destination)}</p>}
          {operation.action==="default"&&<p>Esta é a única troca permitida. Depois, confirme o agendamento separadamente.</p>}
          {operation.action==="cancel"&&<p>O cancelamento libera sua vaga para outra pessoa.</p>}
          <button className={primary} disabled={busy} onClick={()=>void run()}>{busy?"Aguarde…":({cancel:"Confirmar cancelamento",move:"Confirmar reagendamento",book:"Confirmar agendamento",default:"Confirmar troca única"})[operation.action]}</button>
          <button className={secondary} disabled={busy} onClick={close}>Voltar sem alterar</button>
        </>}
      </div></dialog>}
  </>;
}
