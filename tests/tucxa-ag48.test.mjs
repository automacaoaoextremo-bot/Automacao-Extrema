import {test} from "node:test";
import assert from "node:assert/strict";
import {ag48Search,emailOrder,transferEmail} from "../src/lib/organizacao-em-harmonia/tucxa-ag48.ts";
test("AG48 consulta por nome e telefone com DDI",()=>{
  assert.ok(ag48Search("José Silva","","jose"));
  assert.ok(ag48Search("Ana","19900000001","+55 (19) 90000-0001"));
  assert.equal(ag48Search("Ana","19900000002","19900000001"),false);
});
test("AG48 evita duplicar o sufixo de atendimento",()=>{
  const s=emailOrder("ORDEM DE AGENDAMENTO");
  assert.equal(s,"Ordem de agendamento/atendimento");
  assert.equal(emailOrder(s),s);
});
test("AG48 troca de entidade informa as duas ordens e a data",()=>{
  const text=transferEmail("2027-02-02",[{name:"Ana",from:"A",to:"B",before:2,after:4}],"Pedido");
  for(const part of ["02/02/2027","anterior: 2","atual: 4","Pedido","Ana"])assert.ok(text.includes(part));
});
