import { defineConfig } from 'vite';

// base './' = caminhos relativos: funciona em qualquer endereço do GitHub Pages
// (usuario.github.io/nome-do-repo/) sem precisar configurar o nome do repositório.
export default defineConfig({
  base: './',
  // O leitor de Pages (biblioteca cupertino-files) é um bloco grande carregado só quando um .pages é aberto.
  build: { outDir: 'dist', sourcemap: false, chunkSizeWarningLimit: 1600 }
});
