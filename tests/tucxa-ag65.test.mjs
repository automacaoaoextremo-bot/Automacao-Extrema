import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {stripTypeScriptTypes} from "node:module";
import {ag62Message,AG65_LAST_CONTACT,AG65_CHOOSE_CONTACT} from "../src/lib/organizacao-em-harmonia/tucxa-ag62.ts";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const lib=read("src/lib/organizacao-em-harmonia/tucxa-appointment-pilot.ts");
const sql=read("supabase/migrations/20261229213000_tucxa_ag65_primeira_vez_vinculos.sql");
const api="src/app/api/organizacao-em-harmonia/";
const pilot=read(api+"filhos-corrente/agendamento-piloto/route.ts");
const person=read(api+"consulente/agendamento-piloto/route.ts");
const oldPerson=read(api+"consulentes/agendamento-piloto/route.ts");
const page=read("src/app/solucoes/organizacao-em-harmonia/tucxa/filho-da-corrente/painel/atendimento/agendamento-piloto/page.tsx");
const links=read("src/components/organizacao-em-harmonia/tucxa-ag48-links.tsx");
function runExport(name,end,env){
 const body=lib.slice(lib.indexOf("export async function "+name+"("),lib.indexOf(end,lib.indexOf("export async function "+name+"("))).replace(/^export /,"");
 return new Function(...Object.keys(env),stripTypeScriptTypes(body,{mode:"strip"})+"\nreturn "+name)(...Object.values(env));
}
test("AG65 entidade padrao Primeira Vez nao e substituida pela inferencia historica",async()=>{
 let queried=false,saved=false;
 const q={select(){return q},eq(){return q},maybeSingle:async()=>({data:{id:"first",name:"Primeira Vez"},error:null})};
 const ensure=runExport("ensurePilotDefaultEntityFromFirstAppointment","export async function resolvePilotConsulenteBookingRule",{
  loadPilotPersonPreferences:async()=>({defaultEntityId:"first"}),supabaseAdmin:{from(){return q}},
  firstPilotDefaultEligibleEntityId:async()=>{queried=true;return "other"},savePilotPersonPreferences:async()=>{saved=true}
 });
 assert.equal(await ensure("org","person"),"first");
 assert.equal(queried,false);assert.equal(saved,false);
});
test("AG65 resolver diferencia padrao First, padrao normal e legado sem padrao",async()=>{
 for(const [def,declared,used,expected] of [
  ["first",true,false,{mode:"first_time_only",defaultEntityId:"first"}],
  ["first",false,true,{mode:"first_time_only",defaultEntityId:"first"}],
  ["normal",true,true,{mode:"default_entity",defaultEntityId:"normal"}],
  ["",true,false,{mode:"first_time_only",defaultEntityId:""}],
  ["",true,true,{mode:"awaiting_default_entity",defaultEntityId:""}],
  ["",false,false,{mode:"awaiting_default_entity",defaultEntityId:""}],
 ]){
  const resolve=runExport("resolvePilotConsulenteBookingRule","export async function currentPilotReception",{
   ensurePilotDefaultEntityFromFirstAppointment:async()=>def,
   firstTimeEntityRows:async()=>[{id:"first",name:"Primeira Vez"}],asText:v=>String(v??""),
   loadPilotPersonPreferences:async()=>({declaredFirstTime:declared}),personHasUsedPilotFirstTimeEntity:async()=>used
  });
  assert.deepEqual(await resolve("org","person"),expected);
 }
});
test("AG65 cadastro novo resolve uma unica entidade ativa sem alterar material historico",()=>{
 assert.match(sql,/select case when count\(\*\)=1 then min\(e.id::text\)::uuid end/);
 assert.match(sql,/e.active and e.appointment_enabled and oh_ag62_is_first/);
 assert.match(sql,/first_id:=public\.oh_ag65_first_entity\(p_org\)[\s\S]*?p_entity:=first_id/);
 assert.match(sql,/values\(p_org,p_id,p_first,p_entity,false,now\(\)\)/);
});
test("AG65 bloqueia outra entidade por UUID mesmo com allowDifferentEntity e cobre APIs atuais e legadas",()=>{
 assert.match(sql,/default_first and new.entity_id is distinct from default_id then raise exception 'AG65_FIRST_ONLY'/);
 assert.match(sql,/or used_first\) then raise exception 'AG62_FIRST_ALREADY'/);
 assert.match(pilot,/personBookingRule\?\.mode==="first_time_only"[\s\S]*?entityId!==personBookingRule.defaultEntityId/);
 assert.match(person,/rule.defaultEntityId && entity.id !== rule.defaultEntityId/);
 assert.match(oldPerson,/!bookingRule.defaultEntityId \|\| item.id === bookingRule.defaultEntityId/);
 assert.match(page,/foundPerson.defaultEntityId \|\| entity.id===foundPerson.defaultEntityId/);
});
test("AG65 somente destino habilitado, e padrao gravado atomicamente sem consumir a troca unica",()=>{
 assert.match(pilot,/firstTimeCount === 0 \|\| \(entity.pilot_accepts_first_time_transfers === true && !isPilotFirstTimeEntity\(entity\)\)/);
 assert.match(pilot,/transferringFirstTime && \(targetEntity\?\.pilot_accepts_first_time_transfers !== true/);
 assert.match(sql,/and e.pilot_accepts_first_time_transfers is true and not oh_ag62_is_first/);
 assert.match(sql,/create trigger ag65_transfer_default after insert on public.oh_tucxa_appointment_entity_changes/);
 const transfer=sql.slice(sql.indexOf("function public.oh_ag65_transfer_default"),sql.indexOf("drop trigger if exists ag65_transfer_default"));
 assert.match(transfer,/insert into oh_tucxa_default_entity_history/);
 assert.doesNotMatch(transfer,/default_entity_changed_at\s*=/);
 assert.doesNotMatch(pilot,/await savePilotPersonPreferences\(context.organizationId, personId, \{ defaultEntityId: entityId \}\)/);
 assert.match(sql,/ag65_transfer_guard after update[\s\S]*?deferrable initially deferred/);
});
test("AG65 ultima relacao valida protegida nos dois lados e operacoes legadas; exclusao da pessoa nao e desvinculacao",()=>{
 assert.match(sql,/if not found or own_phone ~ .* then return;end if/);
 assert.match(sql,/if amount=0 then raise exception 'AG65_LAST_CONTACT'/);
 assert.match(sql,/perform public.oh_ag65_check_unlink\(p_org,member,p_target,p_actor\)[\s\S]*?perform public.oh_ag65_check_unlink\(p_org,p_target,member,p_actor\)/);
 assert.match(sql,/ag65_link_guard after update or delete[\s\S]*?deferrable initially deferred/);
 assert.match(sql,/p_removed and organization_id=p_org and active/);
 assert.match(sql,/on conflict\(organization_id\) do update set revision=oh_tucxa_ag65_link_revision.revision\+1/);
 assert.match(pilot,/if\(linkError\) return NextResponse.json\(\{error:ag62Message\(linkError.message\)/);
 assert.match(links,/lastKnownContact/);
});
test("AG65 destinatario alternativo valido preservado, ou unico contato reassociado com auditoria; ambiguidade impede troca silenciosa",()=>{
 assert.match(sql,/if exists\(select from oh_ag65_contacts\(p_org,p_id\) c where c.contact_id=recipient\) then return/);
 assert.match(sql,/if amount<>1 or p_actor is null then raise exception 'AG65_CHOOSE_CONTACT'/);
 assert.match(sql,/on conflict\(organization_id,person_id\) do update set contact_id=excluded.contact_id,actor_id=excluded.actor_id/);
 assert.match(sql,/'ag65-unlink-contact'/);
 assert.equal(ag62Message("AG65_LAST_CONTACT"),AG65_LAST_CONTACT);
 assert.equal(ag62Message("AG65_CHOOSE_CONTACT"),AG65_CHOOSE_CONTACT);
 for(const code of ["AG65_FIRST_CONFIG","AG65_FIRST_ONLY","AG65_FIRST_DESTINATION","AG65_PENDING_TRANSFER","AG65_TRANSFER_CONTEXT"])assert.ok(ag62Message(code));
});
test("AG65 preferencia anterior protegida e regularizacao conservadora separada",()=>{
 assert.match(sql,/ag65_default_guard before insert or update of default_entity_id,allow_different_entity/);
 assert.match(sql,/new.allow_different_entity:=false/);
 assert.match(sql,/pref.pilot_declared_first_time is true and pref.default_entity_id is null/);
 assert.match(sql,/firstTimeClassificationCorrected/);
 assert.match(sql,/c.previous_entity_id is distinct from c.new_entity_id/);
 assert.match(sql,/from public,anon,authenticated/);
});
