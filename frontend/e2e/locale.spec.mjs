import { test, expect, mockApi, password } from './fixtures.mjs';

test('with controla.locale=en the login, its error message and the navigation are English', async ({ page }) => {
  await mockApi(page);
  await page.addInitScript(() => window.localStorage.setItem('controla.locale', 'en'));
  await page.goto('/login');

  const signIn = page.getByRole('button', { name: 'Sign in', exact: true });
  await expect(signIn).toBeEnabled();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByRole('heading', { name: 'Sign in', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Forgot password?' })).toBeVisible();

  await page.locator('#password').fill('wrong-placeholder');
  await signIn.click();
  await expect(page.getByRole('alert').filter({ hasText: 'Invalid username or password.' })).toBeVisible();

  await page.locator('#password').fill(password);
  await signIn.click();
  const navigation = page.getByRole('navigation', { name: 'Main navigation' });
  await expect(navigation.getByRole('link', { name: 'Instances', exact: true })).toBeVisible();
  await expect(navigation.getByRole('link', { name: 'Alerts', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign out', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeAttached();

  // A reload renders German server markup first; the fixtures fail the test on hydration errors.
  await page.reload();
  await expect(navigation).toBeVisible();
});
