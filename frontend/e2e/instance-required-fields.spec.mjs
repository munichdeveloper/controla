import { test, expect, mockApi, seedSession } from './fixtures.mjs';

const nameError = { code: 'invalid_name', message: 'Bitte einen Namen eingeben.' };
const apiKeyError = { code: 'invalid_api_key', message: 'Bitte einen API-Key eingeben.' };

// Answers like the backend for blank fields; valid requests reach the shared fixture.
async function rejectBlankFields(page) {
  const requests = [];
  await page.route(/\/api\/instances(\/demo)?$/, async route => {
    const request = route.request();
    if (!['POST', 'PUT'].includes(request.method())) return route.fallback();
    const data = request.postDataJSON();
    requests.push(data);
    const error = !data.name.trim() ? nameError
      : data.apiKey !== undefined && !data.apiKey.trim() ? apiKeyError
        : null;
    return error ? route.fulfill({ status: 400, json: error }) : route.fallback();
  });
  return requests;
}

test('create dialog shows the server message for a blank name and a blank API key', async ({ page }) => {
  await mockApi(page);
  await rejectBlankFields(page);
  await seedSession(page);
  await page.goto('/');
  await page.getByRole('button', { name: '+ Instanz hinzufügen', exact: true }).click();
  const name = page.getByPlaceholder('Production n8n');
  const apiKey = page.getByPlaceholder('n8n_api_...');
  const submit = page.getByRole('button', { name: 'Hinzufügen', exact: true });

  await name.fill('   ');
  await page.getByPlaceholder('https://n8n.example.com').fill('https://qa.example.invalid');
  await apiKey.fill('test-key');
  await submit.click();
  await expect(page.getByText(nameError.message, { exact: true })).toBeVisible();

  await name.fill('QA');
  await apiKey.fill('   ');
  await submit.click();
  await expect(page.getByText(apiKeyError.message, { exact: true })).toBeVisible();
});

test('edit dialog shows the message for a blank name and omits an empty API key', async ({ page }) => {
  await mockApi(page);
  const requests = await rejectBlankFields(page);
  await seedSession(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Production n8n bearbeiten', exact: true }).click();
  const name = page.locator('form input[type="text"]');
  const submit = page.getByRole('button', { name: 'Speichern', exact: true });

  await name.fill('   ');
  await submit.click();
  await expect(page.getByText(nameError.message, { exact: true })).toBeVisible();

  await name.fill('Renamed');
  await submit.click();
  await expect(page.getByRole('heading', { name: 'Instanz bearbeiten' })).toHaveCount(0);
  expect(requests.at(-1)).toEqual({ name: 'Renamed', baseUrl: 'https://n8n.example.com' });
});
