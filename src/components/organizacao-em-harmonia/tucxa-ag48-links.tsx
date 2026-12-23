"use client";
import {useState} from "react";
import {ag48Search, relations} from "@/lib/organizacao-em-harmonia/tucxa-ag48";

type Person={id:string;fullName:string;whatsapp:string;relationship?:string};
type Props={initial:Person[];paginate:boolean;entities:{id:string;name:string}[];
  post:(body:Record<string,unknown>)=>Promise<Record<string,unknown>>};
const btn="rounded-xl bg-[#123D2C] px-3 py-2 text-xs font-bold text-white disabled:opacity-40";
const field="block w-full min-w-0 rounded-xl border border-emerald-900/20 bg-white p-2";
const light="rounded-xl bg-emerald-50 px-3 py-2 font-bold text-emerald-950 disabled:opacity-40";
function contact(p:Person) {
  return <span className="block min-w-0 [overflow-wrap:anywhere]"><strong>{p.fullName}</strong>
    <small className="block">{p.whatsapp || "Sem WhatsApp · "+p.id.slice(0,8)}{p.relationship && " · "+p.relationship}</small></span>;
}
export function LinkDirectory({initial,paginate,entities,post}:Props){
  const [people,setPeople]=useState(initial);
  const [owner,setOwner]=useState<Person|null>(null);
  const [query,setQuery]=useState("");
  const [find,setFind]=useState("");
  const [page,setPage]=useState(0);
  const [links,setLinks]=useState<Person[]>([]);
  const [choice,setChoice]=useState<Person|null>(null);
  const [peers,setPeers]=useState<string[]>([]);
  const [relation,setRelation]=useState("");
  const [other,setOther]=useState("");
  const [usual,setUsual]=useState("");
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState("");
  const [remove,setRemove]=useState(false);
  const matches=people.filter(p=>ag48Search(p.fullName,p.whatsapp,owner?find:query));
  const visible=paginate?matches.slice(page*15,page*15+15):matches;
  function reset(){
    setChoice(null); setPeers([]); setOther(""); setRelation(""); setUsual("");setRemove(false);setFind("");
  }
  async function open(p:Person){
    setBusy(true);setNotice("");
    try{
      const response=await post({action:"ag48-links",ownerPersonId:p.id});
      reset(); setLinks(response.links as Person[]);setOwner(p);setPage(0);
    }catch(e){setNotice(e instanceof Error?e.message:"Falha ao consultar vínculos.");}
    finally{setBusy(false);}
  }
  function choose(p:Person,unlink=false){
    setNotice("");setChoice(p);setRemove(unlink);
    setPeers(unlink?[]:links.filter(l=>l.id!==p.id).map(l=>l.id));
  }
  const label=relation==="Outro"?other.trim():relation;
  async function persist(){
    if(!owner||!choice||busy)return;
    const names=[owner.fullName,...links.filter(l=>peers.includes(l.id)).map(l=>l.fullName)];
    if(!window.confirm((remove?"Desvincular ":"Autorizar agendamentos entre ")+choice.fullName+" e "+names.join(", ")+"?"))return;
    setBusy(true);setNotice("");
    try{
      await post({action:"manage-linked-person",operation:remove?"ag48-unlink":"ag48-link",ownerPersonId:owner.id,
        relatedPersonId:choice.id,fullName:choice.fullName.trim(),whatsapp:choice.id?"":choice.whatsapp,
        relationship:remove?"Desvincular":label,peers,firstTime:usual==="first",defaultEntityId:usual==="first"?"":usual});
      reset();
      const [directory,current]=await Promise.all([post({action:"ag48-directory"}),post({action:"ag48-links",ownerPersonId:owner.id})]);
      setPeople(directory.people as Person[]);setLinks(current.links as Person[]);setPage(0);
      setNotice(remove?"Vínculo desativado. Histórico preservado.":"Vínculo salvo.");
    }catch(e){setNotice(e instanceof Error?e.message:"Confira a lista antes de repetir.");}
    finally{setBusy(false);}
  }
  return <fieldset disabled={busy} className="grid min-w-0 gap-3 text-sm text-[#123D2C]">
    {owner && <><button className={light} type="button" onClick={()=>{if(choice)reset();else setOwner(null);setNotice("");setPage(0);}}>← {choice?"Voltar aos vínculos":"Todos os consulentes"}</button>
      <div className="rounded-xl bg-[#F7FAF2] p-3">{contact(owner)}</div></>}
    {notice && <p role="status" className="rounded-xl bg-amber-50 p-2">{notice}</p>}
    {busy && <p role="status">Aguarde…</p>}
    {choice ? <>
      {choice.id?contact(choice):<>
        <label>Nome completo<input className={field} value={choice.fullName} maxLength={160} onChange={e=>setChoice({...choice,fullName:e.target.value})}/></label>
        <label>WhatsApp com DDD, se houver<input className={field} inputMode="tel" value={choice.whatsapp} onChange={e=>setChoice({...choice,whatsapp:e.target.value.replace(/\D/g,"")})}/></label>
        {choice.whatsapp && <label>Atendimento<select value={usual} className={field} onChange={e=>setUsual(e.target.value)}>
          <option value="">Selecione</option><option value="first">Primeira vez</option>
          {entities.map(e=><option key={e.id} value={e.id}>{e.name}</option>)}</select></label>}
      </>}
      {!remove && <><label>Relação com {owner?.fullName}<select className={field} value={relation} onChange={e=>setRelation(e.target.value)}>
        <option value="">Selecione o vínculo</option>{relations.map(r=><option key={r}>{r}</option>)}</select></label>
        {relation==="Outro" && <input className={field} placeholder="Especifique o vínculo" maxLength={80} value={other} onChange={e=>setOther(e.target.value)}/>}</>}
      <p className="text-xs">{remove?"Além do par acima, marque outros vínculos que deseja desativar. Os demais permanecem ativos.":"Confira quem também poderá agendar com esta pessoa. Desmarque qualquer par sem autorização. Quem não tem WhatsApp só pode receber agendamentos."}</p>
      {links.filter(p=>p.id!==choice.id).map(p=><label className="flex items-center gap-2" key={p.id}>
        <input type="checkbox" checked={peers.includes(p.id)} onChange={e=>setPeers(e.target.checked?[...peers,p.id]:peers.filter(id=>id!==p.id))}/>{contact(p)}</label>)}
      <button type="button" className={btn} disabled={!remove&&(!label||!choice.fullName.trim()||(!choice.id&&!!choice.whatsapp&&!usual))} onClick={()=>void persist()}>{remove?"Confirmar desvinculação":"Confirmar vínculo"}</button>
    </>:<>
      {owner && <><strong>Vínculos ativos ({links.length})</strong>{links.map(p=><div key={p.id} className="flex items-center justify-between gap-2">
        {contact(p)}<button type="button" className="rounded-lg bg-red-50 p-2 text-xs text-red-800" onClick={()=>choose(p,true)}>Desvincular</button></div>)}<strong>Adicionar pessoa</strong></>}
      <input className={field} aria-label="Nome ou celular" placeholder="Buscar por nome ou celular" value={owner?find:query}
        onChange={e=>{(owner?setFind:setQuery)(e.target.value);setPage(0);}}/>
      {owner && find.trim() && <button type="button" className={light} onClick={()=>choose({id:"",fullName:/\d/.test(find)?"":find,whatsapp:find.replace(/\D/g,"")})}>Não encontrou? Cadastrar pessoa com ou sem WhatsApp</button>}
      {(!owner||find.trim()) && <>
        <small>{matches.length} cadastro(s)</small>
        {visible.map(p=><div className="flex items-center justify-between gap-2 border-b border-green-900/10 pb-2" key={p.id}>
          {contact(p)}
          {!owner?<button type="button" className={btn} onClick={()=>void open(p)}>Vincular/Desvincular<small className="block text-[9px]">TOQUE PARA ABRIR</small></button>:
            owner.id===p.id?"Selecionado":links.some(l=>l.id===p.id)?"Já vinculado":<button type="button" className={btn} onClick={()=>choose(p)}>Vincular</button>}
        </div>)}
        {paginate&&matches.length>15&&<div className="flex items-center justify-between"><button type="button" className={light} disabled={!page} onClick={()=>setPage(page-1)}>Anterior</button>
          {page+1}/{Math.ceil(matches.length/15)}<button type="button" className={light} disabled={(page+1)*15>=matches.length} onClick={()=>setPage(page+1)}>Próxima</button></div>}
      </>}
    </>}
  </fieldset>;
}
