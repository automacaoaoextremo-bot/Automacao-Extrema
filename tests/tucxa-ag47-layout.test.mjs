import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {TUCXA_ADDRESS, TUCXA_MAPS_URL} from "../src/lib/organizacao-em-harmonia/tucxa-location.ts";

const base = "src/app/solucoes/organizacao-em-harmonia/tucxa/";
const pilot = readFileSync(base + "filho-da-corrente/painel/atendimento/agendamento-piloto/page.tsx", "utf8");
const row = pilot.split("data-triage-row=")[1].split("))}")[0];
test("AG47 nome e origem precedem as ações no Caderno", () => {
  const title = row.split("data-triage-actions")[0];
  assert.match(title, /firstTwoPersonNames[\s\S]*<MovementNote/);
  assert.ok(title.includes("grid-cols-[minmax(0,1fr)_minmax(0,1fr)]"));
});
test("AG47 troca e reagendamento juntos, ordem e chegada com cancelamento", () => {
  const [actions, order] = pilot.split("data-triage-actions")[1].split("data-triage-order");
  assert.match(actions, /Trocar Entidade[\s\S]*arrivalStatus !== "arrived"[\s\S]*>Reagendar/);
  assert.doesNotMatch(actions, />Cancelar/);
  const controls = order.split(">Salvar")[0];
  assert.match(controls, />Cancelar[\s\S]*<input[\s\S]*h-8[\s\S]*>Chegou/);
  assert.match(controls, /triageFinalized \|\| appointment.status === "cancelado" \|\| appointment.arrivalStatus === "arrived"/);
});
test("AG47 endereço único com CEP no quadro do mapa", () => {
  const source = readFileSync(base + "confirmar-agendamento/[token]/confirmation-client.tsx", "utf8");
  assert.match(TUCXA_ADDRESS, /CEP 13034-611/);
  assert.equal(new URL(TUCXA_MAPS_URL).searchParams.get("query"),TUCXA_ADDRESS);
  assert.equal(source.match(/\{TUCXA_ADDRESS\}/g)?.length,1);
  assert.match(source,/Local do atendimento[\s\S]*\{TUCXA_ADDRESS\}[\s\S]*href=\{TUCXA_MAPS_URL\}[\s\S]*<summary/);
  assert.doesNotMatch(source,/TUCXA_ADDRESS_SHORT|Endereço completo:/);
});
