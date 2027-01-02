import test from "node:test";
import assert from "node:assert/strict";
import {summarize,standardSlot} from "../src/lib/organizacao-em-harmonia/tucxa-doc57.ts";
const owner={personId:"me",fullName:"Ana Silva"};
const others=[{personId:"a",fullName:"Ana Silva",approved:true},{personId:"b",fullName:"Bea",approved:false}];
const row=(person_id,appointment_date,scheduled_by_person_id="x",entity_id="1")=>({person_id,appointment_date,scheduled_by_person_id,entity_id});
const collect=(...rows)=>summarize(owner,others,rows,new Map([["1","Rio"],["2","Rio"]]),"2027-01-01");
test("Doc57 inclui 28/09 e hoje mas descarta anteriores e futuras",()=>{
 assert.equal(collect(...["2026-09-27","2026-09-28","2027-01-01","2027-01-02"].map(d=>row("me",d)))[0].count,2);
});
test("Doc57 separa homônimos e inclui zero",()=>{
 assert.deepEqual(collect(row("a","2026-12-01")).map(p=>p.count),[0,1,0]);
});
test("Doc57 vínculo restrito somente enxerga reservas feitas pelo titular",()=>{
 assert.equal(collect(row("b","2026-12-01"),row("b","2026-12-02","me"))[2].count,1);
});
test("Doc57 ignora quem não tem vínculo",()=>{
 assert.ok(collect(row("z","2026-12-01","me")).every(s=>!s.count));
});
test("Doc57 agrupa pelo id da entidade e ordena datas recentes primeiro",()=>{
 const s=collect(row("me","2026-12-01"),row("me","2026-12-02"),row("me","2026-12-03","me","2"))[0];
 assert.equal(s.groups.length,2);assert.deepEqual(s.groups[0].dates,["2026-12-02","2026-12-01"]);
});
test("Doc57 pula dia já reservado e mantém data lotada para alternativas",()=>{
 const base={date:"2027-02-01",standard:{available:1},entities:[]};
 const full={...base,date:"2027-02-08",standard:{available:0}};
 const free={...base,date:"2027-02-15",entities:[{isDefault:true}]};
 assert.equal(standardSlot([base]),undefined);
 assert.equal(standardSlot([free,base,full]),full);
 assert.equal(standardSlot([base,free]),free);
});
