// Pages → Markdown.
// A biblioteca cupertino-files tem um toMarkdown() próprio, mas ele perde coisas que importam num sermão:
//  - só reconhece negrito/itálico de "estilos de caractere" (o negrito aplicado direto no texto, o mais comum, some);
//  - não trata a quebra de linha suave do Pages (U+2028): as linhas de um parágrafo se juntam numa só;
//  - só entende o estilo de lista "None": em Pages em português ("Nenhum") todo parágrafo vira item de lista.
// Este conversor usa a mesma biblioteca para ler o documento, mas monta o Markdown por conta própria.
// Se algo der errado, quem chama pode usar o toMarkdown() da biblioteca como plano B.

// Sobe quando a conversão muda: faz o app descartar o cache antigo de Markdown.
export const PAGES_PARSER_VERSION = 2;

const SOFT_BREAK = '\u2028';
const MARKS = /[\u2029\uFFFC\u000e]/g; // fim de parágrafo, anexo (imagem/tabela) e nota de rodapé

const NONE_LIST = /^(none|nenhum[a]?|ningun[oa]|aucun[e]?|kein[e]?|nessun[oa]|geen|ingen|inget|brak|なし|无|無|없음)$/i;
const KNOWN_LIST = /bullet|marcador|puce|aufz|vi[ñn]eta|numerad|numbered|n[uú]mero|number|letra|letter|harvard|romano|roman|tra[cç]o|dash|ponto|•/i;
const ORDERED_LIST = /numerad|numbered|n[uú]mero|number|letra|letter|harvard|romano|roman/i;

// Estilos nomeados de título (inglês, português, espanhol, francês, alemão, italiano).
const TITLE_STYLE = /^(title|t[ií]tulo|titre|titel|titolo)$/i;
const SUBTITLE_STYLE = /^(subtitle|subt[ií]tulo|sous-titre|untertitel|sottotitolo)$/i;
const HEADING_STYLE = /^(heading|cabe[cç]alho|encabezado|en-t[eê]te|[uü]berschrift|intestazione)\s*(\d)?$/i;

export function styleHeadingLevel(styleName) {
  const name = String(styleName || '').trim();
  if (!name || /rodap[eé]|footer|header|pie de p/i.test(name)) return undefined;
  if (TITLE_STYLE.test(name)) return 1;
  if (SUBTITLE_STYLE.test(name)) return 2;
  const m = HEADING_STYLE.exec(name);
  if (m) return Math.min(6, (m[2] ? Number(m[2]) : 1) + 1);
  return undefined;
}

// Um parágrafo é item de lista quando o estilo de lista não é "nenhum". Como o nome vem no idioma do Pages,
// um nome desconhecido que vale para o documento inteiro é tratado como "sem lista".
export function isListStyleName(name, usedByEveryParagraph = false) {
  if (!name || NONE_LIST.test(String(name).trim())) return false;
  if (usedByEveryParagraph && !KNOWN_LIST.test(name)) return false;
  return true;
}

// Trechos do texto com a mesma formatação. Os limites vêm dos estilos de caractere e dos parágrafos,
// então a biblioteca é consultada poucas vezes (e não uma vez por letra).
function formattingSegments(doc, body, paragraphs) {
  const length = body.text.length;
  const cuts = new Set([0, length]);
  for (const run of body.characterStyleRuns()) {
    cuts.add(Math.max(0, Math.min(length, run.start)));
    cuts.add(Math.max(0, Math.min(length, run.end)));
  }
  for (const p of paragraphs) {
    cuts.add(p.start);
    cuts.add(Math.min(length, p.end));
  }
  const points = [...cuts].sort((a, b) => a - b);
  const segments = [];
  for (let i = 0; i < points.length - 1; i++) {
    const start = points[i];
    const end = points[i + 1];
    if (end <= start) continue;
    let f = {};
    try { f = doc.characterFormattingAt(start) || {}; } catch (err) { /* sem formatação neste trecho */ }
    segments.push({
      start,
      end,
      bold: Boolean(f.bold),
      italic: Boolean(f.italic),
      strike: Boolean(f.strikethru),
      size: Number(f.fontSize) || 0
    });
  }
  return segments;
}

// Tamanho de fonte predominante (o do corpo do texto), ponderado pelo número de letras.
function dominantSize(segments, text) {
  const weight = new Map();
  for (const s of segments) {
    const letters = text.slice(s.start, s.end).replace(/\s/g, '').length;
    if (s.size && letters) weight.set(s.size, (weight.get(s.size) || 0) + letters);
  }
  let best = 0;
  let bestWeight = 0;
  for (const [size, w] of weight) if (w > bestWeight) { best = size; bestWeight = w; }
  return best;
}

function wrapInline(piece, { bold, italic, strike }) {
  if ((!bold && !italic && !strike) || piece.trim() === '') return piece;
  const lead = piece.length - piece.trimStart().length;
  const trail = piece.length - piece.trimEnd().length;
  let core = piece.slice(lead, piece.length - trail);
  if (strike) core = `~~${core}~~`;
  if (italic) core = `*${core}*`;
  if (bold) core = `**${core}**`;
  return piece.slice(0, lead) + core + piece.slice(piece.length - trail);
}

function pipeCell(text) {
  return String(text ?? '').replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>');
}

function tableToMarkdown(table) {
  const rows = [];
  for (let r = 0; r < table.rowCount; r++) {
    const cells = [];
    for (let c = 0; c < table.columnCount; c++) cells.push(pipeCell(table.cellText(r, c)));
    rows.push(cells);
  }
  if (!rows.length || !rows[0].length) return '';
  const line = (cells) => `| ${cells.join(' | ')} |`;
  return [line(rows[0]), line(rows[0].map(() => '---')), ...rows.slice(1).map(line)].join('\n');
}

export function pagesDocumentToMarkdown(doc) {
  const body = doc.bodyOrUndefined;
  if (!body || doc.isPageLayout) throw new Error('Documento sem corpo de texto convencional.');

  const text = body.text;
  const paragraphs = body.paragraphs();
  const segments = formattingSegments(doc, body, paragraphs);
  const bodySize = dominantSize(segments, text);

  const listNames = paragraphs.map((p) => body.paragraph(p.index).listStyleName);
  const allSame = paragraphs.length > 2 && listNames.every((n) => n === listNames[0]);

  const links = (body.links?.() || []).slice().sort((a, b) => a.start - b.start);
  const footnotes = body.footnotes?.() || [];
  const footnoteMarks = new Map(footnotes.map((note, i) => [note.anchorIndex, `[^${i + 1}]`]));

  // Texto de um trecho, com nota de rodapé, quebras suaves e marcas tratadas; devolve também as "faces".
  const renderRange = (from, to) => {
    let out = '';
    let at = from;
    const emit = (a, b) => {
      for (const seg of segments) {
        if (seg.end <= a || seg.start >= b) continue;
        const s = Math.max(seg.start, a);
        const e = Math.min(seg.end, b);
        let buffer = '';
        const flush = () => { if (buffer) { out += wrapInline(buffer, seg); buffer = ''; } };
        for (let k = s; k < e; k++) {
          const ch = text[k];
          if (footnoteMarks.has(k)) { flush(); out += footnoteMarks.get(k); continue; }
          if (ch === SOFT_BREAK) { flush(); out += '  \n'; continue; }
          if (MARKS.test(ch)) { MARKS.lastIndex = 0; continue; }
          MARKS.lastIndex = 0;
          buffer += ch;
        }
        flush();
      }
    };
    for (const link of links) {
      if (link.start < at || link.end > to || link.start < from) continue;
      emit(at, link.start);
      const label = [];
      const saved = out;
      out = '';
      emit(link.start, link.end);
      label.push(out);
      out = saved + `[${label[0].trim()}](${/[\s()]/.test(link.url) ? `<${link.url}>` : link.url})`;
      at = link.end;
    }
    emit(at, to);
    return out;
  };

  const blocks = [];
  let items = [];
  let ordered = false;
  const flush = () => { if (items.length) blocks.push(items.join('\n')); items = []; };

  for (const p of paragraphs) {
    const plain = text.slice(p.start, p.end).replace(MARKS, '').replace(new RegExp(SOFT_BREAK, 'g'), ' ').trim();
    if (!plain) { flush(); continue; }

    let rendered = renderRange(p.start, p.end).replace(/(?:\s*\n)+$/g, '').trim();

    // Título: estilo nomeado ou, na falta dele, parágrafo curto todo em negrito e maior que o corpo.
    let level = styleHeadingLevel(p.styleName);
    if (level === undefined && bodySize) {
      const covered = segments.filter((s) => s.end > p.start && s.start < p.end);
      const letters = (s) => text.slice(Math.max(s.start, p.start), Math.min(s.end, p.end)).replace(/\s/g, '').length;
      const total = covered.reduce((n, s) => n + letters(s), 0) || 1;
      const boldShare = covered.filter((s) => s.bold).reduce((n, s) => n + letters(s), 0) / total;
      const size = covered.reduce((max, s) => (letters(s) ? Math.max(max, s.size) : max), 0);
      const oneLine = !text.slice(p.start, p.end).includes(SOFT_BREAK);
      if (oneLine && plain.length <= 120) {
        if (size >= bodySize * 1.5) level = 1;
        else if (boldShare >= 0.9 && size >= bodySize * 1.15) level = 2;
      }
    }
    if (level !== undefined) {
      flush();
      blocks.push(`${'#'.repeat(level)} ${rendered.replace(/\*\*/g, '').replace(/\s*\n\s*/g, ' ')}`);
      continue;
    }

    const listName = listNames[paragraphs.indexOf(p)];
    if (isListStyleName(listName, allSame)) {
      const numbered = ORDERED_LIST.test(listName);
      if (items.length && numbered !== ordered) flush();
      ordered = numbered;
      items.push(numbered ? `${items.length + 1}. ${rendered}` : `- ${rendered}`);
      continue;
    }
    flush();
    blocks.push(rendered);
  }
  flush();

  footnotes.forEach((note, i) => blocks.push(`[^${i + 1}]: ${String(note.storage?.text || '').replace(MARKS, '').trim()}`));

  // Tabelas: o Pages as ancora no texto; aqui entram ao final, cada uma com o seu nome.
  for (const table of doc.tables?.() || []) {
    const md = tableToMarkdown(table);
    if (md) blocks.push(table.name ? `### ${table.name}\n\n${md}` : md);
  }

  return blocks.join('\n\n');
}
