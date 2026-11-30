import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const consent = await import(`data:text/javascript;base64,${Buffer.from(ts.transpileModule(read("src/lib/presenca-photo-consent.ts"), {compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText).toString("base64")}`);
test("publication requires current explicit consent", () => {
  assert.equal(consent.photoPublication(true,true,consent.PHOTO_CONSENT_VERSION).status,"approved");
  assert.equal(consent.photoPublication(true,false,consent.PHOTO_CONSENT_VERSION).status,"pending");
  assert.equal(consent.photoPublication(true,true,"old").status,"pending");
});
test("consent storage is scoped by event", () => {
  assert.notEqual(consent.photoConsentKey("a"),consent.photoConsentKey("b"));
  assert.equal(consent.parsePhotoConsent('{"storage":true,"share":false}').share,false);
});
test("source guards for album and automatic publication", () => {
  const route=read("src/app/api/presenca-querida/public/photos/[slug]/route.ts");
  assert.ok(route.includes('settings.album_open ? { albumHref:'));
  assert.ok(route.includes('if (!settings.album_open)'));
  assert.ok(route.includes('.eq("status","approved").eq("share_allowed",true)'));
  assert.ok(route.includes('context.event.slug === "daniela-50-anos" || context.settings.auto_publish === true'));
});
