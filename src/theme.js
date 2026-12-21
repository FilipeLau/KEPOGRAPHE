// Tema visual do app (Pergaminho, Claro Vivo, Escuro).
// Independente de login e de dados: vive só no navegador (localStorage).
// Obs.: "tema" de um sermão (Graça, Fé...) é outra coisa e continua na biblioteca.

export const THEME_STORAGE_KEY = 'estante_theme_v1'; // mesma chave usada pelo script inline do index.html
export const DEFAULT_THEME = 'parchment';

export const THEMES = {
  parchment: { name: 'Pergaminho', color: '#6F4E2E', icon: 'fa-solid fa-swatchbook text-sm', hint: 'Tema Pergaminho (clique para Claro)' },
  light: { name: 'Claro Vivo', color: '#4338CA', icon: 'fa-solid fa-sun text-sm', hint: 'Tema Claro Vivo (clique para Escuro)' },
  dark: { name: 'Escuro', color: '#09090B', icon: 'fa-solid fa-moon text-sm', hint: 'Tema Escuro (clique para Pergaminho)' }
};

const ORDER = Object.keys(THEMES);

export function getSavedTheme() {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    return saved in THEMES ? saved : DEFAULT_THEME;
  } catch (err) {
    return DEFAULT_THEME;
  }
}

export function nextTheme(current) {
  return ORDER[(ORDER.indexOf(current) + 1) % ORDER.length];
}

// Aplica o tema na página, atualiza o botão e guarda a escolha. Devolve o tema efetivamente aplicado.
export function setTheme(name) {
  const target = name in THEMES ? name : DEFAULT_THEME;
  const info = THEMES[target];

  document.documentElement.setAttribute('data-theme', target);
  try {
    localStorage.setItem(THEME_STORAGE_KEY, target);
  } catch (err) {
    /* navegador sem armazenamento: o tema vale só nesta sessão */
  }

  const meta = document.querySelector('meta[name="theme-color"]');
  const btn = document.getElementById('themeToggleBtn');
  const icon = document.getElementById('themeToggleIcon');
  if (meta) meta.setAttribute('content', info.color);
  if (icon) icon.className = info.icon;
  if (btn) btn.title = info.hint;

  return target;
}
