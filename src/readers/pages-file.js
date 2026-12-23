// Leitura de arquivos .pages: carrega a biblioteca (só quando um Pages é aberto) e devolve Markdown.
import { pagesDocumentToMarkdown } from './pages.js';

// A biblioteca vem junto com o app (carregada sob demanda), sem depender de CDN.
export function loadPagesLibrary() {
  return import('cupertino-files');
}

export async function pagesBytesToMarkdown(bytes, { loadLibrary = loadPagesLibrary } = {}) {
  const library = await loadLibrary();
  if (!library?.PagesDocument?.load) {
    throw new Error('A biblioteca de leitura do Apple Pages não disponibilizou o interpretador esperado.');
  }

  let document;
  try {
    document = library.PagesDocument.load(bytes);
  } catch (error) {
    const message = error?.message || 'Formato Pages não reconhecido.';
    throw new Error(/password|encrypted/i.test(message)
      ? 'Este arquivo Pages está protegido por senha e não pode ser lido pela Estante.'
      : `Não foi possível interpretar este arquivo Pages. Ele pode usar um formato antigo ou conter estruturas ainda não suportadas. Detalhe: ${message}`);
  }

  let markdown = '';
  try {
    markdown = pagesDocumentToMarkdown(document);
  } catch (error) {
    // Plano B: o conversor da própria biblioteca (documentos de layout livre, estruturas inesperadas).
    console.warn('Conversão própria de Pages indisponível; usando a da biblioteca:', error);
  }
  if (!markdown.trim()) markdown = document.toMarkdown();

  if (typeof markdown !== 'string' || !markdown.trim()) {
    throw new Error('O arquivo Pages foi aberto, mas não foi encontrado conteúdo textual compatível para leitura.');
  }
  return markdown;
}
