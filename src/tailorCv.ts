// Helpers for the tailored CV: summary counts and the final text (after accept/undo). Layout: src/resumeTemplate.ts
import type { TailorResponse, TailoredLine, TailoredResume } from './types'

export interface TailorCounts {
  edited: number
  removed: number
  keywords: number
}

/** Counts for the summary chip: "6 lines improved · 2 removed · 4 keywords added" */
export function tailorCounts(data: TailorResponse): TailorCounts {
  const lines = data.tailored.sections.flatMap((s) => s.lines)
  return {
    edited: lines.filter((l) => l.status === 'edited').length,
    removed: lines.filter((l) => l.status === 'removed').length,
    keywords: data.tailored.keywordsAdded.length,
  }
}

/** What the user decided for a changed line. "undone" = back to the original. */
export type Choice = 'pending' | 'accepted' | 'undone'
export const lineId = (section: number, line: number) => `${section}-${line}`

/** The final line text, or null when the line is removed. */
export function finalText(line: TailoredLine, choice: Choice = 'pending'): string | null {
  if (choice === 'undone') return line.original
  return line.status === 'removed' ? null : line.text
}

/** Final CV as sections of plain lines (removed lines left out). */
export function finalSections(t: TailoredResume, choices: Record<string, Choice>) {
  return t.sections.map((s, si) => ({
    title: s.title,
    lines: s.lines.map((l, li) => finalText(l, choices[lineId(si, li)])).filter((x): x is string => x !== null),
  }))
}

/** Plain text for "Copy all". */
export function toText(t: TailoredResume, choices: Record<string, Choice>): string {
  return (
    finalSections(t, choices)
      .map((s) => [s.title, ...s.lines].filter(Boolean).join('\n'))
      .join('\n\n')
      .trim() + '\n'
  )
}
