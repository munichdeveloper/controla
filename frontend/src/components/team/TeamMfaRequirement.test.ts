// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import TeamPage from '@/app/settings/security/team/page';
import { TwoFactorSettings } from '@/components/auth/TwoFactorSettings';
import { PermissionsContext, resolvePermissions, type Permissions } from '@/lib/auth/permissions';
import { setLocale } from '@/lib/i18n';
import type { TeamMember } from '@/lib/types';

const state = vi.hoisted(() => ({ features: [] as string[] }));
vi.mock('@/lib/license/LicenseContext', () => ({
  useLicense: () => ({ loading: false, isFeatureEnabled: (key: string) => state.features.includes(key) }),
}));
vi.mock('@/lib/auth/AuthContext', () => ({
  useAuth: () => ({ user: { username: 'owner', twoFactorEnabled: true }, logout: vi.fn() }),
}));

const OWNER: Partial<Permissions> = { write: true, team: true };
const ADMIN: Partial<Permissions> = { write: true, team: false };
const READER: Partial<Permissions> = { write: false, team: false };

const member = (userId: string, overrides: Partial<TeamMember> = {}): TeamMember => ({
  id: `m-${userId}`, userId, username: userId, email: `${userId}@example.com`, firstName: null, lastName: null,
  role: 'MEMBER', status: 'ACTIVE', joinedAt: '2026-11-04T10:00:00Z', twoFactorEnabled: false, ...overrides,
});

let members: TeamMember[];
/** Body of GET /premium/team/security. */
let security: { mfaRequired?: boolean };
let putError: [number, string] | null;
let container: HTMLDivElement;
let root: Root;
let client: QueryClient;

const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
  if (url.endsWith('/premium/team/security')) {
    if (init?.method !== 'PUT') return Response.json(security);
    if (putError) return Response.json({ error: putError[1] }, { status: putError[0] });
    security = JSON.parse(String(init.body));
    return Response.json(security);
  }
  return Response.json(url.endsWith('/invitations') ? [] : members);
});

const text = () => container.textContent ?? '';
const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
const urls = () => fetchMock.mock.calls.map(([url]) => url);
const changes = () => fetchMock.mock.calls
  .filter(([, init]) => init?.method === 'PUT')
  .map(([url, init]) => ({ url, body: JSON.parse(String(init!.body)) }));
const toggle = () => container.querySelector<HTMLButtonElement>('[role="switch"]');
const dialog = () => container.querySelector('dialog');

async function render(permissions = OWNER, component: () => React.ReactNode = TeamPage) {
  await act(async () => {
    root.render(createElement(QueryClientProvider, { client },
      createElement(PermissionsContext.Provider, { value: resolvePermissions(permissions) }, createElement(component))));
  });
  await settle();
}

async function click(element: HTMLElement | null | undefined) {
  if (!element) throw new Error('Element not found');
  await act(async () => { element.click(); });
  await settle();
}

const button = (label: string, scope: Element = container) =>
  [...scope.querySelectorAll('button')].find((item) => item.textContent === label);

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', fetchMock);
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal = function showModal() { this.open = true; };
  fetchMock.mockClear();
  state.features = ['security.roles', 'security.mfa-enforce', 'auth.two_factor'];
  members = [
    member('owner', { role: 'OWNER', twoFactorEnabled: true }),
    member('first'), member('second'),
    member('former', { status: 'INACTIVE' }),
  ];
  security = { mfaRequired: false };
  putError = null;
  client = new QueryClient();
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  client.clear();
  container.remove();
  setLocale('de');
  vi.unstubAllGlobals();
});

describe('team page without the feature', () => {
  it('is unchanged and does not ask for the setting without security.mfa-enforce', async () => {
    state.features = ['security.roles'];
    await render();
    expect(text()).not.toContain('2FA für alle verlangen');
    expect(toggle()).toBeNull();
    expect(urls()).not.toContain('/api/premium/team/security');
  });

  it('is unchanged when the answer lacks mfaRequired', async () => {
    security = {};
    await render();
    expect(text()).not.toContain('2FA für alle verlangen');
    expect(toggle()).toBeNull();
  });
});

describe('requiring 2FA', () => {
  it.each([[ADMIN], [READER]])('shows others only the state (%o)', async (permissions) => {
    await render(permissions);
    expect(text()).toContain('2FA für alle verlangen');
    expect(text()).toContain('Freiwillig');
    expect(toggle()).toBeNull();
    security = { mfaRequired: true };
    await act(async () => { await client.refetchQueries({ queryKey: ['team', 'security'] }); });
    await settle();
    expect(text()).toContain('Für dieses Team verpflichtend');
    expect(changes()).toEqual([]);
  });

  it('enables only after the confirmation, which names the active members without 2FA', async () => {
    await render();
    expect(toggle()!.getAttribute('aria-checked')).toBe('false');
    await click(toggle());
    expect(dialog()!.textContent)
      .toContain('2 Mitglieder müssen 2FA einrichten, bevor sie Controla weiter nutzen können.');
    expect(changes()).toEqual([]);
    await click(button('Abbrechen', dialog()!));
    expect(dialog()).toBeNull();
    expect(changes()).toEqual([]);

    await click(toggle());
    await click(button('Verlangen', dialog()!));
    expect(changes()).toEqual([{ url: '/api/premium/team/security', body: { mfaRequired: true } }]);
    expect(toggle()!.getAttribute('aria-checked')).toBe('true');
    expect(dialog()).toBeNull();
  });

  it('disables only after the confirmation', async () => {
    security = { mfaRequired: true };
    await render();
    await click(toggle());
    expect(changes()).toEqual([]);
    await click(button('Nicht mehr verlangen', dialog()!));
    expect(changes()).toEqual([{ url: '/api/premium/team/security', body: { mfaRequired: false } }]);
    expect(toggle()!.getAttribute('aria-checked')).toBe('false');
  });

  it('explains own_mfa_required with a link and stays off', async () => {
    putError = [409, 'own_mfa_required'];
    await render();
    await click(toggle());
    await click(button('Verlangen', dialog()!));
    expect(container.querySelector('[role="alert"]')!.textContent)
      .toContain('Richte zuerst 2FA für dein eigenes Konto ein.');
    expect(container.querySelector('[role="alert"] a')!.getAttribute('href')).toBe('/settings/security');
    expect(toggle()!.getAttribute('aria-checked')).toBe('false');
    expect(dialog()).toBeNull();
  });
});

describe('disabling the own 2FA', () => {
  const warning = 'Dein Team verlangt 2FA. Nach dem Abschalten musst du sie neu einrichten.';

  it.each([[true, true], [false, false]])('warns when required (%s)', async (mfaRequired, shown) => {
    security = { mfaRequired };
    await render(READER, TwoFactorSettings);
    expect(urls()).toEqual([]);
    await click(button('Deaktivieren'));
    expect(text().includes(warning)).toBe(shown);
  });

  it('asks nothing without the feature', async () => {
    state.features = ['auth.two_factor'];
    await render(READER, TwoFactorSettings);
    await click(button('Deaktivieren'));
    expect(urls()).toEqual([]);
  });
});
