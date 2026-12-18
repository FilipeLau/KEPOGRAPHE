import './firebase-global.js'; // precisa vir antes do código legado
import '@fortawesome/fontawesome-free/css/all.min.css';
import './styles/main.css';
import './legacy/app.js';

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register(`${import.meta.env.BASE_URL}sw.js`)
      .catch((err) => console.error('Falha ao registrar o service worker:', err));
  });
}
