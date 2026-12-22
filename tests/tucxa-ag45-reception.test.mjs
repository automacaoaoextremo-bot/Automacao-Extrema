import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { sendTucxaReceptionEventWhatsapp } from "../src/lib/botconversa.ts";

const pilot = "src/app/solucoes/organizacao-em-harmonia/tucxa/filho-da-corrente/painel/atendimento/agendamento-piloto/page.tsx";
const confirmation = "src/app/solucoes/organizacao-em-harmonia/tucxa/confirmar-agendamento/[token]/confirmation-client.tsx";
const read = p => readFileSync(p, "utf8");
test("AG45 hides absence actions in booking mode without deleting historical status", () => {
  const s = read(pilot);
  const buttons = s.split("\n").filter(line => line.includes('markArrival(appointment.id, "absent"'));
  assert.equal(buttons.length, 3);
  assert.ok(buttons.every(line => line.includes("!serviceBookingMode")));
  assert.ok(s.includes('if (item.arrivalStatus === "absent") return "Não Chegou"'));
  const paired = s.match(/<div className=\{`grid min-w-0 gap-1[^\n]+\n[^\n]*>Cancelar<\/button>[^\n]*\n[^\n]*>Reagendar<\/button>/g);
  // AG47 moves only the compact notebook's reschedule action to the entity row.
  assert.equal(paired?.length, 3);
  assert.equal(s.match(/>Reagendar<\/button>/g)?.length, 4);
  assert.ok(s.includes('data-triage-order'));
});
test("AG45 confirmation uses mode, accessible contact and wrapped order label", () => {
  const s = read(confirmation);
  assert.ok(s.includes('label="Ordem de agendamento/atendimento"'));
  assert.ok(s.includes('appointment.serviceOrderMode === "booking"'));
  assert.ok(s.includes('https://wa.me/${TUCXA_RECEPTION_WHATSAPP}'));
  assert.ok(read("src/lib/organizacao-em-harmonia/tucxa-confirmation.ts").includes("serviceOrderMode: settings?.serviceOrderMode"));
});
test("AG45 opt-in, production gates and non-sensitive audit codes retained", () => {
  const s = read("src/lib/organizacao-em-harmonia/tucxa-reception-event-notice.ts");
  assert.ok(s.includes('process.env.VERCEL_ENV !== "production"'));
  assert.ok(s.includes('enabled("TUCXA_AG28_NOTICES_ENABLED")'));
  assert.ok(s.includes('enabled("TUCXA_AG28_RECEPTION_WHATSAPP_ENABLED")'));
  assert.ok(s.includes("preferences.receptionEntityChangeChannels"));
  assert.ok(s.includes("skippedDuplicate"));
  assert.ok(s.includes("error: sent ? null : failure"));
});
test("AG45 BotConversa staged failures and acceptance; no real network", async () => {
  const originalFetch = globalThis.fetch;
  const keys = ["VERCEL_ENV", "BOTCONVERSA_ENABLED", "BOTCONVERSA_TUCXA_ENABLED", "BOTCONVERSA_API_KEY", "BOTCONVERSA_TUCXA_ENTITY_CHANGE_RECEPTION_FLOW_ID", "BOTCONVERSA_TUCXA_RECEPTION_EVENT_DETAILS_FIELD_ID", "BOTCONVERSA_DEBUG"];
  const previous = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  let calls = [];
  let responses = [];
  globalThis.fetch = async (url, init) => {
    calls.push({url, method: init.method, body: init.body});
    const next = responses.shift();
    assert.ok(next, "unexpected fetch");
    return new Response(JSON.stringify(next[1]), {status: next[0]});
  };
  const input = {kind:"entity_change", whatsapp:"55999999999", recipientName:"Teste", details:"Teste"};
  try {
    Object.assign(process.env, {
      VERCEL_ENV: "preview", BOTCONVERSA_ENABLED:" TRUE ", BOTCONVERSA_TUCXA_ENABLED:"true",
      BOTCONVERSA_API_KEY:"fake-test-key", BOTCONVERSA_TUCXA_ENTITY_CHANGE_RECEPTION_FLOW_ID:"123",
      BOTCONVERSA_TUCXA_RECEPTION_EVENT_DETAILS_FIELD_ID:"456", BOTCONVERSA_DEBUG:"false",
    });
    assert.equal((await sendTucxaReceptionEventWhatsapp(input)).error, "AG45_PREVIEW_BLOCKED");
    assert.equal(calls.length, 0);
    process.env.VERCEL_ENV = "production";
    process.env.BOTCONVERSA_TUCXA_ENTITY_CHANGE_RECEPTION_FLOW_ID = "";
    assert.equal((await sendTucxaReceptionEventWhatsapp(input)).error, "AG45_FLOW_MISSING");
    process.env.BOTCONVERSA_TUCXA_ENTITY_CHANGE_RECEPTION_FLOW_ID = "123";
    assert.equal(calls.length, 0);
    responses = [[403,{id:99, message:"private payload"}]];
    assert.equal((await sendTucxaReceptionEventWhatsapp(input)).error, "AG45_CONTACT_LOOKUP_HTTP_403");
    assert.equal(calls.length, 1);
    assert.ok(calls[0].url.includes("get_by_phone/5555999999999/"));
    calls = [];
    responses = [[200,{id:22}], [400,{detail:"private payload"}]];
    assert.equal((await sendTucxaReceptionEventWhatsapp(input)).error, "AG45_FIELD_WRITE_HTTP_400");
    assert.equal(calls.length, 2);
    calls = [];
    responses = [[200,{id:22}], [200,{}], [429,{}]];
    assert.equal((await sendTucxaReceptionEventWhatsapp(input)).error, "AG45_FLOW_SEND_HTTP_429");
    assert.equal(calls.length, 3, "no automatic retry");
    calls = [];
    responses = [[200,{id:22}], [200,{}], [200,{}]];
    assert.equal((await sendTucxaReceptionEventWhatsapp(input)).sent, true);
    assert.equal(calls.length, 3);
    assert.deepEqual(JSON.parse(calls[2].body), {flow:123});
  } finally {
    globalThis.fetch = originalFetch;
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
});
