// Keywords to add to your resume (copyable chips) and an interview prep checklist.
import { useState } from 'react'
import type { Report } from '../types'
import { toast } from '../toast'
import './Panels.css'

export default function PrepPanel({ report }: { report: Report }) {
  const [copied, setCopied] = useState(false)
  const [checked, setChecked] = useState<Set<number>>(new Set())

  async function copyKeywords() {
    try {
      await navigator.clipboard.writeText(report.resumeKeywordsToAdd.join(', '))
      setCopied(true)
      toast('Copied')
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // Clipboard blocked: the chips are still selectable text
    }
  }

  function toggle(i: number) {
    setChecked((prev) => {
      const next = new Set(prev)
      if (next.has(i)) next.delete(i)
      else next.add(i)
      return next
    })
  }

  return (
    <div className="panel-stack">
      <section className="panel" aria-labelledby="keywords-title">
        <div className="panel__head">
          <h3 id="keywords-title" className="report-heading">
            Keywords to add to your resume
          </h3>
          {report.resumeKeywordsToAdd.length > 0 && (
            <button type="button" className="btn btn--text" onClick={copyKeywords}>
              {copied ? 'Copied' : 'Copy all'}
            </button>
          )}
        </div>
        {report.resumeKeywordsToAdd.length === 0 ? (
          <p className="muted">Your resume already uses the job's keywords.</p>
        ) : (
          <ul className="keywords">
            {report.resumeKeywordsToAdd.map((k) => (
              <li key={k}>{k}</li>
            ))}
          </ul>
        )}
        <span className="visually-hidden" aria-live="polite">
          {copied ? 'Keywords copied' : ''}
        </span>
      </section>

      <section className="panel" aria-labelledby="prep-title">
        <h3 id="prep-title" className="report-heading">
          Interview prep
        </h3>
        {report.interviewPrep.length === 0 ? (
          <p className="muted">No specific topics suggested.</p>
        ) : (
          <ul className="checklist">
            {report.interviewPrep.map((item, i) => (
              <li key={item}>
                <label className="checklist__item">
                  <input type="checkbox" checked={checked.has(i)} onChange={() => toggle(i)} />
                  <span>{item}</span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
