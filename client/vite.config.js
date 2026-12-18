import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // Forward API calls to Express in development, so the browser sees one origin.
    proxy: { '/api': 'http://localhost:5000' },
  },
  build: { chunkSizeWarningLimit: 1000 },
  test: { environment: 'node' },
});
