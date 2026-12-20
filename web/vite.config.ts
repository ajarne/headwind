import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { forecasts } from './scripts/forecasts.ts';

export default defineConfig({
  // relative paths, so the site runs at any address, in a folder of a server included
  base: './',
  plugins: [react(), forecasts()],
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
});
