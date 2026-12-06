// A numbered step in the intake column (1. Your resume, 2. The job).
// A finished step can collapse to a one-line summary with an Edit button.
import type { ReactNode } from 'react'
import './Step.css'

interface Props {
  number: number
  title: string
  done: boolean
  /** Collapsed = show `summary` + Edit instead of the body */
  collapsed?: boolean
  summary?: ReactNode
  onEdit?: () => void
  children: ReactNode
}

export default function Step({ number, title, done, collapsed = false, summary, onEdit, children }: Props) {
  const id = `step-${number}`
  return (
    <section className={`step card${collapsed ? ' step--collapsed' : ''}`} aria-labelledby={id} id={`${id}-section`}>
      <div className="step__head">
        <h2 className="step__title" id={id}>
          <span className={`step-number${done ? ' step-number--done' : ''}`} aria-hidden="true">
            {done ? '✓' : number}
          </span>
          {title}
          {done && <span className="visually-hidden"> (done)</span>}
        </h2>
        {collapsed && onEdit && (
          <button type="button" className="btn btn--text step__edit" onClick={onEdit}>
            Edit<span className="visually-hidden"> {title.toLowerCase()}</span>
          </button>
        )}
      </div>
      {collapsed && summary && <p className="step__summary">{summary}</p>}
      {/* Smooth height animation; closed content is inert so it can't be focused */}
      <div className="collapse" data-open={!collapsed}>
        <div inert={collapsed}>
          <div className="step__body">{children}</div>
        </div>
      </div>
    </section>
  )
}
