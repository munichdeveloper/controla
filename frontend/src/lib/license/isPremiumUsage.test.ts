/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';

// isPremium is the edition name: display only (ADR-002). Functions are gated by feature keys.
// Files below may mention it; the comments state the permitted use.
const ALLOWED = [
  'lib/license/', // definition
  'components/AppShell.tsx', // edition label and "Upgrade" link only
  'app/page.js', // edition label only
  'app/login/page.tsx', // edition label only
];

const TEST_FILE = /\.test\.(ts|tsx|js)$/;

// All source files under src as raw text, keyed by '/src/<path>'.
const sources = import.meta.glob('/src/**/*.{ts,tsx,js,jsx}', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

function isAllowed(file: string) {
  return ALLOWED.some((a) => file === a || (a.endsWith('/') && file.startsWith(a)));
}

function usesIsPremium(source: string) {
  return /\bisPremium\b/.test(source);
}

describe('isPremium is used for display only', () => {
  it('appears only in the allowed files', () => {
    const files = Object.keys(sources).map((f) => f.replace('/src/', ''));
    expect(files.length).toBeGreaterThan(20);
    const offenders = Object.entries(sources)
      .map(([f, text]) => [f.replace('/src/', ''), text] as const)
      .filter(([f]) => !TEST_FILE.test(f) && !isAllowed(f))
      .filter(([, text]) => usesIsPremium(text))
      .map(([f]) => f);
    expect(offenders).toEqual([]);
  });

  it('flags a new usage outside the list', () => {
    const file = 'components/Example.tsx';
    expect(isAllowed(file)).toBe(false);
    expect(usesIsPremium('const { isPremium } = useLicense();')).toBe(true);
    expect(isAllowed('lib/license/LicenseContext.tsx')).toBe(true);
    expect(usesIsPremium('isFeatureEnabled(FEATURES.X)')).toBe(false);
  });
});
