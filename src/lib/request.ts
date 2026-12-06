// Bound the whole operation, including non-abortable Auth/RPC preflight calls.
// A timed-out preview may still finish server-side; retries retain its request ID.
export function runRequest<T>(work: (signal: AbortSignal) => PromiseLike<T>, signal?: AbortSignal, timeoutMs = 75000): Promise<T> {
  return new Promise((resolve, reject) => {
    const controller = new AbortController()
    let finished = false
    const finish = (error?: unknown, value?: T) => {
      if (finished) return
      finished = true; clearTimeout(timer); signal?.removeEventListener('abort', cancel)
      if (error) reject(error); else resolve(value as T)
    }
    const cancel = () => { controller.abort(); finish(new Error('Request stopped. Check saved records before retrying.')) }
    const timer = setTimeout(() => { controller.abort(); finish(new Error('This request took too long. Check your connection and refresh saved records before retrying.')) }, timeoutMs)
    signal?.addEventListener('abort', cancel, { once: true })
    if (signal?.aborted) { cancel(); return }
    try { Promise.resolve(work(controller.signal)).then(value => finish(undefined, value), error => finish(error)) } catch (error) { finish(error) }
  })
}
