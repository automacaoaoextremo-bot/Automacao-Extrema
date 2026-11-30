// Shared limits and MIME types for the private event album.
export const VIDEO_BUCKET = "presenca-querida-videos";
export const VIDEO_MAX_BYTES = 30 * 1024 * 1024;
export const VIDEO_MAX_SECONDS = 30;
export const VIDEO_MAX_AGE_MS = 2 * 60 * 60 * 1000;
export type VideoMime = "video/mp4" | "video/quicktime";
export type MediaKind = "photo" | "video";
export function isVideoMime(value: unknown): value is VideoMime {
  return value === "video/mp4" || value === "video/quicktime";
}
export function videoMime(file: Pick<File, "type" | "name">): VideoMime | null {
  if (isVideoMime(file.type)) return file.type;
  if (file.type === "" || file.type === "application/octet-stream") {
    if (/\.mp4$/i.test(file.name)) return "video/mp4";
    if (/\.mov$/i.test(file.name)) return "video/quicktime";
  }
  return null;
}
export function looksLikeVideo(file: Pick<File, "type" | "name">): boolean {
  return file.type.startsWith("video/") || /\.(mp4|mov|m4v|avi|webm|mkv|3gp)$/i.test(file.name);
}
export function mediaExtension(kind?: MediaKind, mime?: string): string {
  return kind === "video" ? (mime === "video/quicktime" ? "mov" : "mp4") : "jpg";
}
