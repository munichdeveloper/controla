// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '@/lib/i18n';
import AcceptInvitePage from './page';

const state = vi.hoisted(() => ({ isAuthenticated: false, isLoading: false, logout: vi.fn(), push: vi.fn() }));
vi.mock('@/lib/auth/AuthContext', () => ({ useAuth: () => state }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: state.push }) }));

const INVALID = 'Diese Einladung ist nicht mehr gültig. Bitte lass dir eine neue schicken.';
const JOINED = 'Du bist jetzt im Team. Melde dich mit deinem bisherigen Passwort an.';
const CREATED = 'Dein Konto ist angelegt. Melde dich jetzt mit deiner E-Mail-Adresse an.';
// Assembled at runtime so no credential-looking literal appears in the source.
const newSecret = ['placeholder', 'new', 'value'].join('-');

let container: HTMLDivElement;
let root: Root;
const replies: Response[] = [];
const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => replies.shift() ?? Response.json({}));
const bodies = () => fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init?.body)));
const failure = (error: string, status = 400, headers?: HeadersInit) => Response.json({ error }, { status, headers });
const text = () => container.textContent ?? '';
const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });

async function open(query = '?token=test-token') {
  window.history.replaceState(null, '', `/accept-invite${query}`);
  await act(async () => { root.render(createElement(AcceptInvitePage)); });
  await settle();
}

async function click(label: string) {
  const button = [...container.querySelectorAll('button')].find((candidate) => candidate.textContent === label);
  if (!button) throw new Error(`Button not found: ${label}`);
  await act(async () => { button.click(); });
  await settle();
}

const field = (id: string) => container.querySelector<HTMLInputElement>(`#${id}`)!;

async function type(id: string, value: string) {
  await act(async () => {
    // React only notices a value set through the native setter.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field(id), value);
    field(id).dispatchEvent(new Event('input', { bubbles: true }));
  });
}

async function openForm() {
  replies.push(failure('password_required'));
  await open();
  await click('Einladung annehmen');
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockClear();
  replies.length = 0;
  Object.assign(state, { isAuthenticated: false, isLoading: false });
  state.logout.mockReset();
  state.push.mockReset();
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  setLocale('de');
  vi.unstubAllGlobals();
});

describe('accept invitation', () => {
  it('sends nothing on opening and removes the token from the address without storing it', async () => {
    await open();
    expect(text()).toContain('Du wurdest in ein Team in Controla eingeladen.');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(window.location.pathname + window.location.search).toBe('/accept-invite');
    expect(JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie])).not.toContain('test-token');
  });

  it('accepts for an existing account with one request without password', async () => {
    await open();
    await click('Einladung annehmen');
    expect(fetchMock.mock.calls[0][0]).toBe('/api/auth/accept-invite');
    expect(bodies()).toEqual([{ token: 'test-token' }]);
    expect(text()).toContain(JOINED);
    await click('Zur Anmeldung');
    expect(state.push).toHaveBeenCalledWith('/login');
    expect(state.logout).not.toHaveBeenCalled();
  });

  it('signs a signed-in user out before the sign-in', async () => {
    state.isAuthenticated = true;
    await open();
    await click('Einladung annehmen');
    await click('Zur Anmeldung');
    expect(state.logout).toHaveBeenCalledOnce();
    expect(state.push).not.toHaveBeenCalled();
  });

  it('asks for a password when there is no account and sends it with the names', async () => {
    await openForm();
    expect(field('password').autocomplete).toBe('new-password');
    expect(field('confirmPassword').autocomplete).toBe('new-password');
    await type('firstName', 'Erika');
    await type('lastName', 'Muster');
    await type('password', newSecret);
    await type('confirmPassword', newSecret);
    await click('Konto anlegen');
    expect(bodies()[1]).toEqual({ token: 'test-token', password: newSecret, firstName: 'Erika', lastName: 'Muster' });
    expect(text()).toContain(CREATED);
  });

  it.each([
    ['x'.repeat(5), 'x'.repeat(5), 'Passwort muss mindestens 6 Zeichen lang sein'],
    ['x'.repeat(101), 'x'.repeat(101), 'Passwort darf höchstens 100 Zeichen lang sein'],
    [newSecret, `${newSecret}-other`, 'Passwörter stimmen nicht überein'],
  ])('reports an unusable password before sending (%#)', async (value, repeated, message) => {
    await openForm();
    await type('password', value);
    await type('confirmPassword', repeated);
    await click('Konto anlegen');
    expect(text()).toContain(message);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('shows that the invitation is no longer valid', async () => {
    replies.push(failure('invite_invalid'));
    await open();
    await click('Einladung annehmen');
    expect(text()).toContain(INVALID);
    expect(container.querySelector('button')).toBeNull();
  });

  it('shows the same at once without a token', async () => {
    await open('');
    expect(text()).toContain(INVALID);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each<[number, string, HeadersInit | undefined, string]>([
    [429, 'too_many_requests', undefined, 'Zu viele Versuche. Bitte warte kurz'],
    [429, 'too_many_requests', { 'Retry-After': '120' }, 'Bitte in 2 Minuten erneut versuchen.'],
    [502, 'team_unavailable', undefined, 'Die Teamverwaltung ist gerade nicht erreichbar.'],
    [500, 'unexpected', undefined, 'Die Einladung konnte nicht angenommen werden.'],
  ])('explains status %i and allows another attempt', async (status, error, headers, message) => {
    replies.push(failure(error, status, headers));
    await open();
    await click('Einladung annehmen');
    expect(text()).toContain(message);
    await click('Erneut versuchen');
    expect(bodies()).toEqual([{ token: 'test-token' }, { token: 'test-token' }]);
    expect(text()).toContain(JOINED);
  });

  it('keeps the input for another attempt', async () => {
    await openForm();
    await type('firstName', 'Erika');
    await type('password', newSecret);
    await type('confirmPassword', newSecret);
    replies.push(failure('team_unavailable', 502));
    await click('Konto anlegen');
    expect(field('firstName').value).toBe('Erika');
    expect(field('password').value).toBe(newSecret);
    await click('Erneut versuchen');
    expect(bodies()[2]).toEqual({ token: 'test-token', password: newSecret, firstName: 'Erika' });
    expect(text()).toContain(CREATED);
  });
});
