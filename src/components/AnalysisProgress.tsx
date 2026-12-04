// Shown while the agent works. The server answers in one go (no streaming yet),
// so we walk through the agent's usual stages on a timer. The last stage stays
// active until the real answer arrives.
import { useEffect, useState } from 'react'
import type { AnalysisMode } from '../types'
import './AnalysisProgress.css'

const STAGES: Record<AnalysisMode, string[]> = {
  fast: ['Reading the job', 'Matching skills in code', 'Finding resume evidence', 'Writing the report'],
  agent: ['Reading the job description', 'Matching skills', 'Finding evidence in your resume', 'Checking location, experience and shifts', 'Writing the report'],
}
const STAGE_MS: Record<AnalysisMode, number> = { fast: 1200, agent: 3500 }

export default function AnalysisProgress({ mode }: { mode: AnalysisMode }) {
  const stages = STAGES[mode]
  const [active, setActive] = useState(0)

  useEffect(() => {
    const timer = setInterval(() => setActive((i) => Math.min(i + 1, stages.length - 1)), STAGE_MS[mode])
    return () => clearInterval(timer)
  }, [mode, stages.length])

  return (
    <div className="progress" role="status">
      <p className="progress__title">{mode === 'fast' ? 'Analysing (Fast mode)…' : 'The agent is working…'}</p>
      <ol className="progress__list">
        {stages.map((label, i) => {
          const state = i < active ? 'done' : i === active ? 'active' : 'waiting'
          return (
            <li key={label} className={`progress__item progress__item--${state}`} aria-current={state === 'active' ? 'step' : undefined}>
              <span className="progress__dot" aria-hidden="true">
                {state === 'done' ? '✓' : ''}
              </span>
              {label}
            </li>
          )
        })}
      </ol>
      <p className="progress__note">{mode === 'fast' ? 'Fast mode makes 2 AI calls.' : 'Agent mode makes 4–8 AI calls; on a free plan it may pause for rate limits.'}</p>
    </div>
  )
}
