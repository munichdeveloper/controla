// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SecuritySettingsPage from '@/app/settings/security/page';
import TeamPage from '@/app/settings/security/team/page';
import { visibleNavLinks } from '@/components/AppShell';
import { PermissionsContext, resolvePermissions, type Permissions } from '@/lib/auth/permissions';
import { setLocale } from '@/lib/i18n';
import type { TeamInvitation, TeamMember } from '@/lib/types';

const state = vi.hoisted(() => ({ features: [] as string[], logout: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => '/settings/security/team',
}));
vi.mock('@/lib/license/LicenseContext', () => ({
  useLicense: () => ({ loading: false, isFeatureEnabled: (key: string) => state.features.includes(key) }),
  LicenseProvider: () => null,
}));
vi.mock('@/lib/auth/AuthContext', () => ({
  useAuth: () => ({ user: { username: 'owner' }, logout: state.logout, logoutAll: vi.fn() }),
  AuthProvider: () => null,
}));

const OWNER: Partial<Permissions> = { write: true, team: true };
const ADMIN: Partial<Permissions> = { write: true, team: false };
const READER: Partial<Permissions> = { write: false, team: false };

const member = (overrides: Partial<TeamMember>): TeamMember => ({
  id: 'm1', userId: 'u1', username: 'owner', email: 'owner@example.com', firstName: 'Olga', lastName: 'Owner',
  role: 'OWNER', status: 'ACTIVE', joinedAt: '2026-11-04T10:00:00Z', twoFactorEnabled: true, ...overrides,
});
const owner = member({});
const colleague = member({
  id: 'm2', userId: 'u2', username: 'colleague', email: 'colleague@example.com', firstName: null, lastName: null,
  role: 'ADMIN', twoFactorEnabled: false,
});
const former = member({
  id: 'm3', userId: 'u3', username: 'former', email: 'former@example.com', firstName: 'Fred', lastName: null,
  role: 'MEMBER', status: 'INACTIVE', twoFactorEnabled: null,
});
const invitation = (overrides: Partial<TeamInvitation>): TeamInvitation => ({
  id: 'i1', email: 'new@example.com', role: 'MEMBER', status: 'PENDING', invitedByUsername: 'owner',
  invitedAt: '2026-12-01T10:00:00Z', expiresAt: '2999-01-01T10:00:00Z', ...overrides,
});

let members: TeamMember[];
let invitations: TeamInvitation[];
/** `error` of the next change, respectively of every list request. */
let changeError: [number, string] | null;
let listError: [number, string] | null;
let container: HTMLDivElement;
let root: Root;
let client: QueryClient;

const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
  const method = init?.method ?? 'GET';
  const failure = method === 'GET' ? listError : changeError;
  if (failure) return Response.json({ error: failure[1] }, { status: failure[0] });
  if (method === 'DELETE') return new Response(null, { status: 204 });
  if (method === 'POST') return Response.json(invitation({ ...JSON.parse(String(init?.body)) }));
  if (method === 'PUT') return Response.json(colleague);
  return Response.json(url.endsWith('/invitations') ? invitations : members);
});

const text = () => container.textContent ?? '';
const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
const requests = (method?: string) => fetchMock.mock.calls
  .map(([url, init]) => ({ url, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : undefined }))
  .filter((call) => !method || call.method === method);
const changes = () => requests().filter((call) => call.method !== 'GET');
const dialog = () => container.querySelector('dialog');
const row = (email: string) => [...container.querySelectorAll('tbody tr')].find((item) => item.textContent?.includes(email))!;
const buttons = (scope: Element = container) => [...scope.querySelectorAll('button')].map((item) => item.textContent);

async function render(permissions = OWNER, component = TeamPage) {
  await act(async () => {
    root.render(createElement(QueryClientProvider, { client },
      createElement(PermissionsContext.Provider, { value: resolvePermissions(permissions) }, createElement(component))));
  });
  await settle();
}

async function click(label: string, scope: Element = container) {
  const button = [...scope.querySelectorAll('button')].find((item) => item.textContent === label);
  if (!button) throw new Error(`Button not found: ${label}`);
  await act(async () => { button.click(); });
  await settle();
}

async function select(element: HTMLSelectElement, value: string) {
  await act(async () => {
    element.value = value;
    element.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

const roleSelect = (email: string) => row(email).querySelector('select')!;

async function invite(email: string) {
  const input = container.querySelector<HTMLInputElement>('input[type="email"]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, email);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await click('Einladung senden');
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', fetchMock);
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal = function showModal() { this.open = true; };
  fetchMock.mockClear();
  state.logout.mockReset();
  state.features = ['security.roles'];
  members = [owner, colleague, former];
  invitations = [invitation({})];
  changeError = null;
  listError = null;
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

describe('feature gate', () => {
  it('offers neither link nor request without security.roles', async () => {
    state.features = [];
    await render(OWNER, SecuritySettingsPage);
    expect(container.querySelector('a[href="/settings/security/team"]')).toBeNull();
    expect(text()).not.toContain('Team');
    await render(OWNER, TeamPage);
    expect(container.innerHTML).toBe('');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(visibleNavLinks(() => false, true).map((link) => link.href)).not.toContain('/settings/security');
  });

  it('links the page from the security settings with the key', async () => {
    await render(OWNER, SecuritySettingsPage);
    expect(container.querySelector('a[href="/settings/security/team"]')?.textContent).toBe('Team öffnen');
    const links = visibleNavLinks((key) => key === 'security.roles', false).map((link) => link.href);
    expect(links).toContain('/settings/security');
    expect(links).not.toContain('/settings/security/team');
  });
});

describe('views by role', () => {
  it('shows owners the members, the invitations and every action', async () => {
    await render(OWNER);
    expect(container.querySelector('h1')?.textContent).toBe('Team');
    expect(row('owner@example.com').textContent).toContain('Olga OwnerDu');
    expect(row('owner@example.com').textContent).toContain('2FAAktiv');
    expect(row('owner@example.com').textContent).toContain('04.11.2026');
    expect(row('colleague@example.com').textContent).toContain('colleague');
    expect(row('colleague@example.com').textContent).not.toContain('Du');
    expect(row('colleague@example.com').textContent).toContain('Nicht eingerichtet');
    expect(row('former@example.com').textContent).not.toContain('2FA');
    expect(roleSelect('colleague@example.com').value).toBe('ADMIN');
    expect(buttons(row('colleague@example.com'))).toEqual(['Deaktivieren']);
    expect(buttons(row('former@example.com'))).toEqual(['Wieder aktivieren']);
    expect(buttons()).toContain('Einladung senden');
    expect(buttons()).toContain('Zurückziehen');
    expect(text()).toContain('gültig bis 01.01.2999');
    expect(text()).not.toContain('Abgelaufen');
    expect(text()).toContain('Admins dürfen alles außer Abrechnung und Teamverwaltung.');
  });

  it('shows admins members and invitations without actions', async () => {
    invitations = [invitation({ expiresAt: '2020-01-01T10:00:00Z' })];
    await render(ADMIN);
    expect(row('colleague@example.com').textContent).toContain('Admin');
    expect(text()).toContain('new@example.com');
    expect(text()).toContain('Abgelaufen');
    expect(buttons()).toEqual([]);
    expect(container.querySelector('select, input, form')).toBeNull();
  });

  it('shows read-only users only the members and does not ask for invitations', async () => {
    await render(READER);
    expect(row('colleague@example.com')).toBeDefined();
    expect(text()).not.toContain('Offene Einladungen');
    expect(buttons()).toEqual([]);
    expect(container.querySelector('select, input, form')).toBeNull();
    expect(requests().map((call) => call.url)).toEqual(['/api/premium/team/members']);
  });

  it('says so in a team of one', async () => {
    members = [owner];
    await render();
    expect(text()).toContain('Du bist bisher allein im Team.');
  });

  it('offers another attempt after a failed load', async () => {
    listError = [502, 'team_unavailable'];
    await render(READER);
    expect(text()).toContain('Die Teamverwaltung ist gerade nicht erreichbar.');
    listError = null;
    await click('Erneut versuchen');
    expect(row('owner@example.com')).toBeDefined();
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });
});

describe('changes', () => {
  it('changes a role only after the confirmation and reloads the lists', async () => {
    await render();
    await select(roleSelect('colleague@example.com'), 'MEMBER');
    expect(dialog()?.textContent).toContain('colleague bekommt die Rolle „Nur lesen“ und wird sofort abgemeldet.');
    expect(changes()).toEqual([]);
    await click('Abbrechen');
    expect(dialog()).toBeNull();
    expect(changes()).toEqual([]);
    expect(roleSelect('colleague@example.com').value).toBe('ADMIN');

    await select(roleSelect('colleague@example.com'), 'MEMBER');
    fetchMock.mockClear();
    await click('Rolle ändern');
    expect(changes()).toEqual([{ url: '/api/premium/team/members/u2', method: 'PUT', body: { role: 'MEMBER' } }]);
    expect(requests('GET').map((call) => call.url).sort())
      .toEqual(['/api/premium/team/invitations', '/api/premium/team/members']);
    expect(dialog()).toBeNull();
    expect(state.logout).not.toHaveBeenCalled();
  });

  it('deactivates only after the confirmation', async () => {
    await render();
    await click('Deaktivieren', row('colleague@example.com'));
    expect(dialog()?.textContent).toContain('colleague verliert den Zugriff auf das Team und wird sofort abgemeldet.');
    await click('Abbrechen');
    expect(changes()).toEqual([]);
    await click('Deaktivieren', row('colleague@example.com'));
    expect(changes()).toEqual([]);
    await click('Deaktivieren', dialog()!);
    expect(changes()).toEqual([{ url: '/api/premium/team/members/u2', method: 'PUT', body: { status: 'INACTIVE' } }]);
  });

  it('reactivates a member', async () => {
    await render();
    await click('Wieder aktivieren');
    expect(changes()).toEqual([{ url: '/api/premium/team/members/u3', method: 'PUT', body: { status: 'ACTIVE' } }]);
  });

  it('revokes an invitation only after the confirmation', async () => {
    await render();
    await click('Zurückziehen');
    expect(dialog()?.textContent).toContain('Die Einladung an new@example.com ist danach nicht mehr gültig.');
    await click('Abbrechen');
    expect(changes()).toEqual([]);
    await click('Zurückziehen');
    await click('Zurückziehen', dialog()!);
    expect(changes()).toEqual([{ url: '/api/premium/team/invitations/i1', method: 'DELETE', body: undefined }]);
  });

  it('invites as read-only by default and confirms it', async () => {
    await render();
    await invite('new@example.com');
    expect(changes()).toEqual([
      { url: '/api/premium/team/invitations', method: 'POST', body: { email: 'new@example.com', role: 'MEMBER' } },
    ]);
    expect(text()).toContain('Einladung an new@example.com verschickt.');
    expect(container.querySelector<HTMLInputElement>('input[type="email"]')!.value).toBe('');
    expect(requests('GET')).toHaveLength(4);
  });

  it('warns the owner about the own role and leads to the sign-in afterwards', async () => {
    await render();
    await select(roleSelect('owner@example.com'), 'ADMIN');
    expect(dialog()?.textContent).toContain('Du änderst deine eigene Rolle (Olga Owner) auf „Admin“.');
    expect(state.logout).not.toHaveBeenCalled();
    fetchMock.mockClear();
    await click('Rolle ändern');
    // logout() of the AuthContext clears the session and opens /login.
    expect(state.logout).toHaveBeenCalledOnce();
    expect(requests('GET')).toEqual([]);
  });

  it('says in the dialog that the owner deactivates themselves', async () => {
    await render();
    await click('Deaktivieren', row('owner@example.com'));
    expect(dialog()?.textContent).toContain('Du deaktivierst dich selbst (Olga Owner).');
  });
});

describe('errors', () => {
  it.each<[number, string, string]>([
    [403, 'role_forbidden', 'Deine Rolle erlaubt diese Aktion nicht.'],
    [403, 'team_forbidden', 'Du hast keinen Zugriff auf dieses Team.'],
    [409, 'last_owner', 'Ein Team braucht mindestens einen aktiven Inhaber.'],
    [409, 'already_member', 'Diese Person gehört bereits zum Team.'],
    [409, 'invitation_exists', 'Für diese E-Mail-Adresse gibt es bereits eine offene Einladung.'],
    [404, 'member_not_found', 'Dieses Mitglied gibt es nicht mehr.'],
    [404, 'invitation_not_found', 'Diese Einladung gibt es nicht mehr.'],
    [400, 'invalid_request', 'Die Angaben sind ungültig.'],
    [502, 'team_unavailable', 'Die Teamverwaltung ist gerade nicht erreichbar.'],
    [500, 'unexpected', 'Die Änderung konnte nicht gespeichert werden.'],
  ])('explains %i %s and keeps the lists', async (status, code, message) => {
    await render();
    changeError = [status, code];
    await select(roleSelect('owner@example.com'), 'MEMBER');
    await click('Rolle ändern');
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(message);
    expect(dialog()).toBeNull();
    expect(roleSelect('owner@example.com').value).toBe('OWNER');
    expect(state.logout).not.toHaveBeenCalled();

    await invite('new@example.com');
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(message);
    expect(text()).not.toContain('verschickt.');

    await click('Zurückziehen');
    await click('Zurückziehen', dialog()!);
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(message);
    expect(container.querySelector('ul')?.textContent).toContain('new@example.com');
    expect(requests('GET')).toHaveLength(2);
  });

  it('follows the chosen language', async () => {
    await render();
    await act(async () => setLocale('en'));
    expect(text()).toContain('Read-only');
    expect(text()).toContain('Open invitations');
    expect(buttons()).toContain('Deactivate');
  });
});
