"use client";
import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { invitation, preferencePath, hours } from "@/lib/organizacao-em-harmonia/av27";

type Person={id:string;name:string;last:string;grp:number;suggestion:number;status:string;valid:boolean};
type Panel={
 visible:boolean;pilot?:boolean;options:number[];admin:boolean;enabled:boolean;live:boolean;writable:boolean;
 me:{grp:number;last:string;valid:boolean;accepted:boolean;leads:number[]};
 people?:Person[]; slots?:{day:string;time:string;mask:number;counts:number[]}[];
 log?:{day:string;lead:number;state:string;created:string}[];
};
const button="rounded-xl bg-[#164831] px-4 py-3 text-sm font-bold text-white disabled:opacity-50";
const box="grid gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-green-900/10 sm:p-6";
const field="w-full min-w-0 rounded-lg border border-green-900/35 p-3";
const home=preferencePath.slice(0,preferencePath.lastIndexOf("/"));
const login="/solucoes/organizacao-em-harmonia/agendamento/login?context=portal&returnTo="+encodeURIComponent(preferencePath);
function label(n:number){return n===3?"G1 + G2":n?"Grupo "+n:"A confirmar"}
async function request(body?:object){
  const {data}=await supabaseBrowser.auth.getSession();
  if(!data.session)throw Error("Entre com seu acesso de Filho da Corrente.");
  const res=await fetch("/api/tucxa/av27",{method:body?"POST":"GET",cache:"no-store",
    headers:{Authorization:"Bearer "+data.session.access_token,"Content-Type":"application/json"},
    body:body?JSON.stringify(body):undefined});
  const value=await res.json();
  if(!res.ok)throw Error(value.error||"Falha ao consultar a Agenda Viva.");
  return value;
}
export default function Reminders(){
  const [panel,setPanel]=useState<Panel>(),[notice,setNotice]=useState("Carregando…");
  const [busy,setBusy]=useState(false),[chosen,setChosen]=useState<number[]>([]);
  const [options,setOptions]=useState(""),[enabled,setEnabled]=useState(false),[filter,setFilter]=useState("");
  function display(data:Panel){
    setPanel(data);setChosen(data.me.leads);setOptions(data.options.join(", "));setEnabled(data.enabled);
  }
  useEffect(()=>{
    let active=true;
    request().then(data=>{if(active){display(data);setNotice("")}}).catch(e=>{if(active)setNotice(e.message)});
    const {data}=supabaseBrowser.auth.onAuthStateChange(event=>{
      if(event==="SIGNED_OUT"){setPanel(undefined);setNotice("Sessão encerrada.")}
    });
    return ()=>{active=false;data.subscription.unsubscribe()};
  },[]);
  async function save(body:object){
    setBusy(true);setNotice("Salvando…");
    try{await request(body);display(await request());setNotice("Alteração salva.")}
    catch(e){setNotice(e instanceof Error?e.message:"Confira a conexão e atualize a página.")}
    finally{setBusy(false)}
  }
  const values=hours(options.split(/[,; ]+/).filter(Boolean).map(Number));
  const me=panel?.me;
  const blocked=busy||!panel?.writable;
  return <main className="min-h-screen bg-[#f3f6ed] px-3 py-6 text-[#153a2b]">
    <div className="mx-auto grid max-w-2xl gap-4">
      <nav className="flex justify-between text-sm font-bold"><a href={home}>← Voltar à Agenda Viva</a>
        {panel&&<button onClick={async()=>{await supabaseBrowser.auth.signOut({scope:"local"});location.assign(home)}}>Sair</button>}</nav>
      <header className="rounded-2xl bg-[#123d2c] p-5 text-white">
        <p className="text-xs font-bold tracking-widest">TUCXA • AGENDA VIVA</p>
        <h1 className="my-2 text-2xl font-bold">Lembretes de quinta-feira</h1>
        <p>Filhos da Corrente • Desenvolvimento</p>
      </header>
      {notice&&<p role="status" className="sticky top-2 z-10 rounded-xl bg-amber-100 p-3">{notice}</p>}
      {!panel&&<a className={button} href={login}>Entrar como Filho da Corrente</a>}
      {panel&&me&&<>
        {!panel.writable&&<p>Ambiente somente para consulta.</p>}
        {!panel.live&&<p className="rounded-xl bg-amber-50 p-3">Envios pausados ou em simulação. Nenhuma mensagem será enviada neste ambiente.</p>}
        <section className={box}>
          <h2 className="text-xl font-bold">Meu grupo • {label(me.grp)}</h2>
          <p>Os avisos são para os encontros de desenvolvimento do seu grupo. Se o grupo ou o celular estiver incorreto, fale com a Coordenação antes de aceitar.</p>
          {!panel.visible?<p>As adesões estão fechadas. As escolhas anteriores foram preservadas. Você pode cancelar aqui.</p>:!me.grp?<p>Seu grupo precisa ser confirmado pela Coordenação.</p>:!me.valid?
            <p>Peça a revisão do celular e da permissão de notificações na Base Única.</p>:<>
            <strong>WhatsApp final {me.last} • {me.leads.length?"Aceite ativo":"Sem lembretes ativos"}</strong>
            <fieldset><legend>Quando deseja receber? Escolha pelo menos uma opção.</legend>
              {panel.options.map(h=><label key={h} className="flex items-center gap-3 py-3">
                <input type="checkbox" className="size-5" checked={chosen.includes(h)} onChange={e=>setChosen(e.target.checked?[...chosen,h]:chosen.filter(n=>n!==h))}/>{h} h antes</label>)}
            </fieldset>
            <p className="text-sm">Ao confirmar, autorizo o TUCXA a usar meu celular para enviar esses lembretes pelo WhatsApp. Posso cancelar aqui a qualquer momento.</p>
            <button className={button} disabled={blocked||!chosen.length} onClick={()=>save({action:"preferences",accept:true,grp:me.grp,leads:chosen})}>Aceito receber nos horários escolhidos</button>
          </>}
          {me.accepted&&<button className="py-2 font-bold text-red-800 underline" disabled={blocked} onClick={()=>save({action:"preferences",accept:false})}>Cancelar todos os lembretes</button>}
        </section>
        {panel.admin&&<>
          <section className={box}>
            <h2 className="text-xl font-bold">Coordenação • Divulgação</h2>
            <p>Botão na Agenda Viva e adesões <strong>{panel.visible?"liberados":"ocultos ou indisponíveis"}</strong>.</p>
            <p>Esta opção não inicia nem pausa os envios. Salve outras alterações antes de continuar.</p>
            <button type="button" className={button} disabled={blocked} onClick={()=>{
              if(confirm(panel.visible?"Ocultar o botão e fechar adesões? Os envios atuais continuam como estão.":"Exibir o botão e liberar adesões sem alterar os envios?"))
                save({action:"visibility",visible:!panel.visible});
            }}>{panel.visible?"Ocultar botão e fechar adesões":"Exibir botão e liberar adesões"}</button>
          </section>
          <section className={box}>
            <h2 className="text-xl font-bold">Coordenação • Envios</h2>
            {panel.pilot&&<strong>Piloto restrito a um participante. A previsão abaixo considera apenas o piloto.</strong>}
            <label>Antecedências em horas, separadas por vírgula
              <input className={field} value={options} onChange={e=>setOptions(e.target.value)}/></label>
            <p className="text-sm">Até 8 opções inteiras de 1 a 168 h. Exemplo: 24, 8, 2. Novas opções exigem escolha individual. Se todas as escolhas forem retiradas, será necessário novo aceite.</p>
            <label><input type="checkbox" checked={enabled} onChange={e=>setEnabled(e.target.checked)}/> Habilitar lembretes para quem aceitou</label>
            <button className={button} disabled={blocked||!values.length} onClick={()=>{
              if(confirm("Salvar "+values.join(", ")+" h e "+(enabled?"habilitar":"pausar")+" os lembretes?"))save({action:"config",enabled,options:values})
            }}>Salvar configuração</button>
            <strong>Previsão • próximos 35 dias (Campinas)</strong>
            {!panel.slots?.length&&<p>Sem encontros elegíveis. Confira as datas e os horários da Agenda Viva.</p>}
            {panel.slots?.map(s=><div key={s.day+s.time} className="rounded-lg bg-green-50 p-3">
              <strong>{s.day.split("-").reverse().join("/")} às {s.time} • {label(s.mask)}</strong>
              <p>Destinatários previstos por antecedência</p>
              {panel.options.map((h,i)=><span className="mr-3 inline-block" key={h}>{h} h → {s.counts[i]}</span>)}
            </div>)}
          </section>
          <section className={box}>
            <h2 className="text-xl font-bold">Confirmar grupos</h2>
            <p>Confira o nome e o final do celular. A sugestão vem da Base Única. A troca de grupo cancela o aceite anterior.</p>
            <input type="search" className={field} aria-label="Buscar por nome ou final do celular" placeholder="Nome ou final do celular" value={filter} onChange={e=>setFilter(e.target.value)}/>
            {panel.people?.filter(p=>(p.name+" "+p.last).toLowerCase().includes(filter.trim().toLowerCase())).map(p=>
              <div key={p.id} className="border-t border-green-900/15 py-2">
                <strong>{p.name} • {p.last||"Sem celular válido"}</strong>
                <p className="text-sm">{p.status}{!p.valid?" • Conferir cadastro":""}{!p.grp&&p.suggestion?" • Sugestão "+label(p.suggestion):""}</p>
                <div className="mt-2 flex flex-wrap gap-2">{[1,2,0].map(g=><button key={g} aria-pressed={p.grp===g} disabled={blocked||p.grp===g}
                  className={"rounded-lg border px-3 py-2 text-sm font-semibold "+(p.grp===g?"bg-green-900 text-white":"bg-white")}
                  onClick={()=>{if(confirm(p.name+" • "+p.last+" — "+label(g)+"?"+(p.grp?" O aceite anterior será cancelado.":"")))save({action:"group",id:p.id,grp:g})}}>{label(g)}</button>)}</div>
              </div>)}
          </section>
          <section className={box}><h2 className="font-bold">Convite para o grupo de recados</h2><p>{invitation}</p>
            <button className={button} onClick={async()=>{try{await navigator.clipboard.writeText("🌿 TUCXA • Filhos da Corrente\n"+invitation+"\n"+location.origin+preferencePath);setNotice("Convite copiado. Confira o link antes de compartilhar.")}catch{setNotice("Copie o texto e o endereço desta página manualmente.")}}}>Copiar convite e link</button>
            <details><summary>Últimas 20 tentativas</summary>
              {panel.log?.map(r=><p key={r.created+r.lead}>{r.day} • {r.lead} h • {r.state}</p>)}</details>
          </section>
        </>}
      </>}
    </div>
  </main>;
}
