import test from "node:test";
import assert from "node:assert/strict";
import { triageNeighbors, triageMovement } from "../src/lib/organizacao-em-harmonia/tucxa-ag46-triage.ts";
const dates = ["2027-01-26", "2027-02-02", "2027-02-08"].map(date => ({date}));
test("AG46 navega exclusivamente pelas datas retornadas", () => {
  assert.deepEqual(triageNeighbors(dates, dates[1].date), { previous: dates[0].date, next: dates[2].date });
  assert.equal(triageNeighbors(dates, dates[0].date).previous, undefined);
  assert.equal(triageNeighbors(dates, dates[2].date).next, undefined);
});
test("AG46 lista vazia, data ausente e data única", () => {
  for (const items of [[], dates, [{date:"x"}]]) {
    assert.deepEqual(triageNeighbors(items,"x"), {previous:undefined, next:undefined});
  }
});
const active = {status:"confirmado", previousEntityName:"Rio Nascente", entityChangeReason:"Troca realizada pela Recepção."};
test("AG46 oculta apenas o motivo automático", () => {
  assert.equal(triageMovement(active).origin,"Rio Nascente");
  assert.equal(triageMovement(active).reason,"");
  assert.equal(triageMovement({...active,entityChangeReason:"A pedido"}).reason,"A pedido");
});
test("AG46 separa destino de data e ordem e preserva o registro", () => {
  const item = Object.freeze({...active,status:"cancelado", historicalMovement:"entity_change",targetEntityName:"Flexa da Mata", cancellationReason:"Trocou de Entidade · Flexa da Mata · 02/02/2027 · ordem 1"});
  assert.deepEqual(triageMovement(item), {changed:true,destination:"Flexa da Mata",origin:"",reason:""});
  for (const historicalMovement of ["reschedule",undefined]) {
    assert.equal(triageMovement({...item,historicalMovement}).changed,false);
    assert.equal(triageMovement({...item,historicalMovement}).destination,"");
  }
});
