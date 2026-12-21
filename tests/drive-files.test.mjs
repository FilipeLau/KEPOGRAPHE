import test from 'node:test';
import assert from 'node:assert/strict';
import { guessMime, uploadFile, updateFileContent, renameFile, trashFile, createGoogleDoc } from '../src/drive/files.js';
import { getOrCreateAppFolder } from '../src/drive/folder.js';
import { isDriveQuotaError } from '../src/drive/errors.js';

const ok = (data) => ({ ok: true, status: 200, json: async () => data, text: async () => JSON.stringify(data) });
const fail = (status, body = '') => ({ ok: false, status, text: async () => body, json: async () => JSON.parse(body || '{}') });
const quotaBody = JSON.stringify({ error: { errors: [{ reason: 'storageQuotaExceeded' }] } });

test('guessMime respeita o tipo do navegador e força Pages só quando pedido', () => {
  const pages = new File(['x'], 'sermao.pages', { type: 'application/zip' });
  assert.equal(guessMime(pages), 'application/zip');
  assert.equal(guessMime(pages, { forcePages: true }), 'application/vnd.apple.pages');
  assert.equal(guessMime(new File(['x'], 'a.md')), 'text/markdown');
  assert.equal(guessMime(new File(['x'], 'a.xyz')), 'application/octet-stream');
});

test('uploadFile envia multipart para a pasta e devolve os dados do arquivo', async () => {
  let call;
  const fetchFn = async (url, opts) => { call = { url, opts }; return ok({ id: 'F1', name: 'a.txt', webViewLink: 'https://drive/x' }); };
  const out = await uploadFile('tok', new File(['olá'], 'a.txt', { type: 'text/plain' }), 'PASTA', { fetchFn });
  assert.match(call.url, /upload\/drive\/v3\/files\?uploadType=multipart/);
  assert.equal(call.opts.headers.Authorization, 'Bearer tok');
  assert.match(call.opts.headers['Content-Type'], /^multipart\/related; boundary=/);
  assert.match(await call.opts.body.text(), /"parents":\["PASTA"\]/);
  assert.deepEqual(out, { id: 'F1', name: 'a.txt', mimeType: 'text/plain', url: 'https://drive/x' });
});

test('uploadFile com Drive cheio lança erro reconhecível', async () => {
  const fetchFn = async () => fail(403, quotaBody);
  await assert.rejects(uploadFile('t', new File(['x'], 'a.txt'), 'P', { fetchFn }), (e) => isDriveQuotaError(e) && /Falha ao enviar o arquivo ao Drive \(403\)/.test(e.message));
});

test('createGoogleDoc, updateFileContent e renameFile', async () => {
  const calls = [];
  const fetchFn = async (url, opts) => { calls.push([opts.method, url]); return ok({ id: 'D', webViewLink: 'w' }); };
  assert.equal((await createGoogleDoc('t', { name: 'Doc', folderId: 'P' }, { fetchFn })).id, 'D');
  await updateFileContent('t', 'X', new Blob(['a']), 'text/plain', { fetchFn });
  assert.equal(await renameFile('t', 'X', 'novo.txt', { fetchFn }), true);
  assert.deepEqual(calls.map((c) => c[0]), ['POST', 'PATCH', 'PATCH']);
  await assert.rejects(updateFileContent('t', 'X', new Blob(['a']), 'text/plain', { errorContext: 'Falhou', fetchFn: async () => fail(403, quotaBody) }), (e) => isDriveQuotaError(e) && e.message.startsWith('Falhou (403)'));
  assert.equal(await renameFile('t', 'X', 'n', { fetchFn: async () => fail(500) }), false);
});

test('trashFile mantém o formato "HTTP <status>: <detalhe>"', async () => {
  await trashFile('t', 'X', { fetchFn: async () => ok({ id: 'X', trashed: true }) });
  await assert.rejects(trashFile('t', 'X', { fetchFn: async () => fail(403, JSON.stringify({ error: { message: 'sem permissão' } })) }), /^Error: HTTP 403: sem permissão$/);
  await assert.rejects(trashFile('t', 'X', { fetchFn: async () => fail(500) }), /^Error: HTTP 500$/);
});

test('pasta: usa a salva, senão procura pelo nome, senão cria; guarda o id quando encontra ou cria', async () => {
  const saved = [];
  const base = { folderName: 'Estante de Sermões', onFolderResolved: async (id) => saved.push(id) };

  // pasta salva válida: não consulta mais nada
  let n = 0;
  assert.equal(await getOrCreateAppFolder('t', { ...base, savedFolderId: 'S', fetchFn: async () => { n++; return ok({ id: 'S', trashed: false }); } }), 'S');
  assert.equal(n, 1); assert.deepEqual(saved, []);

  // pasta salva na lixeira: procura pelo nome e guarda o id achado
  const f1 = async (url) => url.includes('?q=') ? ok({ files: [{ id: 'ACHADA' }] }) : ok({ id: 'S', trashed: true });
  assert.equal(await getOrCreateAppFolder('t', { ...base, savedFolderId: 'S', fetchFn: f1 }), 'ACHADA');
  assert.deepEqual(saved, ['ACHADA']);

  // não existe: cria
  const f2 = async (url, o) => o && o.method === 'POST' ? ok({ id: 'NOVA' }) : ok({ files: [] });
  assert.equal(await getOrCreateAppFolder('t', { ...base, fetchFn: f2 }), 'NOVA');
  assert.deepEqual(saved, ['ACHADA', 'NOVA']);
});

test('pasta: falha na busca interrompe (evita pasta duplicada) e Drive cheio ao criar é reconhecido', async () => {
  const base = { folderName: 'X', onFolderResolved: async () => {} };
  await assert.rejects(getOrCreateAppFolder('t', { ...base, fetchFn: async () => { throw new Error('rede'); } }), /evitar criar pastas duplicadas/);
  const f = async (url, o) => o && o.method === 'POST' ? fail(403, quotaBody) : ok({ files: [] });
  await assert.rejects(getOrCreateAppFolder('t', { ...base, fetchFn: f }), (e) => isDriveQuotaError(e));
});

test('nome com apóstrofo é escapado na busca', async () => {
  let q = '';
  await getOrCreateAppFolder('t', { folderName: "Pastor d'Ana", fetchFn: async (url, o) => { if (o && o.method === 'POST') return ok({ id: 'N' }); q = decodeURIComponent(url); return ok({ files: [] }); } });
  assert.match(q, /name='Pastor d\\'Ana'/);
});
