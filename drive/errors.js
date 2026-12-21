// Erros da API do Google Drive. Funções puras (sem DOM e sem rede).

export class DriveApiError extends Error {
  constructor(message, { status = 0, reason = '', kind = 'unknown' } = {}) {
    super(message);
    this.name = 'DriveApiError';
    this.status = status;
    this.reason = reason;
    this.kind = kind;
  }
}

// kind: 'quota' (Drive cheio) | 'rate' (muitas requisições) | 'auth' (sem permissão/sessão)
//       | 'notFound' | 'unknown'
export function classifyDriveFailure(status, bodyText = '') {
  let reason = '';
  try {
    const parsed = JSON.parse(bodyText);
    reason = parsed?.error?.errors?.[0]?.reason || parsed?.error?.status || '';
  } catch (err) {
    /* corpo que não é JSON: segue só com o status */
  }

  if (reason === 'storageQuotaExceeded') return { kind: 'quota', reason };
  if (['rateLimitExceeded', 'userRateLimitExceeded', 'dailyLimitExceeded', 'RESOURCE_EXHAUSTED'].includes(reason) || status === 429) {
    return { kind: 'rate', reason };
  }
  if (status === 401 || reason === 'authError' || reason === 'insufficientPermissions') return { kind: 'auth', reason };
  if (status === 404) return { kind: 'notFound', reason };
  return { kind: 'unknown', reason };
}

// Mantém o formato de mensagem antigo ("<contexto> (<status>): <corpo>") e acrescenta a classificação.
export function driveErrorFromResponse(context, status, bodyText = '', maxBody = 160) {
  const { kind, reason } = classifyDriveFailure(status, bodyText);
  const detail = bodyText ? `: ${String(bodyText).slice(0, maxBody)}` : '';
  return new DriveApiError(`${context} (${status})${detail}`, { status, reason, kind });
}

export function isDriveQuotaError(error) {
  return Boolean(error) && error.kind === 'quota';
}

export const DRIVE_STORAGE_URL = 'https://one.google.com/storage';
