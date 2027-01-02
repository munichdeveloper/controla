import { test, expect, mockApi, seedSession } from './fixtures.mjs';

const permissions = { write: true, diagnostics: true, billing: true, team: true };
const member = (userId, username, role, email = `${username}@example.com`) => ({
  id: `member-${userId}`, userId, username, email, firstName: null, lastName: null, role, status: 'ACTIVE',
  joinedAt: '2026-11-04T10:00:00Z', twoFactorEnabled: false,
});

async function openTeam(page) {
  await mockApi(page, { edition: 'Hosted Ops', features: { 'security.roles': true }, permissions });
  const members = [
    member('u1', 'admin', 'OWNER'),
    member('u2', 'colleague', 'ADMIN', 'a-very-long-address-without-any-break-0123456789012345678901234567@example.com'),
  ];
  let invitations = [];
  const changes = [];
  await page.context().route('**/api/premium/team/**', route => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace('/api/premium/team', '');
    const method = request.method();
    const data = request.postDataJSON();
    if (method !== 'GET') changes.push({ method, path, data });
    if (path === '/members') return route.fulfill({ json: members });
    if (path === '/members/u2') return route.fulfill({ json: Object.assign(members[1], data) });
    if (method === 'DELETE') {
      invitations = [];
      return route.fulfill({ status: 204 });
    }
    if (method === 'POST') {
      invitations = [{
        id: 'i1', ...data, status: 'PENDING', invitedByUsername: 'admin',
        invitedAt: '2026-12-30T10:00:00Z', expiresAt: '2999-01-01T10:00:00Z',
      }];
      return route.fulfill({ json: invitations[0] });
    }
    return route.fulfill({ json: invitations });
  });
  await seedSession(page);
  await page.goto('/settings/security');
  await page.getByRole('link', { name: 'Team öffnen' }).click();
  await expect(page.getByRole('heading', { name: 'Team', exact: true })).toBeVisible();
  return changes;
}

async function manageTeam(page) {
  const changes = await openTeam(page);

  await page.getByLabel('E-Mail', { exact: true }).fill('new@example.com');
  await page.getByRole('button', { name: 'Einladung senden' }).click();
  await expect(page.getByText('Einladung an new@example.com verschickt.')).toBeVisible();

  const role = page.getByLabel('Rolle von colleague');
  await role.selectOption('MEMBER');
  await page.getByRole('dialog').getByRole('button', { name: 'Rolle ändern' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(role).toHaveValue('MEMBER');

  await page.getByRole('button', { name: 'Zurückziehen' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Zurückziehen' }).click();
  await expect(page.getByText('Keine offenen Einladungen.')).toBeVisible();

  expect(changes).toEqual([
    { method: 'POST', path: '/invitations', data: { email: 'new@example.com', role: 'MEMBER' } },
    { method: 'PUT', path: '/members/u2', data: { role: 'MEMBER' } },
    { method: 'DELETE', path: '/invitations/i1', data: null },
  ]);
}

test('invites, changes a role and revokes the invitation', async ({ page }) => {
  await manageTeam(page);
});

test('manages the team on a phone without horizontal scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await manageTeam(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
});
