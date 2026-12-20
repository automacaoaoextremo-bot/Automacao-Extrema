"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type WheelEvent } from "react";
import { mediaExtension } from "@/lib/presenca-media";
import {
  clampTransform, distance, INITIAL_TRANSFORM, isDoubleTap, MAX_ZOOM, midpoint,
  MIN_ZOOM, swipeDirection, zoomTransform,
  type Point, type Size, type ViewerTransform,
} from "@/lib/presenca-viewer-gestures";
import type { MemoryItem } from "./presenca-memory-preview";
import styles from "./presenca-memory-viewer.module.css";

type Direction = -1 | 1;
type Navigate = (direction: Direction) => void;
type ViewerProps = {
  titleId: string;
  item: MemoryItem;
  index: number;
  total: number;
  onNavigate: Navigate;
  onClose: () => void;
};

export function PresencaMemoryViewer({ titleId, item, index, total, onNavigate, onClose }: ViewerProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const x = window.scrollX;
    const y = window.scrollY;
    const body = document.body.style;
    const previous = { position: body.position, top: body.top, left: body.left, width: body.width, overflow: body.overflow };
    dialog.showModal();
    // Fixed body also prevents the background from scrolling on mobile Safari.
    body.position = "fixed";
    body.top = `-${y}px`;
    body.left = `-${x}px`;
    body.width = "100%";
    body.overflow = "hidden";
    closeRef.current?.focus({ preventScroll: true });
    return () => {
      if (dialog.open) dialog.close();
      Object.assign(body, previous);
      const html = document.documentElement.style;
      const scrollBehavior = html.scrollBehavior;
      html.scrollBehavior = "auto";
      window.scrollTo(x, y);
      html.scrollBehavior = scrollBehavior;
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);

  function keyboard(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.target instanceof HTMLElement && event.target.closest("input,video,textarea,select")) return;
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      onNavigate(event.key === "ArrowLeft" ? -1 : 1);
    }
  }

  return <dialog ref={dialogRef} className={styles.dialog} aria-labelledby={titleId}
    onCancel={event => { event.preventDefault(); onClose(); }} onKeyDown={keyboard}>
    <header className={styles.toolbar}>
      <button ref={closeRef} type="button" className={styles.button} onClick={onClose} aria-label="Fechar visualizador">✕ Fechar</button>
      <h2 id={titleId} className={styles.counter}>Memórias</h2>
      <span className={styles.counter} aria-live="polite" aria-atomic="true">{index + 1} de {total}</span>
    </header>
    <MemoryContent key={item.id} item={item} onNavigate={onNavigate} />
    <nav className={styles.navigation} aria-label="Navegação entre lembranças desta página">
      <button type="button" className={styles.button} disabled={index === 0} onClick={() => onNavigate(-1)}>‹ Anterior</button>
      <button type="button" className={styles.button} disabled={index >= total - 1} onClick={() => onNavigate(1)}>Próxima ›</button>
    </nav>
  </dialog>;
}

function MemoryContent({ item, onNavigate }: { item: MemoryItem; onNavigate: Navigate }) {
  const isVideo = item.media_kind === "video";
  const label = item.caption || (isVideo ? "Vídeo do evento" : "Foto do evento");
  const [videoZoom, setVideoZoom] = useState(false);
  const [transform, setTransform] = useState<ViewerTransform>({ ...INITIAL_TRANSFORM });
  const [mediaError, setMediaError] = useState(false);
  const [message, setMessage] = useState("");
  const [downloading, setDownloading] = useState(false);
  const [paused, setPaused] = useState(true);
  const [muted, setMuted] = useState(false);
  const [duration, setDuration] = useState(0);
  const [time, setTime] = useState(0);
  const stageRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const transformRef = useRef<ViewerTransform>({ ...INITIAL_TRANSFORM });
  const mediaSize = useRef<Size>({ width: 0, height: 0 });
  const pointers = useRef(new Map<number, Point>());
  const start = useRef<{ point: Point; scale: number; moved: boolean; pinched: boolean } | null>(null);
  const lastTap = useRef<{ point: Point; time: number } | null>(null);
  const downloadRef = useRef<AbortController | null>(null);
  const gestures = !isVideo || videoZoom;

  function commit(value: ViewerTransform) {
    transformRef.current = value;
    setTransform(value);
  }

  function viewport(): Size {
    const stage = stageRef.current;
    return { width: stage?.clientWidth ?? 0, height: stage?.clientHeight ?? 0 };
  }

  function constrain(value: ViewerTransform) {
    commit(clampTransform(value, viewport(), mediaSize.current));
  }

  function relativePoint(clientX: number, clientY: number): Point {
    const rect = stageRef.current?.getBoundingClientRect();
    return { x: clientX - (rect ? rect.left + rect.width / 2 : 0), y: clientY - (rect ? rect.top + rect.height / 2 : 0) };
  }

  function zoomTo(scale: number, from: Point = { x: 0, y: 0 }, to: Point = from) {
    commit(zoomTransform(transformRef.current, scale, from, to, viewport(), mediaSize.current));
  }

  function reset() {
    commit({ ...INITIAL_TRANSFORM });
    lastTap.current = null;
  }

  useEffect(() => {
    const stage = stageRef.current;
    const video = videoRef.current;
    if (!stage) return;
    // The callback is invoked by ResizeObserver, not synchronously in the effect.
    function resize() {
      if (!stage) return;
      const next = clampTransform(transformRef.current, { width: stage.clientWidth, height: stage.clientHeight }, mediaSize.current);
      transformRef.current = next;
      setTransform(next);
    }
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(resize);
    observer?.observe(stage);
    window.addEventListener("resize", resize);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", resize);
      downloadRef.current?.abort();
      video?.pause();
    };
  }, []);

  function pointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const point = relativePoint(event.clientX, event.clientY);
    if (pointers.current.size === 0) {
      start.current = { point, scale: transformRef.current.scale, moved: false, pinched: false };
    } else if (start.current) {
      start.current.pinched = true;
      lastTap.current = null;
    }
    pointers.current.set(event.pointerId, point);
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function pointerMove(event: PointerEvent<HTMLDivElement>) {
    const previous = pointers.current.get(event.pointerId);
    if (!previous) return;
    const point = relativePoint(event.clientX, event.clientY);
    const before = [...pointers.current.values()];
    pointers.current.set(event.pointerId, point);
    if (start.current && distance(start.current.point, point) > 10) start.current.moved = true;
    const after = [...pointers.current.values()];
    if (after.length >= 2) {
      const oldDistance = Math.max(1, distance(before[0], before[1]));
      const newDistance = Math.max(1, distance(after[0], after[1]));
      zoomTo(transformRef.current.scale * newDistance / oldDistance, midpoint(before[0], before[1]), midpoint(after[0], after[1]));
    } else if (transformRef.current.scale > MIN_ZOOM) {
      const value = transformRef.current;
      constrain({ scale: value.scale, x: value.x + point.x - previous.x, y: value.y + point.y - previous.y });
    }
  }

  function pointerUp(event: PointerEvent<HTMLDivElement>) {
    if (!pointers.current.has(event.pointerId)) return;
    const point = relativePoint(event.clientX, event.clientY);
    pointers.current.delete(event.pointerId);
    if (pointers.current.size !== 0) return;
    const gesture = start.current;
    start.current = null;
    if (!gesture) return;
    const direction = swipeDirection(gesture.point, point, Math.max(gesture.scale, transformRef.current.scale), gesture.pinched);
    if (direction) {
      lastTap.current = null;
      onNavigate(direction);
      return;
    }
    if (!gesture.pinched && !gesture.moved && distance(gesture.point, point) <= 10) {
      const now = Date.now();
      if (isDoubleTap(lastTap.current, point, now)) {
        if (transformRef.current.scale > MIN_ZOOM) reset();
        else zoomTo(2, point);
        lastTap.current = null;
      } else lastTap.current = { point, time: now };
    } else lastTap.current = null;
  }

  function cancelGesture(event: PointerEvent<HTMLDivElement>) {
    if (!pointers.current.has(event.pointerId)) return;
    pointers.current.clear();
    start.current = null;
    lastTap.current = null;
  }

  function wheel(event: WheelEvent<HTMLDivElement>) {
    if (event.deltaY === 0) return;
    zoomTo(transformRef.current.scale * (event.deltaY < 0 ? 1.2 : 1 / 1.2), relativePoint(event.clientX, event.clientY));
  }

  function toggleVideoZoom() {
    reset();
    pointers.current.clear();
    start.current = null;
    setVideoZoom(old => !old);
  }

  async function togglePlayback() {
    const video = videoRef.current;
    if (!video) return;
    if (!video.paused) video.pause();
    else {
      try { await video.play(); }
      catch { setMessage("Não foi possível reproduzir. Saia do zoom e tente os controles do vídeo."); }
    }
  }

  async function fullscreen() {
    const video = videoRef.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
    if (!video) return;
    try {
      if (typeof video.webkitEnterFullscreen === "function") video.webkitEnterFullscreen();
      else if (typeof video.requestFullscreen === "function") await video.requestFullscreen();
      else setMessage("O vídeo já está ampliado. Use os controles do navegador se disponíveis.");
    } catch {
      setMessage("Tela cheia nativa indisponível. Continue usando o visualizador ampliado.");
    }
  }

  async function download() {
    if (downloadRef.current) return;
    const controller = new AbortController();
    downloadRef.current = controller;
    setDownloading(true);
    setMessage("");
    try {
      const response = await fetch(item.url, { cache: "no-store", referrerPolicy: "no-referrer", signal: controller.signal });
      if (!response.ok) throw new Error("download");
      const blob = await response.blob();
      if (controller.signal.aborted) return;
      const id = item.id.replace(/[^a-zA-Z0-9_-]/g, "") || "evento";
      const extension = mediaExtension(item.media_kind, item.mime_type || blob.type);
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = `${isVideo ? "video" : "foto"}-${id}.${extension}`;
      link.rel = "noreferrer";
      stageRef.current?.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 30_000);
      setMessage("Download preparado.");
    } catch {
      if (!controller.signal.aborted) setMessage("Não foi possível baixar. Feche e atualize o álbum para renovar o acesso.");
    } finally {
      if (!controller.signal.aborted) {
        downloadRef.current = null;
        setDownloading(false);
      }
    }
  }

  const mediaStyle = { transform: `translate(${transform.x}px, ${transform.y}px) scale(${transform.scale})` };
  return <div className={styles.content}>
    <div ref={stageRef}
      className={`${styles.stage} ${gestures ? styles.gestures : ""} ${transform.scale > MIN_ZOOM ? styles.panning : ""}`}
      onPointerDown={gestures ? pointerDown : undefined}
      onPointerMove={gestures ? pointerMove : undefined}
      onPointerUp={gestures ? pointerUp : undefined}
      onPointerCancel={gestures ? cancelGesture : undefined}
      onLostPointerCapture={gestures ? cancelGesture : undefined}
      onWheel={gestures ? wheel : undefined}
    >
      {isVideo ? <video
        ref={videoRef} src={item.url} controls={!videoZoom} playsInline preload="metadata"
        aria-label={label} className={styles.media} style={mediaStyle}
        onLoadedMetadata={event => {
          const video = event.currentTarget;
          mediaSize.current = { width: video.videoWidth, height: video.videoHeight };
          setDuration(Number.isFinite(video.duration) ? video.duration : 0);
          constrain(transformRef.current);
        }}
        onTimeUpdate={event => setTime(event.currentTarget.currentTime)}
        onPlay={() => setPaused(false)}
        onPause={() => setPaused(true)}
        onEnded={() => setPaused(true)}
        onVolumeChange={event => setMuted(event.currentTarget.muted)}
        onError={() => setMediaError(true)}
      /> :
        // Signed Storage URLs are not passed to Next's image optimiser.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={item.url} alt={label} draggable={false} referrerPolicy="no-referrer"
          className={styles.media} style={mediaStyle}
          onLoad={event => {
            mediaSize.current = { width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight };
            constrain(transformRef.current);
          }}
          onError={() => setMediaError(true)}
        />}
    </div>
    {mediaError && <p className={styles.message} role="alert">Arquivo indisponível ou formato não suportado. Feche e atualize o álbum.
      {isVideo && <> <a href={item.url} target="_blank" rel="noreferrer" referrerPolicy="no-referrer" className={styles.openFile}>Abrir arquivo</a></>}
    </p>}
    {isVideo && videoZoom && <div className={styles.videoControls}>
      <button type="button" className={styles.button} onClick={() => void togglePlayback()}>{paused ? "Reproduzir" : "Pausar"}</button>
      <input aria-label="Posição do vídeo" className={styles.seek} type="range" min={0} max={duration || 1} step={0.1}
        value={Math.min(time, duration || 1)} disabled={!duration} onChange={event => {
          if (videoRef.current) videoRef.current.currentTime = Number(event.target.value);
          setTime(Number(event.target.value));
        }} />
      <button type="button" className={styles.button} onClick={() => { if (videoRef.current) videoRef.current.muted = !videoRef.current.muted; }}>
        {muted ? "Ativar som" : "Silenciar"}
      </button>
    </div>}
    {(item.caption || item.author_name) && <p className={styles.caption}>{[item.caption, item.author_name].filter(Boolean).join(" · ")}</p>}
    {message && <p className={styles.message} role="status">{message}</p>}
    <div className={styles.actions}>
      {isVideo && <button type="button" className={styles.button} onClick={toggleVideoZoom} aria-pressed={videoZoom}>{videoZoom ? "Sair do zoom" : "Zoom do vídeo"}</button>}
      {isVideo && !videoZoom && <button type="button" className={styles.button} onClick={() => void fullscreen()}>Tela cheia</button>}
      {gestures && <>
        <button type="button" className={styles.button} aria-label="Reduzir zoom" disabled={transform.scale <= MIN_ZOOM} onClick={() => zoomTo(transformRef.current.scale / 1.5)}>−</button>
        <span className={styles.zoomValue}>{Math.round(transform.scale * 100)}%</span>
        <button type="button" className={styles.button} aria-label="Aumentar zoom" disabled={transform.scale >= MAX_ZOOM} onClick={() => zoomTo(transformRef.current.scale * 1.5)}>+</button>
        <button type="button" className={styles.button} disabled={transform.scale <= MIN_ZOOM} onClick={reset}>Ajustar</button>
      </>}
      <button type="button" className={styles.button} disabled={downloading} onClick={() => void download()}>{downloading ? "Baixando…" : "Baixar"}</button>
    </div>
  </div>;
}
