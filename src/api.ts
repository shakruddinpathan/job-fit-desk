// All calls from the browser to our server live here.
import type { AnalyzeRequest, AnalyzeResponse, ApiError, Provider, ResumeResponse, TailorRequest, TailorResponse } from './types'

/** An error with a plain-words "how to fix it" hint from the server. */
export class RequestError extends Error {
  hint?: string
  constructor(message: string, hint?: string) {
    super(message)
    this.hint = hint
  }
}

async function request<T>(url: string, init: RequestInit): Promise<T> {
  let res: Response
  try {
    res = await fetch(url, init)
  } catch {
    throw new RequestError('Could not reach the server.', 'Make sure `npm run dev` is running, then try again.')
  }
  // A crashed server or proxy may not answer with JSON
  const data: unknown = await res.json().catch(() => null)
  if (!res.ok) {
    // No JSON body = the answer came from the Vite proxy, not our server:
    // the API server (port 3001) is not running or crashed.
    if (data === null && [500, 502, 503, 504].includes(res.status)) {
      throw new RequestError(
        'The API server is not running.',
        'Stop the dev command (Ctrl+C) and run `npm run dev` again. Check the [server] lines in the terminal for errors.',
      )
    }
    const err = (data ?? {}) as Partial<ApiError>
    throw new RequestError(err.error ?? `The server answered with status ${res.status}.`, err.hint ?? 'Check the server terminal for details.')
  }
  return data as T
}

export function uploadResume(file: File): Promise<ResumeResponse> {
  const form = new FormData()
  form.append('resume', file)
  return request<ResumeResponse>('/api/resume', { method: 'POST', body: form })
}

export function analyzeJob(body: AnalyzeRequest): Promise<AnalyzeResponse> {
  return request<AnalyzeResponse>('/api/analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

export function tailorResume(body: TailorRequest): Promise<TailorResponse> {
  return request<TailorResponse>('/api/tailor', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

export interface Health {
  provider: Provider
  model: string
  /** A server setup mistake (e.g. no API key on Vercel), or null */
  setupProblem: { error: string; hint?: string } | null
}

export function getHealth(): Promise<Health> {
  return request('/api/health', { method: 'GET' })
}
