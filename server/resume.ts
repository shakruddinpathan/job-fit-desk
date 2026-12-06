// Resume upload: file -> plain text -> structured profile (via the LLM).
import { extractText } from 'unpdf'
import mammoth from 'mammoth'
import type { Profile } from '../src/types.js'
import { AppError, getLlm, type JsonSchema } from './llm.js'
import { cleanProfile } from './validate.js'

export const MAX_RESUME_BYTES = 4 * 1024 * 1024 // 4 MB: under Vercel's 4.5 MB request limit
/** Longest resume text we keep (about 15 pages). Keeps /api/analyze requests under the 100 KB body limit. */
export const MAX_RESUME_CHARS = 40_000
/** Enough for a long resume, while leaving room in a 16k-token context. */
const MAX_TEXT_FOR_LLM = 24_000

type FileKind = 'pdf' | 'docx' | 'txt'

/** Decide the file type from its extension (mime types from browsers are unreliable). */
export function detectKind(fileName: string): FileKind | null {
  const ext = fileName.toLowerCase().split('.').pop()
  return ext === 'pdf' || ext === 'docx' || ext === 'txt' ? ext : null
}

export async function extractResumeText(buffer: Buffer, fileName: string): Promise<string> {
  const kind = detectKind(fileName)
  let text: string
  try {
    if (kind === 'pdf') {
      const result = await extractText(new Uint8Array(buffer), { mergePages: true })
      text = result.text
    } else if (kind === 'docx') {
      text = (await mammoth.extractRawText({ buffer })).value
    } else if (kind === 'txt') {
      text = buffer.toString('utf8')
    } else {
      throw new AppError('This file type is not supported.', 'Upload a PDF, DOCX or TXT file.', 400)
    }
  } catch (err) {
    if (err instanceof AppError) throw err
    throw new AppError(`Could not read this ${kind?.toUpperCase()} file.`, 'The file may be damaged or password-protected. Try exporting it again.', 400)
  }

  // Tidy whitespace but keep line breaks: they are needed for evidence lines
  const clean = text
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t ]+/g, ' ')
    .replace(/\n\s*\n\s*\n+/g, '\n\n')
    .trim()

  if (clean.length < 100) {
    throw new AppError(
      'Could not find enough text in this file.',
      'If it is a scanned PDF (an image), export a text-based PDF or upload a DOCX instead.',
      400,
    )
  }
  return clean.slice(0, MAX_RESUME_CHARS)
}

// JSON schema for the profile. Used by Ollama (format) and Claude (forced tool call).
const PROFILE_SCHEMA: JsonSchema = {
  type: 'object',
  properties: {
    name: { type: 'string', description: 'Full name of the candidate' },
    headline: { type: 'string', description: 'Current or most recent role, e.g. "Frontend Developer"' },
    yearsOfExperience: { type: 'number', description: 'Total years of professional work experience' },
    strongSkills: { type: 'array', items: { type: 'string' }, description: 'Skills clearly used in real work (jobs, shipped projects)' },
    basicSkills: { type: 'array', items: { type: 'string' }, description: 'Skills only listed or mentioned, with little work evidence' },
    hasDegree: { type: 'boolean', description: "true only if the resume shows a completed bachelor's degree or higher" },
    education: { type: 'string', description: 'Highest education, short' },
    location: { type: 'string', description: 'City / country, if stated' },
  },
  required: ['name', 'headline', 'yearsOfExperience', 'strongSkills', 'basicSkills', 'hasDegree', 'education', 'location'],
}

const PROFILE_PROMPT = `You read resumes and extract a candidate profile as JSON.
Rules:
- Use only facts written in the resume. Never guess. Use "" for unknown text fields.
- strongSkills: technologies and skills used in real work (described in job experience or real projects).
- basicSkills: skills only listed in a skills section, or mentioned without work evidence.
- Use short, standard skill names ("React", "TypeScript", "REST API"), no sentences.
- yearsOfExperience: add up the professional work periods. Do not count education.`

export async function parseProfile(resumeText: string): Promise<Profile> {
  const llm = getLlm()
  return llm.extractJson(PROFILE_PROMPT, `Resume:\n\n${resumeText.slice(0, MAX_TEXT_FOR_LLM)}`, PROFILE_SCHEMA, cleanProfile)
}
