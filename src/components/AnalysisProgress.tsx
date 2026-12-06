// Shown while the analysis runs. The server answers in one go (no streaming),
// so we walk through the real pipeline stages on a timer and show a live
// elapsed-time counter: the screen never looks frozen. The last stage stays
// active until the answer arrives.
import { useEffect, useState } from 'react'
import type { AnalysisMode } from '../types'
import './AnalysisProgress.css'

const STAGES: Record<AnalysisMode, string[]> = {
  fast: ['Reading the job', 'Matching skills in code', 'Finding resume evidence', 'Writing the report'],
  agent: ['Reading the job description', 'Matching skills', 'Finding evidence in your resume', 'Checking location, experience and shifts', 'Writing the report'],
}
const STAGE_MS: Record<AnalysisMode, number> = { fast: 900, agent: 3500 }

export default function AnalysisProgress({ mode }: { mode: AnalysisMode }) {
  const stages = STAGES[mode]
  const [active, setActive] = useState(0)
  const [seconds, setSeconds] = useState(0)

  useEffect(() => {
    const step = setInterval(() => setActive((i) => Math.min(i + 1, stages.length - 1)), STAGE_MS[mode])
    const clock = setInterval(() => setSeconds((s) => s + 1), 1000)
    return () => {
      clearInterval(step)
      clearInterval(clock)
    }
  }, [mode, stages.length])

  return (
    <div className="progress card" role="status">
      <div className="progress__head">
        <p className="progress__title" tabIndex={-1} data-focus>
          <span className="spinner" aria-hidden="true" />
          {mode === 'fast' ? 'Running a quick check…' : 'The AI agent is working…'}
        </p>
        <span className="progress__clock" aria-hidden="true">
          {seconds} s
        </span>
      </div>
      <div className="progress__bar" aria-hidden="true">
        <span />
      </div>
      <ol className="progress__list">
        {stages.map((label, i) => {
          const state = i < active ? 'done' : i === active ? 'active' : 'waiting'
          return (
            <li
              key={label}
              className={`progress__item progress__item--${state}`}
              style={{ animationDelay: `${i * 60}ms` }}
              aria-current={state === 'active' ? 'step' : undefined}
            >
              <span className="progress__dot" aria-hidden="true">
                {state === 'done' ? '✓' : ''}
              </span>
              {label}
            </li>
          )
        })}
      </ol>
      <p className="progress__note">
        {mode === 'fast'
          ? 'Quick check makes 2 AI calls. Usually done in a few seconds.'
          : seconds > 30
            ? 'Still working: on a free AI plan the agent may wait for rate limits. You can keep this tab open.'
            : 'Deep check makes 4–8 AI calls. Usually 10–30 seconds.'}
      </p>
    </div>
  )
}
