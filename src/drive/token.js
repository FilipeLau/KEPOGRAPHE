// Token de acesso ao Google Drive (Google Identity Services). Fica só na memória da página.
let cache = { accessToken: null, expiresAt: 0 };

export function clearDriveToken() {
  cache = { accessToken: null, expiresAt: 0 };
}

export async function requestDriveAccessToken({ clientId, scope, loginHint = '' }) {
  const now = Date.now();
  if (cache.accessToken && now < cache.expiresAt - 60000) {
    return cache.accessToken;
  }

  if (!window.google || !window.google.accounts || !window.google.accounts.oauth2) {
    throw new Error('Google Identity Services ainda não carregou. Recarregue a página e tente novamente.');
  }

  return new Promise((resolve, reject) => {
    let settled = false;
    const tokenTimeout = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error('A autorização do Google não foi concluída. Verifique se a janela de autorização foi bloqueada e tente novamente.'));
    }, 45000);
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(tokenTimeout);
      fn(value);
    };
    const tokenClient = window.google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: scope,
      hint: loginHint,
      callback: (response) => {
        if (response && response.error) {
          finish(reject, new Error(response.error_description || response.error));
          return;
        }
        if (!response || !response.access_token) {
          finish(reject, new Error('Token do Google Drive não retornado.'));
          return;
        }
        const expiresInSec = Number(response.expires_in || 3600);
        cache = {
          accessToken: response.access_token,
          expiresAt: Date.now() + expiresInSec * 1000
        };
        finish(resolve, response.access_token);
      }
    });

    try {
      tokenClient.requestAccessToken({ prompt: cache.accessToken ? '' : 'consent' });
    } catch (error) {
      finish(reject, new Error(`Não foi possível iniciar a autorização do Google: ${error.message || error}`));
    }
  });
}
