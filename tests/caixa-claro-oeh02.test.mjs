import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { extractAccountHints, holderMatches } from "../src/lib/caixa-claro-account-identity.ts";

const read = (path) => readFileSync(fileURLToPath(new URL(`../${path}`, import.meta.url)), "utf8");

test("OeH02: nome do titular normalizado e correspondência exata", () => {
  assert.equal(holderMatches("Márcio Alexandre Silva", "MARCIO  ALEXANDRE SILVA"), true);
  assert.equal(holderMatches("Maria Ana Ruiz", "Maria Ana Sousa"), false);
  assert.equal(holderMatches(null, "Maria Ana Ruiz"), false);
  assert.equal(holderMatches("Maria Ana Ruiz", null), false);
});

test("OeH02: TXT sugere instituição, titular e somente os quatro últimos dígitos", () => {
  const hints = extractAccountHints("Banco: BTG Pactual\nTitular: Ana Maria Ruiz\nConta: 0000001234\nCartão: 4380000012349999");
  assert.deepEqual(hints, { institution: "BTG Pactual", holderName: "Ana Maria Ruiz", accountSuffix: "1234", cardSuffix: "9999" });
});

test("OeH02: landing mantém três cartões e texto do rodapé exato", () => {
  const code = read("src/components/caixa-claro/caixa-claro-landing.tsx");
  assert.match(code, /title: "Suas finanças em um só lugar"/);
  assert.match(code, /As projeções dependem da qualidade dos dados\. O Caixa Claro não movimenta dinheiro\./);
  assert.doesNotMatch(code, /e o acesso aos dados financeiros exige autorização\./);
  assert.ok(code.indexOf("Quero cadastrar") < code.indexOf("Somente títulos e chamada"));
});

test("OeH02: modal é centralizado no celular e Fechar ganha fundo destacado", () => {
  const code = read("src/components/caixa-claro/caixa-claro-modal.tsx");
  assert.match(code, /items-center justify-center/);
  assert.match(code, /bg-\[#07503c\]/);
  assert.match(code, /aria-label="Fechar"/);
});

test("OeH02: cabeçalho autenticado sem identificação da família e sem navegação antiga", () => {
  const code = read("src/components/caixa-claro/caixa-claro-header.tsx");
  for (const text of ["Olá, {memberName}", "Sair", "Desenvolvido por", "Clique no logo e nos conheça"]) assert.ok(code.includes(text));
  assert.doesNotMatch(code, /\{familyName\}|onHome|onHelp|onAccess/);
});

test("OeH02: cadastro assistido e importação condicionada ao titular e à ausência de sobreposição", () => {
  const code = read("src/components/caixa-claro/caixa-claro-dashboard.tsx");
  for (const token of ["readAccountEvidence", "reviewedEvidence", "holderMatches", "holder_name", "overlap", "Extratos sobrepostos"]) assert.ok(code.includes(token), `Falta ${token}`);
});

test("OeH02: migration apenas aditiva e sem exclusões de registros", () => {
  const code = read("supabase/migrations/20261217195000_caixa_claro_account_identity_v2.sql");
  assert.match(code, /ALTER TABLE public\.cc_accounts ADD COLUMN IF NOT EXISTS holder_name/);
  assert.doesNotMatch(code, /\b(?:DELETE FROM|TRUNCATE TABLE|DROP TABLE)\b/i);
});
