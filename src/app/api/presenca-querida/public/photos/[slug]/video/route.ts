import { createHash, randomUUID } from "node:crypto";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { loadPhotoSettings, photoJson, UUID } from "@/lib/presenca-photos";
import { PHOTO_CONSENT_VERSION, photoPublication } from "@/lib/presenca-photo-consent";
import { VIDEO_BUCKET, VIDEO_MAX_BYTES, VIDEO_MAX_AGE_MS, isVideoMime, mediaExtension } from "@/lib/presenca-media";
import { validateVideo } from "@/lib/presenca-video-validate";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
type Params = { params: Promise<{ slug: string }> };

export async function POST(request: Request, { params }: Params) {
  try {
    const token = request.headers.get("x-pq-photo-key") || "";
    if (!UUID.test(token)) return photoJson({ error: "Link inválido." }, 403);
    const { data: event, error: eventError } = await supabaseAdmin.from("pq_events").select("id,slug").eq("slug", (await params).slug).maybeSingle();
    if (eventError) throw eventError;
    if (!event) return photoJson({ error: "Link inválido." }, 403);
    const settings = await loadPhotoSettings(event.id);
    if (!settings || settings.upload_token !== token || !settings.uploads_open || settings.videos_open !== true) return photoJson({ error: "Envio de vídeos indisponível." }, 403);
    if (!request.headers.get("content-type")?.startsWith("application/json") || Number(request.headers.get("content-length") || 0) > 8192) return photoJson({ error: "Solicitação inválida." }, 400);
    const text = await request.text();
    if (text.length > 8192) return photoJson({ error: "Solicitação inválida." }, 400);
    let body;
    try { body = JSON.parse(text); } catch { return photoJson({ error: "Solicitação inválida." }, 400); }
    if (!body || typeof body !== "object") return photoJson({ error: "Solicitação inválida." }, 400);
    const storage = supabaseAdmin.storage.from(VIDEO_BUCKET);
    if (body.action === "reserve") {
      if (body.consent !== true || body.consent_version !== PHOTO_CONSENT_VERSION || typeof body.share !== "boolean") return photoJson({ error: "Confirme as permissões para fotos e vídeos." }, 400);
      if (!isVideoMime(body.mime) || !Number.isInteger(body.size) || body.size < 1 || body.size > VIDEO_MAX_BYTES) return photoJson({ error: "Escolha MP4/MOV de até 30 MB." }, 400);
      const id = randomUUID();
      const path = `eventos/${event.id}/${id}.${mediaExtension("video", body.mime)}`;
      const origin = (request.headers.get("x-vercel-forwarded-for") || request.headers.get("x-forwarded-for") || "unknown").split(",")[0].trim();
      const rate = createHash("sha256").update(`${token}:${origin}`).digest("hex");
      const { data: reserved, error } = await supabaseAdmin.rpc("pq_reserve_event_video", {
        p_event: event.id, p_token: token, p_id: id, p_size: body.size, p_mime: body.mime, p_rate: rate,
        p_author: String(body.author ?? "").trim().slice(0, 80), p_caption: String(body.caption ?? "").trim().slice(0, 240), p_share: body.share,
      });
      if (error) throw error;
      if (!reserved) return photoJson({ error: "Limite de armazenamento ou de envios atingido. Avise a organização." }, 429);
      const signed = await storage.createSignedUploadUrl(path, { upsert: false });
      if (signed.error || !signed.data?.token) {
        await supabaseAdmin.from("pq_event_photos").update({ status: "failed" }).eq("event_id", event.id).eq("id", id).eq("status", "uploading");
        return photoJson({ error: "Não foi possível autorizar o envio. Tente novamente." }, 503);
      }
      return photoJson({ id, path, token: signed.data.token }, 201);
    }
    if (body.action !== "finish" || typeof body.id !== "string" || !UUID.test(body.id)) return photoJson({ error: "Solicitação inválida." }, 400);
    const { data: row, error: rowError } = await supabaseAdmin.from("pq_event_photos").select("id,event_id,object_path,status,byte_size,mime_type,share_allowed,consent_version,created_at").eq("event_id", event.id).eq("id", body.id).eq("media_kind", "video").maybeSingle();
    if (rowError) throw rowError;
    if (!row) return photoJson({ error: "Envio não localizado." }, 404);
    if (["approved", "pending", "hidden"].includes(row.status)) return photoJson({ ok: true, id: row.id, published: row.status === "approved" });
    if (row.status !== "uploading" || Date.now() - Date.parse(row.created_at) > VIDEO_MAX_AGE_MS || !isVideoMime(row.mime_type) || row.consent_version !== PHOTO_CONSENT_VERSION) return photoJson({ error: "Envio expirado ou cancelado. Remova o arquivo e selecione novamente." }, 410);
    // Download stays inside the server; the browser uploaded directly to the private bucket.
    const object = await storage.download(row.object_path);
    if (object.error || !object.data) return photoJson({ error: "Vídeo ainda não disponível. Tente novamente.", uploadMissing: true }, 409);
    let duration: number;
    try {
      if (object.data.size !== row.byte_size || object.data.size > VIDEO_MAX_BYTES || object.data.type !== row.mime_type) throw new Error("O tamanho ou formato do vídeo não confere.");
      duration = validateVideo(new Uint8Array(await object.data.arrayBuffer()), row.mime_type).duration;
    } catch (e) {
      // Tombstone first. A previously issued upload token cannot make this row public again.
      const failed = await supabaseAdmin.from("pq_event_photos").update({ status: "failed" }).eq("event_id", event.id).eq("id", row.id).eq("status", "uploading").select("id").maybeSingle();
      if (failed.error) throw failed.error;
      if (failed.data) await storage.remove([row.object_path]);
      return photoJson({ error: e instanceof Error ? e.message : "Vídeo inválido." }, 422);
    }
    // Re-read current settings after validation; the RPC rechecks them under lock.
    const { data: result, error: finalError } = await supabaseAdmin.rpc("pq_finish_event_video", { p_event: event.id, p_token: token, p_id: row.id, p_duration: duration });
    if (finalError) throw finalError;
    if (result !== "approved" && result !== "pending" && result !== "hidden") return photoJson({ error: "Envio fechado ou alterado. Atualize a página." }, 409);
    // SQL uses the same policy as photoPublication for the current video consent.
    const expected = photoPublication(settings.auto_publish === true, row.share_allowed === true, row.consent_version, "video");
    return photoJson({ ok: true, id: row.id, published: result === "approved", publicationChanged: expected.status !== result }, 201);
  } catch { return photoJson({ error: "Não foi possível concluir o envio do vídeo. Tente novamente." }, 503); }
}
