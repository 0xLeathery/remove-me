/**
 * Runs once when the server starts, before it answers any request. The
 * checks themselves are in `instrumentation-node.ts`.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    await import('./instrumentation-node')
  }
}
