import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  root: 'mobile',
  base: './',
  plugins: [react()],
  build: {
    target: 'es2020',
    outDir: '../android/app/build/web',
    emptyOutDir: true,
  },
});
