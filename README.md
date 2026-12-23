# KEPOGRAPHE

O jardim da escrita e das mensagens: organize, estude e prepare suas pregações.

## Desenvolvimento

```bash
npm install
npm run dev      # servidor local com recarga automática
npm run build    # gera a pasta dist/
npm run preview  # testa o build localmente
npm test         # testes automáticos (tests/)
```

## Publicação (GitHub Pages)

1. No repositório: Settings → Pages → Source: **GitHub Actions**.
2. Faça push na branch `main`. O workflow `.github/workflows/deploy.yml` roda o build e publica.
3. Autorize o endereço publicado (`usuario.github.io`) em:
   - Firebase → Authentication → Settings → Domínios autorizados;
   - Google Cloud Console → Credenciais → cliente OAuth → Origens JavaScript autorizadas.

## Estado da migração

- **Concluído:** build Vite com o código da v26 em `src/legacy/app.js`; configuração (`src/config.js`), Firebase (`src/firebase.js`) utilitário de datas (`src/utils/date.js`) e tema visual (`src/theme.js`, só localStorage, independente do login) extraídos. Autenticação separada em `src/auth.js` (só Firebase) e `src/auth-errors.js` (mensagens de erro, função pura com testes).
- **Drive (escrita concluída):** `src/drive/` tem `http.js` (fetch com prazo), `token.js`, `errors.js` (inclui Drive cheio), `folder.js` (pasta do app), `files.js` (criar, enviar, atualizar, renomear, lixeira), `picker.js` e `download.js`. Falta mover as leituras de documento (texto, Pages, leitor), que entram com a fatia dos leitores.
- Novo: aviso de Drive sem espaço (com opção de baixar uma cópia) e botões "Baixar" no detalhe do sermão.
- Decisão de produto: um documento por sermão (sem duplicata por padrão) e aviso de original desatualizado, na fase do editor.
- **IA concluída:** `src/ai/` tem `gemini.js` (chamada ao Gemini), `prepare.js` (limite de texto), `heuristic.js` (catalogador local, plano B sem chave) e `api-key.js` (chave só no navegador). O fluxo de tela (preencher a ficha, botões, avisos) continua no código antigo.
- **Leitor de Pages concluído:** `src/readers/pages.js` (conversor próprio Pages → Markdown, com testes) e `src/readers/pages-file.js` (carrega a biblioteca `cupertino-files` junto com o app, sob demanda, sem CDN). Cache de Markdown de Pages invalidado pela versão do conversor.
- Próximo: leitores de DOCX e PDF (prioridade) e TXT/MD/RTF, depois a biblioteca.
- O modo local será reavaliado junto com o editor (edição offline, escolha de sermões offline e sincronização ao logar).
- Identificadores técnicos antigos (chaves de localStorage, pasta do Drive, projeto Firebase) foram mantidos de propósito para não perder dados.
