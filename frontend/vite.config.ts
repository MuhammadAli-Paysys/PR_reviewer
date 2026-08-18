import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

// In Docker, the API container is reachable at `http://api:3000`.
// In local dev (outside Docker), it's at `http://localhost:3000`.
const apiTarget = process.env['VITE_API_PROXY_TARGET'] ?? 'http://localhost:3000';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': resolve(__dirname, 'src'),
    },
  },
  server: {
    host: true, // listen on 0.0.0.0 so the container is reachable from the host
    port: 5173,
    proxy: {
      '/reviews': {
        target: apiTarget,
        changeOrigin: true,
      },
    },
  },
});
