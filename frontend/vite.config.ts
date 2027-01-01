import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const backendPort = process.env.BACKEND_PORT || '5050'
const frontendPort = Number(process.env.FRONTEND_PORT || 8083)

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: frontendPort,
    proxy: {
      '/api': `http://localhost:${backendPort}`
    }
  }
})
