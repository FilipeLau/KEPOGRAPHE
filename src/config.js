// Configuração e constantes do app. Os valores são os mesmos da v26.
// Identificadores técnicos (chaves de localStorage, nome da pasta no Drive) mantêm os nomes antigos
// de propósito: renomeá-los faria os dados atuais "sumirem". A migração virá com rotina de compatibilidade.

export const firebaseConfig = {
  apiKey: 'AIzaSyDOORQU-cL-5bsPM5wmjOMt8UM68sX20DM',
  authDomain: 'estante-de-sermoes.firebaseapp.com',
  projectId: 'estante-de-sermoes',
  storageBucket: 'estante-de-sermoes.firebasestorage.app',
  messagingSenderId: '187663560698',
  appId: '1:187663560698:web:d8e2d9eb340b8d4a83fe43',
  measurementId: 'G-4GL7K39VTT'
};

export const DRIVE_CONFIG = {
  clientId: '187663560698-jg3caet89n1v1lugkahmf1t2up4sh0pq.apps.googleusercontent.com',
  pickerApiKey: 'AIzaSyD2qvIR3rbpF-CQgIieqdLdxqY6Yfg7mdU',
  appId: '187663560698',
  scope: 'https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/drive.readonly',
  folderName: 'Estante de Sermões'
};

export const PRIMARY_LOCAL_KEY = 'estante_sermoes_v1';
export const LEGACY_LOCAL_KEY = 'homilia_shelf_sermons_v1';
export const GEMINI_API_KEY_STORAGE = 'homilia_shelf_gemini_api_key_v1';
