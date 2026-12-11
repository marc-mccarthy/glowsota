const OFFLINE = /failed to fetch|networkerror|network request failed/i;

/** The message to show for a failed action; the browser's "Failed to fetch" becomes plain words. */
export function errorText(e: unknown): string {
  const message = e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e);
  return OFFLINE.test(message) ? 'No signal here, so that did not send. Try again in a moment.' : message;
}
