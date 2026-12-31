// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ErrorConsentChoice } from '@/components/privacy/ErrorConsentChoice';
import { describeSaveError, secretPlaceholder, validateRetention } from '@/lib/backups/form';
import { backupErrorHint, describeBackupRun } from '@/lib/backups/runStatus';
import { setupAlertEvents, visibleAlertEvents } from '@/lib/setup/alerts';
import { setLocale } from '.';
import { formatDateTimeMedium } from './format';

const failedRun = { enabled: true, googleDriveFolderId: 'f', intervalHours: 24, lastStatus: 'FAILED' as const };
const partialRun = (names: string[]) => ({
  ...failedRun,
  lastStatus: 'PARTIAL' as const,
  failedInstances: names.map((name) => ({ externalId: name, name, errorCategory: 'EXPORT_FAILED' })),
});
const saveError = () => describeSaveError({ message: 'Bad Request' }, { retentionCount: true, s3Endpoint: true }).message;

afterEach(() => {
  act(() => setLocale('de'));
  window.localStorage.clear();
  vi.unstubAllGlobals();
});

describe('helper texts of setup and settings', () => {
  const texts = () => [
    ...setupAlertEvents().flatMap((event) => [event.label, event.description]),
    validateRetention('x'),
    validateRetention('0'),
    secretPlaceholder(),
    saveError(),
    describeBackupRun(failedRun)?.title,
    describeBackupRun({ ...failedRun, lastStatus: 'SUCCESS' })?.title,
    describeBackupRun(partialRun([]))?.title,
    ...['FOLDER_NOT_FOUND', 'ACCESS_DENIED', 'QUOTA_EXCEEDED', 'DRIVE_NOT_CONFIGURED', 'TARGET_NOT_CONFIGURED', 'EXPORT_FAILED', 'NEW']
      .map((category) => backupErrorHint(category)),
    backupErrorHint('ACCESS_DENIED', 'S3'),
    backupErrorHint('TARGET_NOT_CONFIGURED', 'S3'),
  ];

  it('follow the language in both directions', () => {
    const german = texts();
    setLocale('en');
    const english = texts();
    english.forEach((text, index) => {
      expect(text).toBeTruthy();
      expect(text).not.toBe(german[index]);
      expect(text).not.toMatch(/[äöüß]/i);
    });
    setLocale('de');
    expect(texts()).toEqual(german);
  });

  it('name the events and count failed instances in English', () => {
    setLocale('en');
    expect(visibleAlertEvents(() => false).map((event) => event.label)).toEqual(['Instance offline']);
    expect(describeBackupRun(partialRun(['a']))?.title).toBe('Last export incomplete: 1 instance failed');
    expect(describeBackupRun(partialRun(['a', 'b']))?.title).toBe('Last export incomplete: 2 instances failed');
    expect(formatDateTimeMedium(new Date(2026, 11, 1, 11, 0))).toContain('Dec 1, 2026');
  });

  it('re-render the consent text when the language changes', () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const container = document.createElement('div');
    const root = createRoot(container);
    act(() => root.render(createElement(ErrorConsentChoice, { onChoose: vi.fn() })));
    expect(container.textContent).toContain('Beim Widerruf werden die gespeicherten Fehler gelöscht.');
    act(() => setLocale('en'));
    expect(container.textContent).toContain('If you revoke your consent, the stored errors are deleted.');
    act(() => root.unmount());
  });
});
