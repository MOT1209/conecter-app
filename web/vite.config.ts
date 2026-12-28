import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/signal': { target: 'ws://localhost:8080', ws: true },
      '/code': { target: 'ws://localhost:8080', ws: true },
      '/lobby': { target: 'ws://localhost:8080', ws: true },
      '/presence': { target: 'ws://localhost:8080', ws: true },
      '/config.json': 'http://localhost:8080',
    },
  },
});
