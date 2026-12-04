// Gaps between you and the job, most serious first, each with how to fix it.
import type { Report, Severity } from '../types'
import './Panels.css'

const ORDER: Record<Severity, number> = { high: 0, medium: 1, low: 2 }
const LABEL: Record<Severity, string> = { high: 'High', medium: 'Medium', low: 'Low' }

export default function GapsPanel({ gaps }: { gaps: Report['gaps'] }) {
  const sorted = [...gaps].sort((a, b) => ORDER[a.severity] - ORDER[b.severity])
  return (
    <section className="panel" aria-labelledby="gaps-title">
      <h3 id="gaps-title" className="report-heading">
        Gaps
      </h3>
      {sorted.length === 0 ? (
        <p className="muted">No real gaps found for this job.</p>
      ) : (
        <ul className="gaps">
          {sorted.map((gap) => (
            <li key={gap.point} className="gap">
              <div className="gap__head">
                <span className={`badge badge--${gap.severity}`}>
                  {LABEL[gap.severity]}
                  <span className="visually-hidden"> severity</span>
                </span>
                <span className="gap__point">{gap.point}</span>
              </div>
              {gap.howToFix && (
                <p className="gap__fix">
                  <span className="gap__fix-label">How to fix:</span> {gap.howToFix}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
