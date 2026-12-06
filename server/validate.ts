// Turns untrusted input (LLM output or the request body) into clean, typed data.
// Every function here accepts `unknown` and NEVER throws: bad values become
// sensible defaults. This is what keeps a small local model from crashing the app.
import { DEFAULT_PREFERENCES } from '../src/types.js'
import type { CandidateProfile, Preferences, Profile, Report, Severity, SkillRow, TailoredLine, TailoredResume, Verdict } from '../src/types.js'
import { asRecord } from './llm.js'
import { skillKey } from './skills.js'

// ---------- Small primitives ----------

export function asString(value: unknown, maxLength = 500): string {
  if (typeof value === 'string') return value.trim().replace(/\s+/g, ' ').slice(0, maxLength)
  if (typeof value === 'number') return String(value)
  return ''
}

export function asNumber(value: unknown, fallback: number, min: number, max: number): number {
  // Accept 7.5, "7.5" and "7.5 years"
  const n = typeof value === 'number' ? value : Number.parseFloat(String(value ?? ''))
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, n))
}

export function asBoolean(value: unknown, fallback = false): boolean {
  if (typeof value === 'boolean') return value
  if (typeof value === 'string') return ['true', 'yes', '1'].includes(value.trim().toLowerCase())
  return fallback
}

/** Array of strings, or a comma-separated string. Trimmed, without blanks or duplicates. */
export function asStringArray(value: unknown, maxItems = 30, maxLength = 200): string[] {
  const raw = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : []
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of raw) {
    const s = asString(item, maxLength)
    const key = s.toLowerCase()
    if (!s || seen.has(key)) continue
    seen.add(key)
    out.push(s)
  }
  return out.slice(0, maxItems)
}

/** Like asStringArray, but "React.js" and "React" count as the same skill. */
function asSkillList(value: unknown, exclude = new Set<string>()): string[] {
  const seen = new Set(exclude)
  const out: string[] = []
  for (const s of asStringArray(value, 60, 60)) {
    const key = skillKey(s)
    if (!key || seen.has(key)) continue
    seen.add(key)
    out.push(s)
  }
  return out.slice(0, 40)
}

// ---------- Profile ----------

export function cleanProfile(value: unknown): Profile {
  const r = asRecord(value)
  const strongSkills = asSkillList(r.strongSkills)
  // A skill listed as strong should not also appear as basic
  const basicSkills = asSkillList(r.basicSkills, new Set(strongSkills.map(skillKey)))
  return {
    name: asString(r.name, 80),
    headline: asString(r.headline, 160),
    yearsOfExperience: Math.round(asNumber(r.yearsOfExperience, 0, 0, 50) * 2) / 2, // nearest 0.5
    strongSkills,
    basicSkills,
    hasDegree: asBoolean(r.hasDegree),
    education: asString(r.education, 300),
    location: asString(r.location, 100),
  }
}

export function cleanPreferences(value: unknown): Preferences {
  const r = asRecord(value)
  const locations = asStringArray(r.locations, 20, 60)
  return {
    locations: Array.isArray(r.locations) ? locations : DEFAULT_PREFERENCES.locations,
    avoidNightShifts: asBoolean(r.avoidNightShifts, DEFAULT_PREFERENCES.avoidNightShifts),
    productCompaniesOnly: asBoolean(r.productCompaniesOnly, DEFAULT_PREFERENCES.productCompaniesOnly),
    maxYearsRequired: asNumber(r.maxYearsRequired, DEFAULT_PREFERENCES.maxYearsRequired, 0, 50),
  }
}

export function cleanCandidate(value: unknown): CandidateProfile {
  return { ...cleanProfile(value), preferences: cleanPreferences(asRecord(value).preferences) }
}

// ---------- Report ----------

const VERDICTS: Verdict[] = ['APPLY', 'MAYBE', 'SKIP']
const SEVERITIES: Severity[] = ['high', 'medium', 'low']

/**
 * Validate the report the agent submitted.
 * `resumeText` is used to drop "evidence" that is not really in the resume.
 */
export function cleanReport(value: unknown, resumeText: string): Report {
  const r = asRecord(value)
  const verdictRaw = asString(r.verdict).toUpperCase()
  const fitScore = Math.round(asNumber(r.fitScore, 50, 0, 100))
  const verdict = VERDICTS.find((v) => v === verdictRaw) ?? verdictFromScore(fitScore)

  const strengths = (Array.isArray(r.strengths) ? r.strengths : [])
    .map((item) => {
      const s = asRecord(item)
      const evidence = asString(s.evidence, 300)
      // Evidence grounding: keep the quote only if it is really in the resume
      return { point: asString(s.point, 300), evidence: isInText(evidence, resumeText) ? evidence : '' }
    })
    .filter((s) => s.point)
    .slice(0, 8)

  const gaps = (Array.isArray(r.gaps) ? r.gaps : [])
    .map((item) => {
      const g = asRecord(item)
      const sev = asString(g.severity).toLowerCase()
      return {
        point: asString(g.point, 300),
        severity: SEVERITIES.find((s) => s === sev) ?? 'medium',
        howToFix: asString(g.howToFix, 400),
      }
    })
    .filter((g) => g.point)
    .slice(0, 8)

  return {
    verdict,
    fitScore,
    summary: asString(r.summary, 800),
    strengths,
    gaps,
    resumeKeywordsToAdd: asStringArray(r.resumeKeywordsToAdd, 15, 60),
    interviewPrep: asStringArray(r.interviewPrep, 10, 300),
    missingInfo: asStringArray(r.missingInfo, 10, 200),
  }
}

export function verdictFromScore(score: number): Verdict {
  if (score >= 70) return 'APPLY'
  if (score >= 45) return 'MAYBE'
  return 'SKIP'
}

/** Case- and whitespace-insensitive "does this quote appear in the text?" */
function isInText(quote: string, text: string): boolean {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9+#]+/g, ' ').trim()
  const q = norm(quote)
  return q.length >= 8 && norm(text).includes(q)
}

// ---------- Tailored resume ----------

const STATUSES: SkillRow['status'][] = ['matched', 'partial', 'missing']

/** The skill ledger sent back by the browser: never trusted, cleaned like LLM output. */
export function cleanSkillLedger(value: unknown): SkillRow[] {
  return (Array.isArray(value) ? value : [])
    .map((item) => {
      const r = asRecord(item)
      const status = STATUSES.find((s) => s === r.status) ?? 'missing'
      return { skill: asString(r.skill, 60), status, required: asBoolean(r.required), evidence: asStringArray(r.evidence, 3, 300) }
    })
    .filter((r) => r.skill)
    .slice(0, 60)
}

const norm = (s: string) => ` ${s.toLowerCase().replace(/[^a-z0-9+#]+/g, ' ').trim()} `
/** Whole-word, case-insensitive "is this term in the text?" */
const hasTerm = (text: string, term: string) => norm(term).trim() !== '' && norm(text).includes(norm(term))
const numbersIn = (s: string) => s.match(/\d+/g) ?? []

const LINE_STATUSES: TailoredLine['status'][] = ['unchanged', 'edited', 'removed']

/** The resume as clean lines (whitespace collapsed, blanks dropped). */
export function resumeLines(resumeText: string): string[] {
  return resumeText
    .split(/\r?\n/)
    .map((l) => l.trim().replace(/\s+/g, ' '))
    .filter(Boolean)
    .slice(0, 300)
}

/**
 * Enforce the hard rule: nothing that is not in the resume.
 * The output is rebuilt from the resume's own lines, so order and sections are always the original ones:
 * - a model line whose "original" is not a resume line is ignored (the resume line stays)
 * - "unchanged" lines are the resume line, word for word
 * - an edit with a new number or an unproven keyword is rejected (line stays unchanged)
 * - resume lines the model skipped come back as "unchanged" in their place
 * - keywords the resume cannot prove move to missingButNotAdded
 */
export function cleanTailoredResume(value: unknown, resumeText: string, ledger: SkillRow[], jobKeywords: string[]): TailoredResume {
  const r = asRecord(value)
  const resumeNumbers = new Set(numbersIn(resumeText))
  // Proven = in the resume text, or a ledger skill with real resume evidence
  const proven = (k: string) =>
    hasTerm(resumeText, k) || ledger.some((row) => row.status !== 'missing' && row.evidence.length > 0 && skillKey(row.skill) === skillKey(k))
  // Job keywords the resume cannot prove: must never appear in new text
  const unproven = asStringArray([...jobKeywords, ...ledger.map((row) => row.skill)], 80, 60).filter((k) => !proven(k))
  const honest = (text: string, original: string) =>
    numbersIn(text).every((n) => resumeNumbers.has(n)) && !unproven.some((k) => hasTerm(text, k) && !hasTerm(original, k))

  // Model decisions keyed by the normalised original line (first one wins)
  const decisions = new Map<string, { text: string; status: TailoredLine['status']; keywordsUsed: string[] }>()
  const titles = new Set<string>()
  for (const sec of Array.isArray(r.sections) ? r.sections : []) {
    const sr = asRecord(sec)
    const title = norm(asString(sr.title, 200))
    if (title.trim()) titles.add(title)
    for (const item of Array.isArray(sr.lines) ? sr.lines : []) {
      const l = asRecord(item)
      const key = norm(asString(l.original, 600))
      const status = LINE_STATUSES.find((st) => st === l.status) ?? 'unchanged'
      if (key.trim() && !decisions.has(key)) decisions.set(key, { text: asString(l.text, 600), status, keywordsUsed: asStringArray(l.keywordsUsed, 8, 60) })
    }
  }

  // Walk the resume itself: headings start sections, every other line is kept in place
  const sections: TailoredResume['sections'] = [{ title: '', lines: [] }]
  const used = new Set<string>()
  for (const original of resumeLines(resumeText)) {
    const key = norm(original)
    const d = decisions.get(key)
    if (titles.has(key) && !d) {
      sections.push({ title: original, lines: [] })
      continue
    }
    let line: TailoredLine = { original, text: original, status: 'unchanged', keywordsUsed: [] }
    if (d?.status === 'removed') line = { ...line, status: 'removed' }
    if (d?.status === 'edited' && d.text && norm(d.text) !== key && honest(d.text, original)) {
      const keywordsUsed = d.keywordsUsed.filter((k) => proven(k) && hasTerm(d.text, k))
      keywordsUsed.forEach((k) => used.add(k))
      line = { original, text: d.text, status: 'edited', keywordsUsed }
    }
    sections[sections.length - 1].lines.push(line)
  }

  // Every keyword the model claims to add must be proven; the rest is reported honestly
  const claimed = asStringArray(r.keywordsAdded, 20, 60)
  const missing = asStringArray([...asStringArray(r.missingButNotAdded, 20, 60), ...claimed.filter((k) => !proven(k)), ...unproven], 20, 60)
  return {
    sections: sections.filter((s) => s.title || s.lines.length),
    keywordsAdded: asStringArray([...used], 20, 60), // only keywords really placed in a line
    missingButNotAdded: missing.filter((k) => !proven(k)),
  }
}
