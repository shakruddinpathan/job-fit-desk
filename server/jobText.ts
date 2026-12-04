// Cleans a pasted job description before it goes to the LLM.
// Job posts copied from LinkedIn are full of UI text ("Easy Apply",
// "Show match details", ...), repeated lines and tracking URLs. Every one of
// those is a wasted token, so we remove them in code, for free.

export const MAX_JOB_CHARS_FOR_LLM = 8_000

// Whole lines that are page UI, not part of the job (matched case-insensitively)
const NOISE_LINES: RegExp[] = [
  /^(easy apply|apply|save|saved|share|follow|show more|show less|see more|see less)$/,
  /^(show match details|activate premium|try premium.*|tailor my resume|help me stand out)$/,
  /^(skip to main content|home|my network|jobs|messaging|notifications|me|for business|search)$/,
  /^(set alert|set alert for similar jobs.*|promoted( by hirer)?.*|responses managed off linkedin.*)$/,
  /^[\d,.]+k? followers$/,
  /^(about the company|people you can reach out to|meet the hiring team|more jobs.*)$/,
]

const LONG_URL = /https?:\/\/\S{30,}/g

export function cleanJobDescription(raw: string): string {
  const seen = new Set<string>()
  const lines: string[] = []

  for (const line of raw.split(/\r?\n/)) {
    const text = line.replace(LONG_URL, '').replace(/\s+/g, ' ').trim()
    if (!text) continue
    const key = text.toLowerCase()
    if (NOISE_LINES.some((re) => re.test(key))) continue
    if (seen.has(key)) continue // repeated lines ("About the job" twice, ...)
    seen.add(key)
    lines.push(text)
  }

  return lines.join('\n').slice(0, MAX_JOB_CHARS_FOR_LLM)
}
