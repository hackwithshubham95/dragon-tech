// Vercel-safe background task helper (zero extra dependencies).
// Registers detached promises with Vercel's Request Context waitUntil so emails,
// mock webhooks, and SLA monitoring finish cleanly AFTER the HTTP response returns.
// Falls back cleanly to a non-blocking logged Promise on local Node.js runtimes.

export function shouldDeferSideEffects(): boolean {
  return process.env.EMAIL_MODE === 'real';
}

export function runInBackground(label: string, task: () => Promise<unknown>): void {
  const promise = Promise.resolve()
    .then(task)
    .catch((err) => {
      console.warn(`[BACKGROUND:${label}] Non-blocking task error:`, err?.message || err);
    });

  try {
    const ctx = (globalThis as any)[Symbol.for('@vercel/request-context')]?.get?.();
    if (ctx && typeof ctx.waitUntil === 'function') {
      ctx.waitUntil(promise);
      return;
    }
  } catch {
    // Non-Vercel runtime fallback below
  }
  void promise;
}
