// A company whose portal is off, seen from outside: its address says no more than one of nobody,
// though globex has the feature and the layer of the demonstration portal (tools/seed/portal.mjs).
import { expect, test } from '@playwright/test';
import { browserFetch } from '../../helpers';
import { noRawKeys, portalCall, portalHost, serverSays } from '../helpers';

const GLOBEX = portalHost('globex');

test('the address of a company without a portal says that there is none', async ({ page }) => {
  test.setTimeout(60_000);
  // Its name puts this file behind `gone.spec.ts`, which ends when the API has heard that the portal is
  // off: behind a file that only switches it off, this would wait for the 30 s the API keeps an answer.
  await serverSays('globex', 'none');
  await page.goto(`http://${GLOBEX}/`);
  await expect(page.getByRole('alert')).toContainText(
    'Check the address, or ask the company that gave it to you.',
  );
  await expect(
    page.getByRole('heading', { level: 1, name: 'There is no portal at this address' }),
  ).toBeVisible();
  await noRawKeys(page);

  const answer = await browserFetch(page, GLOBEX, '/api/portal/bootstrap');
  expect(answer).toMatchObject({ status: 404, body: { json: { code: 'NOT_FOUND' } } });
  expect(JSON.stringify(answer.body)).not.toMatch(/globex/i);
  expect((await portalCall(page, 'globex', 'portal.me')).status).toBe(404);
  const start = await browserFetch(page, GLOBEX, '/api/portal/signin/start', {
    email: 'anna@alpha.test',
  });
  expect(start.status).toBe(404);
});
