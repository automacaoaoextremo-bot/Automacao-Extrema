import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cancellationMessage } from "../src/lib/organizacao-em-harmonia/tucxa-ag42-cancellation.ts";
const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
test("AG42 complete cancellation contains date, entity, stable order; internal reason optional", () => {
  const input = {name:"Pessoa Teste",date:"2027-02-02",entity:"Entidade Teste",order:1};
  const text = cancellationMessage(input);
  assert.match(text,/02\/02\/2027/);
  assert.match(text,/Entidade Teste/);
  assert.match(text,/Ordem de agendamento: 1/);
  assert.match(text,/vaga foi liberada/);
  assert.doesNotMatch(text,/Motivo registrado/);
  assert.match(cancellationMessage({...input,reason:"Motivo administrativo"}),/Motivo administrativo/);
  assert.match(cancellationMessage({...input,order:null}),/não informada/);
});
test("AG42 forwarding includes cancelled only in pending booking view; no actions rendered", () => {
  const page=read("src/app/solucoes/organizacao-em-harmonia/tucxa/filho-da-corrente/painel/atendimento/agendamento-piloto/page.tsx");
  assert.match(page,/item.status === "cancelado"\s*\? serviceBookingMode && forwardingStage === "pending"/);
  assert.match(page,/function renderForwardingActions\(appointment: Appointment\) \{\s*if \(appointment.status === "cancelado"\) return/);
  assert.match(page,/cadernoSearchMatches\(normalizedSearch, item.consulenteName, item.entityName\)/);
});
test("AG42 notifications are production gated and consumer flow is distinct", () => {
  const code=read("src/lib/organizacao-em-harmonia/tucxa-reception-event-notice.ts");
  assert.match(code,/function sendTucxaCancellationReceptionNotice[\s\S]*?VERCEL_ENV !== "production"/);
  assert.match(code,/sendTucxaAppointmentAuditEmail\(\{ event: "Cancelamento de agendamento", message: audit/);
  assert.match(code,/TUCXA_AG42_CANCELLATION_WHATSAPP_ENABLED/);
  const bot=read("src/lib/botconversa.ts");
  assert.match(bot,/BOTCONVERSA_TUCXA_CANCELLATION_CONSULENTE_FLOW_ID/);
  assert.match(bot,/BOTCONVERSA_TUCXA_CANCELLATION_RECEPTION_FLOW_ID/);
});
test("AG42 defaults migration never updates appointments and is one-time", () => {
  const sql=read("supabase/migrations/20261220183000_tucxa_ag42_reception_defaults.sql");
  assert.doesNotMatch(sql,/UPDATE\s+public\.oh_consulente_appointments/i);
  assert.match(sql,/ag42ReceptionDefaultsApplied/);
  assert.match(sql,/reception_entity_order_mode = 'custom'/);
});
