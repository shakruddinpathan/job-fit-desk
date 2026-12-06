// Top of the report: the verdict as a plain sentence, the summary,
// the fit score as an animated ring, and the strengths with evidence.
import { useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import type { Report, Verdict } from '../types'
import type { TailorCounts } from '../tailorCv'
import './VerdictHeader.css'

const SENTENCE: Record<Verdict, [string, string]> = {
  APPLY: ['Apply', 'strong match for this role'],
  MAYBE: ['Maybe', 'worth a closer look'],
  SKIP: ['Skip', 'not a good fit right now'],
}

const R = 52 // ring radius
const CIRC = 2 * Math.PI * R

/** Counts from 0 to `target` (~0.9 s, ease-out). Jumps straight there with reduced motion. */
function useCountUp(target: number) {
  const reduce = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const [value, setValue] = useState(reduce ? target : 0)
  useEffect(() => {
    if (reduce) return
    let frame = 0
    const start = performance.now()
    const tick = (now: number) => {
      const t = Math.min((now - start) / 900, 1)
      setValue(Math.round(target * (1 - (1 - t) ** 3)))
      if (t < 1) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [target, reduce])
  return value
}

interface Props {
  report: Report
  /** Scrolls to the tailored CV and starts tailoring */
  onTailor: () => void
  loading: boolean
  /** Set once the CV is tailored: shown as the summary chip */
  counts: TailorCounts | null
}

export default function VerdictHeader({ report, onTailor, loading, counts }: Props) {
  const headingRef = useRef<HTMLHeadingElement>(null)
  const [word, rest] = SENTENCE[report.verdict]
  const band = report.fitScore >= 70 ? 'high' : report.fitScore >= 45 ? 'mid' : 'low'
  const shown = useCountUp(report.fitScore)

  // Move keyboard / screen-reader focus to the result when it arrives
  useEffect(() => headingRef.current?.focus({ preventScroll: true }), [])

  return (
    <header className={`verdict verdict--${band}`}>
      <div className="verdict__top">
        {/* Score ring: the arc grows to the score while the number counts up */}
        <div
          className="ring"
          role="meter"
          aria-label="Fit score"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={report.fitScore}
          aria-valuetext={`${report.fitScore} out of 100`}
        >
          <svg viewBox="0 0 120 120" aria-hidden="true">
            <circle className="ring__track" cx="60" cy="60" r={R} />
            <circle
              className="ring__arc"
              cx="60"
              cy="60"
              r={R}
              strokeDasharray={CIRC}
              style={{ '--target': CIRC * (1 - report.fitScore / 100), '--circ': CIRC } as CSSProperties}
            />
          </svg>
          <span className="ring__value" aria-hidden="true">
            {shown}
            <small>/100</small>
          </span>
        </div>
        <div className="verdict__text">
          <p className="verdict__kicker">Verdict</p>
          <h3 className="verdict__sentence" ref={headingRef} tabIndex={-1}>
            <span className="hl">{word}</span> — {rest}
          </h3>
          {report.summary && <p className="verdict__summary">{report.summary}</p>}
        </div>
      </div>

      {/* Call to action: tailor the CV without scrolling to the bottom */}
      <div className="verdict__cta">
        {counts ? (
          <>
            <p className="verdict__chip" role="status">
              {counts.edited} lines improved · {counts.removed} removed · {counts.keywords} keywords added
            </p>
            <button type="button" className="btn btn--secondary" onClick={onTailor}>
              View tailored CV →
            </button>
          </>
        ) : (
          <>
            <div>
              <p className="verdict__cta-title">Want your CV tailored for this job?</p>
              <p className="verdict__cta-hint">We'll edit only what this job needs, nothing made up.</p>
            </div>
            <button type="button" className="btn btn--primary" onClick={onTailor} disabled={loading}>
              {loading ? 'Tailoring…' : 'Tailor my CV →'}
            </button>
          </>
        )}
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
