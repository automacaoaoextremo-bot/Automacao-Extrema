import { supabaseBrowser } from "@/lib/supabase-browser";
import { PHOTO_CONSENT_VERSION, type PhotoConsent } from "@/lib/presenca-photo-consent";
import { VIDEO_BUCKET, VIDEO_MAX_BYTES, VIDEO_MAX_SECONDS, videoMime, type VideoMime } from "@/lib/presenca-media";
export type VideoReservation = { id: string; path: string; token: string; share: boolean };
async function call(endpoint: string, key: string, body: object) {
  const response = await fetch(`${endpoint}/video`, { method: "POST", headers: { "Content-Type": "application/json", "x-pq-photo-key": key }, body: JSON.stringify(body), cache: "no-store" });
  const payload = await response.json();
  return { response, payload };
}
function checkDuration(file: File): Promise<void> {
  // Browser metadata is a convenience only: server validates the container again.
  return new Promise((resolve, reject) => {
    const video = document.createElement("video");
    const url = URL.createObjectURL(file);
    const done = (error?: Error) => {
      clearTimeout(timer); video.onloadedmetadata = null; video.onerror = null; video.removeAttribute("src"); video.load(); URL.revokeObjectURL(url);
      if (error) reject(error); else resolve();
    };
    video.preload = "metadata";
    video.onloadedmetadata = () => done(Number.isFinite(video.duration) && video.duration > VIDEO_MAX_SECONDS + .05 ? new Error("Escolha um vídeo de até 30 segundos.") : undefined);
    // Some iPhones produce HEVC/MOV that the current browser cannot decode; server is authoritative.
    video.onerror = () => done();
    const timer = setTimeout(() => done(), 5000);
    video.src = url;
  });
}
export async function sendPresencaVideo({ endpoint, key, file, author, caption, prefs, previous, onReserved, onStage }: {
  endpoint: string; key: string; file: File; author: string; caption: string; prefs: PhotoConsent;
  previous?: VideoReservation; onReserved: (value: VideoReservation) => void; onStage: (value: string) => void;
}) {
  const mime: VideoMime | null = videoMime(file);
  if (!mime || file.size < 1 || file.size > VIDEO_MAX_BYTES) throw new Error("Use MP4/MOV de até 30 MB e 30 segundos.");
  let reservation = previous;
  // A change in permission must never finalize a previous reservation with broader consent.
  if (reservation && reservation.share !== prefs.share) reservation = undefined;
  if (!reservation) {
    onStage("Preparando vídeo…");
    await checkDuration(file);
    const { response, payload } = await call(endpoint, key, { action: "reserve", size: file.size, mime, author, caption, consent: true, share: prefs.share, consent_version: PHOTO_CONSENT_VERSION });
    if (!response.ok) throw new Error(payload.error || "Não foi possível autorizar o vídeo.");
    reservation = { id: payload.id, path: payload.path, token: payload.token, share: prefs.share };
    onReserved(reservation);
  } else {
    // Recover if the upload completed but the client lost its final response.
    onStage("Conferindo envio anterior…");
    const check = await call(endpoint, key, { action: "finish", id: reservation.id });
    if (check.response.ok) return;
    if (!check.payload.uploadMissing) throw new Error(check.payload.error || "Não foi possível finalizar o vídeo.");
  }
  onStage("Enviando vídeo…");
  const { error } = await supabaseBrowser.storage.from(VIDEO_BUCKET).uploadToSignedUrl(reservation.path, reservation.token, new Blob([file], { type: mime }), { contentType: mime, cacheControl: "0", upsert: false });
  if (error) throw new Error("Envio interrompido. Tente novamente para conferir ou concluir.");
  onStage("Validando vídeo…");
  const finish = await call(endpoint, key, { action: "finish", id: reservation.id });
  if (!finish.response.ok) throw new Error(finish.payload.error || "Não foi possível concluir o vídeo.");
}
