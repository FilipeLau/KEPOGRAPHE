// Operações sobre arquivos do Drive (criar, enviar, atualizar, renomear, lixeira).
// Só falam com a API: nada de tela nem de dados do app. `fetchFn` é injetável para testes.
import { fetchWithTimeout } from './http.js';
import { driveErrorFromResponse } from './errors.js';

const FILES = 'https://www.googleapis.com/drive/v3/files';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';

export const MIME_BY_EXT = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  txt: 'text/plain',
  md: 'text/markdown',
  rtf: 'application/rtf',
  odt: 'application/vnd.oasis.opendocument.text',
  pages: 'application/vnd.apple.pages'
};

export function fileExtension(name) {
  return (String(name || '').split('.').pop() || '').toLowerCase();
}

// Tipo do arquivo para enviar ao Drive. Navegadores às vezes classificam .pages como ZIP ou octet-stream;
// com forcePages o tipo Apple Pages é imposto para o Drive identificar o arquivo corretamente.
export function guessMime(file, { forcePages = false } = {}) {
  const ext = fileExtension(file.name);
  if (forcePages && ext === 'pages') return MIME_BY_EXT.pages;
  return file.type || MIME_BY_EXT[ext] || 'application/octet-stream';
}

const authHeader = (token) => ({ Authorization: `Bearer ${token}` });

// Cria um Google Doc vazio dentro da pasta.
export async function createGoogleDoc(token, { name, folderId }, { fetchFn = fetchWithTimeout } = {}) {
  const res = await fetchFn(`${FILES}?fields=id,name,webViewLink`, {
    method: 'POST',
    headers: { ...authHeader(token), 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, mimeType: 'application/vnd.google-apps.document', parents: [folderId] })
  });
  if (!res.ok) throw driveErrorFromResponse('Falha ao criar documento no Drive', res.status, await res.text(), 400);
  return res.json();
}

// Envia um arquivo novo para a pasta. Devolve { id, name, mimeType, url }.
export async function uploadFile(token, file, folderId, { fetchFn = fetchWithTimeout } = {}) {
  const mime = guessMime(file, { forcePages: true });
  const boundary = 'estante_' + Date.now().toString(36) + Math.random().toString(36).slice(2);
  const metadata = { name: file.name, parents: [folderId] };
  const body = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n`,
    `--${boundary}\r\nContent-Type: ${mime}\r\n\r\n`, file,
    `\r\n--${boundary}--`
  ]);
  const res = await fetchFn(`${UPLOAD}?uploadType=multipart&fields=id,name,webViewLink,mimeType`, {
    method: 'POST',
    headers: { ...authHeader(token), 'Content-Type': `multipart/related; boundary=${boundary}` },
    body
  });
  if (!res.ok) throw driveErrorFromResponse('Falha ao enviar o arquivo ao Drive', res.status, await res.text(), 160);
  const data = await res.json();
  return {
    id: data.id,
    name: data.name || file.name,
    mimeType: data.mimeType || mime,
    url: data.webViewLink || `https://drive.google.com/file/d/${data.id}/view`
  };
}

// Substitui o conteúdo de um arquivo existente.
export async function updateFileContent(token, fileId, blob, mime, { errorContext = 'Não foi possível atualizar o arquivo', fetchFn = fetchWithTimeout } = {}) {
  const res = await fetchFn(`${UPLOAD}/${encodeURIComponent(fileId)}?uploadType=media`, {
    method: 'PATCH',
    headers: { ...authHeader(token), 'Content-Type': mime },
    body: blob
  });
  if (!res.ok) throw driveErrorFromResponse(errorContext, res.status, await res.text().catch(() => ''), 140);
}

// Troca o nome do arquivo. Devolve true/false (falhar aqui não é grave: o conteúdo já foi atualizado).
export async function renameFile(token, fileId, name, { fetchFn = fetchWithTimeout } = {}) {
  const res = await fetchFn(`${FILES}/${encodeURIComponent(fileId)}`, {
    method: 'PATCH',
    headers: { ...authHeader(token), 'Content-Type': 'application/json' },
    body: JSON.stringify({ name })
  });
  return res.ok;
}

// Move para a lixeira do Drive (recuperável).
export async function trashFile(token, fileId, { fetchFn = fetchWithTimeout } = {}) {
  const res = await fetchFn(`${FILES}/${encodeURIComponent(fileId)}?fields=id,name,trashed`, {
    method: 'PATCH',
    headers: { ...authHeader(token), 'Content-Type': 'application/json' },
    body: JSON.stringify({ trashed: true })
  });
  if (!res.ok) {
    let detail = '';
    try { const data = await res.json(); detail = data?.error?.message || ''; } catch (_) { /* sem detalhes */ }
    throw new Error(`HTTP ${res.status}${detail ? `: ${detail}` : ''}`);
  }
  return res.json();
}
