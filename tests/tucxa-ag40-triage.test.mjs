import { test } from "node:test";
import assert from "node:assert/strict";
import { firstLastName, cadernoSearchMatches, bookingForwardingVisible, arrivalIsPending } from "../src/lib/organizacao-em-harmonia/tucxa-ag40-triage.ts";
import { readFileSync } from "node:fs";
test("AG40 first and last names, including single name", () => {
  assert.equal(firstLastName("  Maria das Dores Silva "), "Maria Silva");
  assert.equal(firstLastName("Ana"), "Ana");
});
test("AG40 Caderno searches entity and full name accent-insensitively", () => {
  assert.equal(cadernoSearchMatches("oxossi","Maria Silva","Rio Nascente (Oxóssi)"),true);
  assert.equal(cadernoSearchMatches("rute","Rute Pacheco","Rio Nascente"),true);
  assert.equal(cadernoSearchMatches("119999999","Maria Silva","Rio Nascente"),false);
});
test("AG40 booking forwarding sees pending, arrived and absent; not cancelled", () => {
  for (const [status,arrivalStatus] of [["solicitado","pending"],["presente","arrived"],["ausente","absent"]]) {
    assert.equal(bookingForwardingVisible({status,arrivalStatus,forwardedAt:""},false),true);
    assert.equal(bookingForwardingVisible({status,arrivalStatus,forwardedAt:""},true),false);
  }
  assert.equal(bookingForwardingVisible({status:"cancelado",arrivalStatus:"pending",forwardedAt:""},false),false);
  assert.equal(bookingForwardingVisible({status:"presente",arrivalStatus:"arrived",forwardedAt:"2027-01-04"},true),true);
});
test("AG40 recorded statuses locked in forwarding", () => {
  assert.equal(arrivalIsPending("pending"),true);
  assert.equal(arrivalIsPending("arrived"),false);
  assert.equal(arrivalIsPending("absent"),false);
});
test("AG40 migration has six guarded replacements, no direct data rewrite", () => {
  const sql=readFileSync(new URL("../supabase/migrations/20261219090000_tucxa_ag40_ordem_encaminhamento.sql",import.meta.url),"utf8");
  assert.equal((sql.match(/\$old\$/g)||[]).length,12);
  assert.equal((sql.match(/AND NOT \(coalesce\(\w+\.metadata, '\{\}'::jsonb\) \? 'ag38Exclusion'\)/g)||[]).length,6);
  assert.ok(sql.includes("AG40_ARRIVAL_ALREADY_REGISTERED"));
  assert.ok(sql.includes("FOR UPDATE"));
  assert.ok(!/UPDATE\s+public\.oh_consulente_appointments/i.test(sql));
});
