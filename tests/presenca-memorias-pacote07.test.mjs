import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  clampTransform, fitMedia, INITIAL_TRANSFORM, isDoubleTap, MAX_ZOOM,
  midpoint, nextMemoryIndex, swipeDirection, zoomTransform,
} from "../src/lib/presenca-viewer-gestures.ts";

const view = { width: 360, height: 640 };
const landscape = { width: 2400, height: 1200 };
const portrait = { width: 1200, height: 2400 };
const center = { x: 0, y: 0 };
const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("fit conserves aspect ratio for portrait, landscape and rotation", () => {
  assert.deepEqual(fitMedia(view, landscape), { width: 360, height: 180 });
  assert.deepEqual(fitMedia(view, portrait), { width: 320, height: 640 });
  assert.deepEqual(fitMedia({ width: 640, height: 360 }, portrait), { width: 180, height: 360 });
  assert.deepEqual(fitMedia({ width: 0, height: 0 }, landscape), { width: 0, height: 0 });
});

test("zoom stays between 100% and 400% and resetting centres the media", () => {
  const upper = zoomTransform(INITIAL_TRANSFORM, 10, center, center, view, portrait);
  assert.equal(upper.scale, MAX_ZOOM);
  assert.deepEqual(zoomTransform(upper, 0.1, center, center, view, portrait), INITIAL_TRANSFORM);
  assert.deepEqual(clampTransform({ scale: 1, x: 50, y: -20 }, view, portrait), INITIAL_TRANSFORM);
});

test("panning is constrained to the visible media and letterbox", () => {
  assert.deepEqual(clampTransform({ scale: 2, x: 1000, y: -1000 }, view, landscape), { scale: 2, x: 180, y: 0 });
  assert.deepEqual(clampTransform({ scale: 2, x: -1000, y: 1000 }, view, portrait), { scale: 2, x: -140, y: 320 });
});

test("pinch zoom anchors the focal point and supports simultaneous pan", () => {
  const a = { x: -20, y: -40 };
  const b = { x: 40, y: 0 };
  assert.deepEqual(midpoint(a, b), { x: 10, y: -20 });
  const zoom = zoomTransform(INITIAL_TRANSFORM, 2, { x: 25, y: 40 }, { x: 35, y: 55 }, view, portrait);
  assert.deepEqual(zoom, { scale: 2, x: -15, y: -25 });
  const moved = zoomTransform(zoom, 2, center, { x: 10, y: 20 }, view, portrait);
  assert.deepEqual(moved, { scale: 2, x: -5, y: -5 });
});

test("horizontal swipe only navigates at 100%, never after pinch or vertical drag", () => {
  assert.equal(swipeDirection(center, { x: -80, y: 8 }, 1, false), 1);
  assert.equal(swipeDirection(center, { x: 80, y: 8 }, 1, false), -1);
  assert.equal(swipeDirection(center, { x: 45, y: 0 }, 1, false), 0);
  assert.equal(swipeDirection(center, { x: 80, y: 70 }, 1, false), 0);
  assert.equal(swipeDirection(center, { x: 100, y: 0 }, 2, false), 0);
  assert.equal(swipeDirection(center, { x: 100, y: 0 }, 1, true), 0);
});

test("double tap time and distance guards avoid accidental zoom", () => {
  const previous = { point: center, time: 1000 };
  assert.equal(isDoubleTap(previous, { x: 12, y: 8 }, 1200), true);
  assert.equal(isDoubleTap(previous, { x: 29, y: 0 }, 1100), false);
  assert.equal(isDoubleTap(previous, center, 1321), false);
  assert.equal(isDoubleTap(previous, center, 999), false);
  assert.equal(isDoubleTap(null, center, 1200), false);
});

test("navigation stays within current page, including a single memory and empty list", () => {
  assert.equal(nextMemoryIndex(3, 0, -1), 0);
  assert.equal(nextMemoryIndex(3, 0, 1), 1);
  assert.equal(nextMemoryIndex(3, 2, 1), 2);
  assert.equal(nextMemoryIndex(1, 0, 1), 0);
  assert.equal(nextMemoryIndex(0, 0, 1), -1);
  assert.equal(nextMemoryIndex(3, -1, 1), -1);
});

test("both existing galleries use one viewer scoped to the current page and signed URL", () => {
  const publicPage = read("src/components/presenca-photo-public.tsx");
  const adminPage = read("src/app/solucoes/presenca-querida/cliente/memorias/page.tsx");
  const preview = read("src/components/presenca-memory-preview.tsx");
  const viewer = read("src/components/presenca-memory-viewer.tsx");
  assert.ok(publicPage.includes("<PresencaMemoryGallery key={page} items={data.photos ?? []}>"));
  assert.ok(adminPage.includes("<PresencaMemoryGallery key={page} items={data.photos}>"));
  for (const page of [publicPage, adminPage]) assert.ok(page.includes("<PresencaMemoryPreview id={p.id} url={p.url}"));
  assert.ok(preview.includes("items.filter(item => Boolean(item.url))"));
  assert.ok(viewer.includes("key={item.id}"));
  assert.ok(viewer.includes("dialog.showModal()"));
  assert.ok(viewer.includes("controls={!videoZoom}"));
  assert.ok(viewer.includes('referrerPolicy: "no-referrer"'));
  assert.ok(!viewer.includes("localStorage"));
  assert.ok(!viewer.includes("/api/"));
  assert.ok(adminPage.includes('action:"hide"'));
  assert.ok(adminPage.includes('action:"delete"'));
  assert.ok(adminPage.includes('auto_publish:e.target.checked'));
});
