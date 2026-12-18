# KEPOGRAPHE (antes Estante Homilética) — Auditoria (Fase 0)

Base: `estante-homiletica-v26-fluxo-continuo-leitura-ia.html` (5.257 linhas, validada por você).

## 1. Estrutura do arquivo
- ~1.150 linhas de HTML/CSS (modais, telas, temas), um `<script>` de ~2.600 linhas de lógica.
- Dependências por CDN: Tailwind (Play CDN), Inter/Lora, Font Awesome 6.5.1, Firebase compat 10.14.1 (app/auth/firestore), Google Identity Services, `apis.google.com/api.js` (Picker).
- Classe única `HomiliaShelfApp` (~2.400 linhas), instanciada como `window.app`; o HTML chama métodos via `onclick="app.xxx()"`.

## 2. Dados
- Firestore: coleções `users`, `sermons`, `calendar`, `config`.
- IndexedDB: `estante_homiletica_pages_cache` (cache de conversão de Pages).
- localStorage: chave do Gemini (`homilia_shelf_gemini_api_key_v1`), modo local, tema.
- Drive API v3 (files + upload), com token obtido sob demanda (`requestDriveAccessToken`).

## 3. Blocos funcionais (métodos da classe)
| Bloco | Métodos principais |
|---|---|
| Auth / sessão / tema | `_initAuth`, `signInWithGoogle`, `enterLocalMode`, `signOutUser`, `cycleTheme`, `_applyTheme` |
| Drive / Picker | `requestDriveAccessToken`, `openDrivePicker`, `_getOrCreatePreacherFolder`, `fetchTextFromDriveLink`, `_fetchWithTimeout` |
| Upload e conversão | `_handleSermonFileSelectedInternal`, `choosePendingDocumentMode`, `_uploadBlobToDrive`, `_createEditableDocx`, `_uploadPendingFileToDrive` |
| Leitores | `_renderMarkdownInReader`, `_renderTextInReader`, `_renderPdfInReader`, `_extractPagesMarkdown` + cache `_get/_saveCachedPagesMarkdown` |
| IA (Gemini) | `analyzeSermonWithAI`, `_prepareTextForCataloging`, `_callGeminiCataloger`, `_heuristicLocalCataloger` |
| CRUD de sermões | `_handleFormSubmitInternal`, `openDetailModal`, `_deleteSermonInternal`, `deleteSermonRecordAfterDriveFailure` |
| Atualizar original | `prepareOriginalUpdate`, `_handleOriginalUpdateSelectedInternal`, `_finishOriginalUpdateInternal` |
| Biblioteca (UI) | `renderAll`, `_renderShelfCard`, `_renderListTable`, filtros e ordenação |
| Calendário | `_renderCalendarView`, `handleCalendarScheduleSubmit`, `deleteCalendarEvent`, `reconcileCalendar` |
| Pregações | `handleAddPreachingLog`, `deletePreachingLog`, `renderPreachingHistory` |
| Robustez | `_withBusyOperation`, `_store/_clearDocumentRecovery`, `_startCalendarWatcher` |

## 4. Pontos de atenção
1. **Regra do original vs. cópia editável (roadmap 2.3):** hoje a cópia DOCX só nasce para formatos incompatíveis. Generalizar isso é a mudança central da Fase 3 e mexe em upload, atualização de original e exclusão.
2. **Chave do Gemini no navegador (`localStorage`):** aceitável para uso próprio. Se o app for para outros pregadores, vira ponto de decisão (backend/proxy ou chave por usuário).
3. **Tailwind via Play CDN:** pesado e não recomendado para produção; o Vite (Fase 1) resolve isso.
4. **`onclick="app.xxx()"` em todo o HTML:** a migração para módulos exige manter `window.app` durante a transição, ou trocar por listeners gradualmente.
5. **Service worker:** ver seção 5.

## 5. PWA
- O repositório precisa ter o HTML como `index.html` (o SW, o manifest e `start_url` apontam para ele) e o manifest como `manifest.json` (o arquivo veio como `manifest (1).json`).
- Arquivos ainda necessários: `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `apple-touch-icon.png`.
- Ajustes feitos no `sw.js`:
  - `www.gstatic.com` só entra no cache para `/firebasejs/`; antes, scripts do Google Login/Picker podiam ficar presos em cache-first e quebrar com atualizações do Google.
  - Ícones passam a ser opcionais na instalação (um ícone faltando derrubava o SW inteiro via `addAll`).
  - Versão do cache: `esbocos-app-v3`.
- Nome unificado como KEPOGRAPHE no título, telas, manifest e `apple-mobile-web-app-title`. Identificadores técnicos (chaves de localStorage, pasta "Estante de Sermões" no Drive, projeto Firebase, banco IndexedDB) foram mantidos de propósito: renomeá-los faria os dados atuais "sumirem" ou criaria pasta duplicada no Drive. Migrar depois, com rotina de compatibilidade.

## 6. Ordem sugerida
1. Fechar o PWA (renomear arquivos, ícones, commit).
2. Fase 1: Vite + módulos, sem mudar comportamento (começar extraindo config/Firebase, depois Drive, depois IA).
3. Fase 2: Coleções, temas, séries e favoritos.
