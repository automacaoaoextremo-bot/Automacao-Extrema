import test from "node:test";
import assert from "node:assert/strict";
import { approvedPilotExcessRole, resolveAppointmentCapabilities } from "../src/lib/organizacao-em-harmonia/appointment-permissions.ts";
import { tucxaExcessAuthorizationLabel, tucxaConsulenteNameWithStatus, formatTucxaReceptionSummary } from "../src/lib/organizacao-em-harmonia/tucxa-appointment-reception-summary.ts";
const roles = ["recepcao","coordenacao","apoia-recepcao","coordenacao-sementinha"].map(slug=>({id:slug,slug,active:true}));
test("AG36B only exact approved active function slugs",()=>{
  assert.equal(approvedPilotExcessRole({functionSlugs:["recepcao"]},roles),"recepcao");
  assert.equal(approvedPilotExcessRole({selectedFunctions:[{slug:"coordenacao"}]},roles),"coordenacao");
  assert.equal(approvedPilotExcessRole({functionSlugs:["coordenacao","recepcao"]},roles),"recepcao");
  for(const profile of [{functionSlugs:["apoia-recepcao"]},{functionSlugs:["coordenacao-sementinha"]},{supportsReception:true},{pendingProfileUpdate:{requestedProfile:{functionSlugs:["recepcao"]}}},{selectedFunctions:[{label:"Recepção"}]}]) assert.equal(approvedPilotExcessRole(profile,roles),null);
  assert.equal(approvedPilotExcessRole({functionSlugs:["recepcao"]},[{id:"r",slug:"recepcao",active:false}]),null);
});
test("AG36B Coordenação can access consultation management but does not inherit Wednesday booking",()=>{
  const c=resolveAppointmentCapabilities({profile:{functionSlugs:["coordenacao"]},roles});
  assert.equal(c.consultationScope,"manage"); assert.equal(c.canReception,false); assert.equal(c.canBookWednesday,false);
});
test("AG36B marker coexists with AG35 and exposes role only",()=>{
  const metadata={firstTimeIndicatorActive:true,ag36bExcess:{authorizationId:"audit-1",role:"recepcao",actorId:"private"}};
  const row={id:"a",entity_id:"e",consulente_name:"Pessoa Teste",status:"confirmado",metadata};
  assert.equal(tucxaExcessAuthorizationLabel(metadata),"Excedente — Recepção");
  assert.equal(tucxaConsulenteNameWithStatus(row),"Pessoa Teste (confirmado) — *PRIMEIRA VEZ* — *EXCEDENTE — RECEPÇÃO*");
  assert.equal(tucxaExcessAuthorizationLabel({ag36bExcess:{authorizationId:"a",role:"coordenacao"}}),"Excedente — Coordenação");
  for(const m of [null,{},[],{ag36bExcess:{role:"recepcao"}},{ag36bExcess:{authorizationId:"a",role:"apoia-recepcao"}}]) assert.equal(tucxaExcessAuthorizationLabel(m),"");
  const text=formatTucxaReceptionSummary({date:"2026-12-01",appointments:[row],entityNames:new Map([["e","Entidade"]]),entityCapacities:new Map([["e",1]])});
  assert.match(text,/Entidade \(1\/1\)/); assert.match(text,/EXCEDENTE — RECEPÇÃO/); assert.doesNotMatch(text,/private|audit-1/);
});
