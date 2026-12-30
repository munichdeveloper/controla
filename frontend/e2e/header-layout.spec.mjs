import { test, expect, mockApi, seedSession } from './fixtures.mjs';

async function expectNoPageOverflow(page, width) {
  await expect.poll(() => page.evaluate(() => ({
    width: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }))).toEqual({ width, scrollWidth: width });
}

test('app header fits a 768 px viewport without overflow or wrapped badge', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await mockApi(page, { edition: 'Community Edition' });
  await seedSession(page);
  await page.goto('/');

  await expect(page.getByRole('heading', { name: 'Instanzübersicht', exact: true })).toBeVisible();
  // Below lg, navigation and logout live in the menu.
  await page.getByRole('button', { name: 'Menü', exact: true }).click();
  const logout = page.getByRole('button', { name: 'Abmelden', exact: true });
  await expect(logout).toBeVisible();
  const box = await logout.boundingBox();
  expect(box.x + box.width).toBeLessThanOrEqual(768);
  await expectNoPageOverflow(page, 768);
  // The edition badge is hidden below xl, so it cannot wrap at this width.
  await expect(page.getByRole('banner').getByText('Community Edition', { exact: true })).toBeHidden();
});

// All six navigation entries of a hosted plan, with a long user name.
for (const width of [768, 1023, 1024, 1280]) {
  test(`hosted header with every navigation entry fits ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await mockApi(page, {
      edition: 'Hosted Ops',
      features: {
        'alert.model_shutdown': true,
        'auth.session_revocation': true,
        'backup.scheduled': true,
        'history.errors': true,
      },
    });
    await page.route('**/api/premium/history/error-consent', route => route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ status: 'DECLINED', decidedAt: '2026-12-01T10:00:00Z', storedErrors: 0 }),
    }));
    await seedSession(page, 'long.user.name.for.layout@example.com');
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Instanzübersicht', exact: true })).toBeVisible();

    const desktop = width >= 1024;
    if (!desktop) await page.getByRole('button', { name: 'Menü', exact: true }).click();
    const navigation = desktop
      ? page.getByRole('navigation', { name: 'Hauptnavigation' })
      : page.locator('#mobile-navigation');
    for (const name of ['Instanzen', 'KI-Modelle', 'Alerts', 'Sicherheit', 'Backups', 'Datenschutz']) {
      const link = navigation.getByRole('link', { name, exact: true });
      await expect(link).toBeVisible();
      if (desktop) expect((await link.boundingBox()).height).toBeLessThan(44);
    }
    const logout = page.getByRole('button', { name: 'Abmelden', exact: true });
    await expect(logout).toBeVisible();
    const box = await logout.boundingBox();
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    await expectNoPageOverflow(page, width);
  });
}

test('edition badge stays on one line on wide viewports', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockApi(page, { edition: 'Community Edition' });
  await seedSession(page);
  await page.goto('/');

  const badge = page.getByRole('banner').getByText('Community Edition', { exact: true });
  await expect(badge).toBeVisible();
  const box = await badge.boundingBox();
  expect(box.height).toBeLessThan(32);
  await expectNoPageOverflow(page, 1440);
});
