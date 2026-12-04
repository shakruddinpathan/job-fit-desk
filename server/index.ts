// Express server. ONE service: it serves the API and, after `npm run build`,
// the React app too. API keys stay on the server (never in the browser).
//   GET  /api/health   -> { ok, provider, model } (also Render's health check)
//   POST /api/resume   -> upload a resume, get { resumeText, profile }
//   POST /api/analyze  -> run the agent, get the full report
//   GET  everything else -> the React app (dist/index.html)
import 'dotenv/config'
import { existsSync } from 'node:fs'
import path from 'node:path'
import express, { type NextFunction, type Request, type Response } from 'express'
import multer from 'multer'
import { rateLimit } from 'express-rate-limit'
import type { ApiError, Profile, ResumeResponse } from '../src/types.ts'
import { runAnalysis } from './analyze.ts'
import { sha256, TtlCache } from './cache.ts'
import { AppError, asRecord, getModelName, getProvider } from './llm.ts'
import { detectKind, extractResumeText, MAX_RESUME_BYTES, MAX_RESUME_CHARS, parseProfile } from './resume.ts'
import { cleanCandidate } from './validate.ts'

const JOB_MIN_CHARS = 50
const JOB_MAX_CHARS = 20_000

const app = express()
app.disable('x-powered-by')
// Render (like most hosts) sits behind one proxy. This makes req.ip the real
// visitor IP, so the rate limit counts per visitor, not per proxy.
app.set('trust proxy', 1)

// Public demo protection: 20 API calls per 10 minutes per IP.
// The health check is skipped so the host's monitoring never gets blocked.
app.use(
  '/api',
  rateLimit({
    windowMs: 10 * 60 * 1000,
    limit: 20,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skip: (req) => req.path === '/health',
    message: { error: 'Too many requests. Please wait a few minutes.', hint: 'This free demo limits how often each visitor can run the agent.' } satisfies ApiError,
  }),
)

// JSON bodies up to 100 KB. Enough for a job description + resume text.
app.use(express.json({ limit: '100kb' }))

// Uploads stay in memory (never written to disk) and are capped at 5 MB
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_RESUME_BYTES, files: 1 },
  fileFilter: (_req, file, done) => {
    if (detectKind(file.originalname)) done(null, true)
    else done(new AppError(`"${file.originalname}" is not a supported file.`, 'Upload a PDF, DOCX or TXT resume.', 400))
  },
})

// ---------- API ----------

// Parsed resumes, keyed by a hash of the resume text: uploading the same resume again costs 0 tokens
const profileCache = new TtlCache<Profile>(50)

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, provider: getProvider(), model: getModelName() })
})

app.post('/api/resume', upload.single('resume'), async (req, res) => {
  if (!req.file) throw new AppError('No file was uploaded.', 'Choose a PDF, DOCX or TXT resume and try again.', 400)
  const resumeText = await extractResumeText(req.file.buffer, req.file.originalname)
  const key = sha256(`${getProvider()}:${getModelName()}:${resumeText}`)
  const profile = profileCache.get(key) ?? (await parseProfile(resumeText))
  profileCache.set(key, profile)
  const body: ResumeResponse = { resumeText, profile }
  res.json(body)
})

app.post('/api/analyze', async (req, res) => {
  const body = asRecord(req.body as unknown)
  // Keep line breaks: the job's structure (headings, bullet lists) helps the model
  const jobDescription = typeof body.jobDescription === 'string' ? body.jobDescription.trim() : ''
  const resumeText = typeof body.resumeText === 'string' ? body.resumeText.slice(0, MAX_RESUME_CHARS) : ''
  if (jobDescription.length < JOB_MIN_CHARS) {
    throw new AppError('The job description is too short.', `Paste the full job description (at least ${JOB_MIN_CHARS} characters).`, 400)
  }
  if (jobDescription.length > JOB_MAX_CHARS) {
    throw new AppError('The job description is too long.', `Keep it under ${JOB_MAX_CHARS.toLocaleString('en')} characters: remove the company boilerplate.`, 400)
  }
  if (resumeText.length < 100) throw new AppError('No resume was sent.', 'Upload your resume first (step 1).', 400)

  // Never trust the browser: clean the profile the same way as LLM output
  res.json(
    await runAnalysis({
      jobDescription,
      resumeText,
      profile: cleanCandidate(body.profile),
      mode: body.mode === 'agent' ? 'agent' : 'fast', // Fast is the default
      fresh: body.fresh === true,
    }),
  )
})

// Unknown /api routes get a JSON 404, not the React page
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'This API route does not exist.' } satisfies ApiError)
})

// ---------- The React app (production) ----------

// After `npm run build`, dist/ holds the app. Serve its files, and send
// index.html for every other GET so a page reload on any URL still works.
// In development dist/ may not exist: Vite serves the app instead.
const distDir = path.resolve(import.meta.dirname, '..', 'dist')
const indexHtml = path.join(distDir, 'index.html')
if (existsSync(indexHtml)) {
  app.use(express.static(distDir))
  app.get(/^(?!\/api(\/|$)).*/, (_req, res) => res.sendFile(indexHtml))
}

// ---------- Errors ----------

/** body-parser marks its errors with a `type` such as "entity.too.large". */
function bodyErrorType(err: unknown): string | undefined {
  if (typeof err !== 'object' || err === null || !('type' in err)) return undefined
  return typeof err.type === 'string' ? err.type : undefined
}

// One error handler for everything: always { error, hint }.
// Privacy: we never log request bodies, so resumes and job descriptions stay out of the logs.
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  let status = 500
  let payload: ApiError = { error: 'Something went wrong on the server.', hint: 'Try again. If it keeps happening, check the server logs.' }
  const bodyType = bodyErrorType(err)

  if (err instanceof AppError) {
    status = err.status
    payload = { error: err.message, hint: err.hint }
  } else if (err instanceof multer.MulterError) {
    status = 400
    payload = err.code === 'LIMIT_FILE_SIZE'
      ? { error: 'The file is larger than 5 MB.', hint: 'Upload a smaller file, e.g. a PDF without images.' }
      : { error: `Upload failed: ${err.message}`, hint: 'Try again with a single PDF, DOCX or TXT file.' }
  } else if (bodyType === 'entity.too.large') {
    status = 413
    payload = { error: 'The request is too large.', hint: 'Shorten the job description, or upload a shorter resume.' }
  } else if (bodyType === 'entity.parse.failed') {
    // Not logged: the parser's message can contain a piece of the body
    status = 400
    payload = { error: 'The request was not valid JSON.', hint: 'Reload the page and try again.' }
  } else {
    // Unexpected bug: log the stack (code locations), never the request data
    console.error(err instanceof Error ? err.stack : 'Unknown error')
  }
  res.status(status).json(payload)
})

// 0.0.0.0 = accept connections from outside the container (needed on Render)
const PORT = Number(process.env.PORT) || 3001
app.listen(PORT, '0.0.0.0', () => {
  console.log(`Job fit desk on http://localhost:${PORT} (provider: ${getProvider()}, model: ${getModelName()})`)
})
