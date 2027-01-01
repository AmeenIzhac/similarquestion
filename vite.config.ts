import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  optimizeDeps: {
    include: ['lucide-react'],
  },
  server: {
    allowedHosts: true,
    proxy: {
      // The search function (api/search.ts) only runs on Vercel, so `npm run dev` asks the live one.
      '/api/search': { target: 'https://similarquestion.com', changeOrigin: true },
      '/api/openai': {
        target: 'https://api.openai.com',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/openai/, ''),
        secure: true,
      },
    },
  },
});
