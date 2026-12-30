// The first page of a portal, and that the helpers of the suite see what they are there to see.
import { expect, test } from '@playwright/test';
import { browserFetch } from '../helpers';
import { noRawKeys, portalHost, watch } from './helpers';

const NOBODY = portalHost('nobody');

test('the address of no company says that there is no portal', async ({ page }) => {
  const seen = watch(page);
  await page.goto(`http://${NOBODY}/`);
  await expect(page.getByRole('alert')).toContainText(
    'Check the address, or ask the company that gave it to you.',
  );
  await expect(
    page.getByRole('heading', { level: 1, name: 'There is no portal at this address' }),
  ).toBeVisible();
  await expect(page).toHaveTitle('There is no portal at this address');
  await noRawKeys(page);

  const answer = await browserFetch(page, NOBODY, '/api/portal/bootstrap');
  expect(answer).toMatchObject({ status: 404, body: { json: { code: 'NOT_FOUND' } } });

  // The page asked for the same thing itself, and said where it asked from.
  expect(seen.addresses).toContain(`http://${NOBODY}/`);
  expect(seen.addresses).toContain(`http://${NOBODY}/api/portal/bootstrap`);
  expect(seen.referers).toContain(`http://${NOBODY}/`);
});

test('the helpers find a key in place of a text, a second tab and what the console says', async ({
  page,
  context,
}) => {
  const seen = watch(page);
  await page.goto(`http://${NOBODY}/`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await noRawKeys(page);

  for (const key of ['unavailable.none.title', 'portal:unavailable.none.title', 'slow']) {
    for (const attribute of [null, 'aria-label']) {
      const added = await page.evaluateHandle(
        ([key, attribute]) => {
          const span = document.createElement('span');
          if (attribute) span.setAttribute(attribute, key);
          else span.textContent = key;
          document.body.append(span);
          return span;
        },
        [key, attribute] as const,
      );
      await expect(noRawKeys(page), `${key} as ${attribute ?? 'a text'}`).rejects.toThrow(key);
      await added.evaluate((span) => span.remove());
    }
  }
  await noRawKeys(page);

  const tab = await context.newPage();
  await tab.goto(`http://${NOBODY}/signin`);
  await expect.poll(() => seen.addresses).toContain(`http://${NOBODY}/signin`);
  await tab.evaluate(() => {
    console.info('said by the second tab');
    setTimeout(() => {
      throw new Error('thrown by the second tab');
    });
    void Promise.reject('refused without an error');
  });
  await expect.poll(() => seen.lines.join('\n')).toContain('said by the second tab');
  await expect.poll(() => seen.lines.join('\n')).toContain('thrown by the second tab');
  await expect.poll(() => seen.lines.join('\n')).toContain('refused without an error');
});
