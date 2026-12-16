// Keep browser preferences separate per event and consent wording version.
export const PHOTO_CONSENT_VERSION = "2026-11-v3";
export const LEGACY_PHOTO_CONSENT_VERSION = "2026-11-v1";
export type PhotoConsent = { storage: true; share: boolean };
export function photoConsentKey(slug: string) {
  return `pq:photo-consent:${PHOTO_CONSENT_VERSION}:${encodeURIComponent(slug)}`;
}
export function parsePhotoConsent(raw: string | null): PhotoConsent | null {
  try {
    const value = JSON.parse(raw ?? "null");
    return value?.storage === true && typeof value.share === "boolean"
      ? { storage: true, share: value.share } : null;
  } catch { return null; }
}
// Legacy clients never opted into immediate publication. Keep them pending.
export function photoPublication(autoPublish: boolean, share: boolean, version: unknown, kind: "photo" | "video" = "photo") {
  const current = version === PHOTO_CONSENT_VERSION || (kind === "photo" && version === "2026-11-v2");
  return {
    status: autoPublish && share && current ? "approved" as const : "pending" as const,
    consent_version: current ? version as string : LEGACY_PHOTO_CONSENT_VERSION,
  };
}
