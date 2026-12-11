import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const HOST = /https:\/\/([a-z0-9]+)\.supabase\.co(?![a-z0-9.-])/g;

export function bundleProblem(texts, expectedRef) {
  if (!expectedRef) return 'SUPABASE_PROJECT_REF is not set';
  const refs = new Set(texts.flatMap((text) => [...text.matchAll(HOST)].map((m) => m[1])));
  if (!refs.has(expectedRef)) return `the bundle does not use project ${expectedRef}`;
  const others = [...refs].filter((ref) => ref !== expectedRef);
  return others.length ? `the bundle also names project ${others.join(', ')}` : null;
}

// Same pattern as `sentry()` in src/lib/telemetry.ts, so a mistyped DSN fails the build, not the app.
const DSN = /^(https?):\/\/([^@/]+)@([^/]+)\/(\d+)$/;

export function dsnProblem(dsn) {
  return !dsn || DSN.test(dsn) ? null : 'EXPO_PUBLIC_SENTRY_DSN is not a valid Sentry DSN';
}

function jsFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return jsFiles(path);
    return entry.name.endsWith('.js') ? [path] : [];
  });
}

export function checkBundle(dir, expectedRef) {
  return bundleProblem(jsFiles(dir).map((file) => readFileSync(file, 'utf8')), expectedRef);
}

if (import.meta.main) {
  const dir = process.argv[2] ?? 'dist';
  const problem = checkBundle(dir, process.env.SUPABASE_PROJECT_REF) ?? dsnProblem(process.env.EXPO_PUBLIC_SENTRY_DSN);
  if (problem) {
    console.error(`check-bundle: ${dir}: ${problem}`);
    process.exit(1);
  }
  console.log(`check-bundle: ${dir} uses only project ${process.env.SUPABASE_PROJECT_REF}`);
}
