type TaskPriority = 'user-blocking' | 'user-visible' | 'background';

interface PostTaskOptions {
  priority?: TaskPriority;
  delay?: number;
  signal?: AbortSignal;
}

interface GlobalScheduler {
  yield?: () => Promise<void>;
  postTask?: <T>(callback: () => T | Promise<T>, options?: PostTaskOptions) => Promise<T>;
}

/**
 * Yield to the main thread using `scheduler.yield()` (Chrome 129+, Edge 129+, Firefox 142+)
 * so continuations resume at the front of the queue, falling back to `setTimeout(0)` on Safari.
 */
export async function yieldToMain(): Promise<void> {
  if (typeof window !== 'undefined' && 'scheduler' in window) {
    const sched = (window as Window & { scheduler?: GlobalScheduler }).scheduler;
    if (sched && typeof sched.yield === 'function') {
      await sched.yield();
      return;
    }
  }
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
}

/**
 * Schedule non-urgent work (URL state persistence, idle chunk warming, telemetry)
 * at `'background'` priority via `scheduler.postTask()` (Chrome 94+, Firefox 142+),
 * falling back to `requestIdleCallback` or `setTimeout` without external polyfills.
 */
export function scheduleBackgroundTask(
  callback: () => void,
  options?: { delayMs?: number; signal?: AbortSignal },
): () => void {
  const delay = options?.delayMs ?? 0;
  const signal = options?.signal;
  if (signal?.aborted) {
    return () => {};
  }

  if (typeof window !== 'undefined' && 'scheduler' in window) {
    const sched = (window as Window & { scheduler?: GlobalScheduler }).scheduler;
    if (sched && typeof sched.postTask === 'function') {
      const ctrl = new AbortController();
      const onAbort = () => ctrl.abort();
      signal?.addEventListener('abort', onAbort, { once: true });
      void sched
        .postTask(callback, { priority: 'background', delay, signal: ctrl.signal })
        .catch(() => {
          // Task aborted cleanly — ignore AbortError.
        })
        .finally(() => {
          signal?.removeEventListener('abort', onAbort);
        });
      return () => ctrl.abort();
    }
  }

  if (typeof window !== 'undefined' && delay <= 0 && typeof window.requestIdleCallback === 'function') {
    const idleId = window.requestIdleCallback(() => {
      if (!signal?.aborted) callback();
    });
    const cancel = () => window.cancelIdleCallback?.(idleId);
    signal?.addEventListener('abort', cancel, { once: true });
    return () => {
      signal?.removeEventListener('abort', cancel);
      cancel();
    };
  }

  const timer = setTimeout(() => {
    if (!signal?.aborted) callback();
  }, Math.max(16, delay));
  const cancel = () => clearTimeout(timer);
  signal?.addEventListener('abort', cancel, { once: true });
  return () => {
    signal?.removeEventListener('abort', cancel);
    cancel();
  };
}
