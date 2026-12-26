import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {ag59Modes,ag59EmailMode,ag59ValidEmail} from "../src/lib/organizacao-em-harmonia/tucxa-ag59.ts";
test("AG59 ordem dos contatos e acesso por função", () => {
  assert.deepEqual(ag59Modes(true),["own","responsible","self","reception"]);
  assert.deepEqual(ag59Modes(false),["own","self"]);
  assert.equal(ag59EmailMode(true),"reception");
  assert.equal(ag59EmailMode(false),"self");
});
test("AG59 valida destinatário de e-mail",()=>{
  assert.equal(ag59ValidEmail("pessoa@example.com"),true);
  for(const x of ["a","a@@b.com","a@b","a b@c.com","a@b."]) assert.equal(ag59ValidEmail(x),false);
});
test("AG59 contrato SQL: pessoa real, empate, exclusões, permissões e contato confirmado",()=>{
  const sql=readFileSync(new URL("../supabase/migrations/20261226130000_tucxa_ag59_cadastro_entidade_padrao.sql",import.meta.url),"utf8");
  assert.match(sql,/source_contact_person_id is not distinct from a.person_id/);
  assert.match(sql,/order by c.n desc,[\s\S]*?c.entity_id is not distinct from pref.default_entity_id/);
  assert.match(sql,/phone is distinct from p_phone/);
  assert.match(sql,/not reception and p_mode<>'self'/);
  assert.match(sql,/ag38Exclusion/);
  assert.match(sql,/revoke all on function.*from public,anon,authenticated/i);
});
