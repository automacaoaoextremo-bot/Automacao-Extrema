"use client";

import { createContext, useContext, useId, useState, type ReactNode } from "react";
import type { MediaKind } from "@/lib/presenca-media";
import { nextMemoryIndex } from "@/lib/presenca-viewer-gestures";
import { PresencaMemoryViewer } from "./presenca-memory-viewer";

export type MemoryItem = {
  id: string;
  url: string;
  caption?: string;
  author_name?: string;
  media_kind?: MediaKind;
  mime_type?: string;
};

const GalleryContext = createContext<((id: string) => void) | null>(null);

// Only the media already delivered by this page's authenticated/public API
// is available in the viewer. Never fetch arbitrary IDs or change permissions.
export function PresencaMemoryGallery({ items, children }: { items: MemoryItem[]; children: ReactNode }) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const titleId = useId();
  const available = items.filter(item => Boolean(item.url));
  const index = available.findIndex(item => item.id === selectedId);
  const current = available[index];

  return <GalleryContext.Provider value={setSelectedId}>
    {children}
    {current && <PresencaMemoryViewer
      titleId={titleId}
      item={current}
      index={index}
      total={available.length}
      onClose={() => setSelectedId(null)}
      onNavigate={direction => {
        const next = nextMemoryIndex(available.length, index, direction);
        if (next >= 0 && next !== index) setSelectedId(available[next].id);
      }}
    />}
  </GalleryContext.Provider>;
}

export function PresencaMemoryPreview({ id, url, caption, kind }: {
  id?: string; url: string; caption?: string; kind?: MediaKind;
}) {
  const open = useContext(GalleryContext);
  const titleId = useId();
  const [standaloneOpen, setStandaloneOpen] = useState(false);
  const video = kind === "video";
  const label = caption || (video ? "Vídeo do evento" : "Foto do evento");
  if (!url) return <p className="rounded-lg bg-slate-100 p-3 text-sm">Arquivo indisponível. Atualize o álbum.</p>;

  return <><button
    type="button"
    aria-label={`Ampliar ${video ? "vídeo" : "foto"}: ${label}`}
    className="relative block w-full cursor-zoom-in overflow-hidden rounded-lg bg-slate-950 text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#00334E]"
    onClick={() => { if (open && id) open(id); else setStandaloneOpen(true); }}
  >
    {video ? <span className="relative block aspect-video w-full">
      <video src={url} muted playsInline preload="none" aria-hidden="true" className="pointer-events-none h-full w-full object-contain" />
      <span aria-hidden="true" className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <span className="flex h-12 w-12 items-center justify-center rounded-full bg-black/70 text-2xl">▶</span>
      </span>
      <span className="pointer-events-none absolute right-1 bottom-1 rounded bg-black/70 px-2 py-1 text-xs">Vídeo · ampliar</span>
    </span> :
      // Keep private signed Storage URLs out of the public image optimizer.
      // eslint-disable-next-line @next/next/no-img-element
      <img src={url} alt={label} loading="lazy" referrerPolicy="no-referrer" className="aspect-square w-full object-cover" />
    }
    {!video && <span className="pointer-events-none absolute right-1 bottom-1 rounded bg-black/70 px-2 py-1 text-xs">Ampliar</span>}
  </button>
    {standaloneOpen && <PresencaMemoryViewer titleId={titleId} item={{ id: id || "memoria", url, caption, media_kind: kind }} index={0} total={1} onNavigate={() => { /* Single memory. */ }} onClose={() => setStandaloneOpen(false)} />}
  </>;
}
