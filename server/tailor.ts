// "Tailor my resume for this job": ONE LLM call that returns the full resume, edited in place.
// It reuses the analysis (skill ledger + resumeKeywordsToAdd), so the job is not analysed again.
// cleanTailoredResume() then removes anything the resume cannot prove.
import type { SkillRow, TailoredResume } from '../src/types.js'
import { getLlm, type JsonSchema } from './llm.js'
import { TAILOR_PROMPT } from './prompt.js'
import { cleanTailoredResume } from './validate.js'

const list = (description: string): JsonSchema => ({ type: 'array', items: { type: 'string' }, description })

const TAILOR_SCHEMA: JsonSchema = {
  type: 'object',
  properties: {
    sections: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Heading copied from the resume, "" for the top block' },
          lines: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                original: { type: 'string', description: 'Copied exactly from the resume' },
                text: { type: 'string', description: 'New text if edited, else ""' },
                status: { type: 'string', enum: ['unchanged', 'edited', 'removed'] },
                keywordsUsed: list('Job keywords newly added to this line'),
              },
              required: ['original', 'text', 'status', 'keywordsUsed'],
            },
          },
        },
        required: ['title', 'lines'],
      },
    },
    keywordsAdded: list('Keywords worked into the resume'),
    missingButNotAdded: list('Job keywords the resume cannot prove'),
  },
  required: ['sections', 'keywordsAdded', 'missingButNotAdded'],
}

// The whole resume comes back, so allow a bigger output than the default cap
const TAILOR_MAX_TOKENS = 6000

export interface TailorInput {
  jobDescription: string
  resumeText: string
  skills: SkillRow[]
  keywords: string[]
}

export async function tailorResume(input: TailorInput) {
  const llm = getLlm()
  const { skills, keywords } = input
  // Compact input: the ledger already says what the resume can and cannot prove
  const provenKeywords = [...skills.filter((s) => s.status !== 'missing').map((s) => s.skill), ...keywords]
  const doNotAdd = skills.filter((s) => s.status === 'missing').map((s) => s.skill)
  const text = JSON.stringify({
    job: input.jobDescription.slice(0, 2_000), // the start (title, summary) is enough
    provenKeywords,
    doNotAdd,
    resume: input.resumeText,
  })
  const jobKeywords = [...skills.map((s) => s.skill), ...keywords]
  const tailored: TailoredResume = await llm.extractJson(TAILOR_PROMPT, text, TAILOR_SCHEMA, (raw) =>
    cleanTailoredResume(raw, input.resumeText, skills, jobKeywords),
    TAILOR_MAX_TOKENS,
  )
  return { tailored, usage: { inputTokens: llm.stats.inputTokens, outputTokens: llm.stats.outputTokens }, model: llm.model }
}
