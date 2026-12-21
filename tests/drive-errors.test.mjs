import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyDriveFailure, driveErrorFromResponse, isDriveQuotaError, DriveApiError } from '../src/drive/errors.js';

const quotaBody = JSON.stringify({ error: { code: 403, message: 'The user\'s Drive storage quota has been exceeded.', errors: [{ reason: 'storageQuotaExceeded' }] } });

test('403 com storageQuotaExceeded é Drive cheio', () => {
  assert.equal(classifyDriveFailure(403, quotaBody).kind, 'quota');
  assert.equal(isDriveQuotaError(driveErrorFromResponse('Falha ao enviar', 403, quotaBody)), true);
});

test('limite de requisições não é confundido com Drive cheio', () => {
  const body = JSON.stringify({ error: { errors: [{ reason: 'userRateLimitExceeded' }] } });
  assert.equal(classifyDriveFailure(403, body).kind, 'rate');
  assert.equal(classifyDriveFailure(429, '').kind, 'rate');
});

test('permissão, não encontrado e desconhecido', () => {
  assert.equal(classifyDriveFailure(401, '').kind, 'auth');
  assert.equal(classifyDriveFailure(404, 'x').kind, 'notFound');
  assert.equal(classifyDriveFailure(500, 'não é json').kind, 'unknown');
  assert.equal(classifyDriveFailure(403, '{"error":{"errors":[{"reason":"forbidden"}]}}').kind, 'unknown');
});

test('a mensagem mantém o formato antigo e corta o corpo', () => {
  const e = driveErrorFromResponse('Falha ao enviar o arquivo ao Drive', 500, 'x'.repeat(500), 160);
  assert.ok(e instanceof DriveApiError && e instanceof Error);
  assert.match(e.message, /^Falha ao enviar o arquivo ao Drive \(500\): x{160}$/);
});

test('erros comuns não são tratados como Drive cheio', () => {
  assert.equal(isDriveQuotaError(new Error('x')), false);
  assert.equal(isDriveQuotaError(null), false);
});
