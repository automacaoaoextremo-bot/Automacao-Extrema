"use client";
import { useId } from "react";
import { ag62FirstEntity, type Ag62Visit } from "@/lib/organizacao-em-harmonia/tucxa-ag62";
type Entity = { id: string; name: string; slug?: string; active?: boolean; appointmentEnabled?: boolean };
export function Ag62VisitFields({ value, onChange, entities }: { value: Ag62Visit; onChange: (v: Ag62Visit) => void; entities: Entity[] }) {
  const group = useId();
  const eligible = entities.filter(e => e.active !== false && e.appointmentEnabled !== false && !ag62FirstEntity(e));
  return <fieldset className="grid min-w-0 gap-2 rounded-xl bg-white p-3 text-sm text-[#123D2C] ring-1 ring-[#123D2C]/15">
    <legend className="font-black">É a primeira vez que frequenta o TUCXA? *</legend>
    <label className="flex items-start gap-2"><input type="radio" name={group} required checked={value.firstTime === true} onChange={() => onChange({firstTime:true,defaultEntityId:""})}/> Sim, é a primeira vez na casa.</label>
    <label className="flex items-start gap-2"><input type="radio" name={group} required checked={value.firstTime === false} onChange={() => onChange({firstTime:false,defaultEntityId:""})}/> Não, já frequentei a casa; é a primeira vez que utilizo o sistema.</label>
    {value.firstTime === true && <p className="rounded-lg bg-emerald-50 p-2">No primeiro agendamento, o sistema direcionará para Primeira Vez. A Recepção definirá a Entidade que realizará o atendimento.</p>}
    {value.firstTime === false && <><label className="grid gap-1 font-semibold">Entidade habitual *
      <select required className="min-w-0 rounded-xl border bg-white p-2" value={value.defaultEntityId} onChange={e => onChange({...value,defaultEntityId:e.target.value})}>
        <option value="">Selecione a Entidade</option>{eligible.map(e => <option key={e.id} value={e.id}>{e.name}</option>)}
      </select></label><p className="rounded-lg bg-emerald-50 p-2">Conforme a regra da casa, será permitida apenas uma troca da Entidade padrão.</p>
      {!eligible.length && <p role="status">Não há Entidades disponíveis para selecionar. Atualize a página ou procure a Recepção.</p>}</>}
  </fieldset>;
}
