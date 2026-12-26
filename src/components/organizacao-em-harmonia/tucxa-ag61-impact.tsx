"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Ag61Impact } from "@/lib/organizacao-em-harmonia/tucxa-ag61";

export function useAg61Confirmation() {
  const [impact,setImpact]=useState<Ag61Impact|null>(null);
  const resolver=useRef<((accepted:boolean)=>void)|null>(null);
  const ask=useCallback((value:Ag61Impact)=>new Promise<boolean>(resolve=>{
    resolver.current?.(false);
    resolver.current=resolve;
    setImpact(value);
  }),[]);
  const finish=useCallback((accepted:boolean)=>{
    const resolve=resolver.current;
    resolver.current=null;
    setImpact(null);
    resolve?.(accepted);
  },[]);
  useEffect(()=>()=>{resolver.current?.(false);resolver.current=null;},[]);
  const dialog=impact ? <div className="fixed inset-0 z-[350] flex items-center justify-center bg-black/60 p-3">
    <section role="dialog" aria-modal="true" aria-label="Impacto da inativação da entidade" onKeyDown={event=>{if(event.key==="Escape"){event.stopPropagation();finish(false);}}} className="flex max-h-[85dvh] w-full max-w-lg min-w-0 flex-col gap-3 overflow-hidden rounded-2xl bg-white p-4 text-[#123D2C] shadow-xl">
      <h2 className="text-base font-black">Inativação da entidade</h2>
      <p className="text-sm font-bold break-words">{impact.entityName}: {impact.quantity} consulente(s) com esta entidade padrão.</p>
      {impact.blocked>0 ? <p role="alert" className="rounded-xl bg-red-50 p-2 text-xs font-bold text-red-800">Não é possível concluir: {impact.blocked} consulente(s) sem outra entidade elegível. Confira se Passes está ativo e habilitado.</p> : <p className="text-xs">Ao confirmar, as preferências serão atualizadas conforme o histórico. Passes será a alternativa quando não houver entidade regular elegível.</p>}
      {impact.futureAppointments>0 && <p className="rounded-xl bg-amber-50 p-2 text-xs font-bold text-amber-950">{impact.futureAppointments} agendamento(s) de hoje/futuros permanecerão inalterados. Confira a agenda após a operação.</p>}
      {impact.items.length>0 && <ul className="min-h-0 overflow-y-auto rounded-xl border border-[#123D2C]/15 divide-y divide-slate-100">{impact.items.map(item=>
        <li key={item.personId} className="grid min-w-0 gap-0.5 p-2 text-xs">
          <strong className="break-words">{item.fullName}</strong>
          <span className={item.recommendedId ? "break-words" : "font-bold text-red-700"}>{item.recommendedName || "Sem alternativa elegível"}{item.recommendedId ? ` · ${item.validCount} agendamento(s) no histórico` : ""}</span>
        </li>)}</ul>}
      <p className="text-xs">O histórico não será excluído.</p>
      <div className="grid grid-cols-2 gap-2">
        <button autoFocus type="button" onClick={()=>finish(false)} className="rounded-xl border border-[#123D2C]/25 p-2 text-xs font-bold">{impact.blocked ? "Fechar" : "Cancelar"}</button>
        {!impact.blocked && <button type="button" onClick={()=>finish(true)} className="rounded-xl bg-[#123D2C] p-2 text-xs font-black text-white">Confirmar inativação</button>}
      </div>
    </section>
  </div> : null;
  return {ask,dialog};
}
