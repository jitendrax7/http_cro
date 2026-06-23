import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      // In dev, proxy /admin and /api to the Express server
      '/admin': { target: 'http://localhost:4000', changeOrigin: true, credentials: true },
      '/api':   { target: 'http://localhost:4000', changeOrigin: true, credentials: true },
    }
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
  }
})
