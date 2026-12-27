import { test, expect } from '@playwright/test';

const username = process.env.STAGING_USERNAME || 'admin';
const password = process.env.STAGING_PASSWORD;
const signIn = page => page.getByRole('button', { name: 'Anmelden', exact: true });

// Community Edition has a single fixed "admin" user and disables the username field;
// Premium (Hosted Ops) logs in by e-mail. Only type a username where the form accepts one.
async function fillUsername(page, value) {
  const field = page.locator('#username');
  if (await field.isEditable()) await field.fill(value);
}

// Every API call must succeed or be an expected auth rejection; a 5xx means the backend is broken.
function watchServerErrors(page) {
  const errors = [];
  page.on('response', response => {
    if (response.url().includes('/api/') && response.status() >= 500) {
      errors.push(`${response.status()} ${response.request().method()} ${new URL(response.url()).pathname}`);
    }
  });
  return errors;
}

test('backend answers the public license endpoint', async ({ request }) => {
  const response = await request.get('/api/license');
  expect(response.status(), await response.text()).toBe(200);
  const license = await response.json();
  expect(typeof license.edition).toBe('string');
  expect(license.features).toBeTruthy();
});

test('login page loads and rejects a wrong password', async ({ page }) => {
  const errors = watchServerErrors(page);
  await page.goto('/login', { waitUntil: 'domcontentloaded' });
  await expect(signIn(page)).toBeEnabled();
  await fillUsername(page, 'staging-smoke-nobody');
  await page.locator('#password').fill('definitely-not-the-password');
  const login = page.waitForResponse(r => r.url().includes('/api/auth/login'), { timeout: 20_000 });
  await signIn(page).click();
  expect([400, 401, 403]).toContain((await login).status());
  await expect(page.getByRole('alert').filter({ hasText: 'Benutzername oder Passwort ist ungültig.' })).toBeVisible();
  expect(errors).toEqual([]);
});

test.describe('with the staging account', () => {
  test.skip(!password, 'STAGING_PASSWORD not set');

  test('login, instance overview, reload and logout', async ({ page }) => {
    const errors = watchServerErrors(page);
    await page.goto('/login', { waitUntil: 'domcontentloaded' });
    await expect(signIn(page)).toBeEnabled();
    await fillUsername(page, username);
    await page.locator('#password').fill(password);
    const instances = page.waitForResponse(r => new URL(r.url()).pathname === '/api/instances' && r.request().method() === 'GET', { timeout: 20_000 });
    await signIn(page).click();
    await expect(page.getByRole('heading', { name: 'Instanzübersicht', exact: true })).toBeVisible();
    expect((await instances).status()).toBe(200);

    await page.reload();
    await expect(page.getByRole('heading', { name: 'Instanzübersicht', exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Abmelden', exact: true }).click();
    await expect(signIn(page)).toBeEnabled();
    await page.reload();
    await expect(signIn(page)).toBeEnabled();
    expect(errors).toEqual([]);
  });
});
