import { defineConfig } from 'vite';

export default defineConfig({
  // Relative asset URLs so dist/ works from any web server path (or a sub-folder).
  base: './',
  build: {
    outDir: 'dist',
    chunkSizeWarningLimit: 900,
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.js'],
  },
});
