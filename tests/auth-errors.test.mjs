import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = { location: { hostname: 'exemplo.github.io' } };
const { describeAuthError, getCurrentDomain } = await import('../src/auth-errors.js');

test('domínio não autorizado mostra o domínio e a caixa de cópia', () => {
  const r = describeAuthError({ code: 'auth/unauthorized-domain' }, 'filipelau.github.io');
  assert.equal(r.showDomainBox, true);
  assert.equal(r.isHtml, true);
  assert.match(r.message, /filipelau\.github\.io/);
});

test('pop-up bloqueado e janela fechada têm títulos próprios', () => {
  assert.match(describeAuthError({ code: 'auth/popup-blocked' }, 'x.com').title, /Pop-up/);
  assert.match(describeAuthError({ code: 'auth/popup-closed-by-user' }).title, /fechada/);
});

test('provedor desativado orienta o caminho no console', () => {
  assert.match(describeAuthError({ code: 'auth/operation-not-allowed' }).message, /Sign-in method/);
});

test('erro desconhecido usa a mensagem original ou uma padrão', () => {
  assert.equal(describeAuthError({ code: 'x', message: 'falha' }).message, 'falha');
  assert.match(describeAuthError({}).message, /Não foi possível/);
  assert.equal(describeAuthError(null).showDomainBox, false);
});

test('getCurrentDomain usa o hostname da página', () => {
  assert.equal(getCurrentDomain(), 'exemplo.github.io');
});
