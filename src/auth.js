// Autenticação com Google (Firebase Auth). Só fala com o Firebase: nada de tela, estado do app ou dados.
import { auth, googleProvider } from './firebase.js';

// Chama `callback(user)` ao iniciar e a cada login/logout (user é null quando não há sessão).
export function onUserChanged(callback) {
  return auth.onAuthStateChanged(callback);
}

export function signInWithGoogle() {
  return auth.signInWithPopup(googleProvider);
}

export function signOut() {
  return auth.signOut();
}
