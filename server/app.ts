// The Express app: every /api route, the rate limit and the error handler.
// It is EXPORTED, not started, so it can run in two ways:
//   - server/index.ts  -> a normal long-running server (local, Render): app.listen()
//   - api/index.ts     -> a Vercel serverless function: Vercel calls the app per request
// API keys stay on the server (never in the browser).
//   GET  /api/health   -> { ok, provider, model, setupProblem }
//   POST /api/resume   -> upload a resume, get { resumeText, profile }
//   POST /api/analyze  -> run the analysis (Fast or Agent mode), get the full report
//   POST /api/tailor   -> reword the resume for the analysed job (one LLM call)
//   POST /api/resume-pdf -> the final tailored CV as an A4 PDF (headless Chrome)
import 'dotenv/config'
import express, { type NextFunction, type Request, type Response } from 'express'
import multer from 'multer'
import { rateLimit } from 'express-rate-limit'
import type { ApiError, Profile, ResumeResponse, TailorResponse } from '../src/types.js'
import { runAnalysis } from './analyze.js'
import { sha256, TtlCache } from './cache.js'
import { AppError, asRecord, getModelName, getProvider, setupProblem } from './llm.js'
import { detectKind, extractResumeText, MAX_RESUME_BYTES, MAX_RESUME_CHARS, parseProfile } from './resume.js'
import { tailorResume } from './tailor.js'
import { htmlToPdf } from './pdf.js'
import { parseCv, resumeDocument, type CvSection } from '../src/resumeTemplate.js'
import { asStringArray, cleanCandidate, cleanSkillLedger } from './validate.js'

const JOB_MIN_CHARS = 50
const JOB_MAX_CHARS = 20_000

const app = express()
app.disable('x-powered-by')
// Render and Vercel both sit behind one proxy. This makes req.ip the real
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

// Uploads stay in memory (never written to disk) and are capped at 4 MB
// (Vercel rejects request bodies over 4.5 MB before they reach the function)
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
  const problem = setupProblem()
  res.json({
    ok: true,
    provider: getProvider(),
    model: getModelName(),
    setupProblem: problem ? { error: problem.message, hint: problem.hint } : null,
  })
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

/** The job description and resume text from a request body, with the same size checks for every route. */
function readJobAndResume(body: Record<string, unknown>) {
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
  return { jobDescription, resumeText }
}

app.post('/api/analyze', async (req, res) => {
  const body = asRecord(req.body as unknown)
  const { jobDescription, resumeText } = readJobAndResume(body)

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

// Tailored resumes, keyed by a hash of resume + job + model: asking again costs 0 tokens
const tailorCache = new TtlCache<Omit<TailorResponse, 'cached'>>(50)

app.post('/api/tailor', async (req, res) => {
  const body = asRecord(req.body as unknown)
  const { jobDescription, resumeText } = readJobAndResume(body)
  const key = sha256(`tailor3:${getProvider()}:${getModelName()}:${resumeText}\n${jobDescription}`)
  const hit = tailorCache.get(key)
  if (hit) return void res.json({ ...hit, cached: true } satisfies TailorResponse)
  // Reuse the analysis the browser already has (cleaned, never trusted)
  const result = await tailorResume({
    jobDescription,
    resumeText,
    skills: cleanSkillLedger(body.skills),
    keywords: asStringArray(body.keywords, 15, 60),
  })
  tailorCache.set(key, result)
  res.json({ ...result, cached: false } satisfies TailorResponse)
})

/** The CV sent for the PDF: [{ title, lines: string[] }], size-checked. */
function readCvSections(raw: unknown): CvSection[] {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 30) {
    throw new AppError('No CV was sent.', 'Tailor your CV first, then download it.', 400)
  }
  let chars = 0
  const sections = raw.map((item) => {
    const s = asRecord(item)
    const title = typeof s.title === 'string' ? s.title.slice(0, 100) : ''
    const lines = Array.isArray(s.lines) ? s.lines.filter((l): l is string => typeof l === 'string').slice(0, 100) : []
    chars += title.length + lines.reduce((n, l) => n + l.length, 0)
    return { title, lines: lines.map((text) => ({ text: text.slice(0, 1000) })) }
  })
  if (chars > MAX_RESUME_CHARS) throw new AppError('The CV is too long for a PDF.', 'Remove some lines and try again.', 413)
  return sections
}

app.post('/api/resume-pdf', async (req, res) => {
  const sections = readCvSections(asRecord(req.body as unknown).sections)
  const cv = parseCv(sections) // typed + normalised, same as the preview
  const pdf = await htmlToPdf(resumeDocument(cv))
  // "<Name> Resume.pdf"
  const name = cv.name?.text ?? ''
  const safe = name.replace(/[^\p{L}\p{N} .'-]/gu, '').trim().slice(0, 60)
  const file = `${safe || 'Tailored'} Resume.pdf`
  res.setHeader('Content-Type', 'application/pdf')
  res.setHeader('Content-Disposition', `attachment; filename="${file.replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(file)}`)
  res.send(Buffer.from(pdf))
})

// Unknown /api routes get a JSON 404, not the React page
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'This API route does not exist.' } satisfies ApiError)
})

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
      ? { error: 'The file is larger than 4 MB.', hint: 'Upload a smaller file, e.g. a PDF without images.' }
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

export default app
