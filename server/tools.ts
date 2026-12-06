// The tools the agent can call.
// The model decides WHEN to call a tool; plain code decides WHAT it returns.
//
// createTools() is called once per request with that request's profile and
// resume, so there is no global state and two users can never mix data.
import type { CandidateProfile, ConditionsResult } from '../src/types.js'
import type { ToolDef } from './llm.js'
import { compareSkills, findResumeEvidence, LLM_LIMITS, type CompareSkillsResult } from './skills.js'
import { REPORT_SCHEMA } from './report.js'
import { asBoolean, asNumber, asString, asStringArray } from './validate.js'

export const SUBMIT_REPORT = 'submit_report'

export interface JobConditions {
  location?: string
  work_mode?: string
  years_required?: number
  degree_required?: boolean
  night_or_rotational_shifts?: boolean
  company_type?: string
}

/** Deterministic rules: job conditions vs. the candidate's preferences. */
export function checkJobConditions(job: JobConditions, profile: CandidateProfile): ConditionsResult {
  const prefs = profile.preferences
  const issues: string[] = []
  const positives: string[] = []
  const notMentioned: string[] = []
  const wantsRemote = prefs.locations.some((l) => l.toLowerCase() === 'remote')

  // Location and work mode
  const mode = job.work_mode?.toLowerCase()
  if (mode === 'remote') {
    if (wantsRemote) positives.push('Fully remote role, which you are open to')
  } else if (job.location) {
    const loc = job.location.toLowerCase()
    const ok = prefs.locations.some((p) => loc.includes(p.toLowerCase()) || p.toLowerCase().includes(loc))
    if (ok) positives.push(`Location "${job.location}" is in your preferred list`)
    else issues.push(`Location "${job.location}" is not in your preferred list (${prefs.locations.join(', ')})`)
  }
  if (!job.location && !mode) notMentioned.push('Location and work mode')
  else if (!mode) notMentioned.push('Work mode (remote, hybrid or on-site)')

  // Years of experience
  const need = job.years_required
  const have = profile.yearsOfExperience
  if (need === undefined) notMentioned.push('Years of experience required')
  else if (need > prefs.maxYearsRequired) issues.push(`Asks for ${need}+ years, above your limit of ${prefs.maxYearsRequired}`)
  else if (need > have) issues.push(`Asks for ${need}+ years; you have ${have}`)
  else if (have - need >= 5) issues.push(`Asks for only ${need}+ years; the role may be junior for your ${have} years`)
  else positives.push(`Experience requirement (${need}+ years) fits your ${have} years`)

  // Degree
  if (job.degree_required === true) {
    if (profile.hasDegree) positives.push('You have the required degree')
    else issues.push('A degree is required and your resume does not show one')
  }

  // Shifts
  if (job.night_or_rotational_shifts === true && prefs.avoidNightShifts) issues.push('Night or rotational shifts, which you want to avoid')

  // Company type
  const type = job.company_type?.toLowerCase()
  if (type === 'service' && prefs.productCompaniesOnly) issues.push('Service / outsourcing company; you prefer product companies')
  else if (type === 'product') positives.push('Product company')
  else if (!type || type === 'unknown') notMentioned.push('Company type (product or service)')

  return { issues, positives, notMentioned }
}

// ---------- Tool definitions (what the model sees) ----------

const skillList = (description: string) => ({ type: 'array' as const, items: { type: 'string' as const }, description })

export const TOOL_DEFINITIONS: ToolDef[] = [
  {
    name: 'get_candidate_profile',
    description: "Get the candidate's profile: experience, skills and job preferences.",
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'compare_skills',
    description:
      'Compare the job\'s skills with the candidate. Returns matched / partial / missing and a matchScore (0-100). Use short skill names, e.g. "React".',
    parameters: {
      type: 'object',
      properties: {
        required_skills: skillList('Skills the job says are required / must-have'),
        nice_to_have_skills: skillList('Skills the job lists as preferred, a plus, or nice to have'),
      },
      required: ['required_skills', 'nice_to_have_skills'],
    },
  },
  {
    name: 'find_resume_evidence',
    description: 'Return up to 2 real resume lines that mention one skill. Use them as evidence.',
    parameters: {
      type: 'object',
      properties: { skill: { type: 'string', description: 'One skill, e.g. "React"' } },
      required: ['skill'],
    },
  },
  {
    name: 'check_job_conditions',
    description:
      'Check job conditions against the candidate preferences. Pass only fields the job states.',
    parameters: {
      type: 'object',
      properties: {
        location: { type: 'string', description: 'City or region of the job' },
        work_mode: { type: 'string', enum: ['remote', 'hybrid', 'on-site'] },
        years_required: { type: 'number', description: 'Minimum years of experience required' },
        degree_required: { type: 'boolean' },
        night_or_rotational_shifts: { type: 'boolean' },
        company_type: { type: 'string', enum: ['product', 'service', 'unknown'] },
      },
    },
  },
  {
    name: SUBMIT_REPORT,
    description: 'Submit the final fit report. You MUST call this tool to finish.',
    parameters: REPORT_SCHEMA,
  },
]

// ---------- Per-request tool runner ----------

export interface ToolState {
  /** Last compare_skills result: the skill ledger is built from it. */
  lastCompare: CompareSkillsResult | null
  lastConditions: ConditionsResult | null
  /** check_job_conditions was called empty once and we asked again */
  askedForConditions: boolean
}

export function createTools(profile: CandidateProfile, resumeText: string) {
  const state: ToolState = { lastCompare: null, lastConditions: null, askedForConditions: false }

  /** Run a tool by name. Never throws: bad input gives an error object the model can read. */
  function run(name: string, input: Record<string, unknown>): unknown {
    switch (name) {
      case 'get_candidate_profile': {
        // Compact: only what the model needs to reason (no education text, no resume)
        const { name, headline, yearsOfExperience, strongSkills, basicSkills, hasDegree, preferences } = profile
        return { name, headline, yearsOfExperience, strongSkills, basicSkills, hasDegree, preferences }
      }

      case 'compare_skills': {
        const required = asStringArray(input.required_skills, 25, 80)
        const nice = asStringArray(input.nice_to_have_skills, 25, 80)
        if (required.length + nice.length === 0) return { error: 'Pass at least one skill in required_skills.' }
        state.lastCompare = compareSkills(required, nice, profile, resumeText)
        // The model gets the summary; the per-skill `details` stay in code (and in the UI trace)
        const { required: req, niceToHave, matchScore } = state.lastCompare
        return { required: req, niceToHave, matchScore }
      }

      case 'find_resume_evidence': {
        const skill = asString(input.skill, 80)
        if (!skill) return { error: 'Pass a skill, e.g. { "skill": "React" }' }
        const lines = findResumeEvidence(resumeText, skill, profile, LLM_LIMITS) // max 2 lines × 150 chars
        return { skill, lines, found: lines.length > 0 }
      }

      case 'check_job_conditions': {
        // Small models sometimes send "" or "unknown" for fields they don't know
        const text = (v: unknown) => {
          const s = asString(v, 100)
          return s && s.toLowerCase() !== 'unknown' && s.toLowerCase() !== 'not mentioned' ? s : undefined
        }
        const years = input.years_required === undefined || input.years_required === null || input.years_required === ''
          ? undefined
          : asNumber(input.years_required, Number.NaN, 0, 50)
        const job: JobConditions = {
          location: text(input.location),
          work_mode: text(input.work_mode),
          years_required: years !== undefined && Number.isFinite(years) ? years : undefined,
          degree_required: input.degree_required === undefined ? undefined : asBoolean(input.degree_required),
          night_or_rotational_shifts: input.night_or_rotational_shifts === undefined ? undefined : asBoolean(input.night_or_rotational_shifts),
          company_type: text(input.company_type),
        }
        // Small models sometimes call this with {}. Ask once for the real fields.
        const empty = Object.values(job).every((v) => v === undefined)
        if (empty && !state.askedForConditions) {
          state.askedForConditions = true
          return { error: 'No fields were passed. Read the job description again and pass the location, work_mode, years_required, degree_required, night_or_rotational_shifts and company_type it states.' }
        }
        state.lastConditions = checkJobConditions(job, profile)
        return state.lastConditions
      }

      default:
        return { error: `Unknown tool: ${name}` }
    }
  }

  return { definitions: TOOL_DEFINITIONS, run, state }
}
