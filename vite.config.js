import { defineConfig } from 'vite';

// base './' = caminhos relativos: funciona em qualquer endereço do GitHub Pages
// (usuario.github.io/nome-do-repo/) sem precisar configurar o nome do repositório.
export default defineConfig({
  base: './',
  build: { outDir: 'dist', sourcemap: false }
});
