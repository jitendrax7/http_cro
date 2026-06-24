import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Shared proxy target — change this one line for local vs remote
const API = 'http://13.60.64.227:4000';

const proxyOpts = {
  target:             API,
  changeOrigin:       true,
  secure:             false,   // allow HTTP targets
  // Rewrite cookie domain from remote host → localhost so browser stores/sends them
  cookieDomainRewrite: { '*': '' },
};

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/admin': proxyOpts,
      '/api':   proxyOpts,
    }
  },
  build: {
    outDir:    'dist',
    sourcemap: false,
  }
})

