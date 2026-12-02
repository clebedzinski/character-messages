import { defineConfig } from 'vite'

// Builds straight into ../site, which the GitHub Pages workflow publishes.
export default defineConfig({
  base: '/character-messages/',
  build: {
    outDir: '../site',
    emptyOutDir: true,
    target: 'es2022',
  },
})
