// Catalogação de sermões com o Gemini (título, passagem, série, temas e resumo).
import { fetchWithTimeout } from '../drive/http.js';
import { prepareTextForCataloging } from './prepare.js';

export const GEMINI_MODEL = 'gemini-3.8-flash';

export async function callGeminiCataloger(apiKey, sermonText, { fetchFn = fetchWithTimeout } = {}) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const payload = {
    systemInstruction: {
      parts: [{
        text: `Você é um editor teológico e bibliotecário homilético experiente, especializado em compreender sermões cristãos em português. Interprete a mensagem como um todo, não apenas palavras frequentes. IDENTIFIQUE a tese central que o pregador deseja comunicar, considerando desenvolvimento, argumentos, texto bíblico e aplicação. Não confunda o texto bíblico citado com o tema do sermão. TAGS: gere de 2 a 5 temas específicos, curtos e úteis para uma biblioteca pesquisável. A primeira tag deve ser o assunto dominante e mais específico. Prefira conceitos concretos (ex.: perdão e reconciliação, ansiedade e confiança em Deus, mordomia financeira, perseverança no sofrimento, identidade em Cristo). Evite categorias amplas como Fé, Graça, Bíblia, Vida Cristã, Deus ou Palavra, salvo quando forem realmente o foco específico. Não use palavras-chave só porque aparecem muitas vezes; considere a função delas no argumento. RESUMO: escreva uma síntese original de 2 a 4 frases (aprox. 45 a 80 palavras), em português claro. Explique a ideia central, como o sermão a desenvolve e qual implicação/aplicação apresenta. Não copie frases do documento, não reproduza os primeiros parágrafos, não faça lista de tópicos e não invente argumentos ausentes. O resumo deve permitir que alguém entenda a mensagem sem ler o sermão. Se o material for apenas um esboço curto, seja proporcional e não invente conteúdo. TÍTULO: proponha um título fiel ao foco, sem sensacionalismo. REFERÊNCIA: extraia apenas referências explicitamente presentes.`
      }]
    },
    contents: [{
      role: 'user',
      parts: [{
        text: `Leia o material abaixo considerando início, desenvolvimento e conclusão. Retorne JSON com title, scripture, series, tags (2 a 5 temas específicos; primeira tag = tema principal) e summary (síntese autoral de 2 a 4 frases, aproximadamente 45 a 80 palavras). Não transforme as primeiras linhas em resumo.\n\nTEXTO DO SERMÃO:\n${prepareTextForCataloging(sermonText)}`
      }]
    }],
    generationConfig: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'OBJECT',
        properties: {
          title: { type: 'STRING' },
          scripture: { type: 'STRING' },
          series: { type: 'STRING' },
          tags: { type: 'ARRAY', items: { type: 'STRING' } },
          summary: { type: 'STRING' }
        },
        required: ['title', 'scripture', 'tags', 'summary']
      }
    }
  };

  const res = await fetchFn(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(90000)
  });

  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }

  const data = await res.json();
  const rawJson = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawJson) {
    throw new Error('Resposta vazia do Gemini');
  }
  return JSON.parse(rawJson);
}
