import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const dotlightRoot = fileURLToPath(new URL('./vendor/dotlight', import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: {
    dedupe: ['react', 'react-dom'],
  },
  server: {
    port: 5188,
    fs: {
      allow: [repoRoot, dotlightRoot],
    },
  },
});
