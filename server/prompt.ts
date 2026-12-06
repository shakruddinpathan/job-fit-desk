// All prompts and limits in one place, so they are easy to read and tune.
// Every word here is sent with EVERY call, so the prompts are kept short.

/** Agent mode safety limit: the agent can never loop forever (or burn tokens forever). */
export const MAX_STEPS = 8

/** How many times the agent is reminded to call a tool before the code fallback takes over. */
export const MAX_NUDGES = 2

/** Tool results sent back to the model are cut to this length (the UI trace keeps the full result). */
export const MAX_TOOL_RESULT_CHARS = 1_500

// ---------- Agent mode ----------

export const SYSTEM_PROMPT = `You are a recruiter's assistant. Compare ONE job with ONE candidate and write a fit report.

Plan, then use the tools in this order:
1. get_candidate_profile.
2. compare_skills: EVERY skill the job lists, as short names ("React", "AWS"), split into required and nice-to-have.
3. find_resume_evidence: the 3-4 most important matched or partial skills.
4. check_job_conditions: only what the job states (location, work_mode, years_required, degree_required, night_or_rotational_shifts, company_type).
5. submit_report: always finish with this tool, never plain text.

Rules:
- Never invent facts. Use only the job and tool results.
- A skill is missing only if compare_skills says so.
- Strength evidence must be copied exactly from find_resume_evidence.
- fitScore: start from matchScore, minus about 10 per condition issue.
- verdict: APPLY = strong fit, no dealbreakers. MAYBE = decent or fixable. SKIP = big gaps or a dealbreaker.
- Write to the candidate as "you". Each gap needs a concrete howToFix.
- Keep every point short.`

export const NUDGE = 'Call submit_report now with your final report. Do not answer in plain text.'

export function userMessage(jobDescription: string): string {
  return `Job description:\n"""\n${jobDescription}\n"""`
}

// ---------- Fast mode ----------

/** Call 1: read the job. Only facts, no opinions. */
export const JOB_FACTS_PROMPT = `Extract facts from a job description. Use only what it states.
- requiredSkills / niceToHaveSkills: every technology or skill, as short names ("React", "AWS"). "Preferred", "a plus", "nice to have" = nice to have.
- Unknown text fields: "". yearsRequired: minimum years, 0 if not stated. workMode / companyType: "unknown" if not stated.
- keyResponsibilities: max 5, each under 12 words.`

/** Call 2: write the report from a compact summary that code prepared. */
export const REPORT_PROMPT = `Write a job-fit report from the JSON below. The skill statuses, evidence and conditions were computed by code and are correct: never change them.
Rules:
- Write to the candidate as "you". Never invent facts.
- verdict: APPLY = strong fit, no dealbreakers. MAYBE = decent or fixable. SKIP = big gaps or a dealbreaker.
- fitScore: start from matchScore, minus about 10 per condition issue.
- strengths (max 4): evidence copied exactly from a skill's evidence, or "".
- gaps (max 4): missing or partial skills and condition issues, each with a concrete howToFix.
- resumeKeywordsToAdd (max 8), interviewPrep (max 5, specific), missingInfo (what the job does not say).
- summary: 2-3 sentences.`

// ---------- Tailor my resume ----------

/** One call: reword the resume for the job. Code checks every claim afterwards (cleanTailoredResume). */
export const TAILOR_PROMPT = `Tailor a resume for a job. ONLY reword and reorder what the resume already says.
HARD RULES:
- Never invent skills, tools, titles, dates, numbers, degrees or achievements.
- Use a keyword only if it is in "provenKeywords" or already in the resume. Never use "doNotAdd".
- experienceBullets (max 6): "original" copied EXACTLY from the resume; "rewritten" keeps the same facts and numbers.
- headline: under 15 words. summary: 2-3 sentences. skills: max 15, from the resume, most relevant first.
- keywordsAdded: keywords you worked in. missingButNotAdded: job keywords the resume cannot prove.`
