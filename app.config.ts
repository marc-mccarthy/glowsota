import type { ConfigContext, ExpoConfig } from 'expo/config';
import { PROD_REF } from './scripts/projects.mjs';

export type Variant = 'development' | 'preview' | 'production';

const VARIANTS = {
  development: { name: 'Lit & Found Dev', id: 'com.litandfound.app.dev', scheme: 'litandfound-dev' },
  preview: { name: 'Lit & Found Test', id: 'com.litandfound.app.preview', scheme: 'litandfound-preview' },
  production: { name: 'Lit & Found', id: 'com.litandfound.app', scheme: 'litandfound' },
};

export function variantOf(value: string | undefined): Variant {
  if (value === undefined || value === '') return 'production';
  if (value in VARIANTS) return value as Variant;
  throw new Error(`APP_VARIANT must be development, preview or production, not "${value}"`);
}

/** Why a variant may not use this Supabase URL, else null: only production talks to PROD. */
export function supabaseProblem(variant: Variant, url: string | undefined): string | null {
  if (!url) return null;
  const prod = url.includes(`//${PROD_REF}.supabase.co`);
  if (variant === 'production' && !prod) return 'the production app must use the PROD Supabase project';
  if (variant !== 'production' && prod) return `the ${variant} app must not use the PROD Supabase project`;
  return null;
}

export function variantConfig(config: ExpoConfig, value: string | undefined, supabaseUrl: string | undefined, rootDomain: string | undefined): ExpoConfig {
  const variant = variantOf(value);
  // An unset APP_VARIANT is the web build, which has its own project check (scripts/check-bundle.mjs) and shares its own address.
  const problem = value ? supabaseProblem(variant, supabaseUrl) : null;
  if (problem) throw new Error(`app.config.ts: ${problem}`);
  if (value && !rootDomain) throw new Error('app.config.ts: an app build needs EXPO_PUBLIC_ROOT_DOMAIN for the site links it shares');
  const { name, id, scheme } = VARIANTS[variant];
  return {
    ...config,
    name,
    scheme,
    ios: { ...config.ios, bundleIdentifier: id },
    android: { ...config.android, package: id },
  };
}

export default ({ config }: ConfigContext): ExpoConfig =>
  variantConfig(config as ExpoConfig, process.env.APP_VARIANT, process.env.EXPO_PUBLIC_SUPABASE_URL, process.env.EXPO_PUBLIC_ROOT_DOMAIN);
