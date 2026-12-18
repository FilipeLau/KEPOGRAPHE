# KEPOGRAPHE

O jardim da escrita e das mensagens: organize, estude e prepare suas pregações.

## Desenvolvimento

```bash
npm install
npm run dev      # servidor local com recarga automática
npm run build    # gera a pasta dist/
npm run preview  # testa o build localmente
```

## Publicação (GitHub Pages)

1. No repositório: Settings → Pages → Source: **GitHub Actions**.
2. Faça push na branch `main`. O workflow `.github/workflows/deploy.yml` roda o build e publica.
3. Autorize o endereço publicado (`usuario.github.io`) em:
   - Firebase → Authentication → Settings → Domínios autorizados;
   - Google Cloud Console → Credenciais → cliente OAuth → Origens JavaScript autorizadas.

## Estado da migração

- **Fase 1, passo 2 (atual):** build Vite funcionando com o código da v26 em `src/legacy/app.js`, sem alterações de lógica.
- Próximo: extrair em módulos configuração/Firebase, autenticação/tema, Drive, IA, leitores e biblioteca.
- Identificadores técnicos antigos (chaves de localStorage, pasta do Drive, projeto Firebase) foram mantidos de propósito para não perder dados.
