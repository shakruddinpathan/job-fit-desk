// Report logic shared by both modes (Fast and Agent).
// Everything here is plain code: the parts of the report that must be
// reliable never depend on the LLM.
import type { CandidateProfile, ConditionsResult, Report, SkillRow } from '../src/types.js'
import type { JsonSchema } from './llm.js'
import { findResumeEvidence, skillsMatch, type CompareSkillsResult } from './skills.js'
import { verdictFromScore } from './validate.js'

/** What each mode (Fast or Agent) hands back; analyze.ts turns it into the API response. */
export interface RunResult {
  /** null = the model gave no usable report, so a fallback is built in code */
  report: Report | null
  compare: CompareSkillsResult | null
  conditions: ConditionsResult | null
}

const list = (description: string): JsonSchema => ({ type: 'array', items: { type: 'string' }, description })

/** Shape of the final report. Used by submit_report (Agent) and the report call (Fast). Short limits = fewer output tokens. */
export const REPORT_SCHEMA: JsonSchema = {
  type: 'object',
  properties: {
    verdict: { type: 'string', enum: ['APPLY', 'MAYBE', 'SKIP'] },
    fitScore: { type: 'number', minimum: 0, maximum: 100 },
    summary: { type: 'string', description: '2-3 sentences, to the candidate as "you"' },
    strengths: {
      type: 'array',
      description: 'Max 4',
      items: {
        type: 'object',
        properties: {
          point: { type: 'string' },
          evidence: { type: 'string', description: 'A resume line copied exactly from the evidence you were given, or ""' },
        },
        required: ['point', 'evidence'],
      },
    },
    gaps: {
      type: 'array',
      description: 'Max 4',
      items: {
        type: 'object',
        properties: {
          point: { type: 'string' },
          severity: { type: 'string', enum: ['high', 'medium', 'low'] },
          howToFix: { type: 'string', description: 'One concrete action' },
        },
        required: ['point', 'severity', 'howToFix'],
      },
    },
    resumeKeywordsToAdd: list('Max 8. Job keywords the candidate has but the resume could show more clearly'),
    interviewPrep: list('Max 5. Specific topics this job will test'),
    missingInfo: list('Important things the job does not mention, e.g. salary, company name'),
  },
  required: ['verdict', 'fitScore', 'summary', 'strengths', 'gaps', 'resumeKeywordsToAdd', 'interviewPrep', 'missingInfo'],
}

/**
 * The skill ledger: one row per job skill, with real resume lines as evidence.
 * Built from the compare_skills result, never by the LLM, so it stays
 * reliable even with a small local model.
 */
export function buildSkillLedger(compare: CompareSkillsResult | null, resumeText: string, profile: CandidateProfile): SkillRow[] {
  if (!compare) return []
  const rows: SkillRow[] = []
  const add = (skills: string[], status: SkillRow['status'], required: boolean) => {
    for (const skill of skills) {
      rows.push({ skill, status, required, evidence: status === 'missing' ? [] : findResumeEvidence(resumeText, skill, profile) })
    }
  }
  // Required first, then nice-to-have; inside each: matched, partial, missing
  for (const [group, required] of [[compare.required, true], [compare.niceToHave, false]] as const) {
    add(group.matched, 'matched', required)
    add(group.partial, 'partial', required)
    add(group.missing, 'missing', required)
  }
  return rows
}

/** A simple, honest report built from tool results when the model fails to write one. */
export function fallbackReport(compare: CompareSkillsResult | null, conditions: ConditionsResult | null): Report {
  const issues = conditions?.issues ?? []
  const base = compare?.matchScore ?? 0
  const fitScore = Math.max(0, Math.min(100, base - issues.length * 10))
  const missingRequired = compare?.required.missing ?? []
  const matched = [...(compare?.required.matched ?? []), ...(compare?.niceToHave.matched ?? [])]

  return {
    verdict: verdictFromScore(fitScore),
    fitScore,
    summary: compare
      ? `Skill match is ${base}% (${matched.length} skills matched, ${missingRequired.length} required skills missing). ${issues.length} condition issue(s) found. This summary was generated in code from the tool results.`
      : 'The skills could not be compared for this job. Try again, or switch to a larger model.',
    strengths: matched.slice(0, 5).map((s) => ({ point: `You have ${s}`, evidence: '' })),
    gaps: issues.map((i) => ({ point: i, severity: 'medium' as const, howToFix: 'Ask the recruiter whether this is flexible.' })),
    resumeKeywordsToAdd: compare?.required.partial ?? [],
    interviewPrep: matched.slice(0, 5).map((s) => `Be ready to discuss real projects using ${s}`),
    missingInfo: conditions?.notMentioned ?? [],
  }
}

/**
 * Small models often under-rate gaps. A required skill that compare_skills
 * says is missing is always a high-severity gap, so we enforce that in code
 * (and add the gap if the model forgot it).
 */
export function alignGapsWithSkills(report: Report, compare: CompareSkillsResult | null): Report {
  if (!compare) return report
  const gaps = report.gaps.map((g) => ({ ...g }))
  for (const skill of compare.required.missing) {
    const gap = gaps.find((g) => g.point.toLowerCase().includes(skill.toLowerCase()) || skillsMatch(g.point, skill))
    if (gap) gap.severity = 'high'
    else gaps.push({ point: `Missing required skill: ${skill}`, severity: 'high', howToFix: `Build a small project with ${skill} and link it on your resume.` })
  }
  return { ...report, gaps }
}

/** A report with no summary and no points means the model's output was unusable. */
export function isEmptyReport(report: Report): boolean {
  return !report.summary && report.strengths.length === 0 && report.gaps.length === 0
}
