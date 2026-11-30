import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';
const require=createRequire(import.meta.url);
function load(path, overrides={}) {
  const src=fs.readFileSync(new URL('../'+path,import.meta.url),'utf8');
  const js=ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2017,esModuleInterop:true}}).outputText;
  const testModule={exports:{}};
  new Function('require','module','exports',js)(id=>Object.hasOwn(overrides,id)?overrides[id]:require(id),testModule,testModule.exports);
  return testModule.exports;
}
const consent=load('src/lib/presenca-photo-consent.ts');
test('preferências isoladas por evento e versão; dados inválidos não autorizam envio',()=>{
  assert.notEqual(consent.photoConsentKey('a'),consent.photoConsentKey('b'));
  assert.ok(consent.photoConsentKey('a').includes(consent.PHOTO_CONSENT_VERSION));
  for(const x of [null,'{','{}','{"storage":false,"share":true}','{"storage":true,"share":"yes"}']) assert.equal(consent.parsePhotoConsent(x),null);
  assert.deepEqual(consent.parsePhotoConsent('{"storage":true,"share":false}'),{storage:true,share:false});
  assert.deepEqual(consent.parsePhotoConsent('{"storage":true,"share":true}'),{storage:true,share:true});
});
test('publicação automática exige opção do evento e consentimento explícito atual',()=>{
  for(const auto of [true,false]) for(const share of [true,false]) for(const version of [null,'2026-11-v1',consent.PHOTO_CONSENT_VERSION]){
    const result=consent.photoPublication(auto,share,version);
    assert.equal(result.status,auto&&share&&version===consent.PHOTO_CONSENT_VERSION?'approved':'pending');
    assert.equal(result.consent_version,version===consent.PHOTO_CONSENT_VERSION?version:'2026-11-v1');
  }
});
// Exercita a rota POST real com serviços externos simulados: não acessa Supabase.
const token='11111111-1111-4111-8111-111111111111';
function mockRoute(auto, uploadError=false, slug='daniela-50-anos'){
  const writes=[];
  const event={id:'event',name:'Daniela 50 anos',slug};
  const db={from(table){return {select(){return this},eq(){return this},maybeSingle:async()=>({data:table==='pq_events'?event:{id:'photo'},error:null}),update(patch){writes.push(patch);return this}}},rpc:async(_name,args)=>{writes.push({reserved:args.p_share});return {data:true,error:null}},storage:{from(){return {upload:async()=>({error:uploadError?new Error('storage'):null}),remove:async()=>({error:null})}}}};
  // failed upload branch awaits update query builder; emulate the chain without network.
  const fakeSharp=()=>({rotate(){return this},resize(){return this},jpeg(){return this},toBuffer:async()=>Buffer.from([255,216,255,217])});
  const route=load('src/app/api/presenca-querida/public/photos/[slug]/route.ts',{'sharp':fakeSharp,'@/lib/supabase-admin':{supabaseAdmin:db},'@/lib/presenca-photo-consent':consent,'@/lib/presenca-photos':{PHOTO_BUCKET:'test',PHOTO_MAX_BYTES:3145728,UUID:/^[0-9a-f-]{36}$/i,loadPhotoSettings:async()=>({uploads_open:true,upload_token:token,auto_publish:auto}),photoJson:(body,status=200)=>Response.json(body,{status})}});
  return {route,writes};
}
async function send(route,share,version,allow=true,slug='daniela-50-anos'){
  const form=new FormData();form.set('photo',new Blob([new Uint8Array([255,216,255,217])],{type:'image/jpeg'}),'test.jpg');form.set('consent',allow?'yes':'no');form.set('share',share?'yes':'no');if(version)form.set('consent_version',version);
  return route.POST(new Request('https://example.invalid/api',{method:'POST',headers:{'x-pq-photo-key':token},body:form}),{params:Promise.resolve({slug})});
}
test('POST real com serviços simulados: publica automaticamente apenas após envio bem-sucedido e autorização',async()=>{
  for(const [slug,auto,share,version,expected] of [
    ['daniela-50-anos',true,true,consent.PHOTO_CONSENT_VERSION,'approved'],
    ['daniela-50-anos',false,true,consent.PHOTO_CONSENT_VERSION,'approved'],
    ['daniela-50-anos',true,false,consent.PHOTO_CONSENT_VERSION,'pending'],
    ['daniela-50-anos',true,true,null,'pending'],
    ['outro-evento',false,true,consent.PHOTO_CONSENT_VERSION,'pending'],
    ['outro-evento',true,true,consent.PHOTO_CONSENT_VERSION,'approved'],
  ]){
    const {route,writes}=mockRoute(auto,false,slug);const response=await send(route,share,version,true,slug);assert.equal(response.status,201);assert.equal(writes[1].status,expected);assert.equal((await response.json()).published,expected==='approved');assert.equal(writes[0].reserved,share);
  }
});
test('POST real com serviços simulados: sem consentimento ou falha de Storage nunca publica',async()=>{
  const a=mockRoute(true);assert.equal((await send(a.route,true,consent.PHOTO_CONSENT_VERSION,false)).status,400);assert.equal(a.writes.length,0);
  const b=mockRoute(true,true);assert.equal((await send(b.route,true,consent.PHOTO_CONSENT_VERSION)).status,503);assert.ok(!b.writes.some(w=>w.status==='approved'));
});
