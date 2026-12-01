import test from "node:test";
import assert from "node:assert/strict";
import { formatTucxaReceptionSummary, tucxaConsulenteNameWithStatus, tucxaReceptionCommunicationTotals } from "../src/lib/organizacao-em-harmonia/tucxa-appointment-reception-summary.ts";
import { tucxaReceptionOperationalMessage, tucxaCavalinhoOperationalMessage } from "../src/lib/organizacao-em-harmonia/tucxa-daily-message-templates.ts";
const row = (id, metadata, status = "confirmado", entity_id = "e1") => ({id, entity_id, consulente_name: `Pessoa ${id}`, status, confirmation_status: "pending", metadata});
test("AG35: indicador ativo, confirmado e solicitado", () => {
  assert.equal(tucxaConsulenteNameWithStatus(row("A", {firstTimeIndicatorActive:true})), "Pessoa A (confirmado) — *PRIMEIRA VEZ*");
  assert.equal(tucxaConsulenteNameWithStatus(row("B", {firstTimeIndicatorActive:true}, "solicitado")), "Pessoa B (solicitado) — *PRIMEIRA VEZ*");
});
test("AG35: historico, flag falsa, ausente ou invalida nao recebem marcador", () => {
  for (const metadata of [null, {}, [], undefined, {firstTimeAppointment:true}, {firstTimeAppointment:true,firstTimeIndicatorActive:false}, {firstTimeIndicatorActive:"true"}]) {
    assert.equal(tucxaConsulenteNameWithStatus(row("A", metadata)), "Pessoa A (confirmado)");
  }
});
test("AG35: duas fases, realocacao, totais e entidade vazia", () => {
  const appointments = [row("A",{firstTimeIndicatorActive:true,firstTimeOriginalEntityName:"Primeira Vez"}),row("B",{},"solicitado"),row("C",{firstTimeIndicatorActive:true},"solicitado","e2")];
  const entitySummary = formatTucxaReceptionSummary({date:"2026-12-01",appointments,entityNames:new Map([["e1","Entidade comum"],["e2","Outra Entidade"],["e3","Primeira Vez"]]),entityCapacities:new Map([["e1",4],["e2",4],["e3",4]]),scheduledEntityIds:["e1","e2","e3"],includeTitle:false});
  const totals=tucxaReceptionCommunicationTotals(appointments,9);
  assert.deepEqual(totals,{totalPrevisto:3,vagasDisponiveis:9,confirmado:1,solicitado:2});
  for (const phase of ["morning","afternoon"]) {
    const message=tucxaReceptionOperationalMessage({phase,date:"2026-12-01",entitySummary,totals});
    assert.equal((message.match(/\*PRIMEIRA VEZ\*/g)||[]).length,2);
    assert.match(message,/Pessoa B \(solicitado\)\n/);
    assert.match(message,/Sem consulentes agendados/);
  }
  const holder=tucxaCavalinhoOperationalMessage({date:"2026-12-01",entities:[{name:"Entidade comum",consulentes:appointments.slice(0,2).map(tucxaConsulenteNameWithStatus)}]});
  assert.equal((holder.match(/\*PRIMEIRA VEZ\*/g)||[]).length,1);
});
