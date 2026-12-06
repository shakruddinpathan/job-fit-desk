// Step 3: the full report, laid out like a marked-up resume sheet.
import { useEffect, useRef, useState } from 'react'
import { tailorResume } from '../api'
import { toProblem, type Problem } from '../problem'
import type { AnalyzeResponse, TailorResponse } from '../types'
import VerdictHeader from './VerdictHeader'
import SkillLedger from './SkillLedger'
import GapsPanel from './GapsPanel'
import PrepPanel from './PrepPanel'
import ConditionsPanel from './ConditionsPanel'
import TracePanel from './TracePanel'
import TailoredResume from './TailoredResume'
import { scrollToSection } from '../scroll'
import { tailorCounts } from '../tailorCv'
import './Report.css'

interface Props {
  result: AnalyzeResponse
  onRunAgain: () => void
  /** Sent to /api/tailor together with the analysis */
  resumeText: string
  jobDescription: string
}

// New analysis = fresh tailoring state
export default function Report(props: Props) {
  return <ReportBody key={props.result.durationMs} {...props} />
}

function ReportBody({ result, onRunAgain, resumeText, jobDescription }: Props) {
  const [tailor, setTailor] = useState<TailorResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [problem, setProblem] = useState<Problem | null>(null)
  const [tailorInView, setTailorInView] = useState(false)
  const tailorRef = useRef<HTMLElement>(null)

  // Sticky mobile button hides once the tailored CV section is on screen
  useEffect(() => {
    const el = tailorRef.current
    if (!el) return
    const io = new IntersectionObserver(([e]) => setTailorInView(e.isIntersecting), { threshold: 0.05 })
    io.observe(el)
    return () => io.disconnect()
  }, [])

  /** Scroll to the tailored CV and start tailoring (once). */
  async function startTailor() {
    scrollToSection(tailorRef.current) // shows the loading state there, focus on its heading
    if (tailor || loading) return
    setLoading(true)
    setProblem(null)
    try {
      setTailor(await tailorResume({ jobDescription, resumeText, skills: result.skills, keywords: result.report.resumeKeywordsToAdd }))
    } catch (err) {
      setProblem(toProblem(err))
    } finally {
      setLoading(false)
    }
  }

  const usedFallback = result.steps.some((s) => s.type === 'fallback')
  return (
    <article className="sheet">
      {result.cached && (
        <div className="sheet__cached" role="note">
          <span>
            <span aria-hidden="true">♻ </span>Saved result, no tokens used. The same resume and job were analysed before.
          </span>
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
      <VerdictHeader report={result.report} onTailor={startTailor} loading={loading} counts={tailor ? tailorCounts(tailor) : null} />
      <hr className="sheet__rule" />
      <SkillLedger skills={result.skills} />
      <hr className="sheet__rule" />
      {/* Gaps, keywords, prep and conditions as a grid of cards (see Report.css) */}
      <div className="cards">
        <GapsPanel gaps={result.report.gaps} />
        <PrepPanel report={result.report} />
        <ConditionsPanel conditions={result.conditions} missingInfo={result.report.missingInfo} />
      </div>
      <TracePanel result={result} />
      <hr className="sheet__rule" />
      <TailoredResume sectionRef={tailorRef} data={tailor} loading={loading} problem={problem} onTailor={startTailor} />
      {!tailorInView && (
        <button type="button" className="btn btn--primary sticky-tailor" onClick={startTailor}>
          {tailor ? 'View tailored CV' : loading ? 'Tailoring…' : 'Tailor my CV'}
        </button>
      )}
    </article>
  )
}
