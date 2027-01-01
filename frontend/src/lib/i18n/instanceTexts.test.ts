// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { formatMaintenanceUntil, formatWindowDateTime, maintenanceDetail, windowStateLabel } from '@/components/maintenance/maintenance';
import { workflowErrorHint } from '@/lib/errors/workflowErrorHint';
import { getInstanceStatus } from '@/lib/instanceStatus';
import { setLocale } from '.';
import { errors } from './messages/errors';

afterEach(() => setLocale('de'));

describe('instance area helpers', () => {
  it('returns status labels in the current language', () => {
    const labels = () => ['online', 'offline', 'error', 'locked', 'unknown', 'something']
      .map((status) => getInstanceStatus(status).label);
    const german = ['Online', 'Nicht erreichbar', 'Störung', 'Gesperrt', 'Unbekannt', 'something'];
    expect(labels()).toEqual(german);
    setLocale('en');
    expect(labels()).toEqual(['Online', 'Unreachable', 'Error', 'Locked', 'Unknown', 'something']);
    setLocale('de');
    expect(labels()).toEqual(german);
  });

  it.each([
    ['status 404', 'notFound'],
    ['status 401', 'accessDenied'],
    ['status 504', 'timeout'],
    ['status 429', 'rateLimited'],
    ['status 503', 'unreachable'],
  ] as const)('returns the hint for "%s" in the current language', (message, key) => {
    expect(workflowErrorHint(message)?.hint).toBe(errors.de[key]);
    setLocale('en');
    expect(workflowErrorHint(message)?.hint).toBe(errors.en[key]);
  });

  it('returns maintenance texts, states and dates in the current language', () => {
    const update = { instanceId: 'a', source: 'UPDATE' } as const;
    const window = { instanceId: 'a', source: 'WINDOW', reason: 'Move' } as const;
    const past = '2020-01-15T12:00:00Z';
    expect(maintenanceDetail(update)).toBe('Update läuft');
    expect(maintenanceDetail(window)).toBe('Wartung – Move');
    expect(maintenanceDetail({ ...window, until: past })).toMatch(/^Wartung bis 15\.01\.2020, \d{2}:\d{2} – Move$/);
    expect(windowStateLabel('PLANNED')).toBe('geplant');
    expect(formatWindowDateTime(past)).toMatch(/^15\.01\.2020, \d{2}:\d{2}$/);

    setLocale('en');
    expect(maintenanceDetail(update)).toBe('Update in progress');
    expect(maintenanceDetail(window)).toBe('Maintenance – Move');
    expect(maintenanceDetail({ ...window, until: past })).toMatch(/^Maintenance until Jan 15, 2020, .* – Move$/);
    expect(['PLANNED', 'ACTIVE', 'ENDED', 'OTHER'].map(windowStateLabel)).toEqual(['planned', 'active', 'ended', 'OTHER']);
    expect(formatWindowDateTime(past)).toMatch(/^Jan 15, 2020, /);
    expect(formatMaintenanceUntil(past)).toBe(formatWindowDateTime(past));
  });
});
