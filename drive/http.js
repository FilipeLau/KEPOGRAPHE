// fetch com prazo máximo (o tempo só para quando o corpo da resposta é lido por inteiro).
export async function fetchWithTimeout(url, options = {}, timeoutMs = 45000) {
  const controller = new AbortController();
  const externalSignal = options.signal;
  let timedOut = false;
  let timerFinished = false;
  let timeoutId;
  const clearTimer = () => { if (!timerFinished) { timerFinished = true; clearTimeout(timeoutId); } };
  const onExternalAbort = () => controller.abort(externalSignal.reason);
  if (externalSignal) {
    if (externalSignal.aborted) controller.abort(externalSignal.reason);
    else externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }
  timeoutId = setTimeout(() => {
    timedOut = true;
    controller.abort(new DOMException('Tempo limite excedido', 'TimeoutError'));
  }, timeoutMs);
  const timeoutError = () => new Error(`O serviço externo não concluiu a operação em ${Math.round(timeoutMs / 1000)} segundos. A espera foi interrompida. Confira o estado do arquivo no Drive antes de repetir a ação.`);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    // O prazo permanece ativo até o corpo ser integralmente lido (json/text/blob etc.).
    const bodyMethods = ['json', 'text', 'blob', 'arrayBuffer', 'formData'];
    for (const method of bodyMethods) {
      const original = response[method]?.bind(response);
      if (!original) continue;
      response[method] = async (...args) => {
        try {
          const result = await original(...args);
          clearTimer();
          return result;
        } catch (error) {
          clearTimer();
          if (timedOut) throw timeoutError();
          throw error;
        }
      };
    }
    if (!response.body || response.status === 204 || options.method?.toUpperCase() === 'HEAD') clearTimer();
    return response;
  } catch (error) {
    clearTimer();
    if (timedOut) throw timeoutError();
    if (externalSignal?.aborted) throw new Error('Operação cancelada.');
    throw error;
  } finally {
    externalSignal?.removeEventListener('abort', onExternalAbort);
    // Se o consumidor não ler o corpo, o temporizador ainda abortará a requisição.
  }
}
