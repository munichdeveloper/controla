// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PrivacySettingsPage from '@/app/settings/privacy/page';
import { visibleNavLinks } from '@/components/AppShell';
import type { ErrorConsent, ErrorConsentStatus } from '@/lib/types';
import { ErrorConsentCard } from './ErrorConsentCard';

const state = vi.hoisted(() => ({ feature: true }));
vi.mock('@/lib/license/LicenseContext', () => ({
  useLicense: () => ({ loading: false, isFeatureEnabled: (key: string) => key === 'history.errors' && state.feature }),
  LicenseProvider: () => null,
}));

const URL_PATH = '/api/premium/history/error-consent';
const consent = (status: ErrorConsentStatus, storedErrors = 0): ErrorConsent => ({
  status, storedErrors, decidedAt: status === 'UNDECIDED' ? null : '2026-12-01T10:00:00Z',
});

let container: HTMLDivElement;
let root: Root;
let client: QueryClient;
let server: ErrorConsent;
let failPut: boolean;
const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
  if (init?.method !== 'PUT') return Response.json(server);
  if (failPut) return Response.json({ message: 'Nicht erreichbar' }, { status: 503 });
  const { granted } = JSON.parse(String(init.body));
  server = consent(granted ? 'GRANTED' : 'DECLINED', granted ? server.storedErrors : 0);
  return Response.json(server);
});
const puts = () => fetchMock.mock.calls.filter(([, init]) => init?.method === 'PUT');
const text = () => container.textContent ?? '';
const buttons = () => [...container.querySelectorAll('button')];
const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });

async function render(element: React.ReactElement) {
  await act(async () => { root.render(createElement(QueryClientProvider, { client }, element)); });
  await settle();
}
const renderCard = (hasInstances = true) => render(createElement(ErrorConsentCard, { hasInstances }));
const renderPage = () => render(createElement(PrivacySettingsPage));

async function click(label: string) {
  const button = buttons().find((candidate) => candidate.textContent === label);
  if (!button) throw new Error(`Button not found: ${label}`);
  await act(async () => { button.click(); });
  await settle();
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockClear();
  // jsdom does not implement modal dialogs.
  HTMLDialogElement.prototype.showModal = function showModal() { this.open = true; };
  state.feature = true;
  failPut = false;
  server = consent('UNDECIDED');
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  client.clear();
  vi.unstubAllGlobals();
});

describe('retention period', () => {
  it('shows the row for a number', async () => {
    server = { ...consent('GRANTED'), retentionDays: 90 };
    await renderPage();
    expect(text()).toContain('Aufbewahrung90 Tage, danach automatisch gelöscht');
  });

  it.each([['null', { retentionDays: null }], ['a missing field', {}]])('shows no row for %s', async (_name, extra) => {
    server = { ...consent('GRANTED'), ...extra };
    await renderPage();
    expect(text()).toContain('Gespeicherte Fehler');
    expect(text()).not.toContain('Aufbewahrung');
  });
});

describe('without history.errors', () => {
  it('shows no card, page or navigation entry and calls no endpoint', async () => {
    state.feature = false;
    await renderCard();
    expect(container.innerHTML).toBe('');
    await renderPage();
    expect(container.innerHTML).toBe('');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(visibleNavLinks(() => false, true).map((link) => link.href)).not.toContain('/settings/privacy');
    expect(visibleNavLinks((key) => key === 'history.errors', false))
      .toContainEqual(expect.objectContaining({ label: 'Datenschutz', href: '/settings/privacy' }));
  });
});

describe('consent card', () => {
  it('offers two equal answers without preselection', async () => {
    await renderCard();
    expect(text()).toContain('Workflow-Fehler speichern?');
    expect(buttons().map((button) => button.textContent)).toEqual(['Ja, Fehler speichern', 'Nein, nicht speichern']);
    expect(buttons()[0].className).toBe(buttons()[1].className);
    expect(container.querySelector('input, [aria-pressed], [aria-checked], [autofocus]')).toBeNull();
    expect(puts()).toHaveLength(0);
  });

  it.each([
    ['Ja, Fehler speichern', true],
    ['Nein, nicht speichern', false],
  ])('sends "%s" with the text version and disappears', async (label, granted) => {
    await renderCard();
    await click(label);
    expect(puts()).toHaveLength(1);
    expect(puts()[0][0]).toBe(URL_PATH);
    expect(JSON.parse(String(puts()[0][1]?.body))).toEqual({ granted, textVersion: '2026-12-30' });
    expect(container.innerHTML).toBe('');
  });

  it('does not appear or load without an instance', async () => {
    await renderCard(false);
    expect(container.innerHTML).toBe('');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(['GRANTED', 'DECLINED'] as const)('does not appear when %s', async (status) => {
    server = consent(status);
    await renderCard();
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(container.innerHTML).toBe('');
  });

  it('confirms declining when errors are already stored', async () => {
    server = consent('UNDECIDED', 2);
    await renderCard();
    await click('Nein, nicht speichern');
    expect(container.querySelector('dialog')?.textContent).toContain('Workflow-Fehler (2)');
    expect(puts()).toHaveLength(0);
  });
});

describe('privacy settings page', () => {
  it('shows state, date and count, and offers consent when declined', async () => {
    server = consent('DECLINED');
    await renderPage();
    expect(container.querySelector('h1')?.textContent).toBe('Datenschutz');
    expect(text()).toContain('Abgelehnt');
    expect(text()).toContain('01.12.2026');
    expect(text()).toContain('Gespeicherte Fehler0');
    expect(buttons().map((button) => button.textContent)).toEqual(['Zustimmen']);
    await click('Zustimmen');
    expect(text()).toContain('Aktueller StandZugestimmt');
  });

  it('offers both answers while undecided', async () => {
    await renderPage();
    expect(buttons().map((button) => button.textContent)).toEqual(['Ja, Fehler speichern', 'Nein, nicht speichern']);
  });

  it('revokes only after confirmation; cancel sends nothing', async () => {
    server = consent('GRANTED', 7);
    await renderPage();
    await click('Zustimmung widerrufen');
    expect(container.querySelector('dialog')?.textContent).toContain('Alle gespeicherten Workflow-Fehler (7)');
    expect(puts()).toHaveLength(0);
    await click('Abbrechen');
    expect(container.querySelector('dialog')).toBeNull();
    expect(puts()).toHaveLength(0);

    await click('Zustimmung widerrufen');
    await click('Widerrufen und löschen');
    expect(puts()).toHaveLength(1);
    expect(JSON.parse(String(puts()[0][1]?.body))).toEqual({ granted: false, textVersion: '2026-12-30' });
    expect(container.querySelector('dialog')).toBeNull();
    expect(text()).toContain('Zustimmung widerrufen. Die gespeicherten Fehler wurden gelöscht.');
    expect(text()).toContain('Aktueller StandAbgelehnt');
  });

  it('keeps the granted state after a failed revocation', async () => {
    server = consent('GRANTED', 3);
    failPut = true;
    await renderPage();
    await click('Zustimmung widerrufen');
    await click('Widerrufen und löschen');
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Nicht erreichbar');
    expect(text()).toContain('Aktueller StandZugestimmt');
    expect(text()).toContain('Gespeicherte Fehler3');
    expect(text()).not.toContain('wurden gelöscht.');
  });
});
