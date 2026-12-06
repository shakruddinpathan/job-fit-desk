// Step 2: paste the job description, pick a mode, and start the analysis.
import type { AnalysisMode } from '../types'
import './JobInput.css'

const MODES: { value: AnalysisMode; label: string; hint: string }[] = [
  { value: 'fast', label: 'Quick check (≈3 s)', hint: '2 AI calls, the rest is plain code. Cheapest and fastest.' },
  { value: 'agent', label: 'Deep check: AI plans its own steps (≈10–30 s)', hint: 'The AI agent decides which tools to run and in what order. More calls and tokens.' },
]

interface Props {
  value: string
  onChange: (value: string) => void
  onSubmit: () => void
  busy: boolean
  mode: AnalysisMode
  onModeChange: (mode: AnalysisMode) => void
  /** Why the button is disabled (e.g. no resume yet), or null */
  blockedReason: string | null
}

// Same limits as the server checks
const MIN_LENGTH = 50
const MAX_LENGTH = 20_000

export default function JobInput({ value, onChange, onSubmit, busy, mode, onModeChange, blockedReason }: Props) {
  const length = value.trim().length
  const tooShort = length < MIN_LENGTH
  const tooLong = length > MAX_LENGTH
  const disabled = busy || tooShort || tooLong || Boolean(blockedReason)
  const status =
    blockedReason ??
    (tooShort
      ? `Paste the full job post (${MIN_LENGTH - length} more characters needed).`
      : tooLong
        ? `Too long: ${length.toLocaleString('en')} of ${MAX_LENGTH.toLocaleString('en')} characters. Remove the company boilerplate.`
        : `${length.toLocaleString('en')} of ${MAX_LENGTH.toLocaleString('en')} characters`)

  return (
    <form
      className="job"
      onSubmit={(e) => {
        e.preventDefault()
        if (!disabled) onSubmit()
      }}
    >
      <label className="visually-hidden" htmlFor="job-description">
        Job description
      </label>
      <textarea
        id="job-description"
        className="job__text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          // Cmd/Ctrl + Enter submits
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !disabled) onSubmit()
        }}
        placeholder="Paste the full job description: title, responsibilities, requirements, location…"
        rows={12}
        aria-describedby="job-status"
      />
      <p id="job-status" className={`job__status${tooLong ? ' job__status--error' : ''}`}>
        {status}
      </p>
      <fieldset className="mode">
        <legend className="mode__legend">How deep should it look?</legend>
        <div className="mode__options">
          {MODES.map((m) => (
            <label key={m.value} className="mode__option">
              <input type="radio" name="mode" value={m.value} checked={mode === m.value} onChange={() => onModeChange(m.value)} />
              <span>{m.label}</span>
            </label>
          ))}
        </div>
        <p className="mode__hint">{MODES.find((m) => m.value === mode)?.hint}</p>
      </fieldset>
      <button className="btn btn--primary btn--block job__submit cta-sticky" type="submit" disabled={disabled}>
        {busy ? (
          <>
            <span className="spinner" aria-hidden="true" /> Analysing…
          </>
        ) : (
          'Analyse this job'
        )}
      </button>
    </form>
  )
}
