"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { PHOTO_CONSENT_VERSION, photoConsentKey, parsePhotoConsent, type PhotoConsent } from "@/lib/presenca-photo-consent";
import { AeSolutionHeader } from "@/components/ae-solution-header";
import { PresencaMemoryGallery, PresencaMemoryPreview } from "@/components/presenca-memory-preview";
import { looksLikeVideo, videoMime, VIDEO_MAX_BYTES, type MediaKind } from "@/lib/presenca-media";
import { sendPresencaVideo, type VideoReservation } from "@/lib/presenca-video-browser";

type Photo = { id: string; url: string; author_name: string; caption: string; media_kind?: MediaKind; mime_type?: string };
type Payload = { name: string; open: boolean; videosOpen?: boolean; photos?: Photo[]; more?: boolean; albumHref?: string; error?: string };
type Item = { id: string; file: File; status: "waiting" | "sending" | "done" | "failed"; error?: string; stage?: string };
async function jpeg(file: File) {
  if (file.size > 35*1024*1024) throw new Error("Arquivo acima de 35 MB.");
  const url = URL.createObjectURL(file);
  try {
    const image = new window.Image(); image.src = url;
    await image.decode();
    const factor = Math.min(1,2400/Math.max(image.naturalWidth,image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1,Math.round(image.naturalWidth*factor)); canvas.height = Math.max(1,Math.round(image.naturalHeight*factor));
    const ctx = canvas.getContext("2d"); if (!ctx) throw new Error("Não foi possível preparar a foto.");
    ctx.fillStyle = "white"; ctx.fillRect(0,0,canvas.width,canvas.height); ctx.drawImage(image,0,0,canvas.width,canvas.height);
    for (const q of [.85,.7,.55,.4]) {
      const blob = await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,"image/jpeg",q));
      if (blob && blob.size <= 3*1024*1024) return blob;
    }
    throw new Error("Foto muito grande. Selecione uma versão menor.");
  } finally { URL.revokeObjectURL(url); }
}
const button = "min-h-11 rounded-xl bg-[#00334E] px-3 py-2 text-white font-bold disabled:opacity-50";
export function PresencaPhotoPublic({slug, album=false}:{slug:string;album?:boolean}) {
  const [key,setKey]=useState("");
  const [data,setData]=useState<Payload|null>(null);
  const [error,setError]=useState("");
  const [loading,setLoading]=useState(true);
  const [items,setItems]=useState<Item[]>([]);
  const [author,setAuthor]=useState("");
  const [caption,setCaption]=useState("");
  const [prefs,setPrefs]=useState<PhotoConsent|null>(null);
  const [editing,setEditing]=useState(false);
  const [consent,setConsent]=useState(false);
  const [share,setShare]=useState(false);
  const [saved,setSaved]=useState(false);
  const [busy,setBusy]=useState(false);
  const [page,setPage]=useState(0);
  const [notice,setNotice]=useState("");
  const galleryRef=useRef<HTMLInputElement>(null);
  const cameraRef=useRef<HTMLInputElement>(null);
  const videoRef=useRef<HTMLInputElement>(null);
  const videoReservations=useRef(new Map<string, VideoReservation>());
  const endpoint=`/api/presenca-querida/public/photos/${encodeURIComponent(slug)}`;
  const storageKey=photoConsentKey(slug);
  useEffect(()=>{
    let active=true;
    const controller=new AbortController();
    async function load(){
      const token=new URLSearchParams(window.location.hash.slice(1)).get("chave") || "";
      try {
        if (!token) throw new Error("Use o QR Code da mesa ou solicite o link à organização.");
        const response=await fetch(`${endpoint}?mode=${album?"album":"upload"}&page=${page}`,{headers:{"x-pq-photo-key":token},cache:"no-store",signal:controller.signal});
        const payload=await response.json() as Payload;
        if(!response.ok) throw new Error(payload.error||"Link indisponível.");
        if(!active) return;
        setKey(token); setData(payload); setError("");
        if(!album){
          let previous:PhotoConsent|null=null;
          try { previous=parsePhotoConsent(window.localStorage.getItem(storageKey)); } catch { /* Private browsing may deny access. */ }
          setPrefs(previous); setSaved(previous!==null);
          setConsent(previous?.storage===true); setShare(previous?.share===true); setEditing(false);
        }
      } catch(e){ if(active) setError(e instanceof Error?e.message:"Falha na consulta."); }
      finally { if(active) setLoading(false); }
    }
    void load();
    return()=>{active=false;controller.abort();};
  },[endpoint,album,page,storageKey]);
  function savePreferences(){
    if(!consent){
      // Revoking the required permission prevents new uploads until renewed.
      setPrefs(null); setSaved(false); setShare(false);
      try { window.localStorage.removeItem(storageKey); } catch { /* No persistent storage. */ }
      setEditing(false);
      return;
    }
    const next:PhotoConsent={storage:true,share};
    let persisted=false;
    try { window.localStorage.setItem(storageKey,JSON.stringify(next)); persisted=true; } catch { /* Keep in memory for this page. */ }
    setPrefs(next);setSaved(persisted);setEditing(false);
  }
  function select(files:FileList|null){
    if(!files?.length || busy || !prefs) return;
    const remaining=items.filter(x=>x.status!=="done");
    const candidates=Array.from(files);
    const allowed=candidates.filter(file=>looksLikeVideo(file)?data?.videosOpen&&videoMime(file)&&file.size>0&&file.size<=VIDEO_MAX_BYTES:file.type.startsWith("image/")||/\.(jpe?g|png|heic|heif|webp)$/i.test(file.name));
    const added=allowed.slice(0,Math.max(0,20-remaining.length)).map(file=>({id:crypto.randomUUID(),file,status:"waiting" as const}));
    setItems([...remaining,...added]);
    setNotice(allowed.length<candidates.length?"Alguns arquivos não foram selecionados. Vídeos: MP4/MOV de até 30 MB.":added.length<allowed.length?"Limite de 20 arquivos por envio.":"");
  }
  async function send(e:FormEvent){
    e.preventDefault();
    if(busy||!prefs||editing||!data?.open)return;
    setBusy(true);setNotice("");
    try {
      for(const item of items.filter(x=>x.status!=="done")){
        setItems(old=>old.map(x=>x.id===item.id?{...x,status:"sending",error:undefined}:x));
        try {
          if(looksLikeVideo(item.file)){
            if(!data.videosOpen)throw new Error("Envio de vídeos indisponível.");
            await sendPresencaVideo({endpoint,key,file:item.file,author,caption,prefs,previous:videoReservations.current.get(item.id),onReserved:value=>videoReservations.current.set(item.id,value),onStage:stage=>setItems(old=>old.map(x=>x.id===item.id?{...x,stage}:x))});
            videoReservations.current.delete(item.id);
            setItems(old=>old.map(x=>x.id===item.id?{...x,status:"done",stage:undefined}:x));
            continue;
          }
          const blob=await jpeg(item.file);
          const form=new FormData();
          form.set("photo",blob,"foto.jpg"); form.set("author",author); form.set("caption",caption);
          form.set("consent","yes"); form.set("share",prefs.share?"yes":"no"); form.set("consent_version",PHOTO_CONSENT_VERSION);
          const r=await fetch(endpoint,{method:"POST",headers:{"x-pq-photo-key":key},body:form});
          const p=await r.json(); if(!r.ok)throw new Error(p.error||"Falha no envio.");
          setItems(old=>old.map(x=>x.id===item.id?{...x,status:"done"}:x));
        } catch(e){setItems(old=>old.map(x=>x.id===item.id?{...x,status:"failed",error:e instanceof Error?e.message:"Falha no envio."}:x));}
      }
    } finally {setBusy(false);}
  }
  const pending=items.filter(x=>x.status!=="done").length;
  const sent=items.filter(x=>x.status==="done").length;
  return <main className="min-h-screen bg-[#fffaf8] text-[#00334E]">
    <AeSolutionHeader solutionName={data?.name||"Presença Querida"} logoSrc="/presenca-querida-logo.svg" logoAlt="Presença Querida" homeHref="/solucoes/presenca-querida" actions={[]} sectionLinks={[]} showBrandStrip={true}/>
    <section className="mx-auto max-w-3xl space-y-2 px-3 py-2 sm:px-5 sm:py-5">
      <h1 className="text-xl font-black leading-tight sm:text-2xl">{album?"Álbum de memórias":"A festa passa. As lembranças ficam!"}</h1>
      {loading?<p>Carregando…</p>:error?<p role="alert" className="rounded-xl bg-rose-100 p-3">{error} <button className="underline" onClick={()=>window.location.reload()}>Tentar novamente</button></p>:!data?.open?<p className="rounded-xl bg-white p-4">{album?"O álbum ainda não foi liberado pela organização.":"O recebimento de lembranças está fechado neste momento."}</p>:album?<>
        <p className="text-sm">Lembranças compartilhadas pelos convidados.</p>
        <PresencaMemoryGallery key={page} items={data.photos ?? []}><div className="grid grid-cols-2 gap-2">{data.photos?.map(p=><figure key={p.id} className="overflow-hidden rounded-xl bg-white p-2">
          <PresencaMemoryPreview id={p.id} url={p.url} caption={p.caption} kind={p.media_kind}/>
          <figcaption className="break-words text-sm">{p.caption}{p.author_name&&<span className="block">— {p.author_name}</span>}</figcaption>
        </figure>)}</div></PresencaMemoryGallery>
        {!data.photos?.length&&<p>Nenhuma lembrança publicada nesta página.</p>}
        <div className="flex flex-wrap gap-2"><button className={button} disabled={page===0} onClick={()=>setPage(p=>p-1)}>Anterior</button><button className={button} disabled={!data.more} onClick={()=>setPage(p=>p+1)}>Próxima</button><button className={button} onClick={()=>window.location.reload()}>Atualizar</button></div>
      </>:<>
        <p className="text-sm leading-snug">Me ajude a reviver esse dia pelo seu olhar. ❤️</p>
        {(!prefs||editing)?<section aria-label="Preferências de privacidade" className="space-y-3 rounded-xl bg-white p-3 shadow-sm">
          <h2 className="font-bold">Autorize uma vez e aproveite a festa!</h2>
          <label className="flex items-start gap-2 text-sm leading-snug"><input type="checkbox" className="mt-1 h-5 w-5 shrink-0" checked={consent} onChange={e=>{setConsent(e.target.checked);if(!e.target.checked)setShare(false);}}/><span>Autorizo guardar minhas fotos e vídeos, inclusive áudio, no evento. Tenho autorização das pessoas retratadas (e dos responsáveis por menores).</span></label>
          <label className="flex items-start gap-2 text-sm leading-snug"><input type="checkbox" className="mt-1 h-5 w-5 shrink-0" disabled={!consent} checked={share} onChange={e=>setShare(e.target.checked)}/><span>Também autorizo exibir fotos e vídeos no álbum dos convidados, inclusive publicação automática, nome e legenda. Opcional; sem uso comercial.</span></label>
          <button type="button" className={`${button} w-full`} disabled={!consent&&!prefs} onClick={savePreferences}>{consent?"Salvar e continuar":"Retirar autorização"}</button>
          {prefs&&<button type="button" className="min-h-10 text-sm underline" onClick={()=>{setConsent(true);setShare(prefs.share);setEditing(false);}}>Cancelar</button>}
          <p className="text-xs text-slate-600">Uma vez neste navegador, se ele permitir salvar. Altere quando quiser.</p>
        </section>:<form onSubmit={send} className="space-y-2.5 rounded-xl bg-white p-3 shadow-sm">
          <fieldset disabled={busy} className="space-y-2">
            <div className={`grid ${data.videosOpen?"grid-cols-3":"grid-cols-2"} gap-2`}>
              <button type="button" className={`${button} px-1 text-sm`} disabled={pending>=20} onClick={()=>cameraRef.current?.click()}>📷 Foto</button>
              {data.videosOpen&&<button type="button" className={`${button} px-1 text-sm`} disabled={pending>=20} onClick={()=>videoRef.current?.click()}>🎥 Vídeo</button>}
              <button type="button" className="min-h-11 rounded-xl bg-[#E85D75] px-1 py-2 text-sm font-bold text-[#00334E] disabled:opacity-50" disabled={pending>=20} onClick={()=>galleryRef.current?.click()}>▧ Galeria</button>
            </div>
            <input ref={cameraRef} type="file" accept="image/*" capture="environment" hidden onChange={e=>{select(e.target.files);e.target.value="";}}/>
            {data.videosOpen&&<input ref={videoRef} type="file" accept="video/*" capture="environment" hidden onChange={e=>{select(e.target.files);e.target.value="";}}/>}
            <input ref={galleryRef} type="file" accept={data.videosOpen?"image/*,video/mp4,video/quicktime,.mp4,.mov":"image/*"} multiple hidden onChange={e=>{select(e.target.files);e.target.value="";}}/>
            <p className="text-center text-xs text-slate-600">{data.videosOpen?"Até 20 arquivos · Vídeos: 30 s / 30 MB":"Até 20 fotos por envio"} · {pending} selecionado(s)</p>
            <details className="rounded-lg border border-slate-200 px-3 py-2">
              <summary className="cursor-pointer text-sm font-bold">Nome e legenda (opcionais)</summary>
              <label className="mt-2 block text-sm">Seu nome<input className="mt-1 w-full rounded-lg border p-2" value={author} maxLength={80} onChange={e=>setAuthor(e.target.value)}/></label>
              <label className="mt-2 block text-sm">Legenda do lote<input className="mt-1 w-full rounded-lg border p-2" value={caption} maxLength={240} onChange={e=>setCaption(e.target.value)}/></label>
            </details>
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 rounded-lg bg-slate-50 px-2 py-1 text-xs">
              <span>{prefs.share?"Publicação autorizada":"Somente organização"}{!saved?" (nesta página)":""}</span>
              <button type="button" className="min-h-9 font-bold underline" onClick={()=>{setConsent(true);setShare(prefs.share);setEditing(true);}}>Alterar permissões</button>
            </div>
          </fieldset>
          {notice&&<p role="status" className="text-xs text-amber-800">{notice}</p>}
          {pending>0&&<details open={busy||items.some(x=>x.status==="failed")} className="rounded-lg bg-slate-50 p-2 text-xs">
            <summary className="cursor-pointer font-bold">{pending} arquivo(s) no lote · detalhes e remoção</summary>
            <ul className="mt-2 max-h-36 space-y-1 overflow-y-auto" aria-live="polite">{items.filter(x=>x.status!=="done").map(x=><li key={x.id} className="flex items-start justify-between gap-2 break-all"><span>{x.file.name} — {x.status==="sending"?(x.stage||"Enviando…"):({waiting:"Aguardando",done:"Enviado",failed:"Falhou"})[x.status]}{x.error&&<span className="block text-red-700">{x.error}</span>}</span>{!busy&&<button type="button" className="underline" onClick={()=>{videoReservations.current.delete(x.id);setItems(old=>old.filter(i=>i.id!==x.id));}}>Remover</button>}</li>)}</ul>
          </details>}
          <button className={`${button} w-full`} disabled={busy||pending===0}>{busy?"Enviando lembranças…":pending&&items.some(x=>x.status==="failed")?"Tentar enviar novamente":"Compartilhar minhas lembranças"}</button>
          {sent>0&&<p role="status" className="rounded-lg bg-green-50 p-2 text-sm">Obrigada por guardar esse momento! {sent} arquivo(s) recebido(s). ❤️</p>}
          <p className="text-xs text-slate-600">Sem cadastro. Não feche durante o envio.</p>
        </form>}
      </>}
      {!album && data?.albumHref && <a href={data.albumHref} className="flex min-h-11 items-center justify-center rounded-xl border border-[#00334E] px-3 py-2 font-bold">Ver nosso álbum</a>}
      {!album && data && !data.albumHref && <p className="text-center text-xs text-slate-600">Álbum ainda não liberado.</p>}
      <p className="text-xs leading-snug text-slate-600">{slug === "daniela-50-anos" ? "Quer remover uma publicação? Procure Márcio Alexandre, esposo da Daniela." : "Quer remover uma publicação? Procure a organização."}</p>
    </section>
  </main>;
}
