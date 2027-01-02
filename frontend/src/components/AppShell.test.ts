import { describe, expect, it } from 'vitest';
import { isAuthRoute, visibleNavLinks } from './AppShell';

describe('isAuthRoute', () => {
  it('hides the app chrome on auth pages', () => {
    expect(isAuthRoute('/login')).toBe(true);
    expect(isAuthRoute('/forgot-password')).toBe(true);
    expect(isAuthRoute('/reset-password')).toBe(true);
    expect(isAuthRoute('/reset-password/abc')).toBe(true);
    expect(isAuthRoute('/accept-invite')).toBe(true);
    expect(isAuthRoute('/settings/alerts/confirm')).toBe(true);
  });

  it('keeps the app chrome everywhere else', () => {
    expect(isAuthRoute('/')).toBe(false);
    expect(isAuthRoute('/instances/1')).toBe(false);
    expect(isAuthRoute('/settings/alerts')).toBe(false);
    expect(isAuthRoute('/login-help')).toBe(false);
    expect(isAuthRoute(null)).toBe(false);
  });
});

describe('visibleNavLinks', () => {
  const hrefs = (features: string[], locked = false) =>
    visibleNavLinks(key => features.includes(key), locked).map(link => link.href);

  it('shows the AI models entry only with alert.model_shutdown', () => {
    expect(hrefs(['alert.model_shutdown'])).toContain('/ai-models');
    expect(hrefs([])).not.toContain('/ai-models');
    expect(hrefs([], true)).not.toContain('/ai-models');
  });
});
