import { supabaseAdmin as db } from "@/lib/supabase-admin";
import { specialWork } from "@/lib/organizacao-em-harmonia/av29";
import { groupOf, hours, phoneOf, due, preferencePath } from "./av27";
import { projectOriginalEvents, type OriginalAgendaEvent } from "./tucxa-agenda-agv-bridge";
import { isCampinasHoliday } from "./tucxa-appointment-pilot";
import { saoPauloDateIso } from "./sao-paulo-date";

export type Member = {
  person:string; uid:string|null; full_name:string; whatsapp:string|null; notification_ok:boolean|null;
  grp:number; accepted:boolean; leads:number[]|null; contact:string|null; changed:string|null;
  profile:{functionSlugs?:string[];selectedFunctions?:{slug:string}[];validationStatus?:string;thursdayGroup?:string}|null;
};
export async function organization(){
  const {data,error}=await db.from("oh_organizations").select("id").eq("slug","tucxa").single();
  if(error || !data) throw Error("org");
  return String(data.id);
}
export async function roster(org:string){
  const rows:Member[]=[];
  for(let i=0;;i+=500){
    const {data,error}=await db.from("av27_roster").select("*").eq("org",org).order("person").range(i,i+499);
    if(error || !data) throw Error("roster");
    rows.push(...data as Member[]);
    if(data.length<500)break;
  }
  const contacts=new Map<string,number>();
  for(const m of rows){
    const key=phoneOf(m.whatsapp);
    contacts.set(key,(contacts.get(key)||0)+1);
  }
  const ids=new Set<string>();
  return rows.map(m=>{
    if(ids.has(m.person))throw Error("duplicate membership");
    ids.add(m.person);
    const key=phoneOf(m.whatsapp);
    const valid=!!key && contacts.get(key)===1 && m.notification_ok!==false && !!m.uid;
    return {...m,valid,key,consent:valid && m.accepted && m.contact===key && m.grp>0};
  });
}
export async function published(org:string){
  const {data,error}=await db.from("av28_visibility").select("visible").eq("org",org).maybeSingle();
  return !error && data?.visible===true;
}
export async function config(org:string){
  const {data,error}=await db.from("av27_config").select("*").eq("org",org).maybeSingle();
  if(error)throw Error("config");
  return {options:hours(data?.options??[24,8]),enabled:data?.enabled===true,changed:String(data?.changed||"")};
}
export async function agenda(org:string,now:number){
  const today=saoPauloDateIso(new Date(now)),end=saoPauloDateIso(new Date(now+35*86400000));
  const events:OriginalAgendaEvent[]=[];
  for(let i=0;;i+=500){
    const {data,error}=await db.from("agv_events")
      .select("id,title,status,active,starts_at,ends_at,recurrence_rule,event_type,location,group_slug,metadata")
      .eq("organization_id",org).eq("status","aprovado").eq("active",true)
      .lte("starts_at",end+"T23:59:59-03:00").order("id").range(i,i+499);
    if(error||!data)throw Error("events");
    events.push(...data as OriginalAgendaEvent[]);
    if(data.length<500)break;
  }
  const years=new Set([Number(today.slice(0,4)),Number(end.slice(0,4))]);
  const list=[...years].flatMap(y=>projectOriginalEvents(events,y));
  const slots=new Map<string,{day:string,time:string,mask:number,start:number}>();
  for(const e of list){
    const day=e.event_date, time=e.starts_time?.slice(0,5);
    if(day<today||day>end||!time||time==="00:00"||new Date(day+"T12:00Z").getUTCDay()!==4||isCampinasHoliday(day))continue;
    const src=events.find(x=>x.id===e.source_event_id);
    const meta=src?.metadata;
    if(String(meta?.eventClassification??meta?.classification??"umbanda").toLowerCase()!=="umbanda")continue;
    if(specialWork(day,e.title))continue;
    const mask=groupOf([e.title,src?.event_type,src?.group_slug].join(" ")) || groupOf(String(meta?.calendarColorKey ?? ""));
    const start=Date.parse(day+"T"+time+":00-03:00");
    if(!mask||!Number.isFinite(start)||start<=now)continue;
    const key=day+time;
    slots.set(key,{day,time,start,mask:mask|(slots.get(key)?.mask||0)});
  }
  return [...slots.values()].sort((a,b)=>a.start-b.start);
}
const env=process.env;
const key=()=>env.BOTCONVERSA_API_KEY||env.BOTCONVERSA_WEBHOOK_INTEGRATION_KEY;
export function ready(){
  return env.VERCEL_ENV==="production" && env.AV27_SEND==="true" && !!key() &&
    (!!env.AV27_PILOT_PERSON_ID?.trim() || env.AV27_ALL==="true") &&
    /^\d+$/.test(env.AV27_FLOW_ID||"") && /^\d+$/.test(env.AV27_FIELD_ID||"");
}
export function eligible(m:Awaited<ReturnType<typeof roster>>[number],cfg:Awaited<ReturnType<typeof config>>){
  const pilot=process.env.AV27_PILOT_PERSON_ID?.trim();
  return m.consent && (!pilot||m.person===pilot) ? cfg.options.filter(h=>m.leads?.includes(h)) : [];
}
export function jobs(rows:Awaited<ReturnType<typeof roster>>,cfg:Awaited<ReturnType<typeof config>>,slots:Awaited<ReturnType<typeof agenda>>,now:number){
  return rows.flatMap(m=>slots.filter(s=>(s.mask&m.grp)!==0).flatMap(s=>eligible(m,cfg)
    .filter(h=>due(s.start,h,now,Math.max(Date.parse(m.changed||""),Date.parse(cfg.changed||"1970-01-01"))))
    .map(lead=>({m,s,lead}))));
}
export async function send(m:Awaited<ReturnType<typeof roster>>[number],slot:Awaited<ReturnType<typeof agenda>>[number],check:()=>Promise<boolean>){
  if(!ready()||!m.consent||(env.AV27_PILOT_PERSON_ID?.trim()&&env.AV27_PILOT_PERSON_ID.trim()!==m.person))return "blocked";
  const text="🌿 TUCXA • "+(slot.mask===3?"Grupos 1 e 2":"Grupo "+m.grp)+"\nNesta quinta-feira, "+slot.day.split("-").reverse().join("/")+", às "+slot.time+", teremos nosso encontro de desenvolvimento. Reserve esse tempo para aprender e fortalecer a corrente. 💚\nAjustar ou cancelar lembretes: https://www.automacaoextrema.com"+preferencePath;
  async function api(path:string,body?:unknown,method=body===undefined?"GET":"POST"){
    return fetch("https://backend.botconversa.com.br/api/v1/webhook/subscriber/"+path,{
      method,cache:"no-store",redirect:"error",signal:AbortSignal.timeout(5000),
      headers:{[env.BOTCONVERSA_API_HEADER_NAME||"API-KEY"]:[env.BOTCONVERSA_AUTH_SCHEME,key()].filter(Boolean).join(" "),"Content-Type":"application/json"},
      body:body===undefined?undefined:JSON.stringify(body)
    });
  }
  let result=await api("get_by_phone/"+m.key+"/");
  if(result.status===404){
    const names=m.full_name.trim().split(/\s+/);
    result=await api("",{phone:m.key,first_name:names[0],last_name:names.slice(1).join(" ")||names[0],has_opt_in_whatsapp:true});
  }
  if(!result.ok)return "contact_error";
  const data=await result.json();
  const id=String(data.id??data.subscriber_id??"");
  if(!/^\d+$/.test(id) || (data.phone && phoneOf(data.phone)!==m.key))return "contact_error";
  const mode=env.BOTCONVERSA_FIELD_BODY_MODE;
  const body=mode==="custom_field_value"?{custom_field_value:text}:mode==="value_only"?text:
    mode==="value_and_field"?{custom_field:env.AV27_FIELD_ID,value:text}:{value:text};
  if(!(await api(id+"/custom_fields/"+env.AV27_FIELD_ID+"/",body,env.BOTCONVERSA_FIELD_METHOD||"POST")).ok)return "field_error";
  await new Promise(resolve=>setTimeout(resolve,900));
  if(!ready()||!await check())return "blocked";
  return (await api(id+"/send_flow/",{flow:Number(env.AV27_FLOW_ID)})).ok?"accepted":"flow_error";
}
