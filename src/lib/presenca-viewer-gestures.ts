// Geometry in viewport-relative CSS pixels, measured from the viewport centre.
export type Point = { x: number; y: number };
export type Size = { width: number; height: number };
export type ViewerTransform = Point & { scale: number };

export const MIN_ZOOM = 1;
export const MAX_ZOOM = 4;
export const INITIAL_TRANSFORM: ViewerTransform = { x: 0, y: 0, scale: MIN_ZOOM };

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function fitMedia(viewport: Size, media: Size): Size {
  if (viewport.width <= 0 || viewport.height <= 0) return { width: 0, height: 0 };
  if (media.width <= 0 || media.height <= 0) return viewport;
  const ratio = Math.min(viewport.width / media.width, viewport.height / media.height);
  return { width: media.width * ratio, height: media.height * ratio };
}

export function clampTransform(value: ViewerTransform, viewport: Size, media: Size): ViewerTransform {
  const scale = clamp(value.scale, MIN_ZOOM, MAX_ZOOM);
  if (scale === MIN_ZOOM) return { ...INITIAL_TRANSFORM };
  const fitted = fitMedia(viewport, media);
  const maxX = Math.max(0, (fitted.width * scale - viewport.width) / 2);
  const maxY = Math.max(0, (fitted.height * scale - viewport.height) / 2);
  return { scale, x: maxX > 0 ? clamp(value.x, -maxX, maxX) : 0, y: maxY > 0 ? clamp(value.y, -maxY, maxY) : 0 };
}

// Preserve the point under the gesture centre, then constrain empty margins.
// The two centres can differ when both fingers move together.
export function zoomTransform(
  previous: ViewerTransform,
  targetScale: number,
  from: Point,
  to: Point,
  viewport: Size,
  media: Size,
): ViewerTransform {
  const scale = clamp(targetScale, MIN_ZOOM, MAX_ZOOM);
  const ratio = scale / previous.scale;
  return clampTransform({
    scale,
    x: to.x - (from.x - previous.x) * ratio,
    y: to.y - (from.y - previous.y) * ratio,
  }, viewport, media);
}

export function midpoint(a: Point, b: Point): Point {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

export function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

// No navigation while panning an enlarged memory or after a pinch.
export function swipeDirection(start: Point, end: Point, scale: number, pinched: boolean): -1 | 0 | 1 {
  if (scale > MIN_ZOOM || pinched) return 0;
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  if (Math.abs(dx) < 55 || Math.abs(dx) < Math.abs(dy) * 1.4) return 0;
  return dx < 0 ? 1 : -1;
}

export function isDoubleTap(previous: { point: Point; time: number } | null, point: Point, time: number): boolean {
  return previous !== null && time >= previous.time && time - previous.time <= 320 && distance(previous.point, point) <= 28;
}

export function nextMemoryIndex(length: number, index: number, direction: -1 | 1): number {
  if (length <= 0 || index < 0 || index >= length) return -1;
  return clamp(index + direction, 0, length - 1);
}
