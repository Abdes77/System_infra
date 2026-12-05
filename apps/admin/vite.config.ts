import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  server: { port: 3100, proxy: { '/api': 'http://localhost:3101' } },
});
