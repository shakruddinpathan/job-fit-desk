// Shows an error in plain words: what went wrong, and how to fix it.
import type { Problem } from '../problem'
import './ErrorNote.css'

interface Props {
  problem: Problem
  title?: string
}

export default function ErrorNote({ problem, title = 'Something went wrong' }: Props) {
  return (
    <div className="error-note" role="alert">
      <p className="error-note__title">{title}</p>
      <p>{problem.message}</p>
      {problem.hint && (
        <p className="error-note__fix">
          <strong>How to fix it:</strong> {problem.hint}
        </p>
      )}
    </div>
  )
}
