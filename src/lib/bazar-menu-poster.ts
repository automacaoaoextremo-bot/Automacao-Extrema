import { supabaseAdmin } from "@/lib/supabase-admin";
import type { BazarEvent } from "@/lib/bazar-sementinha";

export const MENU_POSTER_BUCKET = "bazar-sementinha-cardapios";
export const MENU_POSTER_MAX_BYTES = 3 * 1024 * 1024;
export type MenuPosterConfig = { path: string | null; showImage: boolean; showText: boolean };
export function readMenuPoster(value: unknown, eventId: string): MenuPosterConfig | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const path = typeof row.path === "string" && row.path.startsWith(`${eventId}/`) && /^[0-9a-f-]{36}\.webp$/.test(row.path.slice(eventId.length + 1)) ? row.path : null;
  const showImage = Boolean(path && row.showImage === true);
  return { path, showImage, showText: !showImage || row.showText !== false };
}
// Do not fall back to a different event when public-event resolution fails.
export async function getPublicMenuEvent(): Promise<BazarEvent | null> {
  const { data, error } = await supabaseAdmin.from("bazar_events").select("*").eq("is_public", true).maybeSingle();
  if (error) throw error;
  return data as BazarEvent | null;
}
