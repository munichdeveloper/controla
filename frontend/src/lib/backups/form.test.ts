import { describe, expect, it } from 'vitest';
import { backupErrorHint } from './runStatus';
import { GENERIC_SAVE_ERROR, buildPayload, describeSaveError, formFromSettings, isSecretConfigured, supportsExtendedBackup, validateRetention } from './form';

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

  it('places a rejected save at the field the backend names, else at the form', () => {
    const visible = { retentionCount: true, s3Endpoint: true };
    const rejected = (message: string) => describeSaveError({ message, details: { message } }, visible);
    expect(rejected('retentionCount must be between 1 and 365').field).toBe('retentionCount');
    expect(rejected('Die Aufbewahrung ist ungültig.').field).toBe('retentionCount');
    expect(rejected('S3 endpoint host cannot be resolved').field).toBe('s3Endpoint');
    expect(rejected('S3 bucket is missing')).toEqual({ field: 'form', message: 'S3 bucket is missing' });
    expect(describeSaveError({ message: 'S3 endpoint invalid' }, { ...visible, s3Endpoint: false }).field).toBe('form');
  });

  it('shows a German hint when the backend sends no message text', () => {
    const visible = { retentionCount: true, s3Endpoint: true };
    const generic = { field: 'form', message: GENERIC_SAVE_ERROR };
    expect(describeSaveError({ message: 'Bad Request', details: { status: 400, error: 'Bad Request' } }, visible)).toEqual(generic);
    expect(describeSaveError({ message: 'Bad Request', details: { message: 'Bad Request' } }, visible)).toEqual(generic);
    expect(describeSaveError({ message: 'API error: 400 ' }, visible)).toEqual(generic);
    expect(describeSaveError({ message: '<html></html>' }, visible)).toEqual(generic);
  });

  it('names S3 for TARGET_NOT_CONFIGURED', () => {
    expect(backupErrorHint('TARGET_NOT_CONFIGURED', 'S3')).toContain('S3');
    expect(backupErrorHint('TARGET_NOT_CONFIGURED', 'GOOGLE_DRIVE')).toContain('Ziel');
    expect(backupErrorHint('TARGET_NOT_CONFIGURED')).not.toContain('S3');
  });
});
