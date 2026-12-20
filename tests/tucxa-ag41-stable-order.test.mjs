import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { movementDescription, movementLabel, receptionEventChannels } from "../src/lib/organizacao-em-harmonia/tucxa-ag41-history.ts";
import { arrivalWindowForDate } from "../src/lib/organizacao-em-harmonia/tucxa-ag39-order.ts";
const sql = readFileSync(new URL("../supabase/migrations/20261220110000_tucxa_ag41_ordem_estavel_avisos.sql", import.meta.url), "utf8");
test("AG41: historical display distinguishes transfers and reschedules", () => {
  assert.equal(movementLabel("entity_change"), "Trocou de Entidade");
  assert.equal(movementDescription({movement:"reschedule",target_date:"2027-02-02",target_order:3},"B"), "Reagendado · B · 02/02/2027 · ordem 3");
});
test("AG41: general booking opt-in plus specific preferences, no duplicates", () => {
  assert.deepEqual(receptionEventChannels("entity_change",["email"],["email","whatsapp"]),["email","whatsapp"]);
  assert.deepEqual(receptionEventChannels("cancellation",[],["whatsapp"]),["whatsapp"]);
  assert.deepEqual(receptionEventChannels("link_request",[],["whatsapp"]),[]);
  assert.deepEqual(receptionEventChannels("reschedule",[],[]),[]);
});
test("AG41: 2027 arrival deadline remains 19:10", () => assert.equal(arrivalWindowForDate("2027-02-02"),"18:30–19:10"));
test("AG41: migration guards six allocation paths and disables TUCXA resequence only", () => {
  assert.equal((sql.match(/greatest\(v_(?:order|next_order), public\.oh_tucxa_ag41_last_moved_order/g)||[]).length,6);
  assert.match(sql,/AG41_STABLE_ORDER/);
  assert.match(sql,/AG41_HISTORICAL_ORDER_RESERVED/);
  assert.match(sql,/UNIQUE \(organization_id,entity_id,appointment_date,booking_order\)/);
  assert.match(sql,/ENABLE ROW LEVEL SECURITY/);
  assert.match(sql,/AG41 unexpected SQL/);
  assert.match(sql,/and slug='tucxa'\) then\s*return;/);
});
test("AG41: model of preserved original numbers with released capacity", () => {
  const active=[2,3], history=[1];
  const next=(current, moved)=>Math.max(0,...current,...moved)+1;
  assert.equal(next(active,history),4);
  assert.equal(next([1,2],[]),3);
  assert.equal(next([], [1]),2);
});
