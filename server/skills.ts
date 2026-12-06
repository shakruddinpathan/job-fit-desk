// Deterministic skill logic: name normalisation, matching and resume evidence.
// No LLM here. Same input -> same output, so the results are reliable and testable.
import type { Profile, SkillStatus } from '../src/types.js'

// Different names for the same skill. The first entry is the canonical one.
const SYNONYMS: string[][] = [
  ['javascript', 'js', 'es6', 'ecmascript'],
  ['typescript', 'ts'],
  ['node', 'nodejs'],
  ['rest api', 'rest apis', 'restful api', 'restful apis', 'restful', 'rest'],
  ['postgresql', 'postgres'],
  ['kubernetes', 'k8s'],
  ['go', 'golang'],
  ['ci cd', 'cicd', 'continuous integration'],
  ['aws', 'amazon web services'],
  ['gcp', 'google cloud'],
  ['tailwind', 'tailwind css', 'tailwindcss'],
  ['react', 'react js'],
  ['html', 'html5'],
  ['css', 'css3'],
  ['machine learning', 'ml'],
  ['unit testing', 'unit tests'],
]

const CANONICAL = new Map<string, string>()
for (const group of SYNONYMS) for (const name of group) CANONICAL.set(name, group[0])

/**
 * Lower-case words separated by single spaces.
 * "React.js" -> "react", "NextJS" -> "next", "REST APIs" -> "rest apis".
 */
export function skillPhrase(skill: string): string {
  return skill
    .toLowerCase()
    .replace(/([a-z])\.?js\b/g, '$1') // drop a ".js" / "js" suffix: node.js, reactjs
    .replace(/[^a-z0-9+#]+/g, ' ') // keep c++, c#
    .trim()
}

/** The canonical name, used to decide "same skill". */
export function skillKey(skill: string): string {
  const phrase = skillPhrase(skill)
  return CANONICAL.get(phrase) ?? phrase
}

/** All phrases that mean this skill (the phrase itself + its synonyms). */
function termsFor(skill: string): string[] {
  const key = skillKey(skill)
  const group = SYNONYMS.find((g) => g[0] === key) ?? [key]
  return [...new Set([skillPhrase(skill), ...group])].filter(Boolean)
}

/** Whole-word check: "java" is not found inside "javascript". */
function containsPhrase(haystackPhrase: string, needle: string): boolean {
  return ` ${haystackPhrase} `.includes(` ${needle} `)
}

/**
 * Does the job's skill `jobSkill` mean the candidate's skill `mySkill`?
 * - Same canonical name ("React.js" = "React").
 * - Or the job phrase contains my skill ("REST API development and integration"
 *   contains "REST API"). We only allow that for long job phrases (3+ words) or
 *   multi-word skills, so "Tailwind CSS" does not match plain "CSS".
 */
export function skillsMatch(jobSkill: string, mySkill: string): boolean {
  if (skillKey(jobSkill) === skillKey(mySkill)) return true
  const jobPhrase = skillPhrase(jobSkill)
  const longJobPhrase = jobPhrase.split(' ').length >= 3
  return termsFor(mySkill).some((term) => (longJobPhrase || term.includes(' ')) && containsPhrase(jobPhrase, term))
}

// ---------- compare_skills ----------

export interface SkillMatch {
  skill: string
  status: SkillStatus
  /** Why: which profile skill matched, or that it was only found in the resume text */
  reason: string
}

/** Match one job skill against the profile, then the raw resume text. */
export function matchSkill(jobSkill: string, profile: Profile, resumeText: string): SkillMatch {
  const strong = profile.strongSkills.find((s) => skillsMatch(jobSkill, s))
  if (strong) return { skill: jobSkill, status: 'matched', reason: `Strong skill: ${strong}` }

  const basic = profile.basicSkills.find((s) => skillsMatch(jobSkill, s))
  if (basic) return { skill: jobSkill, status: 'partial', reason: `Basic skill: ${basic}` }

  // Not in the skill lists, but the resume mentions it somewhere
  if (findResumeEvidence(resumeText, jobSkill, profile).length > 0) {
    return { skill: jobSkill, status: 'partial', reason: 'Mentioned in the resume, not in the skill list' }
  }
  return { skill: jobSkill, status: 'missing', reason: 'Not found in profile or resume' }
}

export interface SkillGroupResult {
  matched: string[]
  partial: string[]
  missing: string[]
}

export interface CompareSkillsResult {
  required: SkillGroupResult
  niceToHave: SkillGroupResult
  details: (SkillMatch & { required: boolean })[]
  /** 0-100. Required skills count double; partial counts half. */
  matchScore: number
}

export function compareSkills(required: string[], niceToHave: string[], profile: Profile, resumeText: string): CompareSkillsResult {
  // A skill listed in both lists only counts as required
  const requiredKeys = new Set(required.map(skillKey))
  const nice = niceToHave.filter((s) => !requiredKeys.has(skillKey(s)))

  const group = (skills: string[], isRequired: boolean) => {
    const details = skills.map((s) => ({ ...matchSkill(s, profile, resumeText), required: isRequired }))
    const pick = (status: SkillStatus) => details.filter((d) => d.status === status).map((d) => d.skill)
    return { details, result: { matched: pick('matched'), partial: pick('partial'), missing: pick('missing') } }
  }
  const req = group(required, true)
  const opt = group(nice, false)

  const value = (status: SkillStatus) => (status === 'matched' ? 1 : status === 'partial' ? 0.5 : 0)
  const REQUIRED_WEIGHT = 2
  const NICE_WEIGHT = 1
  let earned = 0
  let possible = 0
  for (const d of req.details) {
    earned += REQUIRED_WEIGHT * value(d.status)
    possible += REQUIRED_WEIGHT
  }
  for (const d of opt.details) {
    earned += NICE_WEIGHT * value(d.status)
    possible += NICE_WEIGHT
  }

  return {
    required: req.result,
    niceToHave: opt.result,
    details: [...req.details, ...opt.details],
    matchScore: possible === 0 ? 0 : Math.round((earned / possible) * 100),
  }
}

// ---------- find_resume_evidence ----------

/** Split resume text into short, quotable lines. */
export function resumeLines(resumeText: string): string[] {
  return resumeText
    .split(/\r?\n|•|▪|●|◦|‣/)
    .flatMap((line) => (line.length > 260 ? line.split(/(?<=[.;])\s+/) : [line])) // long lines -> sentences
    .map((line) => line.replace(/\s+/g, ' ').replace(/^[-*–\s]+/, '').trim())
    .filter((line) => line.length >= 3)
}

export interface EvidenceLimits {
  maxLines: number
  maxLength: number
}
/** The UI ledger shows more; what we send to the LLM is kept small (fewer tokens). */
export const LEDGER_LIMITS: EvidenceLimits = { maxLines: 3, maxLength: 240 }
export const LLM_LIMITS: EvidenceLimits = { maxLines: 2, maxLength: 150 }

export function truncate(text: string, maxLength: number): string {
  return text.length > maxLength ? `${text.slice(0, maxLength - 1)}…` : text
}

/**
 * Real resume lines that mention the skill (at most `limits.maxLines`).
 * Lines describing work come before plain skill lists ("React, Redux, Jest, ...").
 */
export function findResumeEvidence(resumeText: string, skill: string, profile?: Profile, limits: EvidenceLimits = LEDGER_LIMITS): string[] {
  // Search for the skill's own names, plus the profile skill it matches
  // (a job phrase like "REST API development" is found via "rest api").
  const terms = new Set(termsFor(skill))
  for (const mine of [...(profile?.strongSkills ?? []), ...(profile?.basicSkills ?? [])]) {
    if (skillsMatch(skill, mine)) for (const t of termsFor(mine)) terms.add(t)
  }
  // Single letters ("c", "r") would match far too much
  const searchTerms = [...terms].filter((t) => t.length >= 2)

  const hits = resumeLines(resumeText).filter((line) => {
    const phrase = skillPhrase(line)
    return searchTerms.some((t) => containsPhrase(phrase, t))
  })

  const listiness = (line: string) => (line.match(/[,|/]/g) ?? []).length / Math.max(1, line.split(' ').length)
  return [...new Set(hits)]
    .sort((a, b) => listiness(a) - listiness(b))
    .slice(0, limits.maxLines)
    .map((line) => truncate(line, limits.maxLength))
}
