// "How the agent decided": every step of the run (Fast pipeline stages, or the
// agent's tool calls), plus mode, provider, model, LLM calls, tokens and time.
// The one-line summary is always visible; the details are collapsed by default.
import { useState } from 'react'
import type { AnalyzeResponse, TraceStep } from '../types'
import { engineLabel } from '../engine'
import './TracePanel.css'

type ToolCallStep = Extract<TraceStep, { type: 'tool_call' }>
type ToolResultStep = Extract<TraceStep, { type: 'tool_result' }>
type StageStep = Extract<TraceStep, { type: 'stage' }>
type TextStep = Exclude<TraceStep, ToolCallStep | ToolResultStep | StageStep>

/** A tool call and its result belong together, so we show them as one item. */
type Item = { kind: 'tool'; call: ToolCallStep; result?: ToolResultStep } | { kind: 'stage'; step: StageStep } | { kind: 'other'; step: TextStep }

function groupSteps(steps: TraceStep[]): Item[] {
  const items: Item[] = []
  for (const step of steps) {
    if (step.type === 'tool_call') items.push({ kind: 'tool', call: step })
    else if (step.type === 'tool_result') {
      const last = items[items.length - 1]
      if (last?.kind === 'tool' && !last.result && last.call.tool === step.tool) last.result = step
    } else if (step.type === 'stage') items.push({ kind: 'stage', step })
    else items.push({ kind: 'other', step })
  }
  return items
}

const json = (value: unknown) => JSON.stringify(value, null, 2)
const num = (n: number) => n.toLocaleString('en')

export default function TracePanel({ result }: { result: AnalyzeResponse }) {
  const [open, setOpen] = useState(false)
  const items = groupSteps(result.steps)
  const seconds = (result.durationMs / 1000).toFixed(1)
  const totalTokens = result.usage.inputTokens + result.usage.outputTokens
  const modeName = result.mode === 'fast' ? 'Fast mode' : 'Agent mode'
  const summary = result.cached
    ? `${modeName} · saved result, 0 tokens`
    : `${modeName} · ${result.llmCalls} LLM call${result.llmCalls === 1 ? '' : 's'} · ${num(totalTokens)} tokens · ${seconds} s`

  return (
    <section className="trace">
      <h3 className="trace__heading">
        <button type="button" className="trace__toggle" aria-expanded={open} aria-controls="trace-body" onClick={() => setOpen((o) => !o)}>
          <svg className="trace__chevron" viewBox="0 0 12 12" aria-hidden="true">
            <path d="M4 2l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          How the agent decided
          <span className="trace__summary">{summary}</span>
        </button>
      </h3>

      <div className="collapse" data-open={open}>
        <div id="trace-body" inert={!open}>
          <dl className="trace__meta">
            <div className="trace__engine">
              <dt>Provider and model</dt>
              <dd>{engineLabel(result.provider, result.model)}</dd>
            </div>
            <div>
              <dt>Mode</dt>
              <dd>{modeName}</dd>
            </div>
            <div>
              <dt>LLM calls</dt>
              <dd>{result.llmCalls}</dd>
            </div>
            <div>
              <dt>Input tokens</dt>
              <dd>{num(result.usage.inputTokens)}</dd>
            </div>
            <div>
              <dt>Output tokens</dt>
              <dd>{num(result.usage.outputTokens)}</dd>
            </div>
            <div>
              <dt>Total time</dt>
              <dd>{seconds} s</dd>
            </div>
            {result.cached && (
              <p className="trace__cached">These numbers are from the original run. This time the result came from the cache: 0 tokens.</p>
            )}
          </dl>

          <ol className="trace__steps">
            {items.map((item, i) => (
              <li key={i} className={`trace__step trace__step--${item.kind === 'tool' ? 'tool' : item.step.type}`}>
                {item.kind === 'tool' ? (
                  <ToolItem call={item.call} result={item.result} />
                ) : item.kind === 'stage' ? (
                  <StageItem step={item.step} />
                ) : (
                  <OtherItem step={item.step} />
                )}
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  )
}

function ToolItem({ call, result }: { call: ToolCallStep; result?: ToolResultStep }) {
  return (
    <>
      <p className="trace__title">
        Called <code>{call.tool}</code>
        {result && <span className="muted"> · {result.durationMs} ms</span>}
      </p>
      {call.input !== null && typeof call.input === 'object' && Object.keys(call.input).length > 0 && (
        <details className="trace__data">
          <summary>Input</summary>
          <pre>{json(call.input)}</pre>
        </details>
      )}
      {result && (
        <details className="trace__data">
          <summary>Result</summary>
          <pre>{json(result.output)}</pre>
        </details>
      )}
    </>
  )
}

/** One stage of the Fast pipeline, tagged "LLM" or "Code" so you can see where tokens go. */
function StageItem({ step }: { step: StageStep }) {
  return (
    <>
      <p className="trace__title">
        {step.title}
        <span className={`trace__tag${step.usesLlm ? ' trace__tag--llm' : ''}`}>{step.usesLlm ? 'LLM' : 'Code'}</span>
        <span className="muted"> · {step.durationMs} ms</span>
      </p>
      <p className="trace__text">{step.detail}</p>
      {step.output !== undefined && (
        <details className="trace__data">
          <summary>{step.title === 'Writing the report' ? 'What was sent to the LLM' : 'Result'}</summary>
          <pre>{json(step.output)}</pre>
        </details>
      )}
    </>
  )
}

function OtherItem({ step }: { step: TextStep }) {
  const title = { thinking: 'Model wrote', nudge: 'Nudged the model', final: 'Finished', fallback: 'Fallback used', note: 'Note' }[step.type]
  return (
    <>
      <p className="trace__title">{title}</p>
      <p className="trace__text">{step.text}</p>
    </>
  )
}
