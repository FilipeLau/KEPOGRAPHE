// Google Picker: seletor de arquivos do Drive. Não mexe na tela do app; quem chama decide o que fazer ao escolher.
let pickerApiLoaded = false;

export async function ensurePickerLoaded() {
  if (pickerApiLoaded && window.google && window.google.picker) return;
  if (!window.gapi) throw new Error('API do Google (gapi) não carregou ainda.');

  await new Promise((resolve, reject) => {
    let settled = false;
    const timeoutId = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error('O Google Picker demorou para responder. Tente novamente.'));
    }, 20000);
    window.gapi.load('picker', {
      callback: () => {
        if (settled) return;
        settled = true;
        clearTimeout(timeoutId);
        pickerApiLoaded = true;
        resolve();
      },
      onerror: () => {
        if (settled) return;
        settled = true;
        clearTimeout(timeoutId);
        reject(new Error('Falha ao carregar Google Picker API.'));
      }
    });
  });
}

// onPicked(doc): arquivo escolhido. onClose(): usuário cancelou ou fechou.
export async function openPicker({ token, appId, developerKey, onPicked, onClose = () => {} }) {
  await ensurePickerLoaded();
  const g = window.google.picker;
  const picker = new g.PickerBuilder()
    .setAppId(appId)
    .setDeveloperKey(developerKey)
    .setOAuthToken(token)
    .setOrigin(window.location.origin)
    .addView(new g.DocsView().setIncludeFolders(true))
    .setSize(Math.min(1051, Math.round(window.innerWidth * 0.95)), Math.min(650, Math.round(window.innerHeight * 0.9)))
    .setCallback(async (data) => {
      if (data.action === g.Action.PICKED && data.docs && data.docs.length > 0) {
        await onPicked(data.docs[0]);
      } else if (data.action === g.Action.CANCEL || data.action === g.Action.CLOSE) {
        onClose();
      }
    })
    .build();
  picker.setVisible(true);
  return picker;
}
