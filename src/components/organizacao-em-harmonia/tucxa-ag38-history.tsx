"use client";

import { ag61CompactDateLabel } from "@/lib/organizacao-em-harmonia/tucxa-ag61";

import { useEffect, useMemo, useRef, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { historyStats, historyGroups, historyCsvCell, historyDetails, historyPeriod, type HistoryRow, type HistoryEntity, type HistoryGroup } from "@/lib/organizacao-em-harmonia/tucxa-ag38-history";

const API = "/api/organizacao-em-harmonia/filhos-corrente/agendamento-piloto/historico";
const field = "min-w-0 w-full rounded-xl border border-slate-300 bg-white p-2.5 text-sm";
const button = "rounded-xl bg-[#123D2C] px-3 py-2 text-sm font-bold text-white disabled:opacity-50";
const secondary = "rounded-xl border border-[#123D2C]/20 bg-white px-3 py-2 text-sm font-bold text-[#123D2C] disabled:opacity-50";
const fmt = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 2 });
const dateLabel = (s: string) => s.split("-").reverse().join("/");
export function ServiceDatePicker({label,value,dates,disabled,onChange,allowClear=true,compact=false}:{label:string;value:string;dates:string[];disabled:boolean;onChange:(date:string)=>void;allowClear?:boolean;compact?:boolean}) {
  const [open,setOpen]=useState(false);
  const [month,setMonth]=useState("");
  const [page,setPage]=useState(0);
  const [monthPage,setMonthPage]=useState(0);
  const sorted=[...new Set(dates)].sort();
  const months=[...new Set(sorted.map(d=>d.slice(0,7)))];
  const items=month?sorted.filter(d=>d.startsWith(month+"-")):months;
  const current=month?page:monthPage;
  const changePage=month?setPage:setMonthPage;
  const monthLabel=(m:string)=>new Date(m+"-01T12:00:00Z").toLocaleDateString("pt-BR",{month:"long",year:"numeric",timeZone:"UTC"});
  const fullLabel=(d:string)=>{const date=new Date(d+"T12:00:00Z");return dateLabel(d)+" · "+(Math.floor((date.getUTCDate()-1)/7)+1)+"ª "+date.toLocaleDateString("pt-BR",{weekday:"long",timeZone:"UTC"})+" do mês";};
  return <div className={compact?"grid min-w-0":"grid min-w-0 gap-1 text-sm font-bold"}>{!compact && <span>{label}</span>}
    <button type="button" aria-label={compact?label+": "+(value?ag61CompactDateLabel(value):"Selecionar data"):undefined}
      className={compact?"flex h-full min-h-[3.5rem] min-w-0 w-full flex-col items-center justify-center gap-0.5 rounded-xl border border-slate-300 bg-white px-1 py-1.5 text-center disabled:opacity-50":field+" text-left"}
      disabled={disabled} onClick={()=>{setMonth("");setPage(0);setMonthPage(0);setOpen(true);}}>
      {compact ? <><span className="block whitespace-nowrap text-[clamp(10px,3.3vw,14px)] font-bold leading-tight">{value?ag61CompactDateLabel(value):"Selecionar data"}</span><span className="block text-[9px] font-medium leading-tight text-slate-600">Toque para abrir ou avance/retroceda nos botões abaixo</span></> : (value?fullLabel(value):"Selecione uma data de atendimento")}
    </button>
    {open&&<div className="fixed inset-0 z-[250] flex items-center justify-center bg-black/50 p-3" onKeyDown={e=>{if(e.key==="Escape"){e.stopPropagation();if(month)setMonth("");else setOpen(false);}}}>
      <section role="dialog" aria-modal="true" aria-label={month?monthLabel(month):"Selecionar mês e ano"} className="grid max-h-[85vh] w-full max-w-md gap-2 overflow-y-auto rounded-2xl bg-white p-3 shadow-xl">
        <div className="flex items-center justify-between gap-2"><strong>{month?monthLabel(month):"Selecionar mês e ano"}</strong><button autoFocus type="button" className={secondary} onClick={()=>{if(month)setMonth("");else setOpen(false);}}>Fechar</button></div>
        {!items.length&&<p>Nenhuma data disponível.</p>}
        {items.slice(current*4,current*4+4).map(item=><button key={item} type="button" className={secondary+" text-left"} onClick={()=>{if(month){onChange(item);setOpen(false);}else{setMonth(item);setPage(0);}}}>{month?fullLabel(item):monthLabel(item)}</button>)}
        <div className="flex items-center justify-between gap-1"><button type="button" className={secondary} disabled={current===0} onClick={()=>changePage(current-1)}>Anterior</button><span>{current+1} / {Math.max(1,Math.ceil(items.length/4))}</span><button type="button" className={secondary} disabled={(current+1)*4>=items.length} onClick={()=>changePage(current+1)}>Próxima</button></div>
        {allowClear&&<button type="button" className={secondary} onClick={()=>{onChange("");setOpen(false);}}>Limpar data</button>}
      </section></div>}
  </div>;
}
type DateMode = "all" | "day" | "period" | "month";
type Action = "reschedule" | "change" | "cancel" | "archive" | "priority" | "arrived" | "absent";
type Destination = { id: string; name: string; dates: { date: string; available: number }[] };
const actions: [Action,string][] = [["reschedule","Reagendar"],["change","Trocar entidade"],["cancel","Cancelar"],["archive","Excluir"],["priority","Priorizar"],["arrived","Chegou"],["absent","Não chegou"]];
async function authHeaders() {
  const { data } = await supabaseBrowser.auth.getSession();
  if (!data.session?.access_token) throw new Error("Sessão expirada. Entre novamente.");
  return { Authorization: `Bearer ${data.session.access_token}`, "Content-Type": "application/json" };
}

async function operate(body: Record<string, unknown>) {
  const headers = await authHeaders();
  let requestBody = body;
  for (let attempt = 0; attempt < 3; attempt++) {
    const r = await fetch(API, { method: "POST", headers, body: JSON.stringify(requestBody), cache: "no-store" });
    const data = await r.json();
    if (r.ok) return data;
    const c = data.excessConfirmation;
    if (r.status === 409 && c && Number.isSafeInteger(c.required) && c.required > 0 && typeof c.challenge === "string" && attempt < 2) {
      if (!window.confirm(`ATENDIMENTO ACIMA DO LIMITE\nData: ${dateLabel(c.date)}\nCapacidade: ${c.capacity}\nOcupação atual: ${c.booked}\nNovos excedentes: ${c.required}\nAutorizar como Recepção? A capacidade normal não será alterada.`)) throw new Error("Autorização excepcional cancelada.");
      requestBody = { ...body, maxConfirmedExcess: c.required, excessAppointmentIds: c.appointmentIds || [], excessChallenge: c.challenge };
      continue;
    }
    throw new Error(data.error || "Não foi possível concluir a operação.");
  }
  throw new Error("Ocupação alterada. Consulte novamente.");
}

function monthBounds(month: string) {
  if (!/^\d{4}-\d{2}$/.test(month)) throw new Error("Selecione mês e ano.");
  const [y,m] = month.split("-").map(Number);
  if (m < 1 || m > 12) throw new Error("Mês inválido.");
  return [month + "-01", month + "-" + String(new Date(Date.UTC(y,m,0)).getUTCDate()).padStart(2,"0")];
}

export function TucxaAg38History({ manage = false, onChanged }: { manage?: boolean; onChanged?: () => void }) {
  const [mode,setMode] = useState<DateMode>("all");
  const [dates,setDates]=useState<string[]>([]);
  const [from,setFrom] = useState("");
  const [to,setTo] = useState("");
  const [month,setMonth] = useState("");
  const [person,setPerson] = useState("");
  const [personKey,setPersonKey] = useState("");
  const [entity,setEntity] = useState("");
  const [status,setStatus] = useState("all");
  const [group,setGroup] = useState<HistoryGroup>("entity");
  const [order,setOrder] = useState("alpha");
  const [detail,setDetail] = useState("");
  const [detailPage,setDetailPage] = useState(1);
  const [rows,setRows] = useState<HistoryRow[]>([]);
  const [entities,setEntities] = useState<HistoryEntity[]>([]);
  const [loaded,setLoaded] = useState(false);
  const [page,setPage] = useState(1);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [notice,setNotice] = useState("");
  const [link,setLink] = useState("");
  const [selection,setSelection] = useState<{ row: HistoryRow; action: Action } | null>(null);
  const selectionRef = useRef<HTMLElement>(null);
  useEffect(() => { if (selection) selectionRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, [selection]);
  const [destinations,setDestinations] = useState<Destination[]>([]);
  const [destination,setDestination] = useState("");
  const [targetDate,setTargetDate] = useState("");
  const [reason,setReason] = useState("");
  const [priority,setPriority] = useState("0");
  const [notify,setNotify] = useState(true);
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const response = await fetch(API + "?catalog=1" + (manage ? "&manage=1" : ""), { headers: await authHeaders(), cache: "no-store" });
        const data = await response.json();
        if (active && response.ok){setEntities(data.entities);setDates(data.dates||[]);}
      } catch { /* The query button retries catalog loading. */ }
    })();
    return () => { active = false; };
  }, [manage]);
  const names = useMemo(() => new Map(entities.map(e => [e.id,e.name])),[entities]);
  const people = useMemo(() => [...new Map(rows.map(r => [r.personId || r.id, r.name])).entries()].sort((a,b) => a[1].localeCompare(b[1],"pt-BR")), [rows]);
  const filtered = useMemo(() => rows.filter(r => !personKey || (r.personId || r.id) === personKey).filter(r => status === "all" || (status === "archived" ? r.archived : status === "canceled" ? !r.archived && r.status === "cancelado" : !r.archived && r.status !== "cancelado" && (status === "active" || r.arrival === status))),[rows,status,personKey]);
  const stats = useMemo(() => historyStats(filtered),[filtered]);
  const period = useMemo(()=>historyPeriod(filtered),[filtered]);
  const groups = useMemo(() => { const result=historyGroups(filtered,group,names); return order==="total" ? result.sort((a,b)=>b.total-a.total) : order==="arrived" ? result.sort((a,b)=>b.arrived-a.arrived) : order==="canceled" ? result.sort((a,b)=>b.canceled-a.canceled) : group==="weekday" ? result.sort((a,b)=>Number(a.id)-Number(b.id)) : result; },[filtered,group,names,order]);
  const detailRows=useMemo(()=>historyDetails(filtered,group,detail).sort((a,b)=>a.date.localeCompare(b.date)||a.name.localeCompare(b.name,"pt-BR")),[filtered,group,detail]);
  const ranking=useMemo(()=>historyGroups(detailRows.filter(r=>!r.archived&&r.status!=="cancelado"&&r.arrival==="arrived"),group==="person"?"entity":"person",names).sort((a,b)=>b.total-a.total),[detailRows,group,names]);
  const dailyRows=useMemo(()=>{const catalog=new Map(entities.map(e=>[e.id,e])); const rank=(r:HistoryRow)=>{const d=new Date(r.date+"T12:00:00Z").getUTCDay();const e=catalog.get(r.entityId);return d===1?e?.monday??1000:d===2?e?.tuesday??1000:1000;};return [...detailRows].sort((a,b)=>a.date.localeCompare(b.date)||(order==="schedule"?rank(a)-rank(b):0)||(names.get(a.entityId)||"").localeCompare(names.get(b.entityId)||"","pt-BR")||a.name.localeCompare(b.name,"pt-BR"));},[detailRows,entities,names,order]);
  const results = manage ? filtered.length : groups.length;
  const pageCount = Math.max(1, Math.ceil(results/25));
  const currentPage = Math.min(page,pageCount);
  const offset = (currentPage-1)*25;

  async function load() {
    const p = new URLSearchParams();
    if (manage) p.set("manage","1");
    if (mode === "month") {
      const [a,b] = monthBounds(month);
      p.set("from",a); p.set("to",b);
    } else if (mode !== "all") {
      if (!from || (mode === "period" && (!to || to < from))) throw new Error("Informe um período válido.");
      p.set("from",from); p.set("to",mode === "day" ? from : to);
    }
    if (person.trim()) p.set("person",person.trim());
    if (entity) p.set("entity",entity);
    const r = await fetch(API + "?" + p.toString(), { headers: await authHeaders(), cache: "no-store" });
    const data = await r.json();
    if (!r.ok) throw new Error(data.error || "Erro ao consultar.");
    setDetail(""); setDetailPage(1); setRows(data.rows); setEntities(data.entities); setLoaded(true); setPage(1);
  }

  async function search() {
    setBusy(true); setError(""); setNotice(""); setLink(""); setLoaded(false); setRows([]); setPersonKey("");
    try { await load(); } catch(e) { setError(e instanceof Error ? e.message : "Erro ao consultar."); }
    finally { setBusy(false); }
  }

  async function open(row: HistoryRow, action: Action) {
    setBusy(true); setError(""); setNotice(""); setLink(""); setSelection(null);
    setReason(""); setPriority(String(row.priority)); setNotify(true); setDestinations([]); setDestination(""); setTargetDate("");
    try {
      if (action === "reschedule") {
        const data = await operate({ action: "reschedule-options", appointmentId: row.id });
        const options: Destination[] = (data.options ?? []).map((e: { entityId: string; name: string; dates: Destination["dates"] }) => ({ id:e.entityId,name:e.name,dates:e.dates.filter(d => d.date !== row.date || e.entityId !== row.entityId) })).filter((e: Destination) => e.dates.length);
        if (!options.length) throw new Error("Nenhuma data disponível.");
        setDestinations(options); setDestination(options[0].id); setTargetDate(options[0].dates[0].date);
      } else if (action === "change") {
        const data = await operate({ action: "entity-change-options", appointmentId: row.id, mode: "individual", appointmentDate: row.date, sourceEntityId: row.entityId });
        const options: Destination[] = (data.options?.entities ?? []).map((e: { id: string; name: string; available: number }) => ({ id:e.id,name:e.name,dates:[{date:row.date,available:e.available}] }));
        if (!options.length) throw new Error("Nenhuma entidade autorizada para esta troca.");
        setDestinations(options); setDestination(options[0].id);
      }
      setSelection({row,action});
    } catch(e) { setError(e instanceof Error ? e.message : "Erro ao consultar opções."); }
    finally { setBusy(false); }
  }

  async function submit() {
    if (!selection || busy) return;
    const {row,action} = selection;
    let body: Record<string,unknown> = { appointmentId: row.id };
    if (action === "priority") {
      if (!/^\d+$/.test(priority) || Number(priority)>999) { setError("Prioridade de 0 a 999."); return; }
      body = {...body,action:"set-service-priority",priority:Number(priority)};
    } else if (action === "reschedule") body = {...body,action:"reschedule-appointment",entityId:destination,appointmentDate:targetDate,confirmation:"REAGENDAR"};
    else if (action === "change") body = {...body,action:"change-entity",entityId:destination,sourceEntityId:row.entityId,appointmentDate:row.date,reason:reason.trim() || "Troca realizada pela Recepção.",notify};
    else if (action === "cancel" || action === "archive") {
      if (!reason.trim()) { setError("Informe o motivo."); return; }
      body = {...body,action,reason:reason.trim(),...(action === "archive" ? {confirmation:"EXCLUIR"} : {})};
    } else body = {...body,action:"mark-arrival",arrivalStatus:action};
    if (!window.confirm(`${actions.find(a=>a[0]===action)?.[1]} — ${row.name} — ${dateLabel(row.date)}? ${action==="archive" ? "A vaga será liberada e a exclusão ficará registrada no histórico." : ""}`)) return;
    setBusy(true); setError(""); setNotice(""); setLink("");
    try {
      const result = await operate(body);
      setNotice(String(result.message || "Operação concluída.") + (result.notificationFailures?.length ? " Há avisos não enviados." : ""));
      if (result.confirmationUrl && !result.notification?.sent) setLink(result.confirmationUrl);
      setSelection(null); onChanged?.();
      try { await load(); } catch { setLoaded(false); setRows([]); setError("Operação concluída, mas falhou a atualização da lista. Consulte novamente."); }
    } catch(e) { setError(e instanceof Error ? e.message : "Não foi possível concluir. Consulte novamente antes de repetir."); }
    finally { setBusy(false); }
  }

  function printReport() {
    const win = window.open("", "_blank");
    if (!win) { setError("Permita pop-ups para imprimir o relatório."); return; }
    const doc = win.document;
    doc.title = "TUCXA - Histórico";
    const style = doc.createElement("style"); style.textContent = "body{font:12px Arial;color:#123D2C;padding:12px}table{border-collapse:collapse;width:100%}th,td{padding:6px;border:1px solid #aaa;text-align:left}thead{display:table-header-group}tr{break-inside:avoid}";
    doc.head.append(style);
    const title = doc.createElement("h1"); title.textContent = "TUCXA — Histórico de Agendamentos"; doc.body.append(title);
    const info = doc.createElement("p"); info.textContent = `Período: ${period.first||"—"} a ${period.last||"—"} | Total: ${stats.total} | Média: ${fmt(stats.average)} | Mínimo: ${stats.min} | Máximo: ${stats.max}. Datas com registros; cancelados e excluídos conforme filtro.`; doc.body.append(info);
    const table = doc.createElement("table"), head = table.createTHead(), h = head.insertRow();
    for (const label of ["Grupo","Total","Média","Menor","Maior","Chegou","Não chegou","Cancelado","Excluído"]) { const cell=doc.createElement("th"); cell.textContent=label; h.append(cell); }
    const tbody=table.createTBody();
    for (const g of groups) { const row=tbody.insertRow(); for (const val of [group==="person"?g.label+" ("+g.id.slice(0,8)+")":g.label,g.total,fmt(g.average),g.min,g.max,g.arrived,g.absent,g.canceled,g.archived]) row.insertCell().textContent=String(val); }
    doc.body.append(table); if(detail){const heading=doc.createElement("h2");heading.textContent="Detalhamento";doc.body.append(heading);const t=doc.createElement("table");for(const r of dailyRows){const tr=t.insertRow();for(const v of [dateLabel(r.date),names.get(r.entityId)||"Entidade não identificada",r.name,r.personId.slice(0,8),r.archived?"Excluído":r.status,r.arrival])tr.insertCell().textContent=v;}doc.body.append(t);} win.opener=null; win.focus(); win.print();
  }

  function exportCsv() {
    const lines = detail ? [["Data","Entidade","Consulente","Cadastro","Situação","Presença"],...dailyRows.map(r=>[r.date,names.get(r.entityId)||"",r.name,r.personId,r.archived?"Excluído":r.status,r.arrival])] : [["Grupo","ID","Total","Média diária","Menor","Maior","Chegou","Não chegou","Cancelado","Excluído","Excedente","Primeira vez"],
      ...groups.map(g=>[g.label,g.id,g.total,fmt(g.average),g.min,g.max,g.arrived,g.absent,g.canceled,g.archived,g.excess,g.firstTime])];
    const url = URL.createObjectURL(new Blob(["\ufeff"+lines.map(l=>l.map(historyCsvCell).join(";")).join("\r\n")],{type:"text/csv;charset=utf-8"}));
    const a = document.createElement("a"); a.href=url; a.download="tucxa-historico.csv"; a.click(); setTimeout(()=>URL.revokeObjectURL(url),1000);
  }

  return <section className="grid min-w-0 gap-3 rounded-2xl bg-white p-3 text-[#123D2C] ring-1 ring-[#123D2C]/10">
    <h2 className="text-lg font-black">{manage ? "Agendamentos" : "Histórico de Agendamentos"}</h2>
    <div className="grid gap-2 sm:grid-cols-2">
      <label className="grid gap-1 text-sm font-bold">Período<select className={field} value={mode} disabled={busy} onChange={e=>setMode(e.target.value as DateMode)}><option value="all">Todo o histórico (inclui futuros)</option><option value="day">Data específica</option><option value="period">Intervalo</option><option value="month">Mês / ano</option></select></label>
      {(mode==="day"||mode==="period") && <ServiceDatePicker label={mode==="day"?"Data":"Data inicial"} value={from} dates={dates} disabled={busy} onChange={setFrom}/>}
      {mode==="period" && <ServiceDatePicker label="Data final" value={to} dates={dates.filter(d=>d>=from)} disabled={busy} onChange={setTo}/>}
      {mode==="month" && <label className="grid gap-1 text-sm font-bold">Mês / ano<input className={field} type="month" value={month} disabled={busy} onChange={e=>setMonth(e.target.value)}/></label>}
      <label className="grid gap-1 text-sm font-bold">Consulente<input className={field} value={person} disabled={busy} onChange={e=>setPerson(e.target.value)} placeholder="Nome completo ou parte"/></label>
      {loaded && people.length > 0 && <label className="grid gap-1 text-sm font-bold">Cadastro específico<select className={field} value={personKey} disabled={busy} onChange={e=>{setPersonKey(e.target.value);setPage(1);}}><option value="">Todos os cadastros encontrados</option>{people.map(([id,name])=><option key={id} value={id}>{name} · {id.slice(0,8)}</option>)}</select></label>}
      <label className="grid gap-1 text-sm font-bold">Entidade<select className={field} value={entity} disabled={busy} onChange={e=>setEntity(e.target.value)}><option value="">Todas</option>{entities.map(e=><option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
      <label className="grid gap-1 text-sm font-bold">Situação<select className={field} value={status} disabled={busy} onChange={e=>{setStatus(e.target.value);setPage(1);}}><option value="all">Todas</option><option value="active">Não cancelados</option><option value="arrived">Chegou</option><option value="absent">Não chegou</option><option value="canceled">Cancelados</option><option value="archived">Excluídos</option></select></label>
      {!manage && <label className="grid gap-1 text-sm font-bold">Agrupar por<select className={field} value={group} onChange={e=>{setGroup(e.target.value as HistoryGroup);setDetail("");setDetailPage(1);setPage(1);}}><option value="entity">Entidade</option><option value="day">Dia</option><option value="month">Mês</option><option value="weekday">Dia da semana</option><option value="person">Consulente (por cadastro)</option></select></label>}
      {!manage && <label className="grid gap-1 text-sm font-bold">Ordenar<select className={field} value={order} onChange={e=>{setOrder(e.target.value);setPage(1);setDetailPage(1);}}><option value="alpha">Alfabética / cronológica</option><option value="total">Mais agendamentos</option><option value="arrived">Mais comparecimentos</option><option value="canceled">Mais cancelamentos</option><option value="schedule">Ordem atual de atendimento (detalhes por data)</option></select></label>}
    </div>
    <p className="text-xs text-slate-600">Use Consultar para aplicar data, consulente e entidade.</p>
    <button className={button} disabled={busy || !!selection} onClick={()=>void search()}>{busy?"Processando…":"Consultar"}</button>
    {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</p>}
    {notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm">{notice}</p>}
    {link && <p className="break-all text-sm">Link de confirmação para contato manual: <a className="underline" href={link} target="_blank" rel="noreferrer">{link}</a></p>}
    {selection && <section ref={selectionRef} role="dialog" aria-label="Confirmar operação" className="grid gap-3 rounded-xl border border-emerald-700 bg-emerald-50 p-3">
      <h3 className="font-black">{actions.find(a=>a[0]===selection.action)?.[1]} · {selection.row.name}</h3>
      {(selection.action==="reschedule"||selection.action==="change") && <label className="grid gap-1 text-sm font-bold">Destino<select className={field} value={destination} disabled={busy} onChange={e=>{setDestination(e.target.value);setTargetDate(destinations.find(d=>d.id===e.target.value)?.dates[0]?.date||"");}}>{destinations.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label>}
      {selection.action==="reschedule" && <label className="grid gap-1 text-sm font-bold">Nova data<select className={field} value={targetDate} disabled={busy} onChange={e=>setTargetDate(e.target.value)}>{destinations.find(d=>d.id===destination)?.dates.map(d=><option key={d.date} value={d.date}>{dateLabel(d.date)} · {d.available} vaga(s)</option>)}</select></label>}
      {["change","cancel","archive"].includes(selection.action) && <label className="grid gap-1 text-sm font-bold">Motivo<textarea className={field} maxLength={500} value={reason} disabled={busy} onChange={e=>setReason(e.target.value)}/></label>}
      {selection.action==="change" && <label className="text-sm"><input type="checkbox" checked={notify} disabled={busy} onChange={e=>setNotify(e.target.checked)}/> Avisar consulente (quando habilitado)</label>}
      {selection.action==="priority" && <label className="grid gap-1 text-sm font-bold">Prioridade (0 remove)<input type="number" min="0" max="999" className={field} value={priority} disabled={busy} onChange={e=>setPriority(e.target.value)}/></label>}
      <div className="flex flex-wrap gap-2"><button className={button} disabled={busy} onClick={()=>void submit()}>Confirmar</button><button className={secondary} disabled={busy} onClick={()=>setSelection(null)}>Voltar</button></div>
    </section>}
    {loaded && <>
      <p className="text-sm font-bold">{stats.total} registro(s) · {stats.days} data(s)</p>
      {!manage && <>
        <p className="text-sm">Período com registros: {period.first?dateLabel(period.first):"—"} a {period.last?dateLabel(period.last):"—"} · {period.people} consulentes identificados · {period.entities} entidades identificadas.</p>
        <p className="text-sm">Comparecimento entre presenças classificadas: {stats.arrived+stats.absent?fmt(100*stats.arrived/(stats.arrived+stats.absent))+"%":"Sem classificação"}</p>
        <div className="grid grid-cols-2 gap-2">{([["Total",stats.total],["Média diária",stats.average],["Menor quantidade",stats.min],["Maior quantidade",stats.max],["Chegou",stats.arrived],["Não chegou",stats.absent],["Cancelados",stats.canceled],["Excluídos",stats.archived],["Excedentes",stats.excess],["Primeira vez",stats.firstTime]] as [string,number][]).map(([label,value])=><div key={label} className="rounded-xl bg-[#E9F2E7] p-3"><p className="text-xs">{label}</p><p className="text-xl font-black">{fmt(value)}</p></div>)}</div>
        <p className="text-xs text-slate-600">Contagem de registros, inclusive cancelados e excluídos conforme filtro. Média, mínimo e máximo por data com registros do grupo; não inclui dias sem registros.</p>
        <div className="flex flex-wrap gap-2"><button className={secondary} onClick={exportCsv}>Exportar CSV (Excel)</button><button className={secondary} onClick={printReport}>Imprimir / salvar PDF</button></div>
        <label className="grid gap-1 text-sm font-bold">Detalhar grupo<select className={field} value={detail} onChange={e=>{setDetail(e.target.value);setDetailPage(1);}}><option value="">Selecione</option>{groups.map(g=><option key={g.id} value={g.id}>{g.label}{group==="person"?" · "+g.id.slice(0,8):""}</option>)}</select></label>
        {detail && <section className="grid gap-2 rounded-xl border p-3"><h3 className="font-bold">Detalhamento · {detailRows.length} registros</h3><p className="text-xs">Ordem de atendimento usa cadastro atual, não uma escala histórica congelada.</p>{(group==="entity"||group==="person")&&<><h4 className="font-bold">{group==="entity"?"Consulentes com mais comparecimentos":"Entidades com mais comparecimentos"}</h4>{ranking.slice(0,10).map(g=><p key={g.id} className="text-sm break-words">{g.label}{group==="entity"?" · "+g.id.slice(0,8):""}: {g.total}</p>)}</>}{dailyRows.slice((detailPage-1)*25,detailPage*25).map(r=><article key={r.id} className="border-t pt-2 text-sm break-words">{dateLabel(r.date)} · {names.get(r.entityId)||"Entidade não identificada"} · {r.name} ({r.personId.slice(0,8)||"sem cadastro"}) · {r.archived?"Excluído":r.status} · {r.arrival==="arrived"?"Chegou":r.arrival==="absent"?"Não chegou":"Presença não classificada"}</article>)}<div className="flex justify-between"><button className={secondary} disabled={detailPage<=1} onClick={()=>setDetailPage(n=>n-1)}>Anterior</button><button className={secondary} disabled={detailPage*25>=dailyRows.length} onClick={()=>setDetailPage(n=>n+1)}>Próxima</button></div></section>}
        <table className="hidden w-full table-fixed border-collapse text-sm sm:table">
          <thead><tr className="bg-[#E9F2E7] text-left"><th className="w-2/5 p-2">Grupo</th><th className="p-2 text-right">Total</th><th className="p-2 text-right">Média</th><th className="p-2 text-right">Menor</th><th className="p-2 text-right">Maior</th></tr></thead>
          <tbody>{groups.slice(offset,offset+25).map(g=><tr key={g.id} className="border-b"><td className="break-words p-2 font-bold">{group==="day"?dateLabel(g.label):g.label}{group==="person" && <small className="block font-normal">{g.id.slice(0,8)}</small>}</td><td className="p-2 text-right">{g.total}</td><td className="p-2 text-right">{fmt(g.average)}</td><td className="p-2 text-right">{g.min}</td><td className="p-2 text-right">{g.max}</td></tr>)}</tbody>
        </table>
        {groups.slice(offset,offset+25).map(g=><article key={g.id} className="grid gap-1 rounded-xl border p-3 sm:hidden"><h3 className="break-words font-black">{group==="day"?dateLabel(g.label):g.label}</h3>{group==="person" && <p className="text-xs text-slate-500">Cadastro: {g.id.slice(0,8)}</p>}<div className="grid grid-cols-2 gap-1 text-sm"><span>Total: <b>{g.total}</b></span><span>Média: <b>{fmt(g.average)}</b></span><span>Menor: <b>{g.min}</b></span><span>Maior: <b>{g.max}</b></span></div></article>)}
      </>}
      {manage && filtered.slice(offset,offset+25).map(row=><article key={row.id} className="grid gap-2 rounded-xl border p-3">
        <div><h3 className="break-words font-black">{row.name}</h3><p className="text-sm">{dateLabel(row.date)} · {names.get(row.entityId)||"Entidade não identificada"}</p><p className="text-xs text-slate-600">Registro: {row.id.slice(0,8)} · Cadastro: {row.personId.slice(0,8)||"não vinculado"}</p></div>
        <p className="text-sm">{row.archived?"Excluído":row.status} · {row.arrival==="arrived"?"Chegou":row.arrival==="absent"?"Não chegou":"Chegada pendente"}{row.priority>0?` · Prioridade ${row.priority}`:""}{row.firstTime?" · Primeira Vez":""}{row.excess?` · ${row.excess}`:""}</p>
        {row.archived && <p className="break-words text-xs">Motivo: {row.archiveReason}</p>}
        {!row.archived && <div className="flex flex-wrap gap-2">{actions.filter(([id])=>row.status==="cancelado"?id==="archive":true).map(([id,label])=><button key={id} className={secondary} disabled={busy||!!selection} onClick={()=>void open(row,id)}>{label}</button>)}</div>}
      </article>)}
      {!results && <p className="text-sm">Nenhum resultado.</p>}
      {pageCount>1 && <div className="flex items-center justify-between gap-2"><button className={secondary} disabled={currentPage<=1||busy||!!selection} onClick={()=>setPage(currentPage-1)}>Anterior</button><span className="text-sm">{currentPage}/{pageCount}</span><button className={secondary} disabled={currentPage>=pageCount||busy||!!selection} onClick={()=>setPage(currentPage+1)}>Próxima</button></div>}
    </>}
  </section>;
}
