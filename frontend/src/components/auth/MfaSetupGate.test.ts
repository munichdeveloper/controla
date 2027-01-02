// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import InstancesPage from '@/app/page';
import LoginPage from '@/app/login/page';
import AlertsPage from '@/app/settings/alerts/page';
import SecuritySettingsPage from '@/app/settings/security/page';
import TeamPage from '@/app/settings/security/team/page';
import { AppShell } from '@/components/AppShell';

const navigation = vi.hoisted(() => ({ pathname: '/', push: vi.fn(), replace: vi.fn() }));
vi.mock('next/navigation', () => ({
  usePathname: () => navigation.pathname,
  useRouter: () => ({ push: navigation.push, replace: navigation.replace }),
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({}),
}));

// Assembled at runtime so no credential-looking literal appears in the source.
const password = ['not', 'a', 'real', 'password'].join('-');
const profile = { username: 'member', email: 'member@example.com', role: 'MEMBER', twoFactorEnabled: false };

/** Body of GET /auth/me, null without a session. */
let me: Record<string, unknown> | null;
/** Rejects everything but sign-in, 2FA setup, sign-out and license with 403. */
let enforced: boolean;
let container: HTMLDivElement;
let root: Root;

const fetchMock = vi.fn(async (url: string) => {
  const path = url.replace(/^\/api/, '').split('?')[0];
  if (path === '/license') {
    return Response.json({
      edition: 'Hosted Ops', maxInstances: -1,
      features: {
        'auth.two_factor': true, 'security.roles': true, 'security.mfa-enforce': true,
        'system.version': true, 'system.update_check': true,
      },
    });
  }
  if (path === '/auth/me') return me ? Response.json(me) : new Response(null, { status: 204 });
  if (path === '/auth/login') {
    me = { ...profile, twoFactorEnabled: true };
    // Managed Hosting answers with little more than the token.
    return Response.json({ token: 'test-token', tenantId: 'test-tenant', readOnly: false });
  }
  if (path === '/auth/logout') return new Response(null, { status: 204 });
  if (enforced) return Response.json({ error: 'mfa_setup_required' }, { status: 403 });
  if (path === '/version') return Response.json({ version: '1.2.0' });
  if (path === '/system/version') return Response.json({});
  return Response.json([]);
});

const text = () => container.textContent ?? '';
const paths = () => fetchMock.mock.calls.map(([url]) => url.replace(/^\/api/, '').split('?')[0]);
const settle = (milliseconds = 50) => act(async () => {
  await new Promise((resolve) => setTimeout(resolve, milliseconds));
});

async function render(pathname: string, page: () => React.ReactNode) {
  navigation.pathname = pathname;
  await act(async () => { root.render(createElement(AppShell, null, createElement(page))); });
  // The footer asks for the hosted version after a short delay.
  await settle(200);
}

function expectSetupOnly() {
  expect(container.querySelector('h1')?.textContent).toBe('Dein Team verlangt 2FA');
  expect(container.querySelectorAll('h1')).toHaveLength(1);
  expect(text()).toContain('Richte die Zwei-Faktor-Anmeldung ein');
  expect(text()).toContain('Zwei-Faktor-Anmeldung inaktiv');
  expect([...container.querySelectorAll('button')].map((item) => item.textContent))
    .toEqual(expect.arrayContaining(['Einrichten', 'Abmelden']));
  expect(container.querySelector('nav, header, footer')).toBeNull();
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockClear();
  navigation.push.mockReset();
  navigation.replace.mockReset();
  me = { ...profile };
  enforced = false;
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe('required 2FA setup', () => {
  it.each<[string, () => React.ReactNode]>([
    ['/', InstancesPage],
    ['/instances/demo', InstancesPage],
    ['/settings/alerts', AlertsPage],
    ['/settings/security', SecuritySettingsPage],
    ['/settings/security/team', TeamPage],
  ])('replaces %s and asks neither for instances nor settings', async (pathname, page) => {
    me = { ...profile, mfaSetupRequired: true };
    enforced = true;
    await render(pathname, page);
    expectSetupOnly();
    expect([...new Set(paths())].sort()).toEqual(['/auth/me', '/license']);
  });

  it('keeps public pages reachable', async () => {
    me = { ...profile, mfaSetupRequired: true };
    await render('/reset-password', () => createElement('p', null, 'public page'));
    expect(text()).toContain('public page');
    expect(text()).not.toContain('Dein Team verlangt 2FA');
  });

  it('leaves the app unchanged without the field', async () => {
    await render('/', InstancesPage);
    expect(text()).not.toContain('Dein Team verlangt 2FA');
    expect(container.querySelector('nav')).not.toBeNull();
    expect(paths()).toContain('/instances');
  });

  it('follows a 403 during use without signing out', async () => {
    enforced = true;
    // The requirement is switched on after the profile was loaded.
    const answer = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (url: string) => {
      const response = await answer(url);
      if (response.status === 403) me = { ...profile, mfaSetupRequired: true };
      return response;
    });
    try {
      await render('/', InstancesPage);
      expectSetupOnly();
      const requests = paths().length;
      // Longer than the first retry of a query.
      await settle(1500);
      expect(paths()).toHaveLength(requests);
      expect(paths().filter((path) => path === '/auth/me')).toHaveLength(2);
      expect(paths()).not.toContain('/auth/logout');
      expect(navigation.replace).not.toHaveBeenCalled();
    } finally {
      fetchMock.mockImplementation(answer);
    }
  });

  it('does not loop when the profile does not confirm the 403', async () => {
    enforced = true;
    await render('/', InstancesPage);
    expect(text()).not.toContain('Dein Team verlangt 2FA');
    // Once before and once after the session is known, but not again because of the 403.
    expect(paths().filter((path) => path === '/license')).toHaveLength(2);
    // At most one reload of the profile per rejected request, and the traffic ends.
    const rejected = paths().filter((path) => !['/auth/me', '/license'].includes(path));
    expect(paths().filter((path) => path === '/auth/me').length).toBeLessThanOrEqual(rejected.length + 1);
    await settle(300);
    expect(paths().filter((path) => !['/auth/me', '/license'].includes(path))).toEqual(rejected);
    expect(navigation.replace).not.toHaveBeenCalled();
  });
});

describe('profile after the sign-in', () => {
  it('shows the 2FA state although the login answer lacks it', async () => {
    me = null;
    await render('/login', LoginPage);
    const input = container.querySelector<HTMLInputElement>('#password')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, password);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => { container.querySelector('form')!.requestSubmit(); });
    await settle();
    expect(navigation.push).toHaveBeenCalledWith('/');

    await render('/settings/security', SecuritySettingsPage);
    expect(text()).toContain('Zwei-Faktor-Anmeldung aktiv');
    expect(text()).toContain('member');
  });
});
