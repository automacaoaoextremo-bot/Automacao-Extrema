import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {ag63Email,ag63ValidEmail,ag63Error,AG63_EMAIL_OCCUPIED,AG63_EMAIL_UNAVAILABLE,AG63_EMAIL_INVALID} from "../src/lib/organizacao-em-harmonia/tucxa-ag63.ts";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const api="src/app/api/organizacao-em-harmonia/";
const pilot=read(api+"filhos-corrente/agendamento-piloto/route.ts");
const page=read("src/app/solucoes/organizacao-em-harmonia/tucxa/filho-da-corrente/painel/atendimento/agendamento-piloto/page.tsx");
const sql=read("supabase/migrations/20261227143000_tucxa_ag63_email_unico.sql");
test("AG63 normaliza caixa e espacos, sem fundir enderecos diferentes",()=>{
 assert.equal(ag63Email("  Teste+Agenda@Example.Invalid  "),"teste+agenda@example.invalid");
 assert.equal(ag63Email(null),"");
 assert.notEqual(ag63Email("a.b@example.invalid"),ag63Email("ab@example.invalid"));
});
test("AG63 e-mail opcional, formato e dominio interno reservado",()=>{
 for(const good of ["","teste@example.invalid","teste+agenda@example.invalid","a_b@example.invalid"])assert.ok(ag63ValidEmail(good));
 for(const bad of ["invalido","a@","a@b","a b@example.invalid","a@@example.invalid","a@organizacao-em-harmonia.local","a@ORGANIZACAO-EM-HARMONIA.LOCAL","x".repeat(255)+"@example.invalid"])assert.equal(ag63ValidEmail(bad),false);
});
test("AG63 erros especificos sem dados do outro cadastro",()=>{
 for(const err of [{message:"AG63_EMAIL_OCCUPIED",code:"23505"},new Error(AG63_EMAIL_OCCUPIED),{message:"AG57_EMAIL_OCCUPIED"},{code:"email_exists"}])assert.deepEqual(ag63Error(err),{message:AG63_EMAIL_OCCUPIED,status:409});
 assert.deepEqual(ag63Error(new Error(AG63_EMAIL_UNAVAILABLE)),{message:AG63_EMAIL_UNAVAILABLE,status:503});
 assert.deepEqual(ag63Error(new Error(AG63_EMAIL_INVALID)),{message:AG63_EMAIL_INVALID,status:400});
 assert.equal(ag63Error({code:"23505",message:"duplicate phone"}),null);
});
test("AG63 fluxo assistido aguarda disponibilidade explicita e retorna em conflito final",()=>{
 const handler=page.slice(page.indexOf("async function createPerson("),page.indexOf("async function book("));
 assert.match(handler,/await postPilot\(\{ action: "ag63-check-email", email \}\)/);
 assert.match(handler,/result\.available !== true/);
 assert.match(handler,/catch \(validationError\)[\s\S]*?return;[\s\S]*?setAssistedStep\("contact"\)/);
 assert.match(handler,/detail\.includes\(AG63_EMAIL_OCCUPIED\)[\s\S]*?setAssistedStep\("identity"\)/);
 assert.match(page,/role="alert"[^>]*>\{assistedEmailError\}/);
 assert.match(page,/disabled=\{saving \|\| assistedEmailBusy/);
});
test("AG63 preflight autenticado sem exclusao de pessoa fornecida pelo cliente, revalidacao dos dois caminhos",()=>{
 const branch=pilot.slice(pilot.indexOf('if (action === "ag63-check-email")'),pilot.indexOf('if (action === "set-service-priority")'));
 assert.match(pilot,/currentPilotReception\(request\)[\s\S]*?if \(!context\?\.canManage\)/);
 assert.match(branch,/assertAg63EmailAvailable\(context.organizationId, email\)/);
 assert.doesNotMatch(branch,/body\.personId|body\.authUserId/);
 assert.equal((pilot.match(/await assertAg63EmailAvailable\(context.organizationId, email\);\s+const \{ data, error \} = await supabaseAdmin.rpc\("oh_ag62_create_dependent"/g)||[]).length,2);
});
test("AG63 SQL verifica os dois campos, Auth, inativos e serializa escrita",()=>{
 const available=sql.slice(sql.indexOf("function public.oh_ag63_email_available"),sql.indexOf("function public.oh_ag63_login_ids"));
 assert.match(available,/p\.id is distinct from p_person/);
 assert.match(available,/oh_ag63_normalize_email\(p\.email\)=wanted[\s\S]*?oh_ag63_normalize_email\(p\.notification_email\)=wanted/);
 assert.match(available,/from auth\.users u where u\.id is distinct from own_auth/);
 assert.doesNotMatch(available,/p\.active/);
 assert.match(sql,/on conflict\(organization_id\) do update set revision=oh_tucxa_ag63_email_guard\.revision\+1/);
 assert.match(sql,/before insert or update of email, notification_email, organization_id, auth_user_id/);
 assert.match(sql,/raise exception using errcode='23505',message='AG63_EMAIL_OCCUPIED'/);
 assert.match(sql,/revoke all on function public\.oh_ag63_email_available[\s\S]*?from public,anon,authenticated/);
});
test("AG63 Base Unica nao reutiliza pessoa pelo e-mail no TUCXA",()=>{
 const base=read(api+"cliente/base-unica/route.ts");
 assert.match(base,/isTucxa && !personId[\s\S]*?assertAg63EmailAvailable\(organizationId, email\)/);
 assert.match(base,/existingByEmail \} = email && !isTucxa/);
});
test("AG63 cadastro publico e primeiro acesso nao adotam Auth ocupado",()=>{
 for(const path of ["site-tucxa/consulentes/route.ts","filhos-corrente/acesso/route.ts"]){
  const source=read(api+path), ensure=source.slice(source.indexOf("async function ensureAuthUser"),source.indexOf("async function ",source.indexOf("async function ensureAuthUser")+10));
  assert.match(ensure,/input\.person\?\.auth_user_id[\s\S]*?throw new /);
  assert.doesNotMatch(ensure,/listUsers|updateUserById/);
  assert.match(source,/assertAg63EmailAvailable\(organization(?:Id|\.id), emailForAuth, existing\?\.id \?\? null\)/);
  assert.match(source,/\.is\("auth_user_id", null\)/);
 }
});
test("AG63 login de e-mail literal sem filtros PostgREST interpolados",()=>{
 for(const path of ["agendamento/acesso/route.ts","filhos-corrente/acesso/route.ts","site-tucxa/consulentes/route.ts","site-tucxa/acervo-vivo/route.ts"]){
  const source=read(api+path);
  assert.match(source,/const id = await ag63LoginId\(organizationId, value\)/);
 }
 assert.match(sql,/order by p.id limit 2/);
});
