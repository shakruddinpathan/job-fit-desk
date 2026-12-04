// Agent mode: the model plans and chooses tools itself.
//
// 1. Send the (cleaned) job description + tool definitions to the model.
// 2. The model asks for tools; code runs them and sends the results back.
// 3. Repeat until the model calls submit_report (or we hit MAX_STEPS).
//
// Token savings compared with the first version:
// - the resume is never in the prompt; the model only sees it through tool results
// - tool results are compact and cut to MAX_TOOL_RESULT_CHARS
// - a short system prompt, MAX_STEPS = 8, and an output cap per call (llm.ts)
import type { CandidateProfile, Report, TraceStep } from '../src/types.ts'
import type { ChatMessage, LlmClient } from './llm.ts'
import { MAX_NUDGES, MAX_STEPS, MAX_TOOL_RESULT_CHARS, NUDGE, SYSTEM_PROMPT, userMessage } from './prompt.ts'
import type { RunResult } from './report.ts'
import { truncate } from './skills.ts'
import { createTools, SUBMIT_REPORT } from './tools.ts'
import { cleanReport } from './validate.ts'

interface AgentContext {
  jobDescription: string // already cleaned and capped
  profile: CandidateProfile
  resumeText: string
  llm: LlmClient
  steps: TraceStep[]
}

export async function runAgentLoop({ jobDescription, profile, resumeText, llm, steps }: AgentContext): Promise<RunResult> {
  const tools = createTools(profile, resumeText)
  const messages: ChatMessage[] = [{ role: 'user', content: userMessage(jobDescription) }]
  let report: Report | null = null
  let nudges = 0 // reminders sent after a reply without a (valid) tool call
  let warnedEarlySubmit = false
  const used = new Set<string>() // tools the model has called so far

  for (let step = 0; step < MAX_STEPS && !report; step++) {
    const res = await llm.chat(SYSTEM_PROMPT, messages, tools.definitions)
    messages.push({ role: 'assistant', content: res.text, toolCalls: res.toolCalls })
    if (res.text) steps.push({ type: 'thinking', text: res.text })

    // No valid tool call (plain text, an empty reply or a malformed call):
    // remind the model, at most MAX_NUDGES times, then use the fallback
    if (res.toolCalls.length === 0) {
      if (nudges >= MAX_NUDGES) break
      nudges++
      steps.push({ type: 'nudge', text: NUDGE })
      messages.push({ role: 'user', content: NUDGE })
      continue
    }

    for (const call of res.toolCalls) {
      steps.push({ type: 'tool_call', tool: call.name, input: call.input })

      // Guard: a report without the facts is guesswork. If the model skips a
      // step, send it back ONCE with the list of missing tools.
      const skipped = ['compare_skills', 'find_resume_evidence', 'check_job_conditions'].filter((t) => !used.has(t))
      if (call.name === SUBMIT_REPORT && skipped.length > 0 && !warnedEarlySubmit) {
        warnedEarlySubmit = true
        const output = { error: `Not submitted yet. First call: ${skipped.join(', ')}. Then call submit_report again.` }
        steps.push({ type: 'tool_result', tool: call.name, output, durationMs: 0 })
        messages.push({ role: 'tool', toolCallId: call.id, name: call.name, content: JSON.stringify(output) })
        continue
      }

      if (call.name === SUBMIT_REPORT) {
        report = cleanReport(call.input, resumeText)
        steps.push({ type: 'final', text: 'Report submitted and validated.' })
        break // nothing after submit_report matters
      }

      used.add(call.name)
      const t0 = Date.now()
      let output: unknown
      try {
        output = tools.run(call.name, call.input)
      } catch (err) {
        output = { error: err instanceof Error ? err.message : String(err) } // a failing tool must not crash the agent
      }
      // The trace keeps the full result; the model gets at most MAX_TOOL_RESULT_CHARS
      steps.push({ type: 'tool_result', tool: call.name, output, durationMs: Date.now() - t0 })
      messages.push({ role: 'tool', toolCallId: call.id, name: call.name, content: truncate(JSON.stringify(output), MAX_TOOL_RESULT_CHARS) })
    }
  }

  if (!report) {
    const why = nudges >= MAX_NUDGES ? `The model gave no valid tool call after ${MAX_NUDGES} reminders` : `The model did not finish within ${MAX_STEPS} steps`
    steps.push({ type: 'fallback', text: `${why}. The report below was built in code from the tool results.` })
  }
  return { report, compare: tools.state.lastCompare, conditions: tools.state.lastConditions }
}
