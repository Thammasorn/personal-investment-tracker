/**
 * HTTP plumbing shared by the live providers: timeout, a small retry with back-off, a browser
 * User-Agent (Yahoo and Finnomena reject obvious bots) and a polite concurrency limit.
 */
import { ProviderError } from './types'

/** Yahoo answers 429 to curl-like agents; a desktop browser string is accepted. */
export const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

/** Never more than this many provider requests in flight (D-05: unofficial sources, be polite). */
export const MAX_PARALLEL = 4

export type FetchJsonOpts = {
  timeoutMs?: number
  /** extra attempts after the first one, only for retryable failures */
  retries?: number
  headers?: Record<string, string>
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Tests must never reach the network — fail loudly if something slips past the mock provider. */
function assertNetworkAllowed(url: string) {
  if (process.env.VITEST && process.env.ALLOW_NETWORK_IN_TESTS !== '1') {
    throw new ProviderError(`network access is disabled in tests (${new URL(url).host})`)
  }
}

export function fetchJson<T = unknown>(url: string, opts: FetchJsonOpts = {}): Promise<T> {
  // "no rows" from the SEC API is an empty 204, not an empty list
  return request(url, opts, async (res) => (res.status === 204 ? (null as T) : ((await res.json()) as T)))
}

/** The body as text (CSV downloads); an empty 204 is ''. */
export function fetchText(url: string, opts: FetchJsonOpts = {}): Promise<string> {
  return request(url, opts, async (res) => (res.status === 204 ? '' : res.text()))
}

async function request<T>(url: string, opts: FetchJsonOpts, read: (res: Response) => Promise<T>): Promise<T> {
  assertNetworkAllowed(url)
  const { timeoutMs = 12_000, retries = 2 } = opts
  let lastError: ProviderError | undefined
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt > 0) await sleep(350 * 2 ** (attempt - 1) + Math.floor(Math.random() * 200))
    try {
      const res = await fetch(url, {
        headers: { 'user-agent': BROWSER_UA, accept: 'application/json,text/plain,*/*', ...opts.headers },
        signal: AbortSignal.timeout(timeoutMs),
        cache: 'no-store',
      })
      if (!res.ok) {
        const body = await res.text().catch(() => '')
        const retryable = res.status === 429 || res.status >= 500
        lastError = new ProviderError(`HTTP ${res.status}${describeBody(body)}`, { status: res.status, retryable })
        if (!retryable) throw lastError
        continue
      }
      return await read(res)
    } catch (err) {
      if (err instanceof ProviderError) {
        if (!err.retryable) throw err
        lastError = err
        continue
      }
      const name = (err as { name?: string }).name
      const reason = name === 'TimeoutError' || name === 'AbortError' ? `timeout after ${timeoutMs} ms` : errorMessage(err)
      lastError = new ProviderError(reason, { retryable: true })
    }
  }
  throw lastError ?? new ProviderError('request failed')
}

/** Short, human-readable reason out of an error body (every source answers JSON errors). */
function describeBody(body: string): string {
  if (!body) return ''
  try {
    const j = JSON.parse(body) as {
      chart?: { error?: { description?: string } }
      finance?: { error?: { description?: string } }
      error_message?: string
      message?: string
      invalid?: string[]
    }
    const msg =
      j.chart?.error?.description ??
      j.finance?.error?.description ??
      j.error_message ??
      (j.message ? `${j.message}${j.invalid?.length ? ` (${j.invalid.join(', ')})` : ''}` : undefined)
    if (msg) return ` — ${msg}`
  } catch {
    /* not JSON */
  }
  return ` — ${body.slice(0, 80).replace(/\s+/g, ' ')}`
}

export function errorMessage(err: unknown): string {
  if (err instanceof Error) {
    const cause = (err as { cause?: { code?: string; message?: string } }).cause
    return cause?.code ? `${err.message} (${cause.code})` : err.message
  }
  return String(err)
}

/** Runs `fn` over `items` with at most `limit` in flight; results keep the input order. */
export async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length)
  let next = 0
  const worker = async () => {
    for (let i = next++; i < items.length; i = next++) out[i] = await fn(items[i]!, i)
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker))
  return out
}

/** Rejects with a retryable ProviderError when `p` takes longer than `ms`. */
export function withTimeout<T>(p: Promise<T>, ms: number, what = 'operation'): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new ProviderError(`${what} timed out after ${ms} ms`, { retryable: true })), ms)
  })
  return Promise.race([p, timeout]).finally(() => clearTimeout(timer))
}

/**
 * Removes binary-float noise from a provider number: Yahoo sends float32 values widened to
 * doubles (37.400001525878906 for 37.40). Seven significant digits is what a float32 holds.
 */
export function cleanFloat(n: number): number {
  return Number(n.toPrecision(7))
}
