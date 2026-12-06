// One provider-agnostic interface for talking to an LLM.
//
// The rest of the server only knows two functions:
//   chat(system, messages, tools)            -> { text, toolCalls, usage }
//   extractJson(system, text, schema, clean) -> a validated object
//
// Internally we convert our neutral message format to the Claude Messages API,
// the Ollama /api/chat API, or Groq's OpenAI-compatible API.
// Switching provider = one env var (LLM_PROVIDER). The agent never sees the difference.
import Anthropic from '@anthropic-ai/sdk'
import type { Provider, Usage } from '../src/types.js'

// ---------- Neutral types ----------

/** Minimal JSON Schema, enough for tool inputs and structured outputs. */
export interface JsonSchema {
  type?: 'object' | 'array' | 'string' | 'number' | 'integer' | 'boolean'
  description?: string
  properties?: Record<string, JsonSchema>
  items?: JsonSchema
  required?: string[]
  enum?: string[]
  minimum?: number
  maximum?: number
}

export interface ToolDef {
  name: string
  description: string
  parameters: JsonSchema // always an object schema
}

export interface ToolCall {
  id: string
  name: string
  input: Record<string, unknown>
}

export type ChatMessage =
  | { role: 'user'; content: string }
  | { role: 'assistant'; content: string; toolCalls: ToolCall[] }
  | { role: 'tool'; toolCallId: string; name: string; content: string }

export interface ChatResult {
  text: string
  toolCalls: ToolCall[]
  usage: Usage
}

/** Running totals for ONE request: how many LLM calls and tokens it used. */
export interface LlmStats {
  calls: number
  inputTokens: number
  outputTokens: number
}

export interface LlmClient {
  provider: Provider
  model: string
  stats: LlmStats
  chat(system: string, messages: ChatMessage[], tools: ToolDef[]): Promise<ChatResult>
  /**
   * Ask the model for JSON that follows `schema`. Models can still return
   * odd values, so the result always goes through `clean`, which turns
   * unknown input into a valid T (it never throws).
   */
  /** maxTokens: optional larger output cap (e.g. a full tailored resume) */
  extractJson<T>(system: string, text: string, schema: JsonSchema, clean: (raw: unknown) => T, maxTokens?: number): Promise<T>
}

/** An error with a plain-words fix the UI can show to the user. */
export class AppError extends Error {
  hint?: string
  status: number
  constructor(message: string, hint?: string, status = 502) {
    super(message)
    this.hint = hint
    this.status = status
  }
}

// ---------- Factory ----------

/** Output cap for every call. Short answers = fewer tokens and faster replies. */
export const MAX_OUTPUT_TOKENS = 1200

/** Called with short messages for the trace, e.g. "Rate limited, retrying in 5s". */
export type NoteFn = (text: string) => void

const newStats = (): LlmStats => ({ calls: 0, inputTokens: 0, outputTokens: 0 })
function track(stats: LlmStats, usage: Usage): Usage {
  stats.calls++
  stats.inputTokens += usage.inputTokens
  stats.outputTokens += usage.outputTokens
  return usage
}
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * LLM_PROVIDER=ollama | claude | groq. If it is not set, the provider is
 * guessed from the API key that IS set (so on Vercel GROQ_API_KEY alone is
 * enough). No key at all means Ollama, the local default.
 */
export function getProvider(): Provider {
  const p = process.env.LLM_PROVIDER?.trim().toLowerCase()
  if (p === 'claude' || p === 'groq' || p === 'ollama') return p
  if (process.env.GROQ_API_KEY?.trim()) return 'groq'
  if (process.env.ANTHROPIC_API_KEY?.trim()) return 'claude'
  return 'ollama'
}

/** True on a hosting service (Vercel, Render), where a local Ollama can never exist. */
const isHosted = (): boolean => Boolean(process.env.VERCEL || process.env.RENDER)

/**
 * A setup mistake we can spot before calling any AI, or null when all is fine.
 * /api/health sends it to the page, so visitors see the fix right away.
 */
export function setupProblem(): AppError | null {
  const provider = getProvider()
  if (provider === 'groq' && !process.env.GROQ_API_KEY?.trim()) {
    return new AppError('GROQ_API_KEY is not set on the server.', 'Add GROQ_API_KEY (get one at console.groq.com), then restart or redeploy.', 503)
  }
  if (provider === 'claude' && !process.env.ANTHROPIC_API_KEY?.trim()) {
    return new AppError('ANTHROPIC_API_KEY is not set on the server.', 'Add ANTHROPIC_API_KEY, then restart or redeploy.', 503)
  }
  if (provider === 'ollama' && isHosted() && !process.env.OLLAMA_URL) {
    return new AppError(
      'No AI is set up on this server yet.',
      'In the hosting dashboard (Vercel: Settings → Environment Variables) add GROQ_API_KEY, then redeploy.',
      503,
    )
  }
  return null
}

/** Create a client for ONE request (it keeps that request's stats). */
export function getLlm(onNote: NoteFn = () => {}): LlmClient {
  const problem = setupProblem()
  if (problem) throw problem
  const provider = getProvider()
  if (provider === 'claude') return createClaude()
  if (provider === 'groq') return createGroq(onNote)
  return createOllama()
}

/** The model for the active provider. `||` (not `??`) so an empty env value uses the default. */
export function getModelName(): string {
  switch (getProvider()) {
    case 'claude':
      return process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5'
    case 'groq':
      return process.env.GROQ_MODEL || 'openai/gpt-oss-120b'
    case 'ollama':
      return process.env.OLLAMA_MODEL || 'qwen2.5:7b'
  }
}

/** Parse JSON without ever throwing. Also finds a {...} block inside extra text. */
export function parseJsonLoose(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    const start = text.indexOf('{')
    const end = text.lastIndexOf('}')
    if (start === -1 || end <= start) return {}
    try {
      return JSON.parse(text.slice(start, end + 1))
    } catch {
      return {}
    }
  }
}

// ---------- Claude ----------

function createClaude(): LlmClient {
  const model = getModelName()
  if (!process.env.ANTHROPIC_API_KEY) {
    throw new AppError(
      'LLM_PROVIDER is "claude" but ANTHROPIC_API_KEY is not set.',
      'Add ANTHROPIC_API_KEY=... to your .env file and restart, or set LLM_PROVIDER=ollama.',
      500,
    )
  }
  const client = new Anthropic() // reads ANTHROPIC_API_KEY from the environment

  const toClaudeTool = (t: ToolDef): Anthropic.Tool => ({
    name: t.name,
    description: t.description,
    input_schema: { type: 'object', properties: t.parameters.properties ?? {}, required: t.parameters.required ?? [] },
  })

  // Claude needs strict user/assistant turns. Tool results must all sit in
  // ONE user message right after the assistant message that asked for them.
  function toClaudeMessages(messages: ChatMessage[]): Anthropic.MessageParam[] {
    const out: Anthropic.MessageParam[] = []
    // Add blocks to a user turn, merging with the previous user turn if there is one
    const pushUser = (blocks: Anthropic.ContentBlockParam[]) => {
      const last = out[out.length - 1]
      if (last && last.role === 'user' && Array.isArray(last.content)) last.content.push(...blocks)
      else out.push({ role: 'user', content: blocks })
    }
    for (const m of messages) {
      if (m.role === 'user') {
        pushUser([{ type: 'text', text: m.content }])
      } else if (m.role === 'tool') {
        pushUser([{ type: 'tool_result', tool_use_id: m.toolCallId, content: m.content }])
      } else {
        const blocks: Anthropic.ContentBlockParam[] = []
        if (m.content) blocks.push({ type: 'text', text: m.content })
        for (const c of m.toolCalls) blocks.push({ type: 'tool_use', id: c.id, name: c.name, input: c.input })
        if (blocks.length === 0) blocks.push({ type: 'text', text: '(no answer)' }) // Claude rejects empty turns
        out.push({ role: 'assistant', content: blocks })
      }
    }
    return out
  }

  async function call(params: Anthropic.MessageCreateParamsNonStreaming): Promise<Anthropic.Message> {
    try {
      return await client.messages.create(params)
    } catch (err) {
      if (err instanceof Anthropic.APIError) {
        if (err.status === 401) throw new AppError('Claude rejected the API key.', 'Check ANTHROPIC_API_KEY in your .env file.')
        if (err.status === 404) throw new AppError(`Claude model "${model}" was not found.`, 'Check ANTHROPIC_MODEL in your .env file.')
        if (err.status === 429) throw new AppError('Claude rate limit reached.', 'Wait a minute and try again.')
        throw new AppError(`Claude API error (${err.status ?? 'network'}): ${err.message}`, 'Try again in a moment.')
      }
      throw err
    }
  }

  const stats = newStats()
  const toUsage = (m: Anthropic.Message): Usage => track(stats, { inputTokens: m.usage.input_tokens, outputTokens: m.usage.output_tokens })

  return {
    provider: 'claude',
    model,
    stats,

    async chat(system, messages, tools) {
      const res = await call({ model, max_tokens: MAX_OUTPUT_TOKENS, system, messages: toClaudeMessages(messages), tools: tools.map(toClaudeTool) })
      const text = res.content
        .filter((b): b is Anthropic.TextBlock => b.type === 'text')
        .map((b) => b.text)
        .join('\n')
        .trim()
      const toolCalls = res.content
        .filter((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use')
        .map((b) => ({ id: b.id, name: b.name, input: asRecord(b.input) }))
      return { text, toolCalls, usage: toUsage(res) }
    },

    // Structured output via a forced tool call: the tool's input IS our JSON.
    async extractJson(system, text, schema, clean, maxTokens = MAX_OUTPUT_TOKENS) {
      const tool: ToolDef = { name: 'save_result', description: 'Save the extracted data.', parameters: schema }
      const res = await call({
        model,
        max_tokens: maxTokens,
        system,
        messages: [{ role: 'user', content: text }],
        tools: [toClaudeTool(tool)],
        tool_choice: { type: 'tool', name: tool.name },
      })
      toUsage(res)
      const block = res.content.find((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use')
      return clean(block?.input ?? {})
    },
  }
}

// ---------- Ollama ----------

interface OllamaMessage {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string
  tool_calls?: { id?: string; function: { name: string; arguments: Record<string, unknown> | string } }[]
  tool_name?: string
}

interface OllamaResponse {
  message?: OllamaMessage
  prompt_eval_count?: number
  eval_count?: number
}

function createOllama(): LlmClient {
  const baseUrl = process.env.OLLAMA_URL ?? 'http://localhost:11434'
  const model = getModelName()
  // temperature 0 = repeatable answers; num_ctx = context window; num_predict = output cap
  const options = { temperature: 0, num_ctx: 16384, num_predict: MAX_OUTPUT_TOKENS }

  function toOllamaMessages(system: string, messages: ChatMessage[]): OllamaMessage[] {
    const out: OllamaMessage[] = [{ role: 'system', content: system }]
    for (const m of messages) {
      if (m.role === 'user') out.push({ role: 'user', content: m.content })
      else if (m.role === 'tool') out.push({ role: 'tool', tool_name: m.name, content: m.content })
      else {
        out.push({
          role: 'assistant',
          content: m.content,
          tool_calls: m.toolCalls.map((c) => ({ function: { name: c.name, arguments: c.input } })),
        })
      }
    }
    return out
  }

  async function call(body: Record<string, unknown>): Promise<OllamaResponse> {
    let res: Response
    try {
      res = await fetch(`${baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, stream: false, options, ...body }),
      })
    } catch {
      throw new AppError(`Could not reach Ollama at ${baseUrl}.`, 'Open the Ollama app and try again.')
    }
    if (!res.ok) {
      const text = await res.text()
      if (res.status === 404 || text.includes('not found')) {
        throw new AppError(`The model "${model}" is not downloaded.`, `Run: ollama pull ${model}`)
      }
      if (text.includes('does not support tools')) {
        throw new AppError(`The model "${model}" cannot call tools.`, 'Use a tool-calling model, e.g. OLLAMA_MODEL=qwen2.5:7b')
      }
      throw new AppError(`Ollama error ${res.status}: ${text.slice(0, 200)}`, 'Check the Ollama app, then try again.')
    }
    return (await res.json()) as OllamaResponse
  }

  const stats = newStats()
  const toUsage = (r: OllamaResponse): Usage => track(stats, { inputTokens: r.prompt_eval_count ?? 0, outputTokens: r.eval_count ?? 0 })

  return {
    provider: 'ollama',
    model,
    stats,

    async chat(system, messages, tools) {
      const res = await call({
        messages: toOllamaMessages(system, messages),
        // Ollama uses the OpenAI-style tool format
        tools: tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } })),
      })
      const msg = res.message
      const toolCalls = (msg?.tool_calls ?? []).map((c, i) => ({
        // Older Ollama versions send no id, so make one up
        id: c.id ?? `call_${Date.now()}_${i}`,
        name: c.function.name,
        // Some models send arguments as a JSON string, others as an object
        input: asRecord(typeof c.function.arguments === 'string' ? parseJsonLoose(c.function.arguments) : c.function.arguments),
      }))
      return { text: (msg?.content ?? '').trim(), toolCalls, usage: toUsage(res) }
    },

    // Structured output: `format` makes Ollama constrain its output to the schema.
    async extractJson(system, text, schema, clean, maxTokens = MAX_OUTPUT_TOKENS) {
      const res = await call({
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: text },
        ],
        format: schema,
        options: { ...options, num_predict: maxTokens },
      })
      toUsage(res)
      return clean(parseJsonLoose(res.message?.content ?? ''))
    },
  }
}

// ---------- Groq (OpenAI-compatible API, plain fetch) ----------

interface GroqToolCall {
  id: string
  type: 'function'
  function: { name: string; arguments: string } // arguments is a JSON *string*
}

type GroqMessage =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string | null; tool_calls?: GroqToolCall[] }
  | { role: 'tool'; tool_call_id: string; content: string }

interface GroqResponse {
  // The model may also send a "reasoning" field: we ignore it on purpose
  choices?: { message?: { content?: string | null; tool_calls?: GroqToolCall[] }; finish_reason?: string }[]
  usage?: { prompt_tokens?: number; completion_tokens?: number }
}

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions'
const GROQ_MAX_RETRIES = 3

/** Seconds to wait after a 429: the retry-after header, default 5 s, at most 20 s. */
function retryDelaySeconds(res: Response): number {
  const header = Number(res.headers.get('retry-after'))
  const seconds = Number.isFinite(header) && header > 0 ? Math.ceil(header) : 5
  return Math.min(20, seconds)
}

function createGroq(onNote: NoteFn): LlmClient {
  const model = getModelName()
  const apiKey = process.env.GROQ_API_KEY
  if (!apiKey) {
    throw new AppError('LLM_PROVIDER is "groq" but GROQ_API_KEY is not set.', 'Set GROQ_API_KEY in .env (get one at console.groq.com).', 500)
  }

  const toGroqTool = (t: ToolDef) => ({
    type: 'function' as const,
    function: { name: t.name, description: t.description, parameters: t.parameters },
  })

  function toGroqMessages(system: string, messages: ChatMessage[]): GroqMessage[] {
    const out: GroqMessage[] = [{ role: 'system', content: system }]
    for (const m of messages) {
      if (m.role === 'user') out.push({ role: 'user', content: m.content })
      else if (m.role === 'tool') out.push({ role: 'tool', tool_call_id: m.toolCallId, content: m.content })
      else {
        // Re-send the assistant turn WITH its tool_calls, so the tool results that follow match an id
        out.push({
          role: 'assistant',
          content: m.content || null,
          tool_calls: m.toolCalls.length
            ? m.toolCalls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.input) } }))
            : undefined,
        })
      }
    }
    return out
  }

  const request = (body: Record<string, unknown>) =>
    fetch(GROQ_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model,
        temperature: 0,
        max_completion_tokens: MAX_OUTPUT_TOKENS,
        // gpt-oss models "think" before answering; low effort = far fewer hidden tokens
        ...(model.includes('gpt-oss') ? { reasoning_effort: 'low' } : {}),
        ...body,
      }),
    })

  async function call(body: Record<string, unknown>): Promise<GroqResponse | 'tool_use_failed'> {
    let res: Response
    try {
      res = await request(body)
      // Free plan = tokens-per-minute limit. On 429, wait as long as Groq asks, then retry.
      for (let retry = 1; res.status === 429 && retry <= GROQ_MAX_RETRIES; retry++) {
        const seconds = retryDelaySeconds(res)
        onNote(`Rate limited, retrying in ${seconds}s (attempt ${retry} of ${GROQ_MAX_RETRIES})`)
        await sleep(seconds * 1000)
        res = await request(body)
      }
    } catch {
      throw new AppError('Could not reach the Groq API.', 'Check your internet connection and try again.')
    }
    if (res.ok) {
      const data = (await res.json()) as GroqResponse
      toUsage(data)
      if (data.choices?.[0]?.finish_reason === 'length') onNote(`The reply hit the ${MAX_OUTPUT_TOKENS}-token output cap and was cut off.`)
      return data
    }

    const text = await res.text()
    if (res.status === 401) throw new AppError('Groq API key is wrong or expired.', 'Create a new key at console.groq.com and update GROQ_API_KEY.')
    if (res.status === 404 || text.includes('model_not_found') || text.includes('does not exist')) {
      throw new AppError(`Model ${model} is not available on Groq.`, 'Check console.groq.com/docs/models and set GROQ_MODEL.')
    }
    if (res.status === 429) throw new AppError('Groq free plan rate limit reached, even after 3 retries.', 'Try again in a minute, or use Fast mode (fewer tokens).', 429)
    // The model wrote a malformed tool call. Not fatal: the agent loop will nudge it or fall back.
    if (res.status === 400 && text.includes('tool_use_failed')) {
      stats.calls++ // it still counts as a call (Groq does not report its tokens)
      onNote('The model wrote a malformed tool call; it will be asked again.')
      return 'tool_use_failed'
    }
    throw new AppError(`Groq error ${res.status}.`, 'Try again in a moment.')
  }

  const stats = newStats()
  const toUsage = (r: GroqResponse): Usage => track(stats, { inputTokens: r.usage?.prompt_tokens ?? 0, outputTokens: r.usage?.completion_tokens ?? 0 })

  // Groq sends arguments as a JSON string: parse safely, bad JSON becomes {}
  const toToolCall = (c: GroqToolCall): ToolCall => ({ id: c.id, name: c.function.name, input: asRecord(parseJsonLoose(c.function.arguments ?? '')) })

  return {
    provider: 'groq',
    model,
    stats,

    async chat(system, messages, tools) {
      const res = await call({ messages: toGroqMessages(system, messages), tools: tools.map(toGroqTool) })
      if (res === 'tool_use_failed') return { text: '', toolCalls: [], usage: { inputTokens: 0, outputTokens: 0 } }
      const msg = res.choices?.[0]?.message
      const usage = { inputTokens: res.usage?.prompt_tokens ?? 0, outputTokens: res.usage?.completion_tokens ?? 0 } // already tracked in call()
      return { text: (msg?.content ?? '').trim(), toolCalls: (msg?.tool_calls ?? []).map(toToolCall), usage }
    },

    // Structured output via a forced tool call named "save": its arguments ARE our JSON
    async extractJson(system, text, schema, clean, maxTokens = MAX_OUTPUT_TOKENS) {
      const res = await call({
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: text },
        ],
        tools: [toGroqTool({ name: 'save', description: 'Save the extracted data.', parameters: schema })],
        tool_choice: { type: 'function', function: { name: 'save' } },
        max_completion_tokens: maxTokens,
      })
      if (res === 'tool_use_failed') return clean({}) // never crash: the user can fill in the profile by hand
      const call0 = res.choices?.[0]?.message?.tool_calls?.[0]
      return clean(call0 ? toToolCall(call0).input : {})
    },
  }
}

// ---------- Helpers ----------

export function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
}
