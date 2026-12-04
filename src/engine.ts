// Human-readable label for the AI that is running, e.g. "Running on Groq · openai/gpt-oss-120b".
import type { Provider } from './types'

const NAMES: Record<Provider, string> = {
  ollama: 'Running locally on Ollama',
  groq: 'Running on Groq',
  claude: 'Running on Claude',
}

export function engineLabel(provider: Provider, model: string): string {
  return `${NAMES[provider]} · ${model}`
}
