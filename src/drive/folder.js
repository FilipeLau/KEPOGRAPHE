// Pasta do app no Drive: reaproveita a pasta já salva ou criada antes e só cria uma nova se não existir nenhuma.
import { fetchWithTimeout } from './http.js';
import { driveErrorFromResponse } from './errors.js';

const FILES = 'https://www.googleapis.com/drive/v3/files';
const FOLDER_MIME = 'application/vnd.google-apps.folder';

// savedFolderId: pasta guardada no cadastro do usuário (se houver).
// onFolderResolved(id): chamado quando a pasta é encontrada pelo nome ou criada, para o app guardar o id.
export async function getOrCreateAppFolder(token, { folderName, savedFolderId = null, onFolderResolved = async () => {}, fetchFn = fetchWithTimeout }) {
  const headers = { Authorization: `Bearer ${token}` };

  if (savedFolderId) {
    const checkRes = await fetchFn(`${FILES}/${encodeURIComponent(savedFolderId)}?fields=id,trashed`, { headers });
    if (checkRes.ok) {
      const checkData = await checkRes.json();
      if (!checkData.trashed && checkData.id) return checkData.id;
    }
  }

  // Sem id salvo: procura uma pasta já criada pelo app antes de criar outra.
  try {
    const safeName = folderName.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    const q = `name='${safeName}' and mimeType='${FOLDER_MIME}' and trashed=false`;
    const findRes = await fetchFn(`${FILES}?q=${encodeURIComponent(q)}&fields=files(id)&pageSize=1`, { headers });
    if (findRes.ok) {
      const found = await findRes.json();
      if (found.files && found.files.length > 0) {
        await onFolderResolved(found.files[0].id);
        return found.files[0].id;
      }
    }
  } catch (err) {
    console.error('Não foi possível confirmar se a pasta da Estante já existe no Drive:', err);
    throw new Error('Não foi possível verificar a pasta da Estante no Google Drive. Para evitar criar pastas duplicadas, a operação foi interrompida. Tente novamente em instantes.');
  }

  const createRes = await fetchFn(`${FILES}?fields=id,name`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: folderName, mimeType: FOLDER_MIME })
  });
  if (!createRes.ok) {
    throw driveErrorFromResponse('Não foi possível criar a pasta no Drive', createRes.status, await createRes.text(), 400);
  }
  const folderData = await createRes.json();
  await onFolderResolved(folderData.id);
  return folderData.id;
}
