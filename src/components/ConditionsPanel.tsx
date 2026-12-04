// Job conditions (location, experience, shifts...) and what the job doesn't say.
import type { ConditionsResult } from '../types'
import './Panels.css'

interface Props {
  conditions: ConditionsResult | null
  missingInfo: string[]
}

export default function ConditionsPanel({ conditions, missingInfo }: Props) {
  // Merge the model's list with the deterministic one, without duplicates
  const notMentioned = [...missingInfo, ...(conditions?.notMentioned ?? [])].filter(
    (item, i, all) => all.findIndex((x) => x.toLowerCase() === item.toLowerCase()) === i,
  )
  const hasConditions = conditions && conditions.issues.length + conditions.positives.length > 0

  return (
    <div className="conditions">
      <section className="panel" aria-labelledby="conditions-title">
        <h3 id="conditions-title" className="report-heading">
          Job conditions
        </h3>
        {!hasConditions ? (
          <p className="muted">The job states no conditions to check.</p>
        ) : (
          <ul className="marks">
            {conditions.issues.map((text) => (
              <li key={text} className="mark mark--issue">
                <span className="mark__icon" aria-hidden="true">!</span>
                <span className="visually-hidden">Issue: </span>
                {text}
              </li>
            ))}
            {conditions.positives.map((text) => (
              <li key={text} className="mark mark--ok">
                <span className="mark__icon" aria-hidden="true">✓</span>
                <span className="visually-hidden">Good: </span>
                {text}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="panel" aria-labelledby="unsaid-title">
        <h3 id="unsaid-title" className="report-heading">
          Not mentioned in the job
        </h3>
        {notMentioned.length === 0 ? (
          <p className="muted">The job covers the important details.</p>
        ) : (
          <>
            <p className="panel__intro">Ask the recruiter about these before you invest time:</p>
            <ul className="unsaid">
              {notMentioned.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </>
        )}
      </section>
    </div>
  )
}
