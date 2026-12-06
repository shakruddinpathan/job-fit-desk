// Step 3: the full report, laid out like a marked-up resume sheet.
import type { AnalyzeResponse } from '../types'
import VerdictHeader from './VerdictHeader'
import SkillLedger from './SkillLedger'
import GapsPanel from './GapsPanel'
import PrepPanel from './PrepPanel'
import ConditionsPanel from './ConditionsPanel'
import TracePanel from './TracePanel'
import TailoredResume from './TailoredResume'
import './Report.css'

interface Props {
  result: AnalyzeResponse
  onRunAgain: () => void
  /** Sent to /api/tailor together with the analysis */
  resumeText: string
  jobDescription: string
}

export default function Report({ result, onRunAgain, resumeText, jobDescription }: Props) {
  const usedFallback = result.steps.some((s) => s.type === 'fallback')
  return (
    <article className="sheet">
      {result.cached && (
        <div className="sheet__cached" role="note">
          <span>Saved result, no tokens used.</span>
          <button type="button" className="btn btn--text" onClick={onRunAgain}>
            Run again
          </button>
        </div>
      )}
      {usedFallback && (
        <p className="sheet__notice" role="note">
          The model did not finish its report, so this one was built from the tool results. A larger model gives a richer report.
        </p>
      )}
      <VerdictHeader report={result.report} />
      <hr className="sheet__rule" />
      <SkillLedger skills={result.skills} />
      <hr className="sheet__rule" />
      <div className="sheet__columns">
        <GapsPanel gaps={result.report.gaps} />
        <PrepPanel report={result.report} />
      </div>
      <hr className="sheet__rule" />
      <ConditionsPanel conditions={result.conditions} missingInfo={result.report.missingInfo} />
      <TracePanel result={result} />
      <hr className="sheet__rule" />
      <TailoredResume key={result.durationMs} result={result} resumeText={resumeText} jobDescription={jobDescription} />
    </article>
  )
}
