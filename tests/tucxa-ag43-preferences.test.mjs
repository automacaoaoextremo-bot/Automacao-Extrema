import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (path) => readFileSync(path, "utf8");
const lib = "src/lib/organizacao-em-harmonia/";
test("AG43 each reception event uses its own opt-in; booking is not inherited", () => {
  const s = read(lib+"tucxa-reception-event-notice.ts");
  for (const key of ["receptionLinkRequestChannels", "receptionEntityChangeChannels", "receptionRescheduleChannels", "receptionCancellationChannels"]) assert.ok(s.includes(key));
  assert.ok(!s.includes("preferences.receptionNewBookingChannels"));
  assert.ok(s.includes('process.env.VERCEL_ENV !== "production"'));
});
test("AG43 new preference defaults, no existing preference update", () => {
  const s = read("supabase/migrations/20261220230000_tucxa_ag43_independent_reception_preferences.sql");
  assert.match(s, /ADD COLUMN IF NOT EXISTS reception_cancellation_channels/);
  assert.match(s, /SET DEFAULT ARRAY\['whatsapp'\]/);
  assert.match(s, /SET DEFAULT 'entity_day'/);
  assert.doesNotMatch(s, /\bUPDATE\s+public\./i);
  assert.match(read(lib+"tucxa-appointment-pilot.ts"), /receptionCancellationChannels/);
});
test("AG43 distinct rescheduling flows", () => {
  const s = read("src/lib/botconversa.ts");
  assert.match(s, /input.kind === "reschedule"\s*\? firstEnv\("BOTCONVERSA_TUCXA_RESCHEDULE_CONSULENTE_FLOW_ID"\)/);
  assert.ok(s.includes("BOTCONVERSA_TUCXA_RESCHEDULE_RECEPTION_FLOW_ID"));
});
test("AG43 UI only uses planned dates for exact-date filter and separate cancellation", () => {
  const s = read("src/app/solucoes/organizacao-em-harmonia/tucxa/filho-da-corrente/painel/atendimento/agendamento-piloto/page.tsx");
  assert.ok(s.includes('groupedDateOptions(payload.dates)'));
  assert.ok(s.includes('settingsSection === "aviso-cancelamento"'));
  assert.ok(s.includes("cancellationChannels:"));
});
