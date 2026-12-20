import { describe, expect, it } from 'vitest';
import { ApiError } from '@/lib/api';
import {
  COMPANION_SAVE_ERROR,
  COMPANION_URL_HINT,
  buildCompanionPayload,
  formFromConfig,
  saveErrorMessage,
} from './companionConfigForm';

describe('companionConfigForm', () => {
  it('sends baseUrl and neither host nor port', () => {
    const r = buildCompanionPayload({ baseUrl: 'https://companion.example.com', apiKey: 'test-key', apiKeyChanged: true });
    expect(r).toEqual({ payload: { baseUrl: 'https://companion.example.com', apiKey: 'test-key', apiKeyChanged: true } });
    expect('payload' in r && 'host' in r.payload).toBe(false);
    expect('payload' in r && 'port' in r.payload).toBe(false);
  });

  it('prefills the field from baseUrl', () => {
    const form = formFromConfig({ baseUrl: 'https://c.example.com', host: 'c.example.com', port: 443, apiKey: '****', apiKeyChanged: false });
    expect(form).toEqual({ baseUrl: 'https://c.example.com', apiKey: '', apiKeyChanged: false });
  });

  it('rejects a value without http:// or https://', () => {
    expect(buildCompanionPayload({ baseUrl: 'companion.example.com', apiKey: '', apiKeyChanged: false })).toEqual({ hint: COMPANION_URL_HINT });
    expect(buildCompanionPayload({ baseUrl: '', apiKey: '', apiKeyChanged: false })).toEqual({ hint: COMPANION_URL_HINT });
  });

  it('trims whitespace and removes a trailing slash', () => {
    const r = buildCompanionPayload({ baseUrl: '  http://companion.example.com/  ', apiKey: '', apiKeyChanged: false });
    expect(r).toEqual({ payload: { baseUrl: 'http://companion.example.com', apiKeyChanged: false } });
  });

  it('omits apiKey when it is unchanged', () => {
    const r = buildCompanionPayload({ baseUrl: 'https://a.example.com', apiKey: 'masked', apiKeyChanged: false });
    expect(r).toEqual({ payload: { baseUrl: 'https://a.example.com', apiKeyChanged: false } });
    expect('payload' in r && 'apiKey' in r.payload).toBe(false);
  });

  it('shows the error message of a 400 response', () => {
    expect(saveErrorMessage(new ApiError('baseUrl must not be empty', 400))).toBe('baseUrl must not be empty');
    expect(saveErrorMessage(new Error('boom'))).toBe(COMPANION_SAVE_ERROR);
  });
});
