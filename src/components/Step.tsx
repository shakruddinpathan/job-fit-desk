// A numbered step in the intake column (1. Your resume, 2. The job).
import type { ReactNode } from 'react'
import './Step.css'

interface Props {
  number: number
  title: string
  done: boolean
  children: ReactNode
}

export default function Step({ number, title, done, children }: Props) {
  const id = `step-${number}`
  return (
    <section className="step" aria-labelledby={id}>
      <h2 className="step__title" id={id}>
        <span className={`step-number${done ? ' step-number--done' : ''}`} aria-hidden="true">
          {done ? '✓' : number}
        </span>
        {title}
        {done && <span className="visually-hidden"> (done)</span>}
      </h2>
      <div className="step__body">{children}</div>
    </section>
  )
}
