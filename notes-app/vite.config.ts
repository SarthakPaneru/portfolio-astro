import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The Worker renders the HTML, so file names are fixed instead of hashed.
export default defineConfig({
  root: 'client',
  plugins: [react()],
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    cssCodeSplit: false,
    rollupOptions: {
      input: 'client/main.tsx',
      output: { entryFileNames: 'assets/app.js', assetFileNames: 'assets/app[extname]', codeSplitting: false },
    },
  },
});
