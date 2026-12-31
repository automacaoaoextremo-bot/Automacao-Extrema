import test from "node:test";
import assert from "node:assert/strict";
import {ag67FirstBooking,ag62Message,ag66IsPasse} from "../src/lib/organizacao-em-harmonia/tucxa-ag62.ts";
test("AG67 identifica a pessoa atendida e remove espaços",()=>{
 const msg=ag67FirstBooking("  Pessoa Atendida ");
 assert.ok(msg.endsWith("caso de Pessoa Atendida."));
 assert.match(msg,/“Primeira Vez”/);
 assert.ok(!ag67FirstBooking("").includes("caso de ."));
});
test("AG67 diferencia primeiro limite, Passe e lotação da origem",()=>{
 assert.match(ag62Message("AG67_LIMIT_1"),/já usou/);
 assert.match(ag62Message("AG67_LIMIT_2"),/dois agendamentos/);
 assert.match(ag62Message("AG67_FIRST_FULL"),/transferidas/);
 assert.equal(ag66IsPasse({name:"Passe"}),true);
 assert.equal(ag66IsPasse({name:"Outro Passe"}),false);
});
