import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { UpdateHintView } from './UpdateHint';
import { isDismissed, isHintVisible, rememberDismissal } from '@/lib/updateHint';
import type { SystemVersionInfo } from '@/lib/types';

const info: SystemVersionInfo = {
  currentVersion: '1.5.0',
  latestVersion: '1.6.0',
  updateAvailable: true,
  releaseUrl: 'https://example.com/releases/v1.6.0',
  publishedAt: null,
  checkedAt: null,
  checkEnabled: true,
};

describe('isHintVisible', () => {
  it('shows for admin with update available', () => {
    expect(isHintVisible(info, 'ADMIN', false)).toBe(true);
  });
  it('hides for non-admin, no update, disabled check, missing data or dismissal', () => {
    expect(isHintVisible(info, 'USER', false)).toBe(false);
    expect(isHintVisible(info, undefined, false)).toBe(false);
    expect(isHintVisible({ ...info, updateAvailable: false }, 'ADMIN', false)).toBe(false);
    expect(isHintVisible({ ...info, updateAvailable: null }, 'ADMIN', false)).toBe(false);
    expect(isHintVisible({ ...info, checkEnabled: false }, 'ADMIN', false)).toBe(false);
    expect(isHintVisible(undefined, 'ADMIN', false)).toBe(false);
    expect(isHintVisible(info, 'ADMIN', true)).toBe(false);
  });
});

describe('dismissal', () => {
  const store = new Map<string, string>();
  (globalThis as unknown as { window: unknown }).window = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    },
  };
  afterEach(() => store.clear());

  it('is remembered per latestVersion', () => {
    expect(isDismissed('1.6.0')).toBe(false);
    rememberDismissal('1.6.0');
    expect(isDismissed('1.6.0')).toBe(true);
    expect(isDismissed('1.7.0')).toBe(false);
  });
});

describe('UpdateHintView', () => {
  it('shows both versions and the release link', () => {
    const html = renderToStaticMarkup(createElement(UpdateHintView, { info, onDismiss: () => {} }));
    expect(html).toContain('Neue Version verfügbar: v1.6.0');
    expect(html).toContain('installiert: v1.5.0');
    expect(html).toContain('href="https://example.com/releases/v1.6.0"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain('target="_blank"');
  });
});
