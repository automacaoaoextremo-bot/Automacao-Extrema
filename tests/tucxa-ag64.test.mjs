import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { ag59Modes, ag59ValidEmail } from "../src/lib/organizacao-em-harmonia/tucxa-ag59.ts";
import { ag57Name, ag57Phone, AG57_RECEPTION_PHONE } from "../src/lib/organizacao-em-harmonia/tucxa-ag57.ts";
import { ag62Visit, AG62_VISIT_ERROR, ag66AssistedVisit } from "../src/lib/organizacao-em-harmonia/tucxa-ag62.ts";
import { ag63Email, AG63_EMAIL_INVALID, AG63_EMAIL_OCCUPIED, AG63_EMAIL_UNAVAILABLE } from "../src/lib/organizacao-em-harmonia/tucxa-ag63.ts";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const page = read("src/app/solucoes/organizacao-em-harmonia/tucxa/filho-da-corrente/painel/atendimento/agendamento-piloto/page.tsx");
const pilot = read("src/app/api/organizacao-em-harmonia/filhos-corrente/agendamento-piloto/route.ts");
const legacy = read("src/app/api/organizacao-em-harmonia/filhos-corrente/agendamentos/route.ts");
const sql = read("supabase/migrations/20261229173000_tucxa_ag64_canais_whatsapp.sql");
const source = page.slice(page.indexOf("async function createPerson("), page.indexOf("async function book("));
// Executes the actual submit handler with isolated UI/API doubles, never contacts a DB.
const handler = stripTypeScriptTypes(source, { mode: "strip" });
const email = "teste.ag64@example.invalid";
const contact = { id: "00000000-0000-4000-8000-000000000001", fullName: "Contato Teste", whatsapp: "19999999999" };
const stub = async (overrides = {}) => {
  const calls = [], state = {};
  const setters = [
    "setAssistedStep", "setError", "setAssistedEmailError", "setAssistedEmailBusy",
    "setNewContactMode", "setNewContact", "setResponsiblePopup", "setResponsibleQuery",
    "setResponsibleMatches", "setResponsibleMissing", "setResponsibleMissingPhone",
    "setResponsibleError", "setResponsibleRelationship", "setResponsibleAccess",
    "setNewPersonWhatsapp", "setNewPerson", "setSaving", "setPersonNotFound",
    "setShowCreateConsulente", "setAccessInfo",
  ];
  const env = {
    ag59Modes, ag59ValidEmail, ag57Name, ag57Phone, AG57_RECEPTION_PHONE,
    ag62Visit, AG62_VISIT_ERROR, ag63Email, AG63_EMAIL_INVALID, AG63_EMAIL_OCCUPIED, AG63_EMAIL_UNAVAILABLE,
    assistedVisit: { firstTime: true, defaultEntityId: "" },
    newPerson: { fullName: "Consulente Teste", email, password: "senha-teste", privacyAccepted: true },
    newPersonWhatsapp: "19988888888", newContactMode: "responsible", newContact: contact,
    responsibleRelationship: "Amigo", canChooseReception: true, assistedStep: "identity",
    saving: false, assistedEmailBusy: false, assistedEmailCheck: { current: 0 },
    postPilot: async body => { calls.push(body); return body.action === "ag63-check-email" ? { available: true } : { person: contact }; },
    postLegacy: async body => { calls.push(body); return { person: contact }; },
    selectPerson: async () => {}, resetAssistedContact: () => {},
    ...Object.fromEntries(setters.map(name => [name, value => { state[name] = value; }])),
    ...overrides,
  };
  const run = new Function(...Object.keys(env), handler + "\nreturn createPerson;");
  await run(...Object.values(env))({ preventDefault() {} });
  return { calls, state };
};
test("AG64 e-mail livre ou vazio: etapa de escolha sem contato automatico", async () => {
  for (const value of [email, ""]) {
    const { calls, state } = await stub({ newPerson: { fullName: "Consulente Teste", email: value, privacyAccepted: true, password: "" } });
    assert.deepEqual(calls, value ? [{ action: "ag63-check-email", email }] : []);
    assert.equal(state.setAssistedStep, "contact");
    assert.equal(state.setNewContactMode, "");
    assert.equal(state.setNewContact, null);
  }
});
test("AG64 e-mail ocupado continua bloqueando antes da escolha", async () => {
  const { state } = await stub({ postPilot: async () => { throw new Error(AG63_EMAIL_OCCUPIED); } });
  assert.equal(state.setAssistedEmailError, AG63_EMAIL_OCCUPIED);
  assert.notEqual(state.setAssistedStep, "contact");
});
test("AG64 todos os contatos autorizados preservam o e-mail", async () => {
  for (const canChooseReception of [true, false]) {
    for (const mode of ag59Modes(canChooseReception)) {
      for (const value of [email, ""]) {
        const { calls } = await stub({ assistedStep: "contact", newContactMode: mode, canChooseReception,
          newPerson: { fullName: "Consulente Teste", email: value, privacyAccepted: true, password: "senha-teste" } });
        assert.equal(calls.length, 1);
        assert.equal(calls[0].email, value);
        assert.equal(calls[0].firstTime, true);
        assert.equal(calls[0].defaultEntityId, "");
        if (mode === "own") {
          assert.equal(calls[0].action, "create-consulente");
          assert.equal(calls[0].whatsapp, "19988888888");
        } else {
          assert.equal(calls[0].action, "ag59-create-dependent");
          assert.equal(calls[0].mode, mode);
          assert.equal(calls[0].contactId, contact.id);
          assert.equal(calls[0].emailChannelsConfirmed, !!value);
        }
      }
    }
  }
});
test("AG64/AG66: cadastro direto Primeira Vez envia declaracao sem radio e conserva canal e privacidade", async () => {
  const selected = ag66AssistedVisit({ firstTime: null, defaultEntityId: "" }, true);
  for (const mode of ["own", "responsible", "reception"]) {
    const { calls } = await stub({ assistedStep: "contact", assistedVisit: selected, newContactMode: mode });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].firstTime, true);
    assert.equal(calls[0].defaultEntityId, "");
    assert.equal(calls[0].privacyAccepted, true);
    assert.equal(calls[0].email, email);
  }
  const noChoice = await stub({ assistedStep: "contact", assistedVisit: ag66AssistedVisit({ firstTime: null, defaultEntityId: "" }, false) });
  assert.equal(noChoice.calls.length, 0);
  assert.equal(noChoice.state.setError, AG62_VISIT_ERROR);
});
test("AG64 sem escolha, sem contato, sem vinculo ou sem permissao nao grava", async () => {
  for (const overrides of [
    { newContactMode: "" },
    { newContact: null },
    { responsibleRelationship: "" },
    { newContactMode: "responsible", canChooseReception: false },
    { newContactMode: "reception", canChooseReception: false },
    { newContactMode: "own", newPersonWhatsapp: "123" },
    { newContactMode: "own", newPersonWhatsapp: AG57_RECEPTION_PHONE },
  ]) {
    const { calls, state } = await stub({ assistedStep: "contact", ...overrides });
    assert.equal(calls.length, 0);
    assert.ok(state.setError);
  }
});
test("AG64 radio independente do e-mail; API revalida papel, e-mail e contato", () => {
  const form = page.slice(page.indexOf("const assistedRegistrationForm = ("),page.indexOf("{responsiblePopup &&"));
  assert.match(form, /Os avisos também serão encaminhados ao e-mail informado[\s\S]*?\{ag59Modes\(canChooseReception\)\.map/);
  assert.doesNotMatch(form, /newPerson\.email\.trim\(\) \? /);
  const api = pilot.slice(pilot.indexOf('if (action === "ag59-create-dependent")'),pilot.indexOf('if (action === "ag57-create-dependent")'));
  assert.match(api, /ag59Modes\(reception\)[\s\S]*?mode === "own"/);
  assert.match(api, /email && \(!ag59ValidEmail\(email\) \|\| body\.emailChannelsConfirmed !== true\)/);
  assert.match(api, /!contactPhone \|\| !relation/);
  assert.match(api, /await assertAg63EmailAvailable\(context.organizationId, email\)/);
  assert.match(legacy, /await assertAg63EmailAvailable\(context.organizationId, authEmail\)/);
  assert.doesNotMatch(page + pilot, /ag59EmailMode/);
});
test("AG64 SQL muda apenas restricao email/modalidade, preserva ACL e AG63", () => {
  const old = read("supabase/migrations/20261226130000_tucxa_ag59_cadastro_entidade_padrao.sql");
  const fn = text => text.slice(text.indexOf("create or replace function public.oh_ag59_create_dependent("), text.indexOf("end $$;",text.indexOf("create or replace function public.oh_ag59_create_dependent("))+7);
  assert.equal(fn(sql), fn(old).replace(" or p_mode<>(case when reception then 'reception' else 'self' end)", ""));
  assert.match(sql, /tgname='ag63_guard_email' and tgenabled in \('O','A'\)/);
  assert.match(sql, /revoke all on function public\.oh_ag59_create_dependent.*from public,anon,authenticated/);
  assert.match(sql, /grant execute on function public\.oh_ag59_create_dependent.*to service_role/);
});
test("AG64 Caderno Ampliado independente de showViews, somente md+, com retorno compacto", () => {
  assert.match(page, /\{consultDisplayMode !== "caderno_amplo" && <button[\s\S]*?setConsultDisplayMode\("caderno_amplo"\)[\s\S]*?className="hidden [^"]*md:block"\s*>\s*Abrir Triagem em Caderno/);
  assert.match(page, /showViews !== false && consultDisplayMode !== "caderno_amplo" && <div className="grid grid-cols-3 gap-2">/);
  assert.match(page, /if \(modal === "consultar" && consultDisplayMode === "caderno_amplo"\) \{\s*setConsultDisplayMode\("caderno"\)/);
});
