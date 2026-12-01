import { defineConfig } from 'vite';

// GitHub Pages project site. Local dev and preview use "/" unless VITE_BASE is set.
export default defineConfig({
  base: process.env.VITE_BASE || '/',
  build: {
    target: 'es2022',
    sourcemap: false,
  },
  server: {
    host: '0.0.0.0',
    port: 5173,
  },
});
