// Ponte de transição: o código legado (src/legacy/app.js) usa o objeto global `firebase`.
// Quando a autenticação e o Firestore forem extraídos para módulos (Fase 1), este arquivo some.
import firebase from 'firebase/compat/app';
import 'firebase/compat/auth';
import 'firebase/compat/firestore';

window.firebase = firebase;
