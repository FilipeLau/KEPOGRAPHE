// Chave do Gemini guardada só neste navegador (localStorage). Nunca vai para o Firestore nem para o Drive.
import { GEMINI_API_KEY_STORAGE } from '../config.js';

export function getGeminiApiKey() {
  try { return localStorage.getItem(GEMINI_API_KEY_STORAGE) || ''; } catch (err) { return ''; }
}

export function hasGeminiApiKey() {
  return Boolean(getGeminiApiKey());
}

export function saveGeminiApiKey(key) {
  localStorage.setItem(GEMINI_API_KEY_STORAGE, key);
}

export function clearGeminiApiKey() {
  localStorage.removeItem(GEMINI_API_KEY_STORAGE);
}
