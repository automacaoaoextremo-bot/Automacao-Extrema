import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import ts from 'typescript';
const require=createRequire(import.meta.url);
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
function load(path, overrides={}) {
  const js=ts.transpileModule(read(path),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true},reportDiagnostics:true});
  assert.equal(js.diagnostics?.filter(x=>x.category===ts.DiagnosticCategory.Error).length,0);
  const testModule={exports:{}};
  new Function('require','module','exports',js.outputText)(id=>Object.hasOwn(overrides,id)?overrides[id]:require(id),testModule,testModule.exports);
  return testModule.exports;
}
const media=load('src/lib/presenca-media.ts');
const consent=load('src/lib/presenca-photo-consent.ts');
const validate=load('src/lib/presenca-video-validate.ts',{'./presenca-media':media});
const fixture=name=>readFileSync(new URL('fixtures/presenca/'+name,import.meta.url));
test('MP4 e MOV reais gerados para teste: estrutura, codec e duração',()=>{
  assert.equal(validate.validateVideo(fixture('sample.mp4'),'video/mp4').duration,1);
  assert.equal(validate.validateVideo(fixture('sample.mov'),'video/quicktime').duration,1);
  assert.throws(()=>validate.validateVideo(fixture('long.mp4'),'video/mp4'),/30 segundos/);
  assert.throws(()=>validate.validateVideo(fixture('sample.mp4'),'video/quicktime'));
  assert.throws(()=>validate.validateVideo(Buffer.from('arquivo inválido'),'video/mp4'));
  assert.throws(()=>validate.validateVideo(fixture('sample.mp4').subarray(0,150),'video/mp4'));
});
test('consentimento v3 de vídeo, compatibilidade de foto v2 e configuração do evento',()=>{
  assert.equal(consent.photoPublication(true,true,'2026-11-v2','photo').status,'approved');
  assert.equal(consent.photoPublication(true,true,'2026-11-v2','video').status,'pending');
  for(const auto of [false,true])for(const share of [false,true])assert.equal(consent.photoPublication(auto,share,consent.PHOTO_CONSENT_VERSION,'video').status,auto&&share?'approved':'pending');
  assert.equal(media.videoMime({type:'',name:'IMG.MOV'}),'video/quicktime');
  assert.equal(media.videoMime({type:'video/webm',name:'test.webm'}),null);
});
const key='11111111-1111-4111-8111-111111111111';
const id='22222222-2222-4222-8222-222222222222';
const json=(body,status=200)=>Response.json(body,{status});
function mockVideo({auto=true,open=true,share=true,bytes=fixture('sample.mp4'),declared,storageMissing=false}={}){
  const calls=[];const row={id,event_id:'event',object_path:'eventos/event/'+id+'.mp4',status:'uploading',byte_size:declared??bytes.length,mime_type:'video/mp4',share_allowed:share,consent_version:consent.PHOTO_CONSENT_VERSION,created_at:new Date().toISOString()};
  const db={from(table){return{select(){return this},eq(){return this},update(patch){calls.push(['update',patch]);return this},maybeSingle:async()=>({data:table==='pq_events'?{id:'event',slug:'daniela-50-anos'}:row,error:null})}},rpc:async(name,args)=>{calls.push([name,args]);return{data:name==='pq_reserve_event_video'?true:auto&&share?'approved':'pending',error:null}},storage:{from(){return{createSignedUploadUrl:async(path,opts)=>{calls.push(['sign',path,opts]);return{data:{token:'signed'}}},download:async()=>storageMissing?{error:new Error('not found')}:{data:new Blob([bytes],{type:'video/mp4'})},remove:async(paths)=>{calls.push(['remove',paths]);return{error:null}}}}}};
  const route=load('src/app/api/presenca-querida/public/photos/[slug]/video/route.ts',{'@/lib/supabase-admin':{supabaseAdmin:db},'@/lib/presenca-photos':{loadPhotoSettings:async()=>({upload_token:key,uploads_open:true,videos_open:open,auto_publish:auto}),photoJson:json,UUID:/^[0-9a-f-]{36}$/i},'@/lib/presenca-photo-consent':consent,'@/lib/presenca-media':media,'@/lib/presenca-video-validate':validate});
  const send=(body,token=key)=>route.POST(new Request('https://example.invalid/api',{method:'POST',headers:{'content-type':'application/json','x-pq-photo-key':token},body:JSON.stringify(body)}),{params:Promise.resolve({slug:'daniela-50-anos'})});return{send,calls};
}
const reservation={action:'reserve',size:100,mime:'video/mp4',consent:true,share:true,consent_version:consent.PHOTO_CONSENT_VERSION};
test('rota real: reserva autorizada, recusa chave, vídeos fechados e consentimento antigo',async()=>{
 const a=mockVideo();assert.equal((await a.send(reservation)).status,201);assert.equal(a.calls[0][0],'pq_reserve_event_video');assert.equal(a.calls[1][0],'sign');assert.equal(a.calls[1][2].upsert,false);
 const b=mockVideo();assert.equal((await b.send(reservation,id)).status,403);assert.equal((await b.send({...reservation,consent_version:'2026-11-v2'})).status,400);assert.equal((await b.send({...reservation,size:media.VIDEO_MAX_BYTES+1})).status,400);assert.equal(b.calls.length,0);assert.equal((await mockVideo({open:false}).send(reservation)).status,403);
});
test('rota real: finalização válida respeita auto e share; inválido ou ausente nunca publica',async()=>{
 for(const auto of [true,false])for(const share of [true,false]){const a=mockVideo({auto,share});const r=await a.send({action:'finish',id});assert.equal(r.status,201);assert.equal((await r.json()).published,auto&&share);assert.equal(a.calls[0][0],'pq_finish_event_video');}
 for(const options of [{declared:1},{bytes:fixture('long.mp4')},{storageMissing:true}]){const a=mockVideo(options);const r=await a.send({action:'finish',id});assert.ok([409,422].includes(r.status));assert.ok(!a.calls.some(x=>x[0]==='pq_finish_event_video'));}
});
test('admin PATCH persiste true e false, sem regra fixa da Daniela',async()=>{
 const writes=[];const db={from(){return{update(p){writes.push(p);return this},eq(){return this},select(){return this},maybeSingle:async()=>({data:{event_id:'event'},error:null})}}};
 const route=load('src/app/api/presenca-querida/cliente/photos/route.ts',{'@/lib/presenca-auth':{getPresencaAuthContext:async()=>({ok:true,context:{eventId:'event',event:{slug:'daniela-50-anos'}}})},'@/lib/supabase-admin':{supabaseAdmin:db},'@/lib/presenca-photos':{photoJson:json},'@/lib/presenca-media':media});
 for(const value of [true,false]){const r=await route.PATCH(new Request('https://example.invalid/api',{method:'PATCH',body:JSON.stringify({action:'settings',auto_publish:value,videos_open:value})}));assert.equal(r.status,200);assert.deepEqual(writes.at(-1),{auto_publish:value,videos_open:value});}
});
test('faixa institucional, filtros do álbum e SQL aditivo',()=>{
 const ui=read('src/components/presenca-photo-public.tsx');assert.ok(ui.includes('showBrandStrip={true}'));assert.ok(!ui.includes('subHeader='));assert.ok(ui.includes('videoRef'));assert.ok(ui.includes('data.albumHref'));
 const sql=read('supabase/sql/20261130_07_presenca_querida_videos.sql');assert.ok(sql.includes("false,31457280,array['video/mp4','video/quicktime']"));assert.ok(sql.includes('for update'));assert.ok(sql.includes('b+31457280>471859200'));assert.ok(sql.includes('and share_allowed'));
});
