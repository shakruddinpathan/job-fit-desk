// Top of the report: the verdict as a plain sentence, the summary,
// the fit score as a segmented bar, and the strengths with evidence.
import { useEffect, useRef } from 'react'
import type { Report, Verdict } from '../types'
import './VerdictHeader.css'

const SENTENCE: Record<Verdict, [string, string]> = {
  APPLY: ['Apply', 'strong match for this role'],
  MAYBE: ['Maybe', 'worth a closer look'],
  SKIP: ['Skip', 'not a good fit right now'],
}

const SEGMENTS = 20 // each segment = 5 points

export default function VerdictHeader({ report }: { report: Report }) {
  const headingRef = useRef<HTMLHeadingElement>(null)
  const [word, rest] = SENTENCE[report.verdict]
  const band = report.fitScore >= 70 ? 'high' : report.fitScore >= 45 ? 'mid' : 'low'
  const filled = Math.round(report.fitScore / (100 / SEGMENTS))

  // Move keyboard / screen-reader focus to the result when it arrives
  useEffect(() => headingRef.current?.focus({ preventScroll: true }), [])

  return (
    <header className="verdict">
      <h3 className="verdict__sentence" ref={headingRef} tabIndex={-1}>
        <span className="hl">{word}</span> — {rest}
      </h3>
      {report.summary && <p className="verdict__summary">{report.summary}</p>}

      <div className="score">
        <div className="score__label">
          <span id="fit-score-label">Fit score</span>
          <span className="score__value">
            {report.fitScore}
            <span className="muted"> / 100</span>
          </span>
        </div>
        <div
          className={`score__bar score__bar--${band}`}
          role="meter"
          aria-labelledby="fit-score-label"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={report.fitScore}
        >
          {Array.from({ length: SEGMENTS }, (_, i) => (
            <span key={i} className={i < filled ? 'score__seg score__seg--on' : 'score__seg'} />
          ))}
        </div>
        <div className="score__scale" aria-hidden="true">
          <span>0</span>
          <span>Skip</span>
          <span>Maybe</span>
          <span>Apply</span>
          <span>100</span>
        </div>
      </div>

      {report.strengths.length > 0 && (
        <div className="verdict__strengths">
          <p className="label">Why it fits</p>
          <ul>
            {report.strengths.map((s) => (
              <li key={s.point}>
                <span className="verdict__point">{s.point}</span>
                {s.evidence && (
                  <span className="verdict__evidence">
                    <span className="hl">{s.evidence}</span>
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </header>
  )
}
