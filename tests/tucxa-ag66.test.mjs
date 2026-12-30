import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {ag62Visit,ag62Message,ag66IsPasse,ag66FirstDestination,ag66DirectFirstVisit,ag66AssistedVisit,ag66LastContactMessage,AG66_FIRST_BOOKING,AG65_LAST_CONTACT} from "../src/lib/organizacao-em-harmonia/tucxa-ag62.ts";
const read = p => readFileSync(new URL("../"+p,import.meta.url),"utf8");
const sql=read("supabase/migrations/20261230091500_tucxa_ag66_primeira_vez_passe_vinculos.sql");
const oldSql=read("supabase/migrations/20261229213000_tucxa_ag65_primeira_vez_vinculos.sql");
const old36=read("supabase/migrations/20261201170000_tucxa_ag36b_atendimentos_excedentes.sql");
const route=read("src/app/api/organizacao-em-harmonia/filhos-corrente/agendamento-piloto/route.ts");
const page=read("src/app/solucoes/organizacao-em-harmonia/tucxa/filho-da-corrente/painel/atendimento/agendamento-piloto/page.tsx");
const links=read("src/components/organizacao-em-harmonia/tucxa-ag48-links.tsx");
function e(name,flag=false,extra={}){return {name,slug:name.toLowerCase().replaceAll(" ","-"),pilot_accepts_first_time_transfers:flag,...extra};}
test("AG66A: Passe e Passes exatos, sem ampliar a excecao para entidades de nome parecido",()=>{
 for(const item of [e("Passe"),e("Passes"),e("  PASSE  "),e("Atendimento",false,{slug:"passes"})])assert.equal(ag66IsPasse(item),true);
 for(const item of [undefined,e("Passe Especial"),e("Passes Espirituais"),e("Primeira Vez"),e("Entidade Comum")])assert.equal(ag66IsPasse(item),false);
});
test("AG66A: recepcao pode transferir para Passe sem flag, demais permissoes existentes continuam",()=>{
 assert.equal(ag66FirstDestination(e("Passe"),"recepcao"),true);
 assert.equal(ag66FirstDestination(e("Passe"),"coordenacao"),false);
 assert.equal(ag66FirstDestination(e("Passe"),null),false);
 assert.equal(ag66FirstDestination(e("Passe",true),"coordenacao"),true);
 assert.equal(ag66FirstDestination(e("Entidade Comum",true),"recepcao"),true);
 assert.equal(ag66FirstDestination(e("Entidade Comum"),"recepcao"),false);
 assert.equal(ag66FirstDestination(e("Primeira Vez",true),"recepcao"),false);
 assert.equal(ag66FirstDestination(e("Passe",false,{active:false}),"recepcao"),false);
 assert.equal(ag66FirstDestination(e("Passe",false,{appointmentEnabled:false}),"recepcao"),false);
});
test("AG66A: lista e execucao individual/em massa revalidam o mesmo predicado e escala/vagas",()=>{
 assert.match(route,/firstTimeCount === 0 \|\| ag66FirstDestination\(entity, context.excessRole\)/);
 assert.match(route,/transferringFirstTime && !ag66FirstDestination\(targetEntity, context.excessRole\)/);
 assert.match(route,/permittedIds.has\(entity.id\) && entity.isAvailable/);
 assert.match(route,/canAuthorizeExcess \|\| entity.available >= rows.length/);
 assert.match(route,/if \(!targetDay\?\.isAvailable\)/);
 assert.match(route,/p_changed_by_person_id: context.personId/);
 assert.match(route,/canAuthorizeExcess \? "oh_tucxa_ag36b_change_entity" : "oh_tucxa_change_appointment_entity"/);
});
test("AG66A: SQL preserva a RPC AG36B byte a byte exceto predicado do destino",()=>{
 const extract=s=>s.slice(s.indexOf("create or replace function public.oh_tucxa_ag36b_change_entity("),s.indexOf("GRANT EXECUTE ON FUNCTION public.oh_tucxa_ag36b_change_entity")+ "GRANT EXECUTE ON FUNCTION public.oh_tucxa_ag36b_change_entity(uuid,uuid[],uuid,uuid,text,text,text,text,text,integer,text) TO service_role;".length);
 const before=extract(old36);
 const after=extract(sql);
 assert.equal(after,before.replace("e.id=p_new_entity_id AND e.pilot_accepts_first_time_transfers IS TRUE","e.id=p_new_entity_id AND public.oh_ag66_first_destination(e.name,e.slug,e.pilot_accepts_first_time_transfers,v_authorizer_role)"));
 assert.match(sql,/coalesce\(p_role,''\)='recepcao' and public.oh_ag66_is_passe/);
 assert.match(sql,/e.active and e.appointment_enabled and public.oh_ag66_first_destination/);
 assert.match(sql,/actor_role:=public.tucxa_ag36b_approved_role\(new.organization_id,new.changed_by_person_id\)/);
 assert.match(sql,/insert into oh_tucxa_default_entity_history/);
 assert.match(sql,/previous_default=new.previous_entity_id and actor_role='recepcao'/);
 assert.doesNotMatch(sql,/default_entity_changed_at\s*=/);
 assert.doesNotMatch(sql,/update (public\.)?oh_spiritual_entities/i);
 assert.match(oldSql,/ag65_transfer_guard after update[\s\S]*?deferrable initially deferred/);
 assert.match(oldSql,/default_first and new.entity_id is distinct from default_id then raise exception 'AG65_FIRST_ONLY'/);
 assert.match(sql,/^commit;$/m);
});
test("AG66B: pergunta omitida exclusivamente no cadastro iniciado na entidade Primeira Vez",()=>{
 const none={firstTime:null,defaultEntityId:""};
 const manual={firstTime:false,defaultEntityId:"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"};
 assert.equal(ag66DirectFirstVisit(e("Primeira Vez"),true),true);
 assert.equal(ag66DirectFirstVisit(e("Primeira Vez"),false),false);
 assert.equal(ag66DirectFirstVisit(e("Passe"),true),false);
 assert.equal(ag66DirectFirstVisit(undefined,true),false);
 assert.equal(ag66DirectFirstVisit(e("Primeira Vez",false,{active:false}),true),false);
 assert.deepEqual(ag62Visit(ag66AssistedVisit(none,true)),{firstTime:true,defaultEntityId:null});
 assert.equal(ag62Visit(ag66AssistedVisit(none,false)),null);
 assert.deepEqual(ag66AssistedVisit(manual,false),manual);
 assert.deepEqual(ag66AssistedVisit(manual,true),{firstTime:true,defaultEntityId:""});
 assert.deepEqual(manual,{firstTime:false,defaultEntityId:"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"});
 assert.match(page,/modal === "agendar" && \(bookingContextLocked \|\| bookingMode === "entity"\)/);
 assert.match(page,/!directFirstVisit && <Ag62VisitFields value=\{visit\}/);
 assert.match(page,/ag62Visit\(assistedVisit\)/);
 assert.match(page,/ag57Assisted: true, \.\.\.assistedVisit/);
 assert.match(page,/action: "ag59-create-dependent", \.\.\.assistedVisit/);
});
test("AG66C: mensagem comum substitui a generica ao tentar entidade errada, sem liberar a reserva",()=>{
 assert.match(AG66_FIRST_BOOKING,/primeiro agendamento de consulentes/);
 assert.match(AG66_FIRST_BOOKING,/Recepção irá transferi-lo/);
 assert.equal(ag62Message("AG65_FIRST_ONLY"),AG66_FIRST_BOOKING);
 assert.equal(ag62Message("AG62_FIRST_BOOKING"),AG66_FIRST_BOOKING);
 assert.match(page,/title: "Primeira Vez", message: AG66_FIRST_BOOKING/);
 assert.ok(page.indexOf('title: "Primeira Vez", message: AG66_FIRST_BOOKING')<page.indexOf('title: "Consulente indisponível para esta data"'));
 assert.match(route,/personBookingRule\?\.mode==="first_time_only".{1,350}error:AG66_FIRST_BOOKING/);
 for(const folder of ["consulente","consulentes"]){
  const own=read("src/app/api/organizacao-em-harmonia/"+folder+"/agendamento-piloto/route.ts");
  assert.match(own,/error: AG66_FIRST_BOOKING/);
 }
});
test("AG66D: Fechar volta um nivel, sem botao redundante",()=>{
 assert.doesNotMatch(links,/Voltar aos vínculos/);
 assert.match(links,/useImperativeHandle\(back,\(\)=>\(\)=>\{/);
 assert.match(links,/if\(choice\)\{reset\(\);setNotice\(""\);return true;\}/);
 assert.match(page,/if\(!directoryBack.current\?\.\(\)\)\{setDirectory\(null\)/);
});
test("AG66E: mensagem personalizada no bloqueio local e no erro SQL, sem nome fixo",()=>{
 const message=ag66LastContactMessage("  Pessoa de Teste  ");
 assert.match(message,/Consulente sem WhatsApp próprio obrigatoriamente requer vínculo/);
 assert.match(message,/Recepção do TUCXA antes de desvincular Pessoa de Teste\.$/);
 assert.equal(ag62Message("AG65_LAST_CONTACT","Pessoa de Teste"),message);
 assert.equal(ag62Message("AG65_LAST_CONTACT"),AG65_LAST_CONTACT);
 assert.match(links,/ag66LastContactMessage\(choice.fullName\)/);
 assert.match(route,/ag62Message\(linkError.message, linkError.details \|\| targetName\)/);
 assert.match(sql,/if amount=0 then raise exception using message='AG65_LAST_CONTACT',detail=coalesce\(nullif\(trim\(removed_name\)/);
 assert.match(sql,/full_name into removed_phone,removed_name from oh_people/);
 assert.match(sql,/if amount<>1 or p_actor is null then raise exception 'AG65_CHOOSE_CONTACT'/);
 assert.match(oldSql,/perform public.oh_ag65_check_unlink\(p_org,member,p_target,p_actor\)[\s\S]*?perform public.oh_ag65_check_unlink\(p_org,p_target,member,p_actor\)/);
});
test("AG66E: contato institucional validado na lista de vinculos sem alterar elegibilidade de agendamento",()=>{
 assert.match(route,/async function loadAg66LinkDirectory/);
 assert.match(route,/if \(!reception\) return people/);
 assert.match(route,/matches.length === 1 && contact\?\.active && contact.phone === AG57_RECEPTION_PHONE/);
 assert.match(route,/ag57InstitutionalQuery\(asText\(contact.full_name\)\)/);
 assert.match(route,/loadAg66LinkDirectory\(context.organizationId,context.excessRole === "recepcao"\)/);
 assert.match(route,/pilotConsulenteEligibilityReason\(/);
});
