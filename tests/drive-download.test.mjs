import test from 'node:test';
import assert from 'node:assert/strict';
import { planDriveDownload, downloadDriveFile, safeFileName } from '../src/drive/download.js';

test('arquivo comum é baixado como está', () => {
  const p = planDriveDownload('abc', 'Sermão da graça.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  assert.match(p.url, /files\/abc\?alt=media$/);
  assert.equal(p.filename, 'Sermão da graça.docx');
  assert.equal(p.exported, false);
});

test('Google Docs é exportado para DOCX com a extensão certa', () => {
  const p = planDriveDownload('d1', 'Meu esboço', 'application/vnd.google-apps.document');
  assert.match(p.url, /files\/d1\/export\?mimeType=application%2Fvnd\.openxmlformats-officedocument\.wordprocessingml\.document$/);
  assert.equal(p.filename, 'Meu esboço.docx');
  assert.equal(p.exported, true);
});

test('itens do Google sem exportação (pasta, formulário) viram erro claro', () => {
  assert.match(planDriveDownload('f', 'Pasta', 'application/vnd.google-apps.folder').error, /Google Drive/);
});

test('nomes de arquivo ficam seguros', () => {
  assert.equal(safeFileName('a/b:c*.txt'), 'a_b_c_.txt');
  assert.equal(safeFileName('   '), 'documento');
});

test('downloadDriveFile consulta metadados e depois o conteúdo', async () => {
  const calls = [];
  const fetchFn = async (url, opts) => {
    calls.push([url, opts.headers.Authorization]);
    if (url.includes('fields=name,mimeType')) return { ok: true, json: async () => ({ name: 'Esboço', mimeType: 'application/vnd.google-apps.document' }) };
    return { ok: true, blob: async () => 'BLOB' };
  };
  const out = await downloadDriveFile('tok', 'd1', { fetchFn, onFailure: async () => new Error('x') });
  assert.equal(out.filename, 'Esboço.docx');
  assert.equal(out.blob, 'BLOB');
  assert.equal(calls.length, 2);
  assert.ok(calls.every(([, a]) => a === 'Bearer tok'));
});

test('falha no download usa o tratador de erro recebido', async () => {
  const fetchFn = async () => ({ ok: false, status: 403 });
  await assert.rejects(
    downloadDriveFile('t', 'x', { fetchFn, onFailure: async (ctx, res) => new Error(`${ctx} ${res.status}`) }),
    /localizar o documento no Drive 403/
  );
});
