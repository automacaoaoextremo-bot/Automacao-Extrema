"use client";
import Image from "next/image";
import { useEffect, useState } from "react";

type Config = { path: string | null; showImage: boolean; showText: boolean };
const API = "/api/bazar-sementinha/menu-poster";
function authHeaders(): HeadersInit {
  const token = window.localStorage.getItem("bazar_sementinha_session");
  return token ? { "x-bazar-session": token } : {};
}
export function CardapioImagemGestao({ eventId, eventName, initial, onSaved }: { eventId: string; eventName: string; initial?: Config | null; onSaved: () => Promise<void> }) {
  const [config, setConfig] = useState<Config>(initial || { path: null, showImage: true, showText: true });
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [inputKey, setInputKey] = useState(0);
  useEffect(() => {
    let disposed = false;
    let url = "";
    const controller = new AbortController();
    async function load() {
      if (file) url = URL.createObjectURL(file);
      else if (config.path) {
        try {
          const res = await fetch(`${API}?evento=${encodeURIComponent(eventId)}`, { credentials: "same-origin", headers: authHeaders(), cache: "no-store", signal: controller.signal });
          if (res.ok && !disposed) url = URL.createObjectURL(await res.blob());
        } catch { /* Missing preview must not remove the current configuration. */ }
      }
      if (disposed) { if (url) URL.revokeObjectURL(url); return; }
      setPreview(url);
    }
    void load();
    return () => { disposed = true; controller.abort(); if (url) URL.revokeObjectURL(url); };
  }, [eventId, file, config.path]);
  async function save(action: "upload" | "save" | "remove") {
    if (action === "remove" && !window.confirm(`Remover a imagem de ${eventName}? A lista de produtos continuará disponível.`)) return;
    setBusy(true); setMessage("");
    try {
      const body = new FormData();
      body.set("eventId", eventId); body.set("action", action);
      body.set("showImage", String(config.showImage)); body.set("showText", String(config.showText));
      if (action === "upload" && file) body.set("file", file);
      const res = await fetch(API, { method: "POST", credentials: "same-origin", headers: authHeaders(), body });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Falha ao salvar.");
      setConfig(data.config); setFile(null); setInputKey(k => k + 1);
      setMessage(action === "remove" ? "Imagem removida da página pública." : "Configuração salva.");
      try { await onSaved(); } catch { setMessage("Configuração salva. Atualize a gestão para recarregar os dados."); }
    } catch (error) { setMessage(error instanceof Error ? error.message : "Falha ao salvar."); }
    finally { setBusy(false); }
  }
  return <section className="mt-4 rounded-2xl border border-[#dfe8df] bg-[#fffdf7] p-4">
    <h3 className="text-lg font-black">Imagem do cardápio</h3>
    <p className="mt-1 text-sm">Evento: {eventName}. JPG, PNG ou WebP, até 3 MB. A lista de produtos abaixo é a referência dos preços.</p>
    {initial === undefined ? <p className="mt-2 text-sm text-red-700">Aplique a migração BS12B para habilitar o upload.</p> : null}
    <div className="mt-3 grid gap-4 md:grid-cols-[minmax(0,240px)_1fr]">
      <div>{preview ? <Image unoptimized src={preview} alt="Prévia do cardápio" width={900} height={1280} className="h-auto w-full rounded-xl border object-contain" /> : <p className="rounded-xl border p-4 text-sm">{config.path ? "Prévia indisponível. A imagem cadastrada não foi removida." : "Nenhuma imagem personalizada cadastrada. Artes históricas continuam disponíveis quando aplicável."}</p>}</div>
      <div className="space-y-3">
        <label className="block text-sm font-bold">Selecionar imagem
          <input key={inputKey} type="file" accept="image/jpeg,image/png,image/webp" disabled={busy || initial === undefined} className="mt-2 block max-w-full text-sm" onChange={e => { const next = e.target.files?.[0] || null; if (next && (next.size > 3*1024*1024 || !["image/jpeg","image/png","image/webp"].includes(next.type))) {setMessage("Use JPG, PNG ou WebP até 3 MB."); setFile(null); setInputKey(k=>k+1); return;} setFile(next); if(next) setConfig(c=>({...c,showImage:true})); setMessage(""); }} />
        </label>
        <label className="flex gap-2 text-sm"><input type="checkbox" checked={config.showImage} disabled={busy || (!file && !config.path)} onChange={e=>setConfig(c=>({...c,showImage:e.target.checked,showText:!e.target.checked||c.showText}))}/> Exibir imagem ao público</label>
        <label className="flex gap-2 text-sm"><input type="checkbox" checked={config.showText} disabled={busy || !config.showImage || (!file && !config.path)} onChange={e=>setConfig(c=>({...c,showText:e.target.checked}))}/> Exibir lista de produtos expandida (se desmarcado, fica recolhida e acessível)</label>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy || initial === undefined || (!file && !config.path)} onClick={()=>void save(file?"upload":"save")} className="rounded-xl bg-[#2f7d45] px-4 py-2 font-bold text-white disabled:opacity-50">{busy?"Salvando...":"Salvar imagem e configurações"}</button>
          <button type="button" disabled={busy || initial === undefined} onClick={()=>void save("remove")} className="rounded-xl border px-4 py-2 font-bold disabled:opacity-50">Remover imagem</button>
        </div>
        <p role="status" className="text-sm">{message}</p>
      </div>
    </div>
  </section>;
}
