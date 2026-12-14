"use client";

import { FormEvent, useState } from "react";
import { CaixaClaroModal } from "@/components/caixa-claro/caixa-claro-modal";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { CaixaPeriod, DateBounds, futureDate, inBounds, transactionDay } from "@/lib/caixa-claro-v2-period";
import { CaixaTransaction, FamilyAccount, FamilyMember, IncomeEvent, PlannedItem, formatMoney, formatShortDate } from "@/lib/caixa-claro";

type Base = { open: boolean; onClose: () => void };
export type CaixaViewMode = "family" | "individual";

export function CaixaV2SummaryCard({ label, value, tone, onClick }: { label: string; value?: string; tone: "blue" | "green" | "orange" | "cyan" | "red"; onClick?: () => void }) {
  const tones = {
    blue: "border-[#00334E]/15 bg-white text-[#00334E]",
    green: "border-emerald-200 bg-emerald-50 text-emerald-900",
    orange: "border-amber-200 bg-amber-50 text-amber-950",
    cyan: "border-cyan-200 bg-cyan-50 text-cyan-950",
    red: "border-rose-200 bg-rose-50 text-rose-950",
  };
  return <button type="button" disabled={!onClick} onClick={onClick} className={`min-h-24 rounded-2xl border p-3 text-left shadow-sm sm:min-h-28 sm:p-4 ${tones[tone]} ${onClick ? "transition hover:shadow-lg focus:outline-none focus:ring-2 focus:ring-cyan-400" : "cursor-default"}`}>
    <span className="block text-[11px] font-black uppercase tracking-wide sm:text-xs">{label}</span>
    {value && <span className="mt-2 block truncate text-xl font-black sm:text-2xl">{value}</span>}
    {onClick && <span className="mt-2 block text-[10px] font-black uppercase tracking-wider opacity-75">Toque para abrir</span>}
  </button>;
}

export function CaixaV2CadastrosModal({open,onClose,member,members,accounts,viewMode,setViewMode,personId,setPersonId,onOpen,onChanged}: Base & {
  member: FamilyMember; members: FamilyMember[]; accounts: FamilyAccount[];
  viewMode: CaixaViewMode; setViewMode: (mode: CaixaViewMode) => void;
  personId: string; setPersonId: (id: string) => void;
  onOpen: (name: "movements" | "income") => void; onChanged: () => Promise<void>;
}) {
  const [selectedMember, setSelectedMember] = useState("");
  const [newName, setNewName] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState("");
  const canAdmin = member.role === "owner" || member.role === "admin";
  const unlinked = members.filter(item => !item.auth_user_id);

  async function invite(event: FormEvent) {
    event.preventDefault();
    if (!canAdmin || busy) return;
    setBusy(true);setInfo("");
    try {
      const {data:{session}} = await supabaseBrowser.auth.getSession();
      if (!session) throw new Error("Sessão expirada; entre novamente.");
      const response = await fetch("/api/caixa-claro/convites", {
        method: "POST", headers: {"Content-Type":"application/json", Authorization:`Bearer ${session.access_token}`},
        body: JSON.stringify({ memberId: selectedMember || null, fullName: selectedMember ? null : newName.trim(), email: inviteEmail.trim() }),
      });
      const payload = await response.json() as {error?: string; message?: string};
      if (!response.ok) throw new Error(payload.error || "Não foi possível enviar o convite.");
      setInfo(payload.message || "Convite solicitado.");
      setInviteEmail("");setNewName("");setSelectedMember("");
      await onChanged();
    } catch (err) { setInfo(err instanceof Error ? err.message : "Erro ao enviar convite."); }
    finally { setBusy(false); }
  }

  return <CaixaClaroModal open={open} onClose={onClose} title="Cadastros" subtitle="Configure a visualização e consulte os cadastros autorizados.">
    <section className="space-y-2">
      <h3 className="font-black text-[#00334E]">Tipo de análise</h3>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={() => setViewMode("family")} aria-pressed={viewMode === "family"} className={`rounded-xl border px-3 py-3 text-sm font-bold ${viewMode === "family" ? "bg-[#00334E] text-white" : "bg-white"}`}>Família</button>
        <button type="button" onClick={() => setViewMode("individual")} aria-pressed={viewMode === "individual"} className={`rounded-xl border px-3 py-3 text-sm font-bold ${viewMode === "individual" ? "bg-[#00334E] text-white" : "bg-white"}`}>Individual</button>
      </div>
      {viewMode === "individual" && <label className="block text-sm font-bold">Pessoa
        <select className="mt-1 w-full rounded-xl border px-3 py-3" value={personId} onChange={e => setPersonId(e.target.value)}>
          {members.map(item => <option key={item.id} value={item.id}>{item.display_name || item.full_name}</option>)}
        </select>
      </label>}
      <p className="text-xs text-slate-600">A visão individual considera rendas e lançamentos atribuídos à pessoa. Lançamentos compartilhados ou sem identificação individual não são redistribuídos automaticamente. Esta escolha é um filtro de visualização, não uma nova família no banco.</p>
    </section>
    <section className="mt-6 space-y-2">
      <h3 className="font-black text-[#00334E]">Pessoas e acessos</h3>
      {members.map(item => <p key={item.id} className="rounded-lg bg-slate-50 p-3 text-sm"><strong>{item.display_name || item.full_name}</strong> · {item.role === "owner" ? "Responsável" : item.role === "admin" ? "Administrador" : "Membro"} · {item.auth_user_id ? "Acesso vinculado" : "Sem login vinculado"}</p>)}
    </section>
    {canAdmin && <form className="mt-6 space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-4" onSubmit={invite}>
      <h3 className="font-black text-[#00334E]">Convidar pessoa da família</h3>
      <p className="text-xs leading-relaxed text-slate-600">Somente responsável/administrador. O convite utiliza Supabase Auth e depende da configuração do e-mail e dos endereços de redirecionamento.</p>
      <label className="block text-sm font-bold">Vincular a cadastro sem login
        <select value={selectedMember} onChange={e => setSelectedMember(e.target.value)} className="mt-1 w-full rounded-xl border bg-white px-3 py-3">
          <option value="">Criar novo membro</option>
          {unlinked.map(item => <option key={item.id} value={item.id}>{item.full_name}</option>)}
        </select>
      </label>
      {!selectedMember && <label className="block text-sm font-bold">Nome completo
        <input required maxLength={120} value={newName} onChange={e => setNewName(e.target.value)} className="mt-1 w-full rounded-xl border bg-white px-3 py-3" />
      </label>}
      <label className="block text-sm font-bold">E-mail para convite
        <input required type="email" autoComplete="off" value={inviteEmail} onChange={e => setInviteEmail(e.target.value)} className="mt-1 w-full rounded-xl border bg-white px-3 py-3" />
      </label>
      <button type="submit" disabled={busy} className="rounded-xl bg-[#07503c] px-5 py-3 text-sm font-black text-white disabled:opacity-50">{busy ? "Enviando…" : "Enviar convite"}</button>
      {info && <p role="status" className="rounded-lg bg-white p-3 text-sm">{info}</p>}
    </form>}
    <section className="mt-6 space-y-3">
      <h3 className="font-black text-[#00334E]">Contas bancárias cadastradas</h3>
      {accounts.map(item => <p key={item.id} className="rounded-lg border border-slate-200 p-3 text-sm"><strong>{item.nickname}</strong> · {item.institution}</p>)}
      <button type="button" onClick={() => onOpen("movements")} className="rounded-xl bg-[#00334E] px-4 py-3 text-sm font-bold text-white">Cadastrar banco e importar extrato</button>
      <h3 className="pt-2 font-black text-[#00334E]">Receitas por pessoa</h3>
      <button type="button" onClick={() => onOpen("income")} className="rounded-xl border border-[#00334E] px-4 py-3 text-sm font-bold">Cadastrar renda</button>
    </section>
  </CaixaClaroModal>;
}

export function CaixaV2DetailsModal({ open,onClose,type,bounds,period,transactions,incomes,accounts,members,viewMode,personId,onAddIncome }: Base & {
  type: "income" | "expense"; bounds: DateBounds; period: CaixaPeriod;
  transactions: CaixaTransaction[]; incomes: IncomeEvent[]; accounts: FamilyAccount[]; members: FamilyMember[];
  viewMode: CaixaViewMode; personId: string; onAddIncome: () => void;
}) {
  const txs = transactions.filter(tx => inBounds(tx.occurred_at,bounds) && tx.kind === type && (viewMode === "family" || tx.member_id === personId));
  const formal = type === "income" ? incomes.filter(item => item.status !== "canceled" && inBounds(item.competence_date,bounds) && (viewMode === "family" || item.member_id === personId)) : [];
  const totalMovements = txs.reduce((sum,item)=>sum+Math.abs(item.amount_cents),0);
  const recognizedIncome = formal.reduce((sum,item)=>sum+Math.max(0,item.received_cents),0);
  void accounts;void members;void period;
  return <CaixaClaroModal open={open} onClose={onClose} title={type === "income" ? "Receitas" : "Despesas"} subtitle={`Período de ${formatShortDate(bounds.from)} a ${formatShortDate(bounds.to)}`}>
    <div className="grid grid-cols-2 gap-2">
      <p className="rounded-xl bg-slate-100 p-3 text-sm">{type === "income" ? "Rendas formalizadas" : "Movimentos classificados"}<strong className="mt-1 block text-lg">{formatMoney(type === "income" ? recognizedIncome : totalMovements)}</strong></p>
      <p className="rounded-xl bg-slate-100 p-3 text-sm">Lançamentos bancários<strong className="mt-1 block text-lg">{formatMoney(totalMovements)}</strong></p>
    </div>
    <p className="mt-3 text-xs leading-relaxed text-slate-600">A composição de receitas deve evitar dupla contagem entre rendas e créditos bancários conciliados. Os valores são informativos e dependem da classificação e da conciliação realizadas.</p>
    {type === "income" && <>
      <div className="mt-5 flex items-center justify-between gap-2"><h3 className="font-black">Rendas cadastradas</h3><button type="button" onClick={onAddIncome} className="rounded-lg border px-3 py-2 text-xs font-bold">Cadastrar renda</button></div>
      {formal.map(item => <p key={item.id} className="mt-2 rounded-lg border p-3 text-sm"><strong>{item.source_name}</strong> · {formatShortDate(item.competence_date)}<span className="block text-slate-600">Prevista: {formatMoney(item.net_cents)} · Recebida: {formatMoney(item.received_cents)}</span></p>)}
    </>}
    <h3 className="mt-5 font-black">Movimentos classificados</h3>
    {txs.length === 0 && <p className="mt-2 text-sm text-slate-500">Nenhum movimento encontrado no filtro.</p>}
    {txs.slice(0,100).map(tx => <p key={tx.id} className="mt-2 flex items-start justify-between gap-2 rounded-lg border p-3 text-sm"><span className="min-w-0 break-words">{tx.description}<span className="block text-xs text-slate-500">{formatShortDate(transactionDay(tx.occurred_at))}</span></span><strong className="shrink-0">{formatMoney(Math.abs(tx.amount_cents))}</strong></p>)}
    {txs.length > 100 && <p className="mt-2 text-xs text-slate-600">Exibidos os primeiros 100 movimentos do período.</p>}
    {viewMode === "individual" && <p className="mt-4 text-xs text-amber-800">Movimentos sem identificação de pessoa não entram na análise individual.</p>}
  </CaixaClaroModal>;
}

export function CaixaV2ProjectionsModal({open,onClose,baseBalance,incomes,planned,viewMode,personId}: Base & {
  baseBalance: number; incomes: IncomeEvent[]; planned: PlannedItem[]; viewMode: CaixaViewMode; personId: string;
}) {
  const [days,setDays] = useState<30 | 60 | 90>(30);
  const end = futureDate(days);
  const start = futureDate(0);
  const items = planned.filter(item => item.status !== "paid" && item.status !== "canceled" && item.due_date >= start && item.due_date <= end && (viewMode === "family" || item.member_id === personId));
  const expected = incomes.filter(item => item.status === "expected" && !!item.expected_date && item.expected_date >= start && item.expected_date <= end && (viewMode === "family" || item.member_id === personId));
  const itemDelta = items.reduce((sum,item)=>sum+(item.direction === "income" ? item.amount_cents : -item.amount_cents),0);
  const extraIncome = expected.reduce((sum,item)=>sum+Math.max(0,item.net_cents-item.received_cents),0);
  return <CaixaClaroModal open={open} onClose={onClose} title="Projeções" subtitle="Estimativa de caixa com base em saldos e compromissos informados.">
    <div className="flex gap-2">
      {([30,60,90] as const).map(value => <button key={value} type="button" onClick={() => setDays(value)} aria-pressed={days===value} className={`flex-1 rounded-xl border px-3 py-3 text-sm font-bold ${days===value ? "bg-[#00334E] text-white" : "bg-white"}`}>{value} dias</button>)}
    </div>
    <div className="mt-4 rounded-2xl bg-cyan-50 p-4 text-[#00334E]"><p className="text-xs font-bold uppercase">Saldo projetado</p><p className="mt-1 text-2xl font-black">{formatMoney(baseBalance + itemDelta + extraIncome)}</p></div>
    <p className="mt-3 text-xs leading-relaxed text-slate-600">Projeção = saldo atual + entradas previstas − saídas previstas. Confira se uma renda cadastrada também aparece na agenda para evitar duplicidade. Não inclui movimentações futuras não registradas.</p>
    <h3 className="mt-5 font-black">Agenda até {formatShortDate(end)}</h3>
    {items.length===0 && <p className="mt-2 text-sm text-slate-500">Nenhum compromisso previsto.</p>}
    {items.map(item => <p key={item.id} className="mt-2 flex justify-between gap-2 rounded-lg border p-3 text-sm"><span>{item.title}<span className="block text-xs text-slate-500">{formatShortDate(item.due_date)}</span></span><strong>{item.direction === "expense" ? "−" : "+"}{formatMoney(item.amount_cents)}</strong></p>)}
    <h3 className="mt-5 font-black">Rendas esperadas</h3>
    {expected.map(item => <p key={item.id} className="mt-2 flex justify-between gap-2 rounded-lg border p-3 text-sm"><span>{item.source_name}<span className="block text-xs text-slate-500">{formatShortDate(item.expected_date)}</span></span><strong>{formatMoney(Math.max(0,item.net_cents-item.received_cents))}</strong></p>)}
  </CaixaClaroModal>;
}
