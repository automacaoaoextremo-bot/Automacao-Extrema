import test from "node:test";
import assert from "node:assert/strict";
import {appointmentTotal,movementStatus} from "../src/lib/organizacao-em-harmonia/tucxa-ag67-counts.ts";
for (const n of [87,80]) test("AG67 V2 - "+n+" reservas, quatro trocas e um reagendamento",()=>{
 const rows=Array.from({length:n},(_,i)=>({id:String(i),personId:"mesma-pessoa"}));
 const history=Array.from({length:5},(_,i)=>({id:"ag41-history-"+i,historicalMovement:i===4?"reschedule":"entity_change"}));
 assert.equal(appointmentTotal([...rows,...history,rows[0]]),n);
 assert.equal(appointmentTotal(history),0);
});
test("AG67 V2 - transferencia de origem mantida e troca comum",()=>{
 assert.match(movementStatus("entity_change",true),/mantida em Primeira Vez/);
 assert.match(movementStatus("entity_change",false),/liberada/);
 assert.match(movementStatus("reschedule",false),/Reagendado/);
});
