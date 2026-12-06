// Page layout and app state. The flow has three steps:
//   1. Resume  -> upload, then review the parsed profile
//   2. Job     -> paste a job description
//   3. Report  -> the agent's analysis
import { useEffect, useRef, useState } from 'react'
import './App.css'
import { analyzeJob, getHealth, uploadResume } from './api'
import { clearResume, loadResume, saveResume, type SavedResume } from './storage'
import { DEFAULT_PREFERENCES, type AnalysisMode, type AnalyzeResponse, type CandidateProfile } from './types'
import { toProblem, type Problem } from './problem'
import { engineLabel } from './engine'
import Step from './components/Step'
import ResumeUpload from './components/ResumeUpload'
import ProfileEditor from './components/ProfileEditor'
import JobInput from './components/JobInput'
import ErrorNote from './components/ErrorNote'
import AnalysisProgress from './components/AnalysisProgress'
import EmptyReport from './components/EmptyReport'
import Report from './components/Report'

export default function App() {
  // Step 1: resume
  const [resume, setResume] = useState<SavedResume | null>(() => loadResume())
  const [readingFile, setReadingFile] = useState<string | null>(null)
  const [resumeProblem, setResumeProblem] = useState<Problem | null>(null)
  const [replacing, setReplacing] = useState(false)
  const [justUploaded, setJustUploaded] = useState(false)

  // Step 2 + 3: job and report
  const [jobDescription, setJobDescription] = useState('')
  const [mode, setMode] = useState<AnalysisMode>('fast') // Fast = 2 LLM calls, Agent = the model picks tools
  const [result, setResult] = useState<AnalyzeResponse | null>(null)
  const [analyzing, setAnalyzing] = useState(false)
  const [analyzeProblem, setAnalyzeProblem] = useState<Problem | null>(null)

  const [engine, setEngine] = useState<string | null>(null)
  const [setupIssue, setSetupIssue] = useState<Problem | null>(null) // server has no AI configured
  const reportRef = useRef<HTMLElement>(null)

  // Remember the resume + profile between visits
  useEffect(() => {
    if (resume) saveResume(resume)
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
    setResult(null)
  }

  /** fresh = true skips the server cache ("Run again") */
  async function handleAnalyze(fresh = false) {
    if (!resume) return
    setAnalyzing(true)
    setAnalyzeProblem(null)
    setResult(null)
    revealReport()
    try {
      setResult(await analyzeJob({ jobDescription, profile: resume.profile, resumeText: resume.resumeText, mode, fresh }))
    } catch (err) {
      setAnalyzeProblem(toProblem(err))
    } finally {
      setAnalyzing(false)
    }
  }

  // On narrow screens the report is below the form: bring it into view
  function revealReport() {
    const el = reportRef.current
    if (!el || window.matchMedia('(min-width: 960px)').matches) return
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' })
  }

  const showUpload = !resume || replacing
  const reportState = analyzing ? 'working' : analyzeProblem ? 'error' : result ? 'done' : 'empty'

  return (
    <div className="app">
      <header className="masthead">
        <div className="masthead__inner">
          <p className="wordmark">
            Job <span className="hl">fit</span> desk
          </p>
          <p className="masthead__tagline">Your resume, marked up against any job.</p>
          {engine && <p className="masthead__engine">{engine}</p>}
        </div>
      </header>

      {setupIssue && (
        <div className="setup-banner">
          <ErrorNote problem={setupIssue} />
        </div>
      )}

      <main className="desk">
        <div className="desk__intake">
          <Step number={1} title="Your resume" done={Boolean(resume) && !replacing}>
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
                <ProfileEditor
                  fileName={resume.fileName}
                  profile={resume.profile}
                  onChange={updateProfile}
                  onReplace={() => setReplacing(true)}
                  onForget={forgetResume}
                  justUploaded={justUploaded}
                />
              )
            )}
          </Step>

          <Step number={2} title="The job" done={Boolean(result)}>
            <JobInput
              value={jobDescription}
              onChange={setJobDescription}
              onSubmit={() => handleAnalyze()}
              mode={mode}
              onModeChange={setMode}
              busy={analyzing}
              blockedReason={resume ? null : 'Upload your resume first.'}
            />
          </Step>
        </div>

        <section className="desk__report" ref={reportRef} aria-labelledby="report-title" aria-busy={analyzing}>
          <h2 id="report-title" className="desk__report-title">
            <span className="step-number" aria-hidden="true">3</span> The report
          </h2>
          {reportState === 'working' && <AnalysisProgress mode={mode} />}
          {reportState === 'error' && analyzeProblem && (
            <ErrorNote problem={analyzeProblem} title="The analysis did not finish" />
          )}
          {reportState === 'done' && result && <Report result={result} onRunAgain={() => handleAnalyze(true)} resumeText={resume?.resumeText ?? ''} jobDescription={jobDescription} />}
          {reportState === 'empty' && <EmptyReport />}
        </section>
      </main>

      <footer className="footer">
        {engine && <>{engine}. </>}
        Your resume is sent to the AI model only to create the report. The server does not store it; this browser keeps a copy so you don't
        have to upload it again (use “Forget” to delete it).
      </footer>
    </div>
  )
}
