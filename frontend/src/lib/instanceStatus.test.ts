import { describe, expect, it } from 'vitest';
import { getInstanceStatus, isDisruptedStatus } from './instanceStatus';
import { getStatusColor } from './utils';

describe('instance status', () => {
  it('labels error as a disruption in danger color', () => {
    expect(getInstanceStatus('error')).toMatchObject({ label: 'Störung', tone: 'text-danger' });
    expect(getStatusColor('error')).toContain('text-danger');
    expect(isDisruptedStatus('error')).toBe(true);
  });

  it('shows Unbekannt only for unknown', () => {
    expect(getInstanceStatus('unknown').label).toBe('Unbekannt');
    for (const status of ['online', 'offline', 'error', 'locked', 'something', '', null, undefined]) {
      expect(getInstanceStatus(status).label).not.toBe('Unbekannt');
    }
    expect(isDisruptedStatus('unknown')).toBe(false);
  });
});
