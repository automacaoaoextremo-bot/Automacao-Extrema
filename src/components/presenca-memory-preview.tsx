import type { MediaKind } from "@/lib/presenca-media";

export function PresencaMemoryPreview({ url, caption, kind }: { url: string; caption?: string; kind?: MediaKind }) {
  if (!url) return <p className="rounded-lg bg-slate-100 p-3 text-sm">Arquivo indisponível. Atualize o álbum.</p>;
  if (kind === "video") return <div className="space-y-1">
    <video src={url} controls playsInline preload="none" aria-label={caption || "Vídeo do evento"} className="aspect-video w-full rounded-lg bg-black object-contain" />
    <p className="text-xs text-slate-600">Vídeo · <a href={url} target="_blank" rel="noreferrer" className="underline">Abrir arquivo</a> se não reproduzir.</p>
  </div>;
  // Signed private Storage URLs must not go through the public image optimizer.
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={url} alt={caption || "Memória do evento"} loading="lazy" referrerPolicy="no-referrer" className="aspect-square w-full rounded-lg object-cover" />;
}
