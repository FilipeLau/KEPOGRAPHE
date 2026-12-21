// Catalogador local (sem IA): estima título, passagem, série, temas e resumo por palavras-chave.
// Função pura: serve de plano B quando não há chave do Gemini ou quando a chamada falha.
export function heuristicLocalCataloger(text) {
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const title = (lines[0] || 'Sermão sem Título').replace(/^#+\s*/, '').slice(0, 90);

  const scriptureRegex = /\b(?:1|2|3)?\s?(?:Gênesis|Gn|Êxodo|Ex|Levítico|Lv|Números|Nm|Deuteronômio|Dt|Josué|Js|Juízes|Jz|Rute|Rt|Samuel|Sm|Reis|Rs|Crônicas|Cr|Esdras|Ed|Neemias|Ne|Ester|Et|Jó|Salmos|Sl|Provérbios|Pv|Eclesiastes|Ec|Cantares|Ct|Isaías|Is|Jeremias|Jr|Lamentações|Lm|Ezequiel|Ez|Daniel|Dn|Oséias|Os|Joel|Jl|Amós|Am|Obadias|Ob|Jonas|Jn|Miquéias|Mq|Naum|Na|Habacuque|Hc|Sofonias|Sf|Ageu|Ag|Zacarias|Zc|Malaquias|Ml|Mateus|Mt|Marcos|Mc|Lucas|Lc|João|Jo|Atos|At|Romanos|Rm|Coríntios|Co|Gálatas|Gl|Efésios|Ef|Filipenses|Fp|Colossenses|Cl|Tessalonicenses|Ts|Timóteo|Tm|Tito|Tt|Filemom|Fm|Hebreus|Hb|Tiago|Tg|Pedro|Pe|Judas|Jd|Apocalipse|Ap)\s+\d+(?::\d+(?:-\d+)?)?/i;
  const scriptureMatch = text.match(scriptureRegex);
  const scripture = scriptureMatch ? scriptureMatch[0].trim() : '';

  const seriesMatch = text.match(/série\s*[:\-]\s*(.+)/i);
  const series = seriesMatch ? seriesMatch[1].trim().slice(0, 60) : '';

  const themeKeywords = [
    { term: 'Salvação', words: ['salvação', 'salvo', 'salvos', 'salvador', 'redenção'] },
    { term: 'Santidade', words: ['santidade', 'santificação', 'santo', 'pureza'] },
    { term: 'Arrependimento', words: ['arrependimento', 'arrepender', 'conversão', 'confissão'] },
    { term: 'Adoração', words: ['adoração', 'adorar', 'louvor', 'louvar'] },
    { term: 'Sofrimento', words: ['sofrimento', 'aflição', 'tribulação', 'provação', 'dor'] },
    { term: 'Amor', words: ['amor', 'amar', 'amai'] },
    { term: 'Graça', words: ['graça', 'favor', 'perdão', 'justificação', 'misericórdia'] },
    { term: 'Fé', words: ['fé', 'confiança', 'crer', 'creia'] },
    { term: 'Oração', words: ['oração', 'orar', 'intercessão', 'clamor'] },
    { term: 'Família', words: ['família', 'casamento', 'filhos', 'pais', 'lar'] },
    { term: 'Missões', words: ['missão', 'missões', 'evangelho', 'testemunho', 'nações'] },
    { term: 'Liderança', words: ['liderança', 'servo', 'pastor', 'cuidar', 'discipulado'] },
    { term: 'Esperança', words: ['esperança', 'promessa', 'futuro', 'eterno', 'reino'] }
  ];

  const lowerText = text.normalize('NFC').toLowerCase();
  // Conta só palavras inteiras e ordena pelo tema mais presente no texto
  const countWord = w => (lowerText.match(new RegExp(`(?<!\\p{L})${w}(?!\\p{L})`, 'gu')) || []).length;
  const scored = themeKeywords
    .map(k => ({ term: k.term, score: k.words.reduce((n, w) => n + countWord(w), 0) }))
    .filter(k => k.score > 0)
    .sort((a, b) => b.score - a.score);
  // Descarta menções de passagem: exige ao menos 1/3 da pontuação do tema principal
  const detectedTags = scored
    .filter(k => k.score >= scored[0].score / 3)
    .map(k => k.term)
    .slice(0, 3);

  if (detectedTags.length === 0) detectedTags.push('Palavra');

  // Fallback local: seleciona frases representativas do corpo, não uma cópia da abertura.
  const sentenceCandidates = text.replace(/\r/g, ' ')
    .split(/(?<=[.!?])\s+|\n+/)
    .map(v => v.replace(/^[-*#\d.)\s]+/, '').trim())
    .filter(v => v.length >= 45 && v.length <= 420);
  const stop = new Set(['este','essa','isso','para','como','mais','sobre','quando','porque','também','muito','nosso','nossa','você','vocês','então','assim','onde','será','pela','pelos','pelas','entre','deste','dessa','aquele','aquela','com','uma','por','dos','das','não','são','tem','seus','suas']);
  const tokens = v => (v.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').match(/[a-z]{4,}/g) || []).filter(w => !stop.has(w));
  const freq = new Map();
  sentenceCandidates.forEach(sentence => tokens(sentence).forEach(word => freq.set(word, (freq.get(word) || 0) + 1)));
  const scoredSentences = sentenceCandidates.map((sentence, index) => {
    const words = tokens(sentence);
    const score = words.reduce((sum, word) => sum + (freq.get(word) || 0), 0) / Math.max(words.length, 1);
    return { sentence, index, score };
  });
  const chosen = scoredSentences.filter(item => item.index > 0)
    .sort((a, b) => b.score - a.score).slice(0, 2)
    .sort((a, b) => a.index - b.index).map(item => item.sentence);
  const summary = chosen.join(' ').slice(0, 520).trim() || 'Resumo não gerado automaticamente. Revise o conteúdo e escreva uma síntese da ideia central.';

  return {
    title,
    scripture,
    series,
    tags: detectedTags,
    summary
  };
}
