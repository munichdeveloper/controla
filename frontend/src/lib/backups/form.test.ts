import { describe, expect, it } from 'vitest';
import { backupErrorHint } from './runStatus';
import { buildPayload, formFromSettings, isSecretConfigured, supportsExtendedBackup, validateRetention } from './form';

const legacy = { enabled: true, googleDriveFolderId: 'f', intervalHours: 24 };

describe('backup form', () => {
  it('treats a backend without new fields as Drive only and omits them on save', () => {
    expect(supportsExtendedBackup(legacy)).toBe(false);
    expect(buildPayload(formFromSettings(legacy), false)).toEqual(legacy);
  });

  it('switches the target and keeps the S3 values in the payload', () => {
    const form = { ...formFromSettings({ ...legacy, targetType: 'GOOGLE_DRIVE' }), targetType: 'S3' as const, s3Bucket: 'b', s3PathStyle: true };
    const payload = buildPayload(form, true);
    expect(payload.targetType).toBe('S3');
    expect(payload.s3Bucket).toBe('b');
    expect(payload.s3PathStyle).toBe(true);
  });

  it('sends empty secrets as null and never prefills them', () => {
    const settings = { ...legacy, targetType: 'S3' as const, s3SecretConfigured: true, s3SecretAccessKey: 'should-not-show' };
    const form = formFromSettings(settings);
    expect(form.s3SecretAccessKey).toBe('');
    expect(isSecretConfigured(settings, 's3SecretAccessKey')).toBe(true);
    expect(isSecretConfigured(settings, 'clientSecret')).toBe(false);
    const payload = buildPayload(form, true);
    expect(payload.s3SecretAccessKey).toBeNull();
    expect(payload.clientSecret).toBeNull();
    expect(payload.refreshToken).toBeNull();
    expect(payload.serviceAccountJson).toBeNull();
    expect(buildPayload({ ...form, s3SecretAccessKey: 'new-secret' }, true).s3SecretAccessKey).toBe('new-secret');
  });

  it('validates retention', () => {
    expect(validateRetention('')).toBeNull();
    expect(validateRetention('1')).toBeNull();
    expect(validateRetention('365')).toBeNull();
    expect(validateRetention('0')).not.toBeNull();
    expect(validateRetention('366')).not.toBeNull();
    expect(validateRetention('2.5')).not.toBeNull();
    expect(buildPayload({ ...formFromSettings(legacy), retentionCount: '7' }, true).retentionCount).toBe(7);
    expect(buildPayload(formFromSettings(legacy), true).retentionCount).toBeNull();
  });

  it('names S3 for TARGET_NOT_CONFIGURED', () => {
    expect(backupErrorHint('TARGET_NOT_CONFIGURED', 'S3')).toContain('S3');
    expect(backupErrorHint('TARGET_NOT_CONFIGURED', 'GOOGLE_DRIVE')).toContain('Ziel');
    expect(backupErrorHint('TARGET_NOT_CONFIGURED')).not.toContain('S3');
  });
});
