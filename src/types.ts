// Types shared by the server (agent) and the React app (UI).
// Both sides import this file, so the API contract lives in one place.

// ---------- Profile ----------

/** What the LLM extracts from the resume. */
export interface Profile {
  name: string
  headline: string
  yearsOfExperience: number
  /** Skills clearly used in real work. */
  strongSkills: string[]
  /** Skills mentioned, but with little work evidence. */
  basicSkills: string[]
  hasDegree: boolean
  education: string
  location: string
}

/** Job preferences. A resume does not contain these, so the UI adds them. */
export interface Preferences {
  locations: string[]
  avoidNightShifts: boolean
  productCompaniesOnly: boolean
  /** Skip roles that ask for more years than this. */
  maxYearsRequired: number
}

export interface CandidateProfile extends Profile {
  preferences: Preferences
}

export const DEFAULT_PREFERENCES: Preferences = {
  locations: ['Delhi', 'Noida', 'Gurugram', 'Remote'],
  avoidNightShifts: true,
  productCompaniesOnly: true,
  maxYearsRequired: 9,
}

// ---------- API: POST /api/resume ----------

export interface ResumeResponse {
  resumeText: string
  profile: Profile
}

// ---------- API: POST /api/analyze ----------

/**
 * fast  = fixed pipeline, 2 LLM calls (read the job, write the report); the rest is code.
 * agent = the model plans and chooses tools itself (more calls, more tokens).
 */
export type AnalysisMode = 'fast' | 'agent'

export interface AnalyzeRequest {
  jobDescription: string
  profile: CandidateProfile
  resumeText: string
  mode: AnalysisMode
  /** true = skip the cache and run again */
  fresh?: boolean
}

export type Verdict = 'APPLY' | 'MAYBE' | 'SKIP'
export type Severity = 'high' | 'medium' | 'low'

/** The final report. The agent fills it in with the submit_report tool. */
export interface Report {
  verdict: Verdict
  fitScore: number // 0-100
  summary: string
  strengths: { point: string; evidence: string }[]
  gaps: { point: string; severity: Severity; howToFix: string }[]
  resumeKeywordsToAdd: string[]
  interviewPrep: string[]
  /** Things the job description does not say (salary, company name, ...). */
  missingInfo: string[]
}

export type SkillStatus = 'matched' | 'partial' | 'missing'

/** One row of the skill ledger. Built in code, not by the LLM. */
export interface SkillRow {
  skill: string
  status: SkillStatus
  /** true = required by the job, false = nice to have */
  required: boolean
  /** Real lines from the resume that mention the skill (max 3). */
  evidence: string[]
}

export interface ConditionsResult {
  issues: string[]
  positives: string[]
  /** Conditions the job description did not state. */
  notMentioned: string[]
}

/** One step in the agent's run, shown in "How the agent decided". */
export type TraceStep =
  | { type: 'thinking'; text: string }
  | { type: 'tool_call'; tool: string; input: unknown }
  | { type: 'tool_result'; tool: string; output: unknown; durationMs: number }
  | { type: 'nudge'; text: string }
  | { type: 'final'; text: string }
  | { type: 'fallback'; text: string }
  /** One step of the Fast pipeline, e.g. "Matching skills in code" */
  | { type: 'stage'; title: string; detail: string; usesLlm: boolean; output?: unknown; durationMs: number }
  /** Small notes such as "Rate limited, retrying in 5s" */
  | { type: 'note'; text: string }

export interface Usage {
  inputTokens: number
  outputTokens: number
}

export type Provider = 'ollama' | 'claude' | 'groq'

export interface AnalyzeResponse {
  mode: AnalysisMode
  report: Report
  skills: SkillRow[]
  conditions: ConditionsResult | null
  steps: TraceStep[]
  usage: Usage
  /** How many requests went to the LLM for this analysis */
  llmCalls: number
  provider: Provider
  model: string
  durationMs: number
  /** true = served from the server's cache, no tokens used this time */
  cached: boolean
}

// ---------- API: POST /api/tailor ----------

export interface TailorRequest {
  jobDescription: string
  resumeText: string
  /** The skill ledger from the analysis (reused, no re-analysis) */
  skills: SkillRow[]
  /** report.resumeKeywordsToAdd from the analysis */
  keywords: string[]
}

export type LineStatus = 'unchanged' | 'edited' | 'removed'

/** One resume line, in its original position. "unchanged" lines equal `original` exactly. */
export interface TailoredLine {
  original: string
  text: string
  status: LineStatus
  /** Job keywords newly worked into this line */
  keywordsUsed: string[]
}

/** The COMPLETE resume, same order and sections, edited in place. Checked against the resume in code. */
export interface TailoredResume {
  /** title "" = the top block (name, contact) before the first heading */
  sections: { title: string; lines: TailoredLine[] }[]
  keywordsAdded: string[]
  /** Job keywords the resume cannot prove, so they were left out */
  missingButNotAdded: string[]
}

export interface TailorResponse {
  tailored: TailoredResume
  usage: Usage
  model: string
  /** true = served from the server's cache, no tokens used this time */
  cached: boolean
}

// ---------- Errors ----------

/** Every API error has this shape: what went wrong + how to fix it. */
export interface ApiError {
  error: string
  hint?: string
}
