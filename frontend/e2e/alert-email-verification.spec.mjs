import { test, expect, mockApi, seedSession } from './fixtures.mjs';

test('unverified alert email shows status and resend feedback', async ({ page }) => {
  const api = await mockApi(page);
  await seedSession(page);
  await page.goto('/settings/alerts');
  await expect(page.getByText('Bestätigt', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Bestätigungsmail erneut senden' })).toHaveCount(0);

  await page.locator('#email').fill('neu@example.com');
  await page.getByRole('button', { name: /speichern/i }).click();
  await expect(page.getByText(/Nicht bestätigt: Wir haben eine Bestätigungsmail an neu@example.com geschickt/)).toBeVisible();

  const resend = page.getByRole('button', { name: 'Bestätigungsmail erneut senden' });
  await resend.click();
  await expect(page.getByText('Bestätigungsmail wurde gesendet.')).toBeVisible();
  expect(api.calls.filter(c => c.path === '/alerts/email/resend')).toHaveLength(1);

  api.resendLimited = true;
  await resend.click();
  await expect(page.getByRole('alert').filter({ hasText: 'Bitte warte 60 Sekunden.' })).toBeVisible();
});

test('confirmation page works without login and confirms the token', async ({ page }) => {
  const api = await mockApi(page);
  await page.goto('/settings/alerts/confirm?token=valid-token');
  await expect(page.getByText('Die Adresse j***@example.com ist bestätigt. Sie bekommt ab jetzt Controla-Alarme.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Zur Startseite' })).toBeVisible();
  await expect(page).toHaveURL(/\/settings\/alerts\/confirm/);
  expect(api.calls.filter(c => c.path === '/alerts/email/confirm')).toHaveLength(1);
});

test('confirmation page shows the error for an invalid token', async ({ page }) => {
  await mockApi(page);
  await page.goto('/settings/alerts/confirm?token=bad');
  await expect(page.getByRole('alert').filter({ hasText: 'ungültig oder abgelaufen' })).toBeVisible();
  await expect(page.getByText(/neue Bestätigungsmail an/)).toBeVisible();
});

test('confirmation page stays on the page when the backend answers 401', async ({ page }) => {
  await mockApi(page);
  await page.goto('/settings/alerts/confirm?token=unauthorized-token');
  await expect(page.getByRole('alert').filter({ hasText: 'Nicht autorisiert' })).toBeVisible();
  await expect(page).toHaveURL(/\/settings\/alerts\/confirm/);
});

test('confirmation page without token sends no request', async ({ page }) => {
  const api = await mockApi(page);
  await page.goto('/settings/alerts/confirm');
  await expect(page.getByRole('alert').filter({ hasText: 'Kein Token' })).toBeVisible();
  expect(api.calls.filter(c => c.path === '/alerts/email/confirm')).toHaveLength(0);
});
