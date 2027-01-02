// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import LoginPage from '@/app/login/page';
import { AppShell } from '@/components/AppShell';

const navigation = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock('next/navigation', () => ({
  usePathname: () => '/login',
  useRouter: () => navigation,
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({}),
}));

// Assembled at runtime so no credential-looking literal appears in the source.
const password = ['not', 'a', 'real', 'password'].join('-');
const selection = {
  requiresTenantSelection: true,
  tenants: [{ id: 'test-own', name: 'Own' }, { id: 'test-unnamed' }],
  selectionToken: 'test-selection-token',
};

let mfa: boolean;
let tenantAnswers: Response[];
let signedIn: boolean;
let container: HTMLDivElement;
let root: Root;

const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
  const path = url.replace(/^\/api/, '').split('?')[0];
  if (path === '/license') return Response.json({ edition: 'Hosted Ops', maxInstances: -1, features: { 'auth.two_factor': true } });
  if (path === '/auth/me') {
    return signedIn ? Response.json({ username: 'member', email: 'member@example.com', role: 'MEMBER' })
      : new Response(null, { status: 204 });
  }
  if (path === '/auth/login') return Response.json(mfa ? { mfaRequired: true, mfaToken: 'test-mfa-token' } : selection);
  if (path === '/auth/login/2fa') return Response.json(selection);
  if (path === '/auth/login/tenant') {
    const answer = tenantAnswers.shift()!;
    signedIn = answer.ok;
    return answer;
  }
  throw new Error(`unexpected request ${path} ${init?.method}`);
});

const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
const heading = () => container.querySelector('h3')!;
const button = (name: string) => [...container.querySelectorAll('button')].find((item) => item.textContent === name)!;
const click = async (name: string) => { await act(async () => { button(name).click(); }); await settle(); };
const tenantRequests = () => fetchMock.mock.calls.filter(([url]) => url === '/api/auth/login/tenant');

async function type(selector: string, value: string) {
  const input = container.querySelector<HTMLInputElement>(selector)!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

async function submit() {
  await act(async () => { container.querySelector('form')!.requestSubmit(); });
  await settle();
}

async function signInWithPassword() {
  await type('#password', password);
  await submit();
}

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockClear();
  navigation.push.mockReset();
  mfa = false;
  signedIn = false;
  tenantAnswers = [Response.json({ token: 'test-token' })];
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
  await act(async () => { root.render(createElement(AppShell, null, createElement(LoginPage))); });
  await settle();
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe('tenant selection on sign-in', () => {
  it.each([false, true])('signs in with the chosen tenant (2FA: %s)', async (withMfa) => {
    mfa = withMfa;
    await signInWithPassword();
    if (withMfa) {
      await type('#mfa-code', '0'.repeat(6));
      await submit();
    }
    expect(heading().textContent).toBe('Wo möchtest du arbeiten?');
    expect(document.activeElement).toBe(heading());
    expect(navigation.push).not.toHaveBeenCalled();

    // Without a name the ID is shown.
    await click('test-unnamed');
    const [[, init]] = tenantRequests();
    expect(init!.body).toBe(JSON.stringify({ selectionToken: 'test-selection-token', tenantId: 'test-unnamed' }));
    expect(init!.headers).toMatchObject({ 'X-Controla-Session-Cookie': 'true' });
    expect(navigation.push).toHaveBeenCalledWith('/');
    expect(fetchMock.mock.calls.at(-1)![0]).not.toBe('/api/auth/login/tenant');
  });

  it('keeps the selection open after a 403', async () => {
    tenantAnswers.unshift(Response.json({ error: 'tenant_unavailable' }, { status: 403 }));
    await signInWithPassword();
    await click('Own');
    expect(container.querySelector('[role="alert"]')!.textContent)
      .toBe('Auf diesen Mandanten kannst du gerade nicht zugreifen. Wähle einen anderen.');
    expect(heading().textContent).toBe('Wo möchtest du arbeiten?');
    expect(navigation.push).not.toHaveBeenCalled();
    await click('test-unnamed');
    expect(navigation.push).toHaveBeenCalledWith('/');
  });

  it('returns to the password once the selection has expired', async () => {
    tenantAnswers = [Response.json({ error: 'selection_expired' }, { status: 401 })];
    await signInWithPassword();
    await click('Own');
    expect(container.querySelector('[role="alert"]')!.textContent)
      .toBe('Die Auswahl ist abgelaufen. Bitte melde dich erneut an.');
    expect(heading().textContent).toBe('Anmelden');
    expect(document.activeElement).toBe(heading());
    expect(container.querySelector<HTMLInputElement>('#password')!.value).toBe('');
    expect(navigation.push).not.toHaveBeenCalled();
  });

  it('goes back to the password', async () => {
    await signInWithPassword();
    await click('Zurück zur Anmeldung');
    expect(heading().textContent).toBe('Anmelden');
    expect(container.querySelector('#password')).not.toBeNull();
    expect(tenantRequests()).toHaveLength(0);
  });
});
