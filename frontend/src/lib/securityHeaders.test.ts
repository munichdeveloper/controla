import { afterEach, describe, expect, it, vi } from 'vitest';
import nextConfig from '../../next.config.mjs';

async function headers(): Promise<Record<string, string>> {
  const [rule] = await nextConfig.headers!();
  expect(rule.source).toBe('/:path*');
  return Object.fromEntries(rule.headers.map((h: { key: string; value: string }) => [h.key, h.value]));
}

const connectSrc = async () => /connect-src ([^;]*)/.exec((await headers())['Content-Security-Policy'])?.[1];

describe('security headers', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('sets the headers on all responses and hides x-powered-by', async () => {
    const result = await headers();
    expect(result['Strict-Transport-Security']).toBe('max-age=31536000');
    expect(result['X-Frame-Options']).toBe('DENY');
    expect(result['X-Content-Type-Options']).toBe('nosniff');
    expect(result['Referrer-Policy']).toBe('strict-origin-when-cross-origin');
    expect(result['Content-Security-Policy']).toContain("frame-ancestors 'none'");
    expect(result['Content-Security-Policy']).not.toContain('upgrade-insecure-requests');
    expect(result['Content-Security-Policy']).not.toContain('unsafe-eval');
    expect(nextConfig.poweredByHeader).toBe(false);
  });

  it.each([
    ['', "'self'"],
    ['/api', "'self'"],
    ['https://api.example.com/api', "'self' https://api.example.com"],
    ['http://localhost:8081/api', "'self' http://localhost:8081"],
    ['//api.example.com/api', "'self' api.example.com"],
  ])('allows calls to the backend %j', async (url, expected) => {
    vi.stubEnv('NEXT_PUBLIC_BACKEND_BASE_URL', url);
    expect(await connectSrc()).toBe(expected);
  });
});
