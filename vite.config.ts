import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  // Forward /api calls from the React app to the agent server
  server: { proxy: { '/api': 'http://localhost:3001' } },
})
