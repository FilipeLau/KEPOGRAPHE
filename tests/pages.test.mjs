import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pagesDocumentToMarkdown, styleHeadingLevel, isListStyleName, PAGES_PARSER_VERSION } from '../src/readers/pages.js';
import { pagesBytesToMarkdown } from '../src/readers/pages-file.js';

// Documento de mentira com a mesma forma que a biblioteca devolve.
// items: { text, style?, list?, runs?: [{from,to,bold,italic,size}], size? }
function fakeDoc(items, { links = [], footnotes = [], tables = [], baseSize = 12 } = {}) {
  let text = '';
  const paragraphs = [];
  const faces = [];
  items.forEach((it, index) => {
    const start = text.length;
    text += it.text;
    paragraphs.push({ index, start, end: text.length, styleName: it.style || 'Padrão' });
    for (let k = 0; k < it.text.length; k++) {
      const r = (it.runs || []).find((x) => k >= x.from && k < x.to) || {};
      faces[start + k] = { bold: Boolean(r.bold ?? it.bold), italic: Boolean(r.italic), strikethru: false, fontSize: r.size ?? it.size ?? baseSize };
    }
    text += '\n';
    faces[text.length - 1] = { fontSize: baseSize };
  });
  const body = {
    text,
    paragraphs: () => paragraphs,
    paragraph: (i) => ({ listStyleName: items[i].list || 'Nenhum' }),
    characterStyleRuns: () => {
      const runs = [];
      let from = 0;
      for (let i = 1; i <= text.length; i++) {
        const a = faces[i - 1] || {};
        const b = faces[i] || {};
        if (i === text.length || a.bold !== b.bold || a.italic !== b.italic || a.fontSize !== b.fontSize) { runs.push({ start: from, end: i }); from = i; }
      }
      return runs;
    },
    links: () => links,
    footnotes: () => footnotes
  };
  return { bodyOrUndefined: body, isPageLayout: false, characterFormattingAt: (i) => faces[i] || {}, tables: () => tables, toMarkdown: () => 'MD DA BIBLIOTECA' };
}

test('versão do conversor existe (invalida o cache antigo)', () => {
  assert.ok(PAGES_PARSER_VERSION >= 2);
});

test('estilos nomeados de título em vários idiomas', () => {
  assert.equal(styleHeadingLevel('Title'), 1);
  assert.equal(styleHeadingLevel('Título'), 1);
  assert.equal(styleHeadingLevel('Subtítulo'), 2);
  assert.equal(styleHeadingLevel('Cabeçalho'), 2);
  assert.equal(styleHeadingLevel('Cabeçalho 2'), 3);
  assert.equal(styleHeadingLevel('Heading 3'), 4);
  assert.equal(styleHeadingLevel('Cabeçalho e rodapé'), undefined);
  assert.equal(styleHeadingLevel('Padrão'), undefined);
});

test('lista: "Nenhum" (português) não é lista; marcador é', () => {
  assert.equal(isListStyleName('Nenhum'), false);
  assert.equal(isListStyleName('None'), false);
  assert.equal(isListStyleName('Marcador'), true);
  assert.equal(isListStyleName('Numerado'), true);
  assert.equal(isListStyleName('Estilo X', true), false); // desconhecido e usado em tudo: sem lista
  assert.equal(isListStyleName('Marcador', true), true);
});

test('parágrafos com "Nenhum" não viram itens de lista', () => {
  const md = pagesDocumentToMarkdown(fakeDoc([{ text: 'Primeiro' }, { text: 'Segundo' }, { text: 'Terceiro' }]));
  assert.equal(md, 'Primeiro\n\nSegundo\n\nTerceiro');
});

test('listas com marcador e numeradas; troca de tipo abre nova lista', () => {
  const md = pagesDocumentToMarkdown(fakeDoc([
    { text: 'Intro' },
    { text: 'a', list: 'Marcador' }, { text: 'b', list: 'Marcador' },
    { text: 'um', list: 'Numerado' }, { text: 'dois', list: 'Numerado' },
    { text: 'Fim' }
  ]));
  assert.equal(md, 'Intro\n\n- a\n- b\n\n1. um\n2. dois\n\nFim');
});

test('títulos por estilo nomeado', () => {
  const md = pagesDocumentToMarkdown(fakeDoc([{ text: 'Meu sermão', style: 'Título' }, { text: 'Parte 1', style: 'Cabeçalho' }, { text: 'Texto' }]));
  assert.equal(md, '# Meu sermão\n\n## Parte 1\n\nTexto');
});

test('títulos por formatação direta: tamanho grande, ou negrito maior que o corpo', () => {
  const md = pagesDocumentToMarkdown(fakeDoc([
    { text: 'TÍTULO GRANDE', size: 24, bold: true },
    { text: 'Subtítulo em negrito', size: 14, bold: true },
    { text: 'Data em negrito', size: 12, bold: true },
    { text: 'Texto normal do corpo do sermão.' },
    { text: 'Mais um parágrafo de corpo.' }
  ]));
  assert.match(md, /^# TÍTULO GRANDE\n\n## Subtítulo em negrito\n\n\*\*Data em negrito\*\*\n\nTexto normal/);
});

test('negrito e itálico aplicados direto no texto, com espaços fora dos marcadores', () => {
  // 'Deus é  fiel sempre': negrito em "é  fiel" (5–12) e itálico em "sempre" (13–19)
  const md = pagesDocumentToMarkdown(fakeDoc([{ text: 'Deus é  fiel sempre', runs: [{ from: 5, to: 12, bold: true }, { from: 13, to: 19, italic: true }] }]));
  assert.equal(md, 'Deus **é  fiel** *sempre*');
});

test('espaços nas pontas do trecho em negrito ficam fora dos marcadores', () => {
  const md = pagesDocumentToMarkdown(fakeDoc([{ text: 'Graça e paz', runs: [{ from: 5, to: 8, bold: true }] }]));
  assert.equal(md, 'Graça **e** paz');
});

test('quebra de linha suave (U+2028) vira quebra de linha do Markdown', () => {
  const md = pagesDocumentToMarkdown(fakeDoc([{ text: 'Linha 1\u2028Linha 2\u2028Linha 3' }]));
  assert.equal(md, 'Linha 1  \nLinha 2  \nLinha 3');
});

test('nota de rodapé, link e tabela', () => {
  const doc = fakeDoc([{ text: 'Veja Jo 3:16 aqui\u000e e o site' }], {
    footnotes: [{ anchorIndex: 17, storage: { text: 'Nota do rodapé' } }],
    links: [{ start: 0, end: 4, url: 'https://exemplo.com/a b' }],
    tables: [{ name: 'Tabela 1', rowCount: 2, columnCount: 2, cellText: (r, c) => [['A', 'B|x'], ['1', '2']][r][c] }]
  });
  const md = pagesDocumentToMarkdown(doc);
  assert.match(md, /^\[Veja\]\(<https:\/\/exemplo\.com\/a b>\) Jo 3:16 aqui\[\^1\] e o site/);
  assert.match(md, /\[\^1\]: Nota do rodapé/);
  assert.match(md, /### Tabela 1\n\n\| A \| B\\\|x \|\n\| --- \| --- \|\n\| 1 \| 2 \|/);
});

test('documento de layout livre não é tratado aqui (quem chama usa o plano B)', () => {
  assert.throws(() => pagesDocumentToMarkdown({ bodyOrUndefined: undefined }), /sem corpo/);
  assert.throws(() => pagesDocumentToMarkdown({ bodyOrUndefined: {}, isPageLayout: true }), /sem corpo/);
});

test('arquivo real: sermão em Pages (português) mantém negrito, títulos, quebras e sem falsas listas', async () => {
  const bytes = new Uint8Array(fs.readFileSync(new URL('./fixtures/21_semanas_de_renovo.pages', import.meta.url)));
  const expected = fs.readFileSync(new URL('./fixtures/21_semanas_de_renovo.expected.md', import.meta.url), 'utf8').trim();
  const md = (await pagesBytesToMarkdown(bytes)).trim();
  assert.equal(md, expected);
  assert.ok(md.startsWith('# 🌳 COMO A JORNADA FICA 🌳'));
  assert.ok(!/^- /m.test(md), 'nenhum parágrafo deve virar item de lista');
  assert.ok(md.includes('→ Santidade - **sabotadores do renovo - (20/09) - Marllon**  \n→ Identidade'));
});

test('arquivo inválido e plano B', async () => {
  await assert.rejects(pagesBytesToMarkdown(new Uint8Array([1, 2, 3])), /Não foi possível interpretar este arquivo Pages/);
  const senha = { PagesDocument: { load: () => { throw new Error('document is encrypted (password)'); } } };
  await assert.rejects(pagesBytesToMarkdown(new Uint8Array(), { loadLibrary: async () => senha }), /protegido por senha/);
  const layout = { PagesDocument: { load: () => ({ bodyOrUndefined: undefined, toMarkdown: () => 'texto do layout livre' }) } };
  assert.equal(await pagesBytesToMarkdown(new Uint8Array(), { loadLibrary: async () => layout }), 'texto do layout livre');
  const vazio = { PagesDocument: { load: () => ({ bodyOrUndefined: undefined, toMarkdown: () => '  ' }) } };
  await assert.rejects(pagesBytesToMarkdown(new Uint8Array(), { loadLibrary: async () => vazio }), /não foi encontrado conteúdo textual/);
});
