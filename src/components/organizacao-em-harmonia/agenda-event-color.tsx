"use client";
import {hex,specialColor,customTone} from "@/lib/organizacao-em-harmonia/av29";
const colors=[specialColor,"#AA80CF","#ACDEA2","#F4D77E","#2C714C","#F3A89E","#BBCAD9","#E9B173","#A8E2F3","#145A78"];
export function EventColor({value,change,fallback="",required=false}:{value:string;change:(v:string)=>void;fallback?:string;required?:boolean}){
 const tone=customTone(value||fallback);
 return <div className="grid min-w-0 gap-2">
  <div className="flex flex-wrap items-center gap-2">
   <input type="color" aria-label="Escolher cor" className="h-10 w-12 cursor-pointer" value={hex(value)||hex(fallback)||specialColor} onChange={e=>change(e.target.value.toUpperCase())}/>
   <input required={required} aria-label="Cor hexadecimal" className="w-28 rounded-lg border border-slate-300 bg-white p-2 font-mono text-slate-900" maxLength={7} pattern="#[a-fA-F0-9]{6}" title="Use # e seis dígitos hexadecimais." placeholder="#6366F1" value={value} onChange={e=>change(e.target.value.toUpperCase())}/>
   {!required&&<button type="button" className="p-2 text-sm font-bold text-emerald-900 underline" onClick={()=>change("")}>Restaurar padrão</button>}
  </div>
  <div className="flex flex-wrap gap-2">{colors.map(c=><button key={c} type="button" title={c} aria-label={"Usar "+c} aria-pressed={hex(value)===c} className="h-8 w-8 rounded-lg border border-black/15 aria-pressed:ring-2 aria-pressed:ring-slate-700 aria-pressed:ring-offset-2" style={{background:c}} onClick={()=>change(c)}/>)}</div>
  <p className="rounded-lg bg-slate-100 p-2 text-center text-sm font-bold text-slate-700" style={tone?{background:tone.background,color:tone.text}:undefined}>{tone?(value?"Prévia":"Padrão especial")+" • "+tone.background:value?"Informe uma cor válida":"Padrão automático da atividade"}</p>
 </div>;
}
