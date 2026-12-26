import assert from "node:assert/strict";
import {test} from "node:test";
import {readFileSync} from "node:fs";
import {ag61CompactDateLabel, ag61Impact} from "../src/lib/organizacao-em-harmonia/tucxa-ag61.ts";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const sql=read("supabase/migrations/20261226200000_tucxa_ag61_inativacao_entidade.sql");
const pilot=read("src/app/api/organizacao-em-harmonia/filhos-corrente/agendamento-piloto/route.ts");
const base=read("src/app/api/organizacao-em-harmonia/cliente/base-unica/route.ts");
const pilotPage=read("src/app/solucoes/organizacao-em-harmonia/tucxa/filho-da-corrente/painel/atendimento/agendamento-piloto/page.tsx");
const basePage=read("src/app/solucoes/organizacao-em-harmonia/cliente/base-unica/entidades/page.tsx");
const picker=read("src/components/organizacao-em-harmonia/tucxa-ag38-history.tsx");
test("AG61 data compacta para segunda, terça e quinta ocorrência sem mudar o fuso",()=>{
 assert.equal(ag61CompactDateLabel("2027-02-01"),"01/02/2027-1ªsegunda/mês");
 assert.equal(ag61CompactDateLabel("2027-02-09"),"09/02/2027-2ªterça/mês");
 assert.equal(ag61CompactDateLabel("2027-03-29"),"29/03/2027-5ªsegunda/mês");
 assert.equal(ag61CompactDateLabel("2027-02-31"),"");
 assert.equal(ag61CompactDateLabel(""),"");
});
test("AG61 impacto exige quantidade e lista integral, fingerprint e alternativas consistentes",()=>{
 const base={entityId:"e",entityName:"Entidade A",quantity:2,blocked:1,futureAppointments:0,fingerprint:"a".repeat(32),items:[
 {personId:"p1",fullName:"Nome A",recommendedId:"e2",recommendedName:"Passes",validCount:0},
 {personId:"p2",fullName:"Nome B",recommendedId:null,recommendedName:null,validCount:0}]};
 assert.equal(ag61Impact(base),base);
 assert.equal(ag61Impact({...base,quantity:1}),null);
 assert.equal(ag61Impact({...base,blocked:0}),null);
 assert.equal(ag61Impact({...base,fingerprint:"x"}),null);
 assert.equal(ag61Impact({...base,items:[{...base.items[0],validCount:-1},base.items[1]]}),null);
});
test("AG61 contrato SQL: exclui alvo, usa AG60 V3 e fallback sem histórico, protege escrita direta",()=>{
 assert.match(sql,/h\.entity_id is distinct from p_entity/);
 assert.match(sql,/e\.id<>p_entity and e\.active is true and e\.appointment_enabled is true/);
 assert.match(sql,/oh_ag60_choose_default_v3\(g\.candidates,p_entity,f\.id,true\)/);
 assert.match(sql,/coalesce\(r\.recommended_id,f\.id\)/);
 assert.match(sql,/p_confirm is distinct from v_impact->>'fingerprint'/);
 assert.match(sql,/AG61_PENDING_DEFAULTS/);
 assert.match(sql,/AG61_ENTITY_HISTORY_PROTECTED/);
 assert.match(sql,/AG61_UNAVAILABLE_DEFAULT/);
 assert.match(sql,/for share;/);
 assert.match(sql,/before update of active,appointment_enabled/);
 assert.match(sql,/before delete/);
 assert.match(sql,/before insert or update of default_entity_id,organization_id/);
 assert.ok(sql.indexOf("update oh_tucxa_pilot_person_preferences p set")<sql.indexOf("update oh_spiritual_entities set"));
 assert.doesNotMatch(sql,/update oh_consulente_appointments/i);
 assert.match(sql,/oh_tucxa_ag61_entity_changes/);
});
test("AG61 ambas APIs protegem a inativação e os clientes só repetem após confirmação explícita",()=>{
 assert.match(pilot,/if \(entityId && !entityActive\)[\s\S]*?ag61Apply/);
 assert.match(base,/\(!payload\.active \|\| !payload\.appointment_enabled\)[\s\S]*?ag61Apply/);
 assert.match(base,/if \(!active && await ag61IsTucxa[\s\S]*?ag61Apply/);
 assert.match(base,/if \(isTucxa && \(historyCount>0[\s\S]*?ag61Apply/);
 for(const page of [pilotPage,basePage]) {
  assert.match(page,/response\.status\s*===\s*409 && impact/);
  assert.match(page,/await askAg61\(impact\)/);
  assert.match(page,/ag61Confirmation:impact\.fingerprint/);
 }
});
test("AG61 seletor compacto aplicado apenas à triagem e mantém navegação",()=>{
 assert.equal((pilotPage.match(/<ServiceDatePicker compact/g)||[]).length,1);
 assert.match(pilotPage,/<ServiceDatePicker compact label="Data da Triagem"/);
 assert.match(pilotPage,/grid-cols-\[minmax\(0,1fr\)_auto\] items-stretch/);
 assert.match(picker,/compact=false/);
 assert.match(picker,/!compact && <span>\{label\}<\/span>/);
 assert.match(picker,/Toque para abrir ou avance\/retroceda nos botões abaixo/);
 assert.match(pilotPage,/neighbors\.previous/);
 assert.match(pilotPage,/neighbors\.next/);
});
