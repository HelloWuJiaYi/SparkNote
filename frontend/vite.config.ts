import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const backendTarget = process.env.SPARKNOTE_BACKEND_URL || 'http://127.0.0.1:4010';

export default defineConfig({
  base: './',
  plugins: [react()],
  define: {
    __VUE_OPTIONS_API__: 'false',
    __VUE_PROD_DEVTOOLS__: 'false',
    __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false'
  },
  server: {
    port: Number(process.env.SPARKNOTE_FRONTEND_PORT || 5173),
    proxy: {
      '/api': backendTarget,
      '/uploads': backendTarget
    }
  }
});
