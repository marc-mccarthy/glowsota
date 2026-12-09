/** A same-site path to return to after sign-in; anything else falls back to the map. */
export function safeNext(raw: unknown): string {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (typeof value !== 'string') return '/';
  // Blocks protocol-relative and backslash tricks that browsers treat as another host.
  if (!/^\/(?![/\\])/.test(value) || /[\\\s]/.test(value)) return '/';
  if (value === '/login' || value.startsWith('/login?') || value.startsWith('/login/')) return '/';
  return value;
}

export function loginHref(next: string): string {
  return `/login?next=${encodeURIComponent(safeNext(next))}`;
}
