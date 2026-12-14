import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { runInNewContext } from "node:vm";

// Usa TypeScript já incluído nas devDependencies do projeto.
const require = createRequire(import.meta.url);
const ts = require("typescript");
const source = readFileSync(join(process.cwd(),"src/lib/caixa-claro-v2-period.ts"),"utf8");
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const cjsModule = {exports:{}};
runInNewContext(js, {module: cjsModule, exports: cjsModule.exports, Date, Intl});
const {getPeriodBounds,inBounds,transactionDay,futureDate} = cjsModule.exports;

test("períodos para mês de dezembro e virada de ano", () => {
  const now = new Date(2026,11,13,12);
  assert.deepEqual(JSON.parse(JSON.stringify(getPeriodBounds("current","","",now))),{from:"2026-12-01",to:"2026-12-31"});
  assert.deepEqual(JSON.parse(JSON.stringify(getPeriodBounds("previous","","",now))),{from:"2026-11-01",to:"2026-11-30"});
  assert.deepEqual(JSON.parse(JSON.stringify(getPeriodBounds("last3","","",now))),{from:"2026-10-01",to:"2026-12-13"});
  assert.deepEqual(JSON.parse(JSON.stringify(getPeriodBounds("last12","","",now))),{from:"2026-01-01",to:"2026-12-13"});
});

test("limites, fuso Brasil e personalização", () => {
  const bounds={from:"2026-12-01",to:"2026-12-13"};
  assert.equal(inBounds("2026-12-13",bounds),true);
  assert.equal(inBounds("2026-12-14",bounds),false);
  assert.equal(transactionDay("2026-12-14T01:00:00Z"),"2026-12-13");
  const custom=getPeriodBounds("custom","2026-03-07","2026-07-31");
  assert.equal(custom.from,"2026-03-07");assert.equal(custom.to,"2026-07-31");
  assert.equal(futureDate(0,new Date(2026,11,13,12)),"2026-12-13");
});
