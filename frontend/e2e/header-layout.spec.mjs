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
  const logout = page.getByRole('button', { name: 'Abmelden', exact: true });
  await expect(logout).toBeVisible();
  const box = await logout.boundingBox();
  expect(box.x + box.width).toBeLessThanOrEqual(768);
  await expectNoPageOverflow(page, 768);
  // The edition badge is hidden below xl, so it cannot wrap at this width.
  await expect(page.getByRole('banner').getByText('Community Edition', { exact: true })).toBeHidden();
});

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
