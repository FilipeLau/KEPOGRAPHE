// Prepara o texto para a IA: limita o tamanho enviando amostras do início, do meio e da conclusão.
export function prepareTextForCataloging(text) {
  const clean = String(text || '').replace(/\r/g, '').trim();
  const limit = 30000;
  if (clean.length <= limit) return clean;
  // Para documentos longos, envia amostras do início, meio e conclusão.
  const chunk = Math.floor(limit / 3);
  const middleStart = Math.max(0, Math.floor(clean.length / 2) - Math.floor(chunk / 2));
  return [
    '=== INÍCIO DO DOCUMENTO ===\n' + clean.slice(0, chunk),
    '=== DESENVOLVIMENTO (TRECHO CENTRAL) ===\n' + clean.slice(middleStart, middleStart + chunk),
    '=== FINAL E CONCLUSÃO DO DOCUMENTO ===\n' + clean.slice(-chunk)
  ].join('\n\n[...trecho intermediário omitido para respeitar o limite...]\n\n');
}
