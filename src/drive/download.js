// Download de documentos do Drive. A parte de decisão (o que baixar e como) é pura e testável.
const GOOGLE_EXPORTS = {
  'application/vnd.google-apps.document': { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', ext: 'docx' },
  'application/vnd.google-apps.spreadsheet': { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ext: 'xlsx' },
  'application/vnd.google-apps.presentation': { mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', ext: 'pptx' }
};

const API = 'https://www.googleapis.com/drive/v3/files';

export function safeFileName(name) {
  const clean = String(name || 'documento').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim();
  return clean || 'documento';
}

// Dado o nome e o tipo do arquivo no Drive, diz a URL certa e o nome final.
// Arquivos nativos do Google (Docs, Planilhas, Apresentações) são exportados para o formato do Office;
// os demais são baixados como estão.
export function planDriveDownload(fileId, name, mimeType) {
  const id = encodeURIComponent(fileId);
  const exp = GOOGLE_EXPORTS[mimeType];
  if (exp) {
    const base = safeFileName(name).replace(/\.[^.]+$/, '');
    return { url: `${API}/${id}/export?mimeType=${encodeURIComponent(exp.mime)}`, filename: `${base}.${exp.ext}`, exported: true };
  }
  if (String(mimeType || '').startsWith('application/vnd.google-apps.')) {
    return { error: 'Este tipo de item do Google não pode ser baixado diretamente. Abra no Google Drive.' };
  }
  return { url: `${API}/${id}?alt=media`, filename: safeFileName(name), exported: false };
}

// Baixa o arquivo para a memória. `fetchFn` é injetável para testes; `onFailure` transforma respostas com erro em exceções.
export async function downloadDriveFile(token, fileId, { fetchFn = fetch, onFailure } = {}) {
  const auth = { headers: { Authorization: `Bearer ${token}` } };
  const metaRes = await fetchFn(`${API}/${encodeURIComponent(fileId)}?fields=name,mimeType`, auth);
  if (!metaRes.ok) throw await onFailure('Não foi possível localizar o documento no Drive', metaRes);
  const meta = await metaRes.json();

  const plan = planDriveDownload(fileId, meta.name, meta.mimeType);
  if (plan.error) throw new Error(plan.error);

  const res = await fetchFn(plan.url, auth);
  if (!res.ok) throw await onFailure('Falha ao baixar o documento do Drive', res);
  return { blob: await res.blob(), filename: plan.filename };
}

// Entrega o arquivo ao usuário (janela de "salvar" do navegador).
export function saveBlobAs(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
