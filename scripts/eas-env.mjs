import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { supabaseProblem } from '../app.config.ts';
import { DEV_REF } from './projects.mjs';

/** Each EAS environment and the committed settings file it copies from 1Password. */
export const ENVIRONMENTS = [
  ['development', 'app.dev.env'],
  ['preview', 'app.dev.env'],
  ['production', 'app.prod.env'],
];

/** The app's public settings in an env file: `EXPO_PUBLIC_*` names and their `op://` references. */
export function publicRefs(text) {
  return text.split('\n').flatMap((line) => {
    const match = line.match(/^(EXPO_PUBLIC_[A-Z0-9_]+)="(op:\/\/[^"]+)"$/);
    return match ? [{ name: match[1], ref: match[2] }] : [];
  });
}

export function setArgs(environment, name, value) {
  return ['dlx', 'eas-cli@latest', 'env:set', environment, '--name', name, '--value', value,
    '--type', 'string', '--visibility', 'plaintext', '--non-interactive'];
}

/** Reads every value first and refuses a wrong project before setting anything. */
export function plan({ readFile, opRead }) {
  const sets = ENVIRONMENTS.flatMap(([environment, file]) =>
    publicRefs(readFile(file)).map(({ name, ref }) => ({ environment, name, value: opRead(ref) })));
  for (const [environment] of ENVIRONMENTS) {
    const url = sets.find((s) => s.environment === environment && s.name === 'EXPO_PUBLIC_SUPABASE_URL')?.value;
    if (!url) throw new Error(`eas-env: no EXPO_PUBLIC_SUPABASE_URL for ${environment}`);
    const problem = supabaseProblem(environment, url);
    if (problem) throw new Error(`eas-env: ${problem}`);
    // A local build may point anywhere, but the store and test builds copy these, so DEV means the DEV project.
    if (environment !== 'production' && !url.includes(`//${DEV_REF}.supabase.co`)) {
      throw new Error(`eas-env: the ${environment} app must use the DEV Supabase project`);
    }
  }
  return sets;
}

if (import.meta.main) {
  try {
    const sets = plan({
      readFile: (file) => readFileSync(file, 'utf8'),
      opRead: (ref) => execFileSync('op', ['read', ref], { encoding: 'utf8' }).trim(),
    });
    for (const { environment, name, value } of sets) {
      execFileSync('pnpm', setArgs(environment, name, value), { stdio: ['ignore', 'ignore', 'inherit'] });
      console.log(`eas-env: set ${name} in ${environment}`);
    }
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
