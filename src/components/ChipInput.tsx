// A list of removable chips + a small input to add more (Enter or comma adds).
// Used for skills and preferred locations.
import { useId, useState, type KeyboardEvent } from 'react'
import './ChipInput.css'

interface Props {
  label: string
  values: string[]
  onChange: (values: string[]) => void
  placeholder?: string
  /** "strong" chips are filled, "basic" chips are outlined */
  tone?: 'strong' | 'basic' | 'plain'
}

export default function ChipInput({ label, values, onChange, placeholder = 'Add…', tone = 'plain' }: Props) {
  const [draft, setDraft] = useState('')
  const inputId = useId()

  function add() {
    const items = draft.split(',').map((s) => s.trim()).filter(Boolean)
    const existing = new Set(values.map((v) => v.toLowerCase()))
    const fresh = items.filter((s) => !existing.has(s.toLowerCase()))
    if (fresh.length) onChange([...values, ...fresh])
    setDraft('')
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault()
      add()
    } else if (e.key === 'Backspace' && !draft && values.length) {
      onChange(values.slice(0, -1)) // quick delete of the last chip
    }
  }

  return (
    <div className="chips">
      <label className="label" htmlFor={inputId}>
        {label} <span className="chips__count">{values.length}</span>
      </label>
      <ul className="chips__list">
        {values.map((v) => (
          <li key={v} className={`chip chip--${tone}`}>
            <span>{v}</span>
            <button type="button" className="chip__remove" aria-label={`Remove ${v}`} onClick={() => onChange(values.filter((x) => x !== v))}>
              <svg viewBox="0 0 10 10" aria-hidden="true">
                <path d="M2 2l6 6M8 2l-6 6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
              </svg>
            </button>
          </li>
        ))}
        <li className="chips__add">
          <input
            id={inputId}
            className="chips__input"
            value={draft}
            placeholder={placeholder}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={onKeyDown}
            onBlur={add}
          />
        </li>
      </ul>
    </div>
  )
}
