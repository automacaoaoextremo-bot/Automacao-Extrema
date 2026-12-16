import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import sharp from "sharp";
import { getBazarEvent, requireBazarSession, sessionErrorStatus } from "@/lib/bazar-sementinha";
import { getPublicMenuEvent, MENU_POSTER_BUCKET, MENU_POSTER_MAX_BYTES, readMenuPoster } from "@/lib/bazar-menu-poster";
import { supabaseAdmin } from "@/lib/supabase-admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const noStore = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
function fail(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, headers: noStore });
}

export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const selector = params.get("evento");
    // Historical/non-public images are only accessible to management.
    if (selector) await requireBazarSession(request);
    const event = selector ? await getBazarEvent(selector) : await getPublicMenuEvent();
    if (!event) return fail("Evento indisponível.", 404);
    const config = readMenuPoster(event.menu_poster, event.id);
    if (!config?.path || (!selector && (!config.showImage || (params.has("v") && params.get("v") !== config.path)))) return fail("Imagem indisponível.", 404);
    const { data, error } = await supabaseAdmin.storage.from(MENU_POSTER_BUCKET).download(config.path);
    if (error || !data) return fail("Imagem indisponível.", 404);
    return new Response(await data.arrayBuffer(), { headers: { ...noStore, "Content-Type": "image/webp", "Content-Disposition": "inline" } });
  } catch (error) {
    return fail("Não foi possível consultar a imagem.", sessionErrorStatus(error));
  }
}

export async function POST(request: Request) {
  try {
    await requireBazarSession(request);
    const length = Number(request.headers.get("content-length") || 0);
    if (length > MENU_POSTER_MAX_BYTES + 64 * 1024) return fail("Arquivo acima de 3 MB.", 413);
    const form = await request.formData();
    const selector = form.get("eventId");
    const action = form.get("action");
    if (typeof selector !== "string" || !selector.trim() || !["upload", "save", "remove"].includes(String(action))) return fail("Informe evento e ação válidos.", 400);
    const event = await getBazarEvent(selector);
    if (event.menu_poster === undefined) return fail("Aplique a migração BS12B antes de editar.", 503);
    const previous = readMenuPoster(event.menu_poster, event.id);
    let path = previous?.path || null;
    if (action === "upload") {
      const file = form.get("file");
      if (!(file instanceof File) || file.size === 0 || file.size > MENU_POSTER_MAX_BYTES) return fail("Selecione uma imagem de até 3 MB.", 400);
      if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) return fail("Use JPG, PNG ou WebP.", 400);
      let image: Buffer;
      try {
        const input = sharp(Buffer.from(await file.arrayBuffer()), { limitInputPixels: 16000000, failOn: "error" });
        const meta = await input.metadata();
        if (!meta.format || !["jpeg", "png", "webp"].includes(meta.format) || (meta.pages || 1) !== 1) return fail("Formato de imagem inválido ou animado.", 400);
        image = await input.rotate().resize({ width: 1800, height: 2200, fit: "inside", withoutEnlargement: true }).webp({ quality: 90 }).toBuffer();
      } catch {
        return fail("Não foi possível ler a imagem. Confira o arquivo.", 400);
      }
      if (image.length > MENU_POSTER_MAX_BYTES) return fail("Imagem processada acima de 3 MB.", 413);
      path = `${event.id}/${randomUUID()}.webp`;
      const { error } = await supabaseAdmin.storage.from(MENU_POSTER_BUCKET).upload(path, image, { contentType: "image/webp", upsert: false });
      if (error) return fail("Falha ao enviar imagem ao Storage. Confira a migração e o bucket.", 500);
    }
    if (action === "remove") path = null;
    const showImage = Boolean(path && form.get("showImage") === "true");
    const showText = !showImage || form.get("showText") !== "false";
    const config = { path, showImage, showText };
    // Previous objects are intentionally retained in the private bucket for recovery.
    const { error } = await supabaseAdmin.from("bazar_events").update({ menu_poster: config, updated_at: new Date().toISOString() }).eq("id", event.id).select("id").single();
    if (error) return fail("Não foi possível salvar a configuração do evento.", 500);
    return NextResponse.json({ ok: true, config }, { headers: noStore });
  } catch (error) {
    return fail("Não foi possível alterar a imagem do cardápio.", sessionErrorStatus(error));
  }
}
