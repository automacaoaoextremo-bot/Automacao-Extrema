"use client";
import {initial as firstLetter} from "@/lib/organizacao-em-harmonia/tucxa-ag49";
import {useImperativeHandle,useState,type Ref} from "react";
import {ag48Search, relations} from "@/lib/organizacao-em-harmonia/tucxa-ag48";

import { Ag62VisitFields } from "./tucxa-ag62-visit";
import { AG65_LAST_CONTACT, AG62_EMPTY_VISIT, ag62Visit, type Ag62Visit } from "@/lib/organizacao-em-harmonia/tucxa-ag62";
import { ag57Phone } from "@/lib/organizacao-em-harmonia/tucxa-ag57";
type Person={id:string;fullName:string;whatsapp:string;relationship?:string};
type Props={initialOwner?:Person|null;initialLinks?:Person[];onRequests:()=>void;back:Ref<()=>boolean>;size:number;initial:Person[];paginate:boolean;entities:{id:string;name:string}[];
  post:(body:Record<string,unknown>)=>Promise<Record<string,unknown>>};
const btn="rounded-xl bg-[#123D2C] px-3 py-2 text-xs font-bold text-white disabled:opacity-40";
const field="block w-full min-w-0 rounded-xl border border-emerald-900/20 bg-white p-2";
const light="rounded-xl bg-emerald-50 px-3 py-2 font-bold text-emerald-950 disabled:opacity-40";
function contact(p:Person) {
  return <span className="block min-w-0 [overflow-wrap:anywhere]"><strong>{p.fullName}</strong>
    <small className="ml-1 inline [overflow-wrap:anywhere]">{p.whatsapp || "Sem WhatsApp · "+p.id.slice(0,8)}{p.relationship && " · "+p.relationship}</small></span>;
}
export function LinkDirectory({initialOwner,initialLinks,onRequests,back,size,initial,paginate,entities,post}:Props){
  const [people,setPeople]=useState(initial);
  const [saved,setSaved]=useState({page:0,letter:"",query:""});
  const [owner,setOwner]=useState<Person|null>(initialOwner || null);
  const [query,setQuery]=useState("");
  const [find,setFind]=useState("");
  const [page,setPage]=useState(0);
  const [links,setLinks]=useState<Person[]>(initialLinks || []);
  const [choice,setChoice]=useState<Person|null>(null);
  const [peers,setPeers]=useState<string[]>([]);
  const [relation,setRelation]=useState("");
  const [other,setOther]=useState("");
  const [visit,setVisit]=useState<Ag62Visit>(AG62_EMPTY_VISIT);
  const [privacyAccepted,setPrivacyAccepted]=useState(false);
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState("");
  const [remove,setRemove]=useState(false);
  const [letter,setLetter]=useState("");
  const [selected,setSelected]=useState<{p:Person;relation:string;other:string}[]>([]);
  const [mutual,setMutual]=useState(false);
  const letters=Array.from(new Set(people.map(p=>firstLetter(p.fullName)).filter(Boolean))).sort();
  const matches=people.filter(p=>(!letter||firstLetter(p.fullName)===letter)&&ag48Search(p.fullName,p.whatsapp,owner?find:query));
  const visible=paginate?matches.slice(page*size,page*size+size):matches;
  function reset(){
    setSelected([]);setMutual(false);setLetter("");setPage(0);
    setChoice(null); setPeers([]); setOther(""); setRelation(""); setVisit(AG62_EMPTY_VISIT);setPrivacyAccepted(false);setRemove(false);setFind("");
  }
  useImperativeHandle(back,()=>()=>{
    if(busy)return true;
    if(choice){reset();setNotice("");return true;}
    if(!owner)return false;
    if(initialOwner){if(selected.length&&!window.confirm("Descartar a seleção ainda não salva?"))return true;return false;}
    if(selected.length && !window.confirm("Descartar a seleção ainda não salva?"))return true;
    reset();setOwner(null);setNotice("");setPage(saved.page);setLetter(saved.letter);setQuery(saved.query);return true;
  });
  async function open(p:Person){
    setBusy(true);setNotice("");
    try{
      const response=await post({action:"ag48-links",ownerPersonId:p.id});
      setSaved({page,letter,query});reset(); setLinks(response.links as Person[]);setOwner(p);setPage(0);
    }catch(e){setNotice(e instanceof Error?e.message:"Falha ao consultar vínculos.");}
    finally{setBusy(false);}
  }
  function choose(p:Person,unlink=false){
    setNotice("");setChoice(p);setRemove(unlink);
    setPeers(unlink?[]:links.filter(l=>l.id!==p.id).map(l=>l.id));
  }
  const label=relation==="Outro"?other.trim():relation;
  const lastKnownContact=Boolean(remove&&owner&&choice&&!ag57Phone(owner.whatsapp)&&ag57Phone(choice.whatsapp)
    && !links.some(p=>p.id!==choice.id&&ag57Phone(p.whatsapp)));
  async function persist(){
    if(!owner||!choice||busy)return;
    if(lastKnownContact){setNotice(AG65_LAST_CONTACT);return;}
    const names=[owner.fullName,...links.filter(l=>peers.includes(l.id)).map(l=>l.fullName)];
    if(!window.confirm((remove?"Desvincular ":"Autorizar agendamentos entre ")+choice.fullName+" e "+names.join(", ")+"?"))return;
    setBusy(true);setNotice("");
    try{
      await post({action:"manage-linked-person",operation:remove?"ag48-unlink":"ag48-link",ownerPersonId:owner.id,
        relatedPersonId:choice.id,fullName:choice.fullName.trim(),whatsapp:choice.id?"":choice.whatsapp,
        relationship:remove?"Desvincular":label,peers,...visit,privacyAccepted});
      reset();
      const [directory,current]=await Promise.all([post({action:"ag48-directory"}),post({action:"ag48-links",ownerPersonId:owner.id})]);
      setPeople(directory.people as Person[]);setLinks(current.links as Person[]);setPage(0);
      setNotice(remove?"Vínculo desativado. Histórico preservado.":"Vínculo salvo.");
    }catch(e){setNotice(e instanceof Error?e.message:"Confira a lista antes de repetir.");}
    finally{setBusy(false);}
  }
  async function saveMany(){
    if(!owner||busy||!selected.length)return;
    const list=selected.map(({p,relation,other})=>({id:p.id,label:relation==="Outro"?other.trim():relation}));
    const extra=links.filter(p=>peers.includes(p.id)).map(p=>p.fullName);
    if(!window.confirm("Autorizar agendamentos com "+[owner.fullName,...extra].join(", ")+" para "+selected.map(t=>t.p.fullName).join(", ")+"?"+(mutual&&list.length>1?" As pessoas selecionadas também ficarão vinculadas entre si.":"")))return;
    setBusy(true);setNotice("");
    try{
      await post({action:"ag49-links",owner:owner.id,targets:list,peers,mutual:mutual&&list.length>1});
      reset();
      const current=await post({action:"ag48-links",ownerPersonId:owner.id});
      setLinks(current.links as Person[]);setNotice("Vínculos salvos. Pessoas incluídas: "+list.length+".");
    }catch(e){setNotice(e instanceof Error?e.message:"Verifique os vínculos antes de repetir.");}
    finally{setBusy(false);}
  }
  return <fieldset disabled={busy} className="grid min-w-0 gap-2 text-sm text-[#123D2C]">
    {owner && <>{choice && <button className={light} type="button" onClick={()=>{reset();setNotice("");}}>← Voltar aos vínculos</button>}
      <div className="rounded-xl bg-[#F7FAF2] p-2">{contact(owner)}</div></>}
    {notice && <p role="status" className="rounded-xl bg-amber-50 p-2">{notice}</p>}
    {busy && <p role="status">Aguarde…</p>}
    {choice ? <>
      {choice.id?contact(choice):<>
        <label>Nome completo<input className={field} value={choice.fullName} maxLength={160} onChange={e=>setChoice({...choice,fullName:e.target.value})}/></label>
        <label>WhatsApp com DDD, se houver<input className={field} inputMode="tel" value={choice.whatsapp} onChange={e=>setChoice({...choice,whatsapp:e.target.value.replace(/\D/g,"")})}/></label>
        <Ag62VisitFields value={visit} onChange={setVisit} entities={entities}/>
        <label className="flex gap-2"><input type="checkbox" checked={privacyAccepted} onChange={e=>setPrivacyAccepted(e.target.checked)}/> Confirme a ciência da pessoa sobre o Aviso de Privacidade.</label>
      </>}
      {!remove && <><label>Relação com {owner?.fullName}<select className={field} value={relation} onChange={e=>setRelation(e.target.value)}>
        <option value="">Selecione o vínculo</option>{relations.map(r=><option key={r}>{r}</option>)}</select></label>
        {relation==="Outro" && <input className={field} placeholder="Especifique o vínculo" maxLength={80} value={other} onChange={e=>setOther(e.target.value)}/>}</>}
      <p className="text-xs">{remove?"Além do par acima, marque outros vínculos que deseja desativar. Os demais permanecem ativos.":"Confira quem também poderá agendar com esta pessoa. Desmarque qualquer par sem autorização. Quem não tem WhatsApp só pode receber agendamentos."}</p>
      {links.filter(p=>p.id!==choice.id).map(p=><label className="flex items-center gap-2" key={p.id}>
        <input type="checkbox" checked={peers.includes(p.id)} onChange={e=>setPeers(e.target.checked?[...peers,p.id]:peers.filter(id=>id!==p.id))}/>{contact(p)}</label>)}
      {lastKnownContact && <p role="alert" className="rounded-xl bg-amber-50 p-2 font-semibold">{AG65_LAST_CONTACT}</p>}
      <button type="button" className={btn} disabled={lastKnownContact || (!remove&&(!label||!choice.fullName.trim()||(!choice.id&&(!ag62Visit(visit)||!privacyAccepted))))} onClick={()=>void persist()}>{remove?"Confirmar desvinculação":"Confirmar vínculo"}</button>
    </>:<>
      {!owner && <button type="button" className={light} onClick={onRequests}>Solicitações de vínculo pendentes</button>}
    {owner && <><strong>Vínculos ativos ({links.length})</strong>{links.map(p=><div key={p.id} className="flex items-center justify-between gap-2">
        {contact(p)}<button type="button" disabled={!!selected.length} className="rounded-lg bg-red-50 p-2 text-xs text-red-800" onClick={()=>choose(p,true)}>Desvincular</button></div>)}<strong>Adicionar pessoa</strong></>}
      <input className={field} aria-label="Nome ou celular" placeholder="Buscar por nome ou celular" value={owner?find:query}
        onChange={e=>{setLetter("");(owner?setFind:setQuery)(e.target.value);setPage(0);}}/>
      <div className="flex flex-wrap gap-1" role="group" aria-label="Filtrar por inicial">
        {["",...letters].map(c=><button key={c} type="button" aria-pressed={letter===c} className={letter===c?btn:light} onClick={()=>{setLetter(c);setPage(0);setQuery("");setFind("");}}>{c||"Todas"}</button>)}
      </div>
      {owner && selected.length>0 && <section className="grid gap-2 rounded-xl bg-emerald-50 p-3">
        <strong>Vincular a {owner.fullName} · {selected.length} selecionado(s)</strong>
        {selected.map(({p,relation,other})=><div key={p.id} className="grid gap-1 border-b border-green-800/20 pb-2">
          <div className="flex items-center justify-between gap-1">{contact(p)}<button type="button" onClick={()=>setSelected(selected.filter(t=>t.p.id!==p.id))}>Retirar</button></div>
          <select aria-label={"Relação de "+p.fullName} className={field} value={relation} onChange={e=>setSelected(selected.map(t=>t.p.id===p.id?{...t,relation:e.target.value}:t))}>
            <option value="">Selecione o vínculo</option>{relations.map(r=><option key={r}>{r}</option>)}
          </select>
          {relation==="Outro" && <input value={other} className={field} maxLength={80} placeholder="Especifique o vínculo" onChange={e=>setSelected(selected.map(t=>t.p.id===p.id?{...t,other:e.target.value}:t))}/>}
        </div>)}
        <small>Quem não tem WhatsApp só recebe agendamentos. Marque apenas os pares adicionais autorizados.</small>
        {selected.length>1&&<label><input type="checkbox" checked={mutual} onChange={e=>setMutual(e.target.checked)}/> Vincular também as pessoas selecionadas entre si</label>}
        {links.map(p=><label key={p.id}><input type="checkbox" checked={peers.includes(p.id)} onChange={e=>setPeers(e.target.checked?[...peers,p.id]:peers.filter(id=>id!==p.id))}/> Vincular também a {p.fullName} · {p.whatsapp||p.id.slice(0,8)}</label>)}
        <button type="button" className={btn} onClick={()=>void saveMany()} disabled={selected.some(t=>!t.relation||(t.relation==="Outro"&&!t.other.trim()))}>Confirmar vínculos ({selected.length})</button>
      </section>}
      {owner && !selected.length && find.trim() && <button type="button" className={light} onClick={()=>choose({id:"",fullName:/\d/.test(find)?"":find,whatsapp:find.replace(/\D/g,"")})}>Não encontrou? Cadastrar pessoa com ou sem WhatsApp</button>}
      {<>
        <small>{matches.length} cadastro(s)</small>
        {visible.map(p=><div className="flex items-center justify-between gap-2 border-b border-green-900/10 pb-2" key={p.id}>
          {contact(p)}
          {!owner?<button type="button" className={btn} onClick={()=>void open(p)}>Vincular/Desvincular<small className="block text-[9px]">TOQUE PARA ABRIR</small></button>:
            owner.id===p.id?"Selecionado":links.some(l=>l.id===p.id)?"Já vinculado":<label className="flex items-center gap-1 font-bold">
            <input type="checkbox" aria-label={"Vincular "+p.fullName} checked={selected.some(t=>t.p.id===p.id)}
              onChange={e=>{
                if(!selected.length){setPeers([]);setMutual(false);}
                setSelected(e.target.checked?[...selected,{p,relation:"",other:""}]:selected.filter(t=>t.p.id!==p.id));
              }}/> Vincular</label>}
        </div>)}
        {paginate&&matches.length>size&&<div className="flex items-center justify-between"><button type="button" className={light} disabled={!page} onClick={()=>setPage(page-1)}>Anterior</button>
          {page+1}/{Math.ceil(matches.length/size)}<button type="button" className={light} disabled={(page+1)*size>=matches.length} onClick={()=>setPage(page+1)}>Próxima</button></div>}
      </>}
    </>}
  </fieldset>;
}
