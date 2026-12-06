// "Tailor my resume for this job": one click, then before → after bullets.
// The server only rewords what the resume already says; anything it cannot prove is listed as "Not added".
import { useState } from 'react'
import { tailorResume } from '../api'
import { toProblem, type Problem } from '../problem'
import type { AnalyzeResponse, TailorResponse, TailoredResume as Tailored } from '../types'
import ErrorNote from './ErrorNote'
import './TailoredResume.css'

interface Props {
  result: AnalyzeResponse
  resumeText: string
  jobDescription: string
}

/** Wrap each job keyword in the yellow highlighter. */
function highlight(text: string, keywords: string[]) {
  const terms = keywords.filter(Boolean).map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  if (terms.length === 0) return text
  const re = new RegExp(`(${terms.join('|')})`, 'gi')
  return text.split(re).map((part, i) => (i % 2 === 1 ? <mark key={i} className="hl">{part}</mark> : part))
}

/** Plain text for Copy all and Download .txt. */
function toText(t: Tailored): string {
  const lines = [t.headline, '', t.summary, '', 'Skills: ' + t.skills.join(', '), '', 'Experience:']
  for (const b of t.experienceBullets) lines.push(`• ${b.rewritten}`)
  return lines.join('\n').trim() + '\n'
}

export default function TailoredResume({ result, resumeText, jobDescription }: Props) {
  const [data, setData] = useState<TailorResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [problem, setProblem] = useState<Problem | null>(null)
  const [copied, setCopied] = useState(false)

  async function handleTailor() {
    setLoading(true)
    setProblem(null)
    try {
      setData(await tailorResume({ jobDescription, resumeText, skills: result.skills, keywords: result.report.resumeKeywordsToAdd }))
    } catch (err) {
      setProblem(toProblem(err))
    } finally {
      setLoading(false)
    }
  }

  async function handleCopy(t: Tailored) {
    await navigator.clipboard.writeText(toText(t))
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  function handleDownload(t: Tailored) {
    const url = URL.createObjectURL(new Blob([toText(t)], { type: 'text/plain' }))
    const a = document.createElement('a')
    a.href = url
    a.download = 'tailored-resume.txt'
    a.click()
    URL.revokeObjectURL(url)
  }

  if (!data) {
    return (
      <section className="tailor">
        <button type="button" className="btn btn--primary" onClick={handleTailor} disabled={loading}>
          {loading ? 'Tailoring your resume…' : 'Tailor my resume for this job'}
        </button>
        <p className="muted">Rewords only what your resume already says. Nothing is invented.</p>
        {problem && <ErrorNote problem={problem} title="Could not tailor the resume" />}
      </section>
    )
  }

  const t = data.tailored
  const allKeywords = [...t.keywordsAdded, ...t.experienceBullets.flatMap((b) => b.keywordsUsed)]
  return (
    <section className="tailor" aria-labelledby="tailor-title">
      <div className="tailor__head">
        <h3 id="tailor-title" className="report-heading">
          Tailored resume
        </h3>
        <div className="tailor__actions">
          <button type="button" className="btn btn--secondary" onClick={() => handleCopy(t)}>
            {copied ? 'Copied' : 'Copy all'}
          </button>
          <button type="button" className="btn btn--secondary" onClick={() => handleDownload(t)}>
            Download .txt
          </button>
        </div>
      </div>
      {data.cached && <p className="muted">Saved result, no tokens used.</p>}

      {t.headline && <p className="tailor__headline">{highlight(t.headline, allKeywords)}</p>}
      {t.summary && <p>{highlight(t.summary, allKeywords)}</p>}
      {t.skills.length > 0 && <p><strong>Skills:</strong> {highlight(t.skills.join(', '), allKeywords)}</p>}

      {t.experienceBullets.length === 0 ? (
        <p className="muted">No bullets could be safely reworded. Your resume already fits as written.</p>
      ) : (
        <ol className="tailor__bullets">
          {t.experienceBullets.map((b, i) => (
            <li key={i} className="tailor__bullet">
              <p className="tailor__before"><span className="tailor__label">Before</span> {b.original}</p>
              <p className="tailor__after"><span className="tailor__label">After</span> {highlight(b.rewritten, b.keywordsUsed)}</p>
            </li>
          ))}
        </ol>
      )}

      <div className="tailor__lists">
        <div>
          <h4>Keywords added</h4>
          {t.keywordsAdded.length ? <ul>{t.keywordsAdded.map((k) => <li key={k}>{k}</li>)}</ul> : <p className="muted">None</p>}
        </div>
        <div>
          <h4>Not added (no proof)</h4>
          {t.missingButNotAdded.length ? <ul>{t.missingButNotAdded.map((k) => <li key={k}>{k}</li>)}</ul> : <p className="muted">None</p>}
        </div>
      </div>
    </section>
  )
}
