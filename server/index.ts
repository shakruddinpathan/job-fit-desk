// Long-running server for local use and hosts like Render: `npm start`.
// ONE service: the API (from app.ts) plus, after `npm run build`, the React app.
// On Vercel this file is NOT used: api/index.ts exports the app instead, and
// Vercel's CDN serves the React app.
import { existsSync } from 'node:fs'
import path from 'node:path'
import express from 'express'
import app from './app.js'
import { getModelName, getProvider } from './llm.js'

// After `npm run build`, dist/ holds the app. Serve its files, and send
// index.html for every other GET so a page reload on any URL still works.
// In development dist/ may not exist: Vite serves the app instead.
const distDir = path.resolve(import.meta.dirname, '..', 'dist')
const indexHtml = path.join(distDir, 'index.html')
if (existsSync(indexHtml)) {
  app.use(express.static(distDir))
  app.get(/^(?!\/api(\/|$)).*/, (_req, res) => res.sendFile(indexHtml))
}

// 0.0.0.0 = accept connections from outside the container (needed on Render)
const PORT = Number(process.env.PORT) || 3001
app.listen(PORT, '0.0.0.0', () => {
  console.log(`Job fit desk on http://localhost:${PORT} (provider: ${getProvider()}, model: ${getModelName()})`)
})
