import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { groupOperationalAppointments, paginateOperationalGroups, operationalServiceDateLabel, operationalBookingAllowed, entityMatchesOperationalFilter } from "../src/lib/organizacao-em-harmonia/tucxa-ag44-operational-groups.ts";

const entity = (id, name, available=4, isAvailable=true) => ({id,name,available,isAvailable});
const appointment = (id, entityId, entityName, status="solicitado") => ({id,entityId,entityName,status});
const a = entity("a","Flor de Lótus");
const b = entity("b","Dr. Augusto",0);
const c = entity("c","Suspensa",0,false);

test("AG44 day with zero appointments still lists scheduled entities; no fake bookings", () => {
  const groups = groupOperationalAppointments([], [a,b,c], true);
  assert.deepEqual(groups.map(g=>g.entity.id), ["a","b"]);
  assert.ok(groups.every(g=>g.appointments.length===0));
  assert.equal(groupOperationalAppointments([], [], true).length,0);
});
test("AG44 mixes scheduled empty, booked, cancelled and historical groups by ID", () => {
  const rows = [appointment("1","a","Different alias"), appointment("2","a","Flor de Lótus","cancelado"), appointment("3","d","Historical")];
  const groups=groupOperationalAppointments(rows,[a,b,c],true);
  assert.deepEqual(groups.find(g=>g.key==="id:a").appointments.map(x=>x.id),["1","2"]);
  assert.equal(groups.find(g=>g.key==="id:d").entity,undefined);
  assert.equal(groups.find(g=>g.key==="id:b").appointments.length,0);
  assert.equal(groups.reduce((n,g)=>n+g.appointments.length,0),3);
});
test("AG44 homonymous entities remain distinct; missing known ID never falls back to name", () => {
  const second=entity("b","Flor de Lótus");
  const groups=groupOperationalAppointments([appointment("1","unknown","Flor de Lótus"),appointment("2","","Flor de Lótus")],[a,second],true);
  assert.equal(groups.length,4);
  assert.equal(groups.find(g=>g.key==="id:unknown").entity,undefined);
  assert.equal(groups.find(g=>g.key==="name:FLOR DE LOTUS").entity,undefined);
  assert.equal(groups.find(g=>g.key==="id:a").appointments.length,0);
  assert.equal(groups.find(g=>g.key==="id:b").appointments.length,0);
});
test("AG44 person/status/completed filters suppress empty groups; entity search is accent-insensitive", () => {
  assert.equal(groupOperationalAppointments([], [a,b], false).length,0);
  const groups=groupOperationalAppointments([], [a,b], true,e=>entityMatchesOperationalFilter(e.name,"lotus","F"));
  assert.deepEqual(groups.map(g=>g.key),["id:a"]);
  assert.equal(entityMatchesOperationalFilter(a.name,"lotus","D"),false);
});
test("AG44 pagination includes empty entities once and retains every actual appointment", () => {
  const groups=groupOperationalAppointments([
    appointment("1","a",a.name),appointment("2","a",a.name),appointment("3","a",a.name),
  ],[a,b,entity("e","Entidade E")],true);
  const pages=[1,2,3].map(page=>paginateOperationalGroups(groups,page,2,true));
  assert.equal(pages[0].pageCount,3);
  assert.deepEqual(pages.flatMap(p=>p.groups.flatMap(g=>g.appointments.map(x=>x.id))),["1","2","3"]);
  assert.deepEqual(pages.flatMap(p=>p.groups.filter(g=>!g.appointments.length).map(g=>g.key)),["id:b","id:e"]);
  assert.equal(paginateOperationalGroups(groups,999,2,true).page,3);
  assert.equal(paginateOperationalGroups(groups,1,2,false).groups.length,3);
});
test("AG44 booking controls preserve capacity, authorized excess, schedule and closed stage", () => {
  assert.equal(operationalBookingAllowed(a,false,false),true);
  assert.equal(operationalBookingAllowed(b,false,false),false);
  assert.equal(operationalBookingAllowed(b,true,false),true);
  assert.equal(operationalBookingAllowed(c,true,false),false);
  assert.equal(operationalBookingAllowed(a,true,true),false);
  assert.equal(operationalBookingAllowed(undefined,true,false),false);
});
test("AG44 compact labels for Mondays and Tuesdays, including 4th and invalid dates", () => {
  assert.equal(operationalServiceDateLabel("2027-02-01"),"01/02/2027-1ª segunda/mês");
  assert.equal(operationalServiceDateLabel("2027-02-02"),"02/02/2027-1ª terça/mês");
  assert.equal(operationalServiceDateLabel("2027-02-23"),"23/02/2027-4ª terça/mês");
  assert.equal(operationalServiceDateLabel("2027-02-03"),"03/02/2027");
  assert.equal(operationalServiceDateLabel("2027-02-30"),"2027-02-30");
});
test("AG44 both operational selects use compact label and both modes reuse locked booking", () => {
  const src=readFileSync(new URL("../src/app/solucoes/organizacao-em-harmonia/tucxa/filho-da-corrente/painel/atendimento/agendamento-piloto/page.tsx",import.meta.url),"utf8");
  assert.equal((src.match(/label: operationalServiceDateLabel\(item.date\)/g)||[]).length,2);
  assert.match(src,/setBookingReturnModal\(origin === "encaminhamento" \? origin : null\)/);
  assert.match(src,/setBookingContextLocked\(true\)/);
  assert.match(src,/forwardingStage === "pending" && !forwardingLetter/);
  assert.ok((src.match(/renderOperationalBooking\([^,]+, "consultar"\)/g)||[]).length>=3);
  assert.ok((src.match(/renderOperationalBooking\([^,]+, "encaminhamento"\)/g)||[]).length>=2);
});
