// Entry point for one analysis (POST /api/analyze).
// 1. Clean the job description (both modes).
// 2. Return a cached result if we answered the same question before: 0 tokens.
// 3. Otherwise run Fast mode or Agent mode, then finish the report in code.
import type { AnalyzeRequest, AnalyzeResponse, TraceStep } from '../src/types.ts'
import { runAgentLoop } from './agent.ts'
import { sha256, TtlCache } from './cache.ts'
import { runFastPipeline } from './fast.ts'
import { cleanJobDescription } from './jobText.ts'
import { getLlm } from './llm.ts'
import { alignGapsWithSkills, buildSkillLedger, fallbackReport } from './report.ts'

// Last 50 results, each kept for 24 hours
const resultCache = new TtlCache<AnalyzeResponse>(50)

export async function runAnalysis(req: AnalyzeRequest): Promise<AnalyzeResponse> {
  const started = Date.now()
  const jobDescription = cleanJobDescription(req.jobDescription)
  const steps: TraceStep[] = []
  const llm = getLlm((text) => steps.push({ type: 'note', text }))

  // Same mode + profile + job (+ resume and model) = same answer. Hash it to get a short key.
  const key = sha256(JSON.stringify([req.mode, req.profile, jobDescription, sha256(req.resumeText), llm.provider, llm.model]))
  const hit = req.fresh ? undefined : resultCache.get(key)
  if (hit) return { ...hit, cached: true }

  const context = { jobDescription, profile: req.profile, resumeText: req.resumeText, llm, steps }
  const run = req.mode === 'agent' ? await runAgentLoop(context) : await runFastPipeline(context)

  const report = alignGapsWithSkills(run.report ?? fallbackReport(run.compare, run.conditions), run.compare)
  const result: AnalyzeResponse = {
    mode: req.mode,
    report,
    skills: buildSkillLedger(run.compare, req.resumeText, req.profile),
    conditions: run.conditions,
    steps,
    usage: { inputTokens: llm.stats.inputTokens, outputTokens: llm.stats.outputTokens },
    llmCalls: llm.stats.calls,
    provider: llm.provider,
    model: llm.model,
    durationMs: Date.now() - started,
    cached: false,
  }
  resultCache.set(key, result)
  return result
}
