import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {ag62Visit,ag62FirstEntity,ag62Message} from "../src/lib/organizacao-em-harmonia/tucxa-ag62.ts";
const id="d35f4414-34ac-42c4-8bfe-630347be20e1";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const sql=read("supabase/migrations/20261227110000_tucxa_ag62_cadastro_vinculos.sql");
const pilot=read("src/app/api/organizacao-em-harmonia/filhos-corrente/agendamento-piloto/route.ts");
const page=read("src/app/solucoes/organizacao-em-harmonia/tucxa/filho-da-corrente/painel/atendimento/agendamento-piloto/page.tsx");
test("AG62 pergunta obrigatoria e nenhuma inferencia de historico",()=>{
 for(const firstTime of [undefined,null,"true","false",1,0])assert.equal(ag62Visit({firstTime,defaultEntityId:id}),null);
 assert.deepEqual(ag62Visit({firstTime:true,defaultEntityId:""}),{firstTime:true,defaultEntityId:null});
 assert.equal(ag62Visit({firstTime:true,defaultEntityId:id}),null);
 assert.equal(ag62Visit({firstTime:false}),null);
 assert.equal(ag62Visit({firstTime:false,defaultEntityId:"nome"}),null);
 assert.deepEqual(ag62Visit({firstTime:false,defaultEntityId:id}),{firstTime:false,defaultEntityId:id});
});
test("AG62 Primeira Vez nao e entidade habitual",()=>{
 for(const e of [{name:"Primeira Vez"},{name:"PRIMEIRA VEZ (ACOLHIMENTO)"},{slug:"primeira_vez"}])assert.ok(ag62FirstEntity(e));
 for(const e of [{name:"Passe"},{name:"Ubirajara"}])assert.equal(ag62FirstEntity(e),false);
});
test("AG62 mensagens de retorno especificas",()=>{
 for(const code of ["AG62_ROLE","AG62_ENTITY","AG62_CONTACT","AG62_FIRST_BOOKING","AG62_FIRST_ALREADY","AG62_CHANGE_USED","AG62_NO_DEFAULT"])assert.ok(ag62Message(code));
 assert.equal(ag62Message("outro"),"");
});
test("AG62 cadastro assistido atomico e nova declaracao nao altera preferencia anterior",()=>{
 assert.match(sql,/pid:=oh_ag57_create_own[\s\S]*?perform oh_ag62_initial_visit/);
 assert.match(sql,/pid:=oh_ag59_create_dependent[\s\S]*?perform oh_ag62_initial_visit/);
 assert.match(sql,/insert into oh_tucxa_pilot_person_preferences\(organization_id,person_id,pilot_declared_first_time/);
 assert.match(pilot,/rpc\("oh_ag62_create_dependent"/);
 assert.match(page,/Ag62VisitFields value=\{visit\}/);
 assert.match(page,/Ag62VisitFields value=\{responsibleVisit\}/);
});
test("AG62 exclusao protege conta, responsabilidades, historico e funcao Recepcao",()=>{
 assert.match(sql,/p\.auth_user_id is not null/);
 assert.match(sql,/contact_id=p_id and person_id<>p_id/);
 assert.match(sql,/actor_id=p_id and person_id<>p_id/);
 assert.match(sql,/if not reception then raise exception 'AG62_ROLE'/);
 assert.match(sql,/plan:=oh_ag62_removal_plan/);
 assert.match(sql,/pg_constraint/);
 assert.match(pilot,/context\.excessRole!=="recepcao"/);
 assert.match(pilot,/data\?\.ok!==true/);
});
test("AG62 guarda primeira visita inclusive em reservas de grupo e troca unica transacional",()=>{
 assert.match(sql,/before insert on public\.oh_consulente_appointments/);
 assert.match(sql,/first_visit and not used_first and not selected_first/);
 assert.match(sql,/default_entity_changed_at is not null then raise exception 'AG62_CHANGE_USED'/);
 assert.match(sql,/oh_tucxa_default_entity_history\(organization_id,person_id/);
 assert.match(pilot,/personBookingRule\?\.mode==="first_time_only"/);
});
test("AG62 cadastro abre a mesma interface de vinculos com titular selecionado",()=>{
 assert.match(page,/openDirectory\(foundPerson\)/);
 assert.match(page,/<LinkDirectory[^>]*initialOwner=\{directoryOwner\} initialLinks=\{directoryLinks\}/);
 const links=read("src/components/organizacao-em-harmonia/tucxa-ag48-links.tsx");
 assert.match(links,/useState<Person\|null>\(initialOwner \|\| null\)/);
 assert.match(links,/Ag62VisitFields/);
});
