import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const source = readFileSync(
  fileURLToPath(new URL('../src/components/caixa-claro/caixa-claro-landing.tsx', import.meta.url)),
  'utf8',
);

test('a vitrine Caixa Claro possui os três tópicos da referência RMC', () => {
  for (const title of ['Por que usar', 'Como funciona', 'Suas finanças em um só lugar']) {
    assert.ok(source.includes(`title: "${title}"`), `Faltou: ${title}`);
  }
  assert.equal((source.match(/title: "/g) ?? []).length, 3);
});

test('descrições dos tópicos não são renderizadas nos cartões públicos', () => {
  assert.match(source, /\{item\.title\}/);
  assert.match(source, /Toque para ver/);
  assert.doesNotMatch(source, /\{item\.description\}/);
  assert.match(source, /\{selectedTopic\?\.details/);
});

test('Cadastrar abre orientação por convite, sem autoinscrição pública', () => {
  assert.match(source, /onClick=\{\(\) => setModalView\("cadastro"\)\}/);
  assert.match(source, /Cadastro.*convite|cadastro.*convite/i);
  assert.match(source, /CAIXA_CLARO_LOGIN/);
  assert.doesNotMatch(source, /auth\.signUp\(/);
});

test('header contém identidade Caixa Claro e crédito Automação Extrema', () => {
  assert.match(source, /\/caixa-claro\/logo-caixa-claro\.svg/);
  assert.match(source, /\/ae-logo-horizontal\.png/);
  assert.match(source, /Desenvolvido por/);
  assert.match(source, /Cadastrar/);
  assert.match(source, /Entrar/);
});
