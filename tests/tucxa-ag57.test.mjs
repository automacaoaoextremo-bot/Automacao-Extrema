import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {ag57Phone, ag57Name, ag57InstitutionalQuery, ag57Modes, AG57_RECEPTION_PHONE} from "../src/lib/organizacao-em-harmonia/tucxa-ag57.ts";

test("AG57 normaliza celular completo e rejeita numero parcial ou nome",()=>{
  assert.equal(ag57Phone("+55 (19) 99123-4567"),"19991234567");
  assert.equal(ag57Phone("(19) 99123-4567"),"19991234567");
  for(const phone of ["991234567","19 1234-5678","Maria 19991234567","019991234567","",null]) assert.equal(ag57Phone(phone),"");
});
test("AG57 bloqueia numeros em nomes e exige nome completo",()=>{
  assert.equal(ag57Name("Maria de Souza"),true);
  for(const name of ["Maria","Maria 2","Maria ²","19991234567","",null]) assert.equal(ag57Name(name),false);
});
test("AG57 resolve somente alias institucional ou seu telefone",()=>{
  for(const value of ["Recepção do Tucxa"," RECEPCAO TUCXA ",AG57_RECEPTION_PHONE,"+55 (19) 98904-5150"]) assert.equal(ag57InstitutionalQuery(value),true);
  assert.equal(ag57InstitutionalQuery("Recepção"),false);
  assert.equal(ag57InstitutionalQuery("Maria de Souza"),false);
});
test("AG57 restringe contato de terceiros a Recepcao; outros perfis vinculam-se a si",()=>{
  assert.deepEqual(ag57Modes(true),["own","responsible","reception"]);
  assert.deepEqual(ag57Modes(false),["own","self"]);
});
test("AG57 contrato de integracao da nova migration e API",()=>{
  const sql=readFileSync(new URL("../supabase/migrations/20261225210000_tucxa_ag57_cadastro_assistido.sql",import.meta.url),"utf8");
  const api=readFileSync(new URL("../src/app/api/organizacao-em-harmonia/filhos-corrente/agendamento-piloto/route.ts",import.meta.url),"utf8");
  assert.match(sql,/oh_tucxa_ag48_link\(p_org,p_actor,owner_id,person/);
  assert.match(sql,/insert into oh_tucxa_ag50_contacts/);
  assert.match(sql,/recipient\.recipient_id is distinct from owner_id/);
  assert.match(sql,/revoke all on function.*from public,anon,authenticated/i);
  assert.match(api,/context\.excessRole === "recepcao"/);
  assert.match(api,/action === "ag50-new"[\s\S]{0,220}Atualize a página/);
});
