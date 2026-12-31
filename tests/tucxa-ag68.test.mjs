import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {effectiveForwardingLetter, forwardingAction} from "../src/lib/organizacao-em-harmonia/tucxa-ag68.ts";
const item = {status:"confirmado", arrivalStatus:"pending",forwardedAt:""};
const arrived = {...item,arrivalStatus:"arrived"};
const check = (row, booking=true, eligible=true, triage=false, closed=false) => forwardingAction(row,booking,eligible,triage,closed);
test("AG68 filtro desligado, ativo ou inicial não mais disponível",()=>{
  assert.equal(effectiveForwardingLetter(false,"T",["T"]),"");
  assert.equal(effectiveForwardingLetter(true,"T",["T"]),"T");
  assert.equal(effectiveForwardingLetter(true,"T",["A"]),"");
});
test("AG68 chegada pendente permite ação única por agendamento",()=>{
  assert.equal(check(item),"both");
  assert.equal(check({...item,arrivalStatus:""}),"both");
  assert.equal(check(item,false),"locked");
  assert.equal(check(item,true,false),"locked");
});
test("AG68 chegada existente não se repete mesmo após fechar Triagem",()=>{
  assert.equal(check(arrived),"forward");
  assert.equal(check(arrived,true,true,true),"forward");
  assert.equal(check(arrived,false),"forward");
  assert.equal(check(item,true,true,true),"locked");
});
test("AG68 ausente, cancelado, encerrado e desfazer",()=>{
  assert.equal(check({...item,arrivalStatus:"absent"}),"locked");
  assert.equal(check({...arrived,status:"cancelado"}),"locked");
  assert.equal(check(arrived,true,true,false,true),"locked");
  const done={...arrived,forwardedAt:"2027-02-01"};
  assert.equal(check(done),"undo");
  assert.equal(check(done,true,true,true,true),"locked");
});
test("AG68 contrato entre interface, rota, preferências e migração",()=>{
  const read=path=>readFileSync(new URL("../"+path,import.meta.url),"utf8");
  const page=read("src/app/solucoes/organizacao-em-harmonia/tucxa/filho-da-corrente/painel/atendimento/agendamento-piloto/page.tsx");
  const route=read("src/app/api/organizacao-em-harmonia/filhos-corrente/agendamento-piloto/route.ts");
  const pilot=read("src/lib/organizacao-em-harmonia/tucxa-appointment-pilot.ts");
  const sql=read("supabase/migrations/20261231230000_tucxa_ag68_encaminhamento.sql");
  for(const file of [page,route,pilot])assert.ok(file.includes("showForwardingLetters"));
  assert.ok(page.includes("Chegou/Encaminhar") && page.includes("forwardNow: fromForwarding"));
  assert.ok(route.includes('update.is("forwarded_at", null)') && route.includes("oh_tucxa_ag68_arrive_forward"));
  assert.match(sql,/reception_show_forwarding_letters boolean not null default true/);
  assert.match(sql,/ag40_forwarding_arrival[\s\S]*a.id=p_appointment_id[\s\S]*if not found then raise/i);
  assert.match(sql,/from public,anon,authenticated/i);
});
