// The hero of the report: one row per job skill, with a status bar and the
// resume line that proves it, marked with a yellow highlighter.
// The rows come from deterministic code on the server, not from the LLM.
import { useState, type CSSProperties } from 'react'
import type { SkillRow, SkillStatus } from '../types'
import './SkillLedger.css'

const STATUS_LABEL: Record<SkillStatus, string> = {
  matched: 'Matched',
  partial: 'Partial',
  missing: 'Missing',
}

export default function SkillLedger({ skills }: { skills: SkillRow[] }) {
  const required = skills.filter((s) => s.required)
  const niceToHave = skills.filter((s) => !s.required)

  return (
    <section className="ledger" aria-labelledby="ledger-title">
      <div className="ledger__head">
        <h3 id="ledger-title" className="report-heading">
          Skill ledger
        </h3>
        <ul className="ledger__legend" aria-label="Legend">
          {(['matched', 'partial', 'missing'] as const).map((s) => (
            <li key={s}>
              <span className={`ledger__bar ledger__bar--${s} ledger__bar--mini`} aria-hidden="true" />
              {STATUS_LABEL[s]}
            </li>
          ))}
        </ul>
      </div>

      {skills.length === 0 ? (
        <p className="muted">The agent did not compare skills for this job, so there is no ledger. Try again, or use a larger model.</p>
      ) : (
        <>
          <Group title="Required" rows={required} offset={0} />
          <Group title="Nice to have" rows={niceToHave} offset={required.length} />
        </>
      )}
    </section>
  )
}

function Group({ title, rows, offset }: { title: string; rows: SkillRow[]; offset: number }) {
  if (rows.length === 0) return null
  const matched = rows.filter((r) => r.status === 'matched').length
  return (
    <div className="ledger__group">
      <p className="ledger__group-title">
        {title} <span className="muted">· {matched} of {rows.length} matched</span>
      </p>
      <ul className="ledger__rows">
        {rows.map((row, i) => (
          <Row key={row.skill} row={row} index={offset + i} />
        ))}
      </ul>
    </div>
  )
}

function Row({ row, index }: { row: SkillRow; index: number }) {
  const [showAll, setShowAll] = useState(false)
  const [first, ...more] = row.evidence
  const lines = showAll ? row.evidence : first ? [first] : []
  const emptyText = row.status === 'missing' ? 'Not found in your resume.' : 'Listed in your profile, but no resume line shows it in use.'

  return (
    <li className={`ledger__row ledger__row--${row.status}`} style={{ '--i': Math.min(index, 12) } as CSSProperties}>
      <div className="ledger__skill">
        <span className="ledger__name">{row.skill}</span>
        <span className="ledger__status">{STATUS_LABEL[row.status]}</span>
      </div>
      <span className={`ledger__bar ledger__bar--${row.status}`} aria-hidden="true" />
      <div className="ledger__evidence">
        {lines.length === 0 ? (
          <p className="ledger__empty">{emptyText}</p>
        ) : (
          lines.map((line) => (
            <p key={line} className="ledger__quote">
              <span className="hl">{line}</span>
            </p>
          ))
        )}
        {more.length > 0 && (
          <button type="button" className="btn btn--text ledger__more" aria-expanded={showAll} onClick={() => setShowAll((s) => !s)}>
            {showAll ? 'Show less' : `${more.length} more line${more.length > 1 ? 's' : ''}`}
          </button>
        )}
      </div>
    </li>
  )
}
