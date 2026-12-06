// Fast mode: a fixed pipeline with exactly 2 LLM calls.
//
//   1. LLM   — read the job: pull out structured facts (skills, location, years...)
//   2. code  — match skills, find resume evidence, check job conditions
//   3. LLM   — write the report from a COMPACT summary (never the full resume or job)
//
// Compared with Agent mode the model does not choose tools; code runs them in a
// fixed order. Fewer calls and much less re-sent context = far fewer tokens.
import type { CandidateProfile, ConditionsResult, TraceStep } from '../src/types.js'
import type { JsonSchema, LlmClient } from './llm.js'
import { JOB_FACTS_PROMPT, REPORT_PROMPT } from './prompt.js'
import { isEmptyReport, REPORT_SCHEMA, type RunResult } from './report.js'
import { compareSkills, findResumeEvidence, LLM_LIMITS, type CompareSkillsResult } from './skills.js'
import { checkJobConditions } from './tools.js'
import { asBoolean, asNumber, asString, asStringArray, cleanReport } from './validate.js'
import { asRecord } from './llm.js'

// ---------- Call 1: job facts ----------

interface JobFacts {
  title: string
  company: string
  requiredSkills: string[]
  niceToHaveSkills: string[]
  location: string
  workMode: string
  yearsRequired: number
  degreeRequired: boolean
  nightOrRotationalShifts: boolean
  companyType: string
  salaryMentioned: boolean
  keyResponsibilities: string[]
}

const strings: JsonSchema = { type: 'array', items: { type: 'string' } }

const JOB_FACTS_SCHEMA: JsonSchema = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    company: { type: 'string' },
    requiredSkills: strings,
    niceToHaveSkills: strings,
    location: { type: 'string' },
    workMode: { type: 'string', enum: ['remote', 'hybrid', 'on-site', 'unknown'] },
    yearsRequired: { type: 'number' },
    degreeRequired: { type: 'boolean' },
    nightOrRotationalShifts: { type: 'boolean' },
    companyType: { type: 'string', enum: ['product', 'service', 'unknown'] },
    salaryMentioned: { type: 'boolean' },
    keyResponsibilities: strings,
  },
  required: ['title', 'company', 'requiredSkills', 'niceToHaveSkills', 'location', 'workMode', 'yearsRequired', 'degreeRequired', 'nightOrRotationalShifts', 'companyType', 'salaryMentioned', 'keyResponsibilities'],
}

/** Never throws: bad or missing values become safe defaults. */
function cleanJobFacts(value: unknown): JobFacts {
  const r = asRecord(value)
  return {
    title: asString(r.title, 120),
    company: asString(r.company, 80),
    requiredSkills: asStringArray(r.requiredSkills, 25, 60),
    niceToHaveSkills: asStringArray(r.niceToHaveSkills, 25, 60),
    location: asString(r.location, 100),
    workMode: asString(r.workMode, 20).toLowerCase(),
    yearsRequired: asNumber(r.yearsRequired, 0, 0, 50),
    degreeRequired: asBoolean(r.degreeRequired),
    nightOrRotationalShifts: asBoolean(r.nightOrRotationalShifts),
    companyType: asString(r.companyType, 20).toLowerCase(),
    salaryMentioned: asBoolean(r.salaryMentioned),
    keyResponsibilities: asStringArray(r.keyResponsibilities, 5, 120),
  }
}

// ---------- The pipeline ----------

interface FastContext {
  jobDescription: string // already cleaned and capped
  profile: CandidateProfile
  resumeText: string
  llm: LlmClient
  steps: TraceStep[]
}

export async function runFastPipeline({ jobDescription, profile, resumeText, llm, steps }: FastContext): Promise<RunResult> {
  /** Runs one stage and records it in the trace with its time and output. */
  async function stage<T>(title: string, detail: string, usesLlm: boolean, work: () => Promise<T> | T, show: (result: T) => unknown): Promise<T> {
    const t0 = Date.now()
    const result = await work()
    steps.push({ type: 'stage', title, detail, usesLlm, output: show(result), durationMs: Date.now() - t0 })
    return result
  }

  // 1. LLM call: read the job
  const facts = await stage(
    'Reading the job',
    `LLM call 1: extract skills and conditions from the cleaned job description (${jobDescription.length.toLocaleString('en')} characters).`,
    true,
    () => llm.extractJson(JOB_FACTS_PROMPT, jobDescription, JOB_FACTS_SCHEMA, cleanJobFacts),
    (f) => f,
  )

  // 2. Code: match skills (the same deterministic logic as the compare_skills tool)
  const compare: CompareSkillsResult | null = await stage(
    'Matching skills in code',
    'compare_skills logic: normalise names, match against your strong and basic skills, weighted score. No LLM.',
    false,
    () => (facts.requiredSkills.length + facts.niceToHaveSkills.length > 0 ? compareSkills(facts.requiredSkills, facts.niceToHaveSkills, profile, resumeText) : null),
    (c) => (c ? { required: c.required, niceToHave: c.niceToHave, matchScore: c.matchScore } : 'No skills found in the job.'),
  )

  // 3. Code: one short evidence line per skill, for the report prompt
  const skillSummary = await stage(
    'Finding resume evidence',
    'find_resume_evidence logic: real resume lines for each skill. Only ONE line (max 150 characters) per skill goes to the LLM.',
    false,
    () =>
      (compare?.details ?? []).map((d) => ({
        skill: d.skill,
        status: d.status,
        required: d.required,
        evidence: d.status === 'missing' ? '' : (findResumeEvidence(resumeText, d.skill, profile, { ...LLM_LIMITS, maxLines: 1 })[0] ?? ''),
      })),
    (rows) => rows,
  )

  // 4. Code: job conditions vs. your preferences
  const conditions: ConditionsResult = await stage(
    'Checking job conditions in code',
    'check_job_conditions rules: location, work mode, years, degree, shifts, company type. No LLM.',
    false,
    () => {
      const result = checkJobConditions(
        {
          location: facts.location || undefined,
          work_mode: facts.workMode === 'unknown' ? undefined : facts.workMode || undefined,
          years_required: facts.yearsRequired > 0 ? facts.yearsRequired : undefined,
          degree_required: facts.degreeRequired || undefined,
          night_or_rotational_shifts: facts.nightOrRotationalShifts || undefined,
          company_type: facts.companyType || undefined,
        },
        profile,
      )
      if (!facts.salaryMentioned) result.notMentioned.push('Salary')
      if (!facts.company) result.notMentioned.push('Company name')
      return result
    },
    (c) => c,
  )

  // 5. LLM call: write the report from a compact JSON summary
  const summary = {
    candidate: {
      name: profile.name,
      headline: profile.headline,
      yearsOfExperience: profile.yearsOfExperience,
      strongSkills: profile.strongSkills,
      basicSkills: profile.basicSkills,
      hasDegree: profile.hasDegree,
    },
    job: {
      title: facts.title,
      company: facts.company,
      location: facts.location,
      workMode: facts.workMode,
      yearsRequired: facts.yearsRequired,
      keyResponsibilities: facts.keyResponsibilities,
    },
    matchScore: compare?.matchScore ?? 0,
    skills: skillSummary,
    conditions: { issues: conditions.issues, positives: conditions.positives, notMentioned: conditions.notMentioned },
  }
  const input = JSON.stringify(summary)

  const report = await stage(
    'Writing the report',
    `LLM call 2: write the report from a compact JSON summary (${input.length.toLocaleString('en')} characters), never the full resume or job.`,
    true,
    () => llm.extractJson(REPORT_PROMPT, input, REPORT_SCHEMA, (raw) => cleanReport(raw, resumeText)),
    () => summary, // the trace shows exactly what was sent
  )

  if (isEmptyReport(report)) {
    steps.push({ type: 'fallback', text: 'The model returned an empty report, so it was built in code from the results above.' })
    return { report: null, compare, conditions }
  }
  return { report, compare, conditions }
}
