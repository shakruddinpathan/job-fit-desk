// Page layout and app state. The flow has three steps:
//   1. Resume  -> upload, then review the parsed profile
//   2. Job     -> paste a job description
//   3. Report  -> the agent's analysis
// Above them: a hero with "Try it now" / "Try with a sample".
import { useEffect, useRef, useState } from 'react'
import './App.css'
import { analyzeJob, getHealth, uploadResume } from './api'
import { clearResume, loadResume, saveResume, type SavedResume } from './storage'
import { DEFAULT_PREFERENCES, type AnalysisMode, type AnalyzeResponse, type CandidateProfile } from './types'
import { toProblem, type Problem } from './problem'
import { engineLabel } from './engine'
import { SAMPLE_FILE, SAMPLE_JOB, SAMPLE_RESUME } from './sample'
import { toast } from './toast'
import { scrollToSection } from './scroll'
import Step from './components/Step'
import ResumeUpload from './components/ResumeUpload'
import ProfileEditor from './components/ProfileEditor'
import JobInput from './components/JobInput'
import ErrorNote from './components/ErrorNote'
import AnalysisProgress from './components/AnalysisProgress'
import EmptyReport from './components/EmptyReport'
import Report from './components/Report'
import ThemeToggle from './components/ThemeToggle'

const GITHUB_URL = 'https://github.com/shakruddinpathan'
const LINKEDIN_URL = 'https://www.linkedin.com/in/shakruddinpathan'

// Small line icons for "How it works" (24px grid, stroke = currentColor)
const ICONS = [
  <path key="u" d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M12 18v-6M9 15l3-3 3 3" />,
  <path key="j" d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M4 7h16a1 1 0 0 1 1 1v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a1 1 0 0 1 1-1zM3 12h18" />,
  <path key="r" d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
]

const HOW_IT_WORKS = [
  { title: 'Upload your resume', text: 'PDF, DOCX or TXT. Your skills and experience are pulled out for you.' },
  { title: 'Paste the job post', text: 'Pick a quick check or a deep check where the AI plans its own steps.' },
  { title: 'Get the report', text: 'Verdict, fit score, proof for every skill, gaps to fix and interview prep.' },
]

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** First non-empty line of the job post, for the collapsed step summary */
const firstLine = (text: string) => text.split('\n').find((l) => l.trim())?.trim() ?? ''

export default function App() {
  // Step 1: resume
  const [resume, setResume] = useState<SavedResume | null>(() => loadResume())
  const [readingFile, setReadingFile] = useState<string | null>(null)
  const [resumeProblem, setResumeProblem] = useState<Problem | null>(null)
  const [replacing, setReplacing] = useState(false)
  const [justUploaded, setJustUploaded] = useState(false)
  const [resumeOpen, setResumeOpen] = useState(false) // expanded after an upload so you can review it

  // Step 2 + 3: job and report
  const [jobDescription, setJobDescription] = useState('')
  const [mode, setMode] = useState<AnalysisMode>('fast') // Fast = 2 LLM calls, Agent = the model picks tools
  const [result, setResult] = useState<AnalyzeResponse | null>(null)
  const [analyzing, setAnalyzing] = useState(false)
  const [analyzeProblem, setAnalyzeProblem] = useState<Problem | null>(null)
  const [jobOpen, setJobOpen] = useState(false) // "Edit" on the collapsed job step

  const [engine, setEngine] = useState<string | null>(null)
  const [setupIssue, setSetupIssue] = useState<Problem | null>(null) // server has no AI configured
  const reportRef = useRef<HTMLElement>(null)
  const progressRef = useRef<HTMLDivElement>(null)

  // Remember the resume + profile between visits
  // (the sample resume is never saved, so it can't replace yours)
  useEffect(() => {
    if (resume && resume.fileName !== SAMPLE_FILE) saveResume(resume)
  }, [resume])

  // Show which AI is running (quietly ignore errors: it's only a label)
  useEffect(() => {
    getHealth()
      .then((h) => {
        if (h.setupProblem) {
          setEngine('AI not set up')
          setSetupIssue({ message: h.setupProblem.error, hint: h.setupProblem.hint })
        } else {
          setEngine(engineLabel(h.provider, h.model))
        }
      })
      .catch(() => setEngine(null))
  }, [])

  async function handleFile(file: File) {
    setReadingFile(file.name)
    setResumeProblem(null)
    try {
      const { resumeText, profile } = await uploadResume(file)
      // Keep the preferences you already set when you replace a resume
      const preferences = resume?.profile.preferences ?? DEFAULT_PREFERENCES
      setResume({ fileName: file.name, resumeText, profile: { ...profile, preferences } })
      setReplacing(false)
      setJustUploaded(true)
      setResumeOpen(true)
      setResult(null) // an old report belongs to the old resume
    } catch (err) {
      setResumeProblem(toProblem(err))
    } finally {
      setReadingFile(null)
    }
  }

  function updateProfile(profile: CandidateProfile) {
    setResume((r) => (r ? { ...r, profile } : r))
  }

  function forgetResume() {
    clearResume()
    setResume(null)
    setReplacing(false)
    setResumeOpen(false)
    setResult(null)
  }

  /** fresh = true skips the server cache ("Run again"). `input` overrides state (used by the sample). */
  async function handleAnalyze(fresh = false, input?: { resume: SavedResume; jobDescription: string; mode: AnalysisMode }) {
    const r = input?.resume ?? resume
    if (!r) return
    setAnalyzing(true)
    setAnalyzeProblem(null)
    setResult(null)
    setJobOpen(false)
    try {
      const res = await analyzeJob({
        jobDescription: input?.jobDescription ?? jobDescription,
        profile: r.profile,
        resumeText: r.resumeText,
        mode: input?.mode ?? mode,
        fresh,
      })
      setResult(res)
      if (res.cached) toast('Saved result, no tokens used')
    } catch (err) {
      setAnalyzeProblem(toProblem(err))
    } finally {
      setAnalyzing(false)
    }
  }

  /** One click: fictional resume + job, then a Quick check */
  function trySample() {
    setResume(SAMPLE_RESUME)
    setReplacing(false)
    setResumeOpen(false)
    setJustUploaded(false)
    setJobDescription(SAMPLE_JOB)
    setMode('fast')
    handleAnalyze(false, { resume: SAMPLE_RESUME, jobDescription: SAMPLE_JOB, mode: 'fast' })
  }

  /** "Try it now": jump to step 1 and focus its first control */
  function startNow() {
    const el = document.getElementById('step-1-section')
    el?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' })
    el?.querySelector<HTMLElement>('button:not([disabled]), textarea, input:not([type=file])')?.focus({ preventScroll: true })
  }

  const showUpload = !resume || replacing
  const resumeDone = Boolean(resume) && !replacing
  const jobDone = analyzing || Boolean(result)
  const current = !resumeDone ? 0 : !jobDone ? 1 : 2
  const stepState = (i: number) => (i < current || (i === 2 && result) ? 'done' : i === current ? 'current' : 'next')
  const reportState = analyzing ? 'working' : analyzeProblem ? 'error' : result ? 'done' : 'empty'

  // Follow the analysis: progress while it runs, then the top of the report (or the error)
  useEffect(() => {
    if (reportState === 'working') scrollToSection(progressRef.current)
    else if (reportState !== 'empty') scrollToSection(reportRef.current)
  }, [reportState])

  return (
    <div className="app">
      <a className="skip-link" href="#step-1-section">
        Skip to the app
      </a>
      <header className="masthead">
        <div className="masthead__inner">
          <p className="wordmark">
            Job <span className="hl">fit</span> desk
          </p>
          <div className="masthead__right">
            {engine && (
              <p className="masthead__engine" title="AI provider and model in use">
                <span className={`dot${setupIssue ? ' dot--off' : ''}`} aria-hidden="true" />
                <span className="masthead__engine-name">{engine}</span>
              </p>
            )}
            <ThemeToggle />
          </div>
        </div>
      </header>

      <section className="hero" aria-labelledby="hero-title">
        {/* Slowly drifting colour glow behind the hero (decorative) */}
        <div className="hero__glow" aria-hidden="true" />
        <div className="hero__inner">
          <p className="hero__eyebrow">
            <span className="hero__eyebrow-dot" aria-hidden="true" /> AI job-fit agent for your resume
          </p>
          <h1 id="hero-title" className="hero__title">
            Know if a job fits you, <span className="hl">before</span> you apply.
          </h1>
          <p className="hero__lead">
            Upload a resume and paste a job post. An AI agent checks every skill the job asks for, marks the proof in the resume, and gives a
            clear verdict.
          </p>
          <div className="hero__actions">
            <button type="button" className="btn btn--primary btn--lg" onClick={startNow}>
              Try it now
            </button>
            <button type="button" className="btn btn--secondary btn--lg" onClick={trySample} disabled={analyzing}>
              Try with a sample
            </button>
          </div>
          <p className="hero__note">The sample uses a fictional resume and job, so you can see a full report in one click.</p>

          <ol className="how" aria-label="How it works">
            {HOW_IT_WORKS.map((s, i) => (
              <li key={s.title} className="how__item" style={{ animationDelay: `${100 + i * 70}ms` }}>
                <span className="how__icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    {ICONS[i]}
                  </svg>
                </span>
                <div>
                  <p className="how__step">Step {i + 1}</p>
                  <p className="how__title">{s.title}</p>
                  <p className="how__text">{s.text}</p>
                </div>
              </li>
            ))}
          </ol>

          <ul className="tech" aria-label="Built with">
            <li>React</li>
            <li>TypeScript</li>
            <li>Node.js</li>
            <li>AI Agent{engine && !setupIssue ? ` (${engine})` : ''}</li>
          </ul>
        </div>
      </section>

      {setupIssue && (
        <div className="setup-banner">
          <ErrorNote problem={setupIssue} title="The AI is not set up on this server" />
        </div>
      )}

      {/* Progress: Resume -> Job -> Report */}
      <nav className="stepper" aria-label="Progress">
        {/* Mobile: compact "Step x of 3" + progress bar */}
        <div className="stepper__compact" aria-hidden="true">
          <span>
            Step {Math.min(current + 1, 3)} of 3 · <strong>{['Resume', 'Job', 'Report'][current]}</strong>
          </span>
          <span className="stepper__bar">
            <span style={{ width: `${((result ? 3 : current + 0.5) / 3) * 100}%` }} />
          </span>
        </div>
        <ol>
          {['Resume', 'Job', 'Report'].map((label, i) => {
            const state = stepState(i)
            return (
              <li key={label} className={`stepper__item stepper__item--${state}`} aria-current={state === 'current' ? 'step' : undefined}>
                <span className="stepper__dot" aria-hidden="true">
                  {state === 'done' ? '✓' : i + 1}
                </span>
                {label}
                <span className="visually-hidden"> ({state === 'done' ? 'done' : state === 'current' ? 'current step' : 'next'})</span>
              </li>
            )
          })}
        </ol>
      </nav>

      <main className="desk">
        <div className="desk__intake">
          <Step
            number={1}
            title="Your resume"
            done={resumeDone}
            collapsed={resumeDone && !resumeOpen}
            summary={resume && `${resume.fileName}${resume.profile.name ? ` · ${resume.profile.name}` : ''} · ${resume.profile.strongSkills.length + resume.profile.basicSkills.length} skills`}
            onEdit={() => setResumeOpen(true)}
          >
            {showUpload ? (
              <>
                <ResumeUpload onFile={handleFile} readingFile={readingFile} />
                {resumeProblem && <ErrorNote problem={resumeProblem} />}
                {replacing && !readingFile && (
                  <button className="btn btn--text" type="button" onClick={() => setReplacing(false)}>
                    Keep current resume
                  </button>
                )}
              </>
            ) : (
              resume && (
                <>
                  <ProfileEditor
                    fileName={resume.fileName}
                    profile={resume.profile}
                    onChange={updateProfile}
                    onReplace={() => setReplacing(true)}
                    onForget={forgetResume}
                    justUploaded={justUploaded}
                  />
                  <button
                    type="button"
                    className="btn btn--primary btn--block cta-sticky"
                    onClick={() => {
                      setResumeOpen(false)
                      document.getElementById('job-description')?.focus()
                    }}
                  >
                    Looks good, continue
                  </button>
                </>
              )
            )}
          </Step>

          <Step
            number={2}
            title="The job"
            done={jobDone}
            collapsed={jobDone && !jobOpen}
            summary={`${firstLine(jobDescription)} · ${mode === 'fast' ? 'Quick check' : 'Deep check'}`}
            onEdit={() => setJobOpen(true)}
          >
            <JobInput
              value={jobDescription}
              onChange={setJobDescription}
              onSubmit={() => handleAnalyze()}
              mode={mode}
              onModeChange={setMode}
              busy={analyzing}
              blockedReason={resume ? null : 'Add your resume in step 1 first, or press “Try with a sample” above.'}
            />
          </Step>
        </div>

        <section className="desk__report scroll-target" ref={reportRef} aria-labelledby="report-title" aria-busy={analyzing}>
          <h2 id="report-title" className="desk__report-title" tabIndex={-1} data-focus>
            <span className={`step-number${result ? ' step-number--done' : ''}`} aria-hidden="true">
              {result ? '✓' : 3}
            </span>{' '}
            The report
          </h2>
          {reportState === 'working' && (
            <div ref={progressRef} className="scroll-target">
              <AnalysisProgress mode={mode} />
            </div>
          )}
          {reportState === 'error' && analyzeProblem && (
            <div className="report-error">
              <ErrorNote problem={analyzeProblem} title="The analysis did not finish" />
              <button type="button" className="btn btn--secondary" onClick={() => handleAnalyze()}>
                Try again
              </button>
            </div>
          )}
          {reportState === 'done' && result && (
            <Report result={result} onRunAgain={() => handleAnalyze(true)} resumeText={resume?.resumeText ?? ''} jobDescription={jobDescription} />
          )}
          {reportState === 'empty' && (
            <EmptyReport
              nextStep={resume ? 'Paste a job description in step 2 and press “Analyse this job”.' : 'Upload your resume in step 1.'}
              onSample={trySample}
            />
          )}
        </section>
      </main>

      <footer className="footer">
        <div className="footer__inner">
          <p className="footer__privacy">
            Your resume is sent to the AI model only to create the report. The server does not store it; this browser keeps a copy so you
            don't have to upload it again (use “Forget” to delete it).
          </p>
          <p className="footer__credit">
            Built by Shakruddeen ·{' '}
            <a href={GITHUB_URL} target="_blank" rel="noreferrer">
              GitHub
            </a>{' '}
            ·{' '}
            <a href={LINKEDIN_URL} target="_blank" rel="noreferrer">
              LinkedIn
            </a>
          </p>
        </div>
      </footer>

      <Toaster />
    </div>
  )
}

/** Shows toast() messages bottom-centre for ~2.4 s (CSS handles in/out). */
function Toaster() {
  const [items, setItems] = useState<{ id: number; text: string }[]>([])
  useEffect(() => {
    let next = 0
    const onToast = (e: Event) => {
      const item = { id: ++next, text: (e as CustomEvent<string>).detail }
      setItems((list) => [...list, item])
      setTimeout(() => setItems((list) => list.filter((t) => t.id !== item.id)), 2400)
    }
    window.addEventListener('app:toast', onToast)
    return () => window.removeEventListener('app:toast', onToast)
  }, [])
  return (
    <div className="toasts" role="status" aria-live="polite">
      {items.map((t) => (
        <p key={t.id} className="toast">
          <span aria-hidden="true">✓</span> {t.text}
        </p>
      ))}
    </div>
  )
}
