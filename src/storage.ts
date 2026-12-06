// Keeps the parsed resume in localStorage so you don't re-upload every visit.
// localStorage can throw (private mode, quota full) or hold old/broken data,
// so every access is wrapped in try/catch and the data is checked on load.
import { DEFAULT_PREFERENCES, type CandidateProfile } from './types'

export interface SavedResume {
  fileName: string
  resumeText: string
  profile: CandidateProfile
}

const KEY = 'job-fit-agent:resume:v1'

const isStringArray = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string')

export function loadResume(): SavedResume | null {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return null
    const data = JSON.parse(raw) as Partial<SavedResume>
    const p = data.profile
    if (typeof data.resumeText !== 'string' || !p || !isStringArray(p.strongSkills) || !isStringArray(p.basicSkills)) return null
    return {
      fileName: typeof data.fileName === 'string' ? data.fileName : 'resume',
      resumeText: data.resumeText,
      // Fill in preferences saved by an older version of the app
      profile: { ...p, preferences: { ...DEFAULT_PREFERENCES, ...p.preferences } },
    }
  } catch {
    return null
  }
}

export function saveResume(value: SavedResume): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(value))
  } catch {
    // Storage full or blocked: the app still works, it just won't remember
  }
}

export function clearResume(): void {
  try {
    localStorage.removeItem(KEY)
  } catch {
    // ignore
  }
}

// ---- Theme: 'system' follows the OS setting (default) ----
export type Theme = 'light' | 'dark' | 'system'
const THEME_KEY = 'job-fit-agent:theme'

export function loadTheme(): Theme {
  try {
    const t = localStorage.getItem(THEME_KEY)
    return t === 'light' || t === 'dark' ? t : 'system'
  } catch {
    return 'system'
  }
}

export function saveTheme(theme: Theme): void {
  try {
    if (theme === 'system') localStorage.removeItem(THEME_KEY)
    else localStorage.setItem(THEME_KEY, theme)
  } catch {
    // ignore
  }
}
