import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * Vite configuration for the Store Provisioning Dashboard.
 *
 * - React plugin enables fast refresh and JSX transform.
 * - Dev server proxies /api requests to the Platform API at localhost:3001.
 * - Build output goes to the dist/ directory for production deployment.
 */
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
  },
});
