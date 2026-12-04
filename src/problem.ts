// A user-facing error: what went wrong + how to fix it.
import { RequestError } from './api'

export interface Problem {
  message: string
  hint?: string
}

export function toProblem(err: unknown): Problem {
  if (err instanceof RequestError) return { message: err.message, hint: err.hint }
  if (err instanceof Error) return { message: err.message, hint: 'Try again. If it keeps happening, check the server terminal.' }
  return { message: 'Something went wrong.', hint: 'Try again.' }
}
