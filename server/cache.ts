// A tiny in-memory cache: the same question twice should cost zero tokens.
// - At most `maxEntries` items: when full, the oldest one is deleted.
// - Each item expires after `ttlMs`.
// It lives in server memory, so it is cleared on restart (fine for a demo).
import { createHash } from 'node:crypto'

export function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex')
}

export class TtlCache<T> {
  private readonly items = new Map<string, { value: T; expiresAt: number }>()
  private readonly maxEntries: number
  private readonly ttlMs: number

  constructor(maxEntries = 50, ttlMs = 24 * 60 * 60 * 1000) {
    this.maxEntries = maxEntries
    this.ttlMs = ttlMs
  }

  get(key: string): T | undefined {
    const item = this.items.get(key)
    if (!item) return undefined
    if (Date.now() > item.expiresAt) {
      this.items.delete(key)
      return undefined
    }
    return item.value
  }

  set(key: string, value: T): void {
    this.items.delete(key) // re-inserting moves the key to the "newest" end
    if (this.items.size >= this.maxEntries) {
      // A Map remembers insertion order, so the first key is the oldest
      const oldest = this.items.keys().next().value
      if (oldest !== undefined) this.items.delete(oldest)
    }
    this.items.set(key, { value, expiresAt: Date.now() + this.ttlMs })
  }
}
