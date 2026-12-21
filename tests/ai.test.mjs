import test from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k)
};

const { prepareTextForCataloging } = await import('../src/ai/prepare.js');
const { heuristicLocalCataloger } = await import('../src/ai/heuristic.js');
const { callGeminiCataloger, GEMINI_MODEL } = await import('../src/ai/gemini.js');
const { getGeminiApiKey, hasGeminiApiKey, saveGeminiApiKey, clearGeminiApiKey } = await import('../src/ai/api-key.js');
const { GEMINI_API_KEY_STORAGE } = await import('../src/config.js');

test('texto curto passa inteiro, sem retornos de carro', () => {
  assert.equal(prepareTextForCataloging('  linha 1\r\nlinha 2  '), 'linha 1\nlinha 2');
  assert.equal(prepareTextForCataloging(null), '');
});

test('texto longo vira amostras do início, do meio e do fim', () => {
  const long = 'A'.repeat(20000) + 'M'.repeat(20000) + 'Z'.repeat(20000);
  const out = prepareTextForCataloging(long);
  assert.match(out, /=== INÍCIO DO DOCUMENTO ===/);
  assert.match(out, /=== DESENVOLVIMENTO \(TRECHO CENTRAL\) ===/);
  assert.match(out, /=== FINAL E CONCLUSÃO DO DOCUMENTO ===/);
  assert.ok(out.length < 31000);
  assert.ok(out.includes('M') && out.includes('Z') && out.includes('A'));
});

test('catalogador local: título, passagem, série e temas', () => {
  const text = [
    '# A graça que nos alcança',
    'Série: Cartas da Prisão',
    'Texto base: Efésios 2:8-10',
    'A graça de Deus nos alcança. Pela graça somos salvos, e a graça produz fé e amor pelo próximo, e o perdão nos liberta.',
    'Somos salvos pela graça mediante a fé, e a salvação é um presente de Deus para quem confia nele.'
  ].join('\n');
  const r = heuristicLocalCataloger(text);
  assert.equal(r.title, 'A graça que nos alcança');
  assert.match(r.scripture, /Efésios\s*2:8-10/);
  assert.equal(r.series, 'Cartas da Prisão');
  assert.ok(r.tags.includes('Graça'));
  assert.ok(r.tags.length >= 1 && r.tags.length <= 3);
  assert.ok(r.summary.length > 0);
});

test('catalogador local: texto sem pistas usa os valores padrão', () => {
  const r = heuristicLocalCataloger('xyz');
  assert.equal(r.title, 'xyz');
  assert.equal(r.scripture, '');
  assert.deepEqual(r.tags, ['Palavra']);
  assert.match(r.summary, /Resumo não gerado automaticamente/);
  assert.equal(heuristicLocalCataloger('').title, 'Sermão sem Título');
});

test('Gemini: monta a chamada, usa o modelo e devolve o JSON', async () => {
  let call;
  const fetchFn = async (url, opts) => {
    call = { url, opts };
    return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: '{"title":"T","scripture":"Jo 3:16","tags":["Fé"],"summary":"S"}' }] } }] }) };
  };
  const out = await callGeminiCataloger('chave com espaço', 'texto do sermão', { fetchFn });
  assert.deepEqual(out, { title: 'T', scripture: 'Jo 3:16', tags: ['Fé'], summary: 'S' });
  assert.ok(call.url.includes(`models/${GEMINI_MODEL}:generateContent`));
  assert.ok(call.url.endsWith('key=chave%20com%20espa%C3%A7o'));
  const payload = JSON.parse(call.opts.body);
  assert.equal(payload.generationConfig.responseMimeType, 'application/json');
  assert.deepEqual(payload.generationConfig.responseSchema.required, ['title', 'scripture', 'tags', 'summary']);
  assert.ok(payload.contents[0].parts[0].text.includes('texto do sermão'));
});

test('Gemini: erro HTTP e resposta vazia', async () => {
  await assert.rejects(callGeminiCataloger('k', 't', { fetchFn: async () => ({ ok: false, status: 429 }) }), /^Error: HTTP 429$/);
  await assert.rejects(callGeminiCataloger('k', 't', { fetchFn: async () => ({ ok: true, json: async () => ({}) }) }), /Resposta vazia do Gemini/);
});

test('chave do Gemini: salvar, ler e remover (mesma chave de armazenamento da v26)', () => {
  assert.equal(hasGeminiApiKey(), false);
  saveGeminiApiKey('abc');
  assert.equal(getGeminiApiKey(), 'abc');
  assert.equal(store.get(GEMINI_API_KEY_STORAGE), 'abc');
  assert.equal(hasGeminiApiKey(), true);
  clearGeminiApiKey();
  assert.equal(getGeminiApiKey(), '');
});
