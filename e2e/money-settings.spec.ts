// The way of an amount through the settings to a page (autobuild/SPEC.md QU06.2 to QU06.7), on
// `gallery`: the admin adds a company, applies the rules of its country, takes a second currency
// into use and types its rate; on the gallery page `Money` the admin then types an amount in that
// currency and sees about how much it is, beside the value and in the converted figure. What is no
// part of the way goes through the API. Each state passed on the way is scanned once.
import { expect, type Page, test } from '@playwright/test';
import { call, tenantHost, unique } from './helpers';
import { adminOfGallery, type Company, scanState } from './journey';

const GALLERY = tenantHost('gallery');
/** A currency the European Central Bank has no rate of, so nothing ever converts it. */
const UNRATED = 'KES';

/** An amount as the figure writes it. */
const amountIn = (currency: string, amount: number): string =>
  new Intl.NumberFormat('en', { style: 'currency', currency }).format(amount);

/** Calls the API as the admin and answers its data. */
async function ask(page: Page, procedure: string, input: unknown = {}) {
  const { status, data } = await call(page, GALLERY, procedure, input);
  expect(status, procedure).toBe(200);
  return data;
}

/** Goes to an address inside the app, as a link does: the page is not loaded anew. */
async function goTo(page: Page, path: string): Promise<void> {
  await page.evaluate((to) => window.history.pushState(null, '', to), path);
}

test('money: company, country rules, currency, rate, then an amount and its converted total', async ({
  browser,
}) => {
  const page = await adminOfGallery(browser);
  const batch = unique('money');
  const name = unique('Nordic');
  const code = `M${batch.slice(-7).toUpperCase()}`;

  const { config } = await ask(page, 'config.resolved');
  const type = config.recordTypes.find((t: { key: string }) => t.key === 'x_item');
  const field = (key: string): string => type.fields.find((f: { key: string }) => f.key === key).id;
  const money = config.pages.find((p: { key: string }) => p.key === 'x_money').id as string;
  const enabled = (await ask(page, 'money.currencies.list')).enabled as string[];
  // The base is the default company's currency; the new one is the default only when it is the first.
  const before = await ask(page, 'money.context');
  const base: string = before.defaultEntityId === null ? 'SEK' : before.baseCurrency;
  // One that is not in use yet, also when another company has it as its base.
  const second = ['EUR', 'USD', 'GBP'].find((c) => !before.currencies.includes(c)) as string;

  // The company: Sweden brings its usual currency along.
  await page.goto(`http://${GALLERY}/settings/legal-entities`);
  await page.evaluate(() => Object.assign(window, { sameDocument: true }));
  await page.getByRole('button', { name: /^Add (your )?company$/ }).click();
  const company = page.getByRole('dialog', { name: 'Add company' });
  await company.getByLabel('Name', { exact: true }).fill(name);
  await company.getByLabel('Code', { exact: true }).fill(code);
  await company.getByLabel('Country', { exact: true }).selectOption('SE');
  await expect(company.getByLabel('Base currency')).toHaveValue('SEK');
  await scanState(page, 'company drawer');
  await company.getByRole('button', { name: 'Save' }).click();
  await company.waitFor({ state: 'hidden' });

  // The rules of its country.
  const row = page.locator(`[data-entity="${code}"]`);
  await expect(row).toContainText('Not applied');
  await row.getByRole('button', { name: `Apply: ${name}` }).click();
  const rules = page.getByRole('dialog', { name: `Apply the country rules to ${name}?` });
  await expect(rules).toContainText('The usual values of Sweden');
  await scanState(page, 'pack dialog');
  await rules.getByRole('button', { name: 'Apply' }).click();
  await rules.waitFor({ state: 'hidden' });
  await expect(row).toContainText('Applied: version');

  // The second currency; the third, without a rate, is set through the API beside it.
  await ask(page, 'money.currencies.set', { codes: [UNRATED] });
  await goTo(page, '/settings/currencies');
  const used = page.locator('[data-slot="used-currencies"]');
  await used.getByLabel('Add a currency').selectOption(second);
  await used.getByRole('button', { name: 'Add', exact: true }).click();
  const today = page.locator('[data-slot="today-rates"]');
  await expect(today.locator(`[data-row="${second}"]`)).toBeVisible();

  // Its rate, typed by hand: today it beats the bank's, if the bank has one.
  await page.getByRole('button', { name: 'Add rate' }).click();
  const rate = page.getByRole('dialog', { name: 'Add rate' });
  await rate.getByLabel('From').selectOption(second);
  await expect(rate.getByLabel('To')).toHaveValue(base);
  await rate.getByLabel('Rate', { exact: true }).fill('11.25');
  await expect(rate.locator('[data-slot="rate-reads"]')).toHaveText(`1 ${second} = 11.25 ${base}`);
  await scanState(page, 'rate drawer');
  const day = await rate.getByLabel('Day').inputValue();
  await rate.getByRole('button', { name: 'Save' }).click();
  await rate.waitFor({ state: 'hidden' });
  await expect(today.locator(`[data-row="${second}"]`)).toContainText(
    `1 ${second} = 11.25 ${base}`,
  );
  await expect(today.locator(`[data-row="${second}"]`)).toContainText('Entered by hand');
  await expect(today.locator(`[data-row="${UNRATED}"]`)).toContainText('No rate');

  // An amount in the currency without a rate, then the one the admin types.
  const unrated = await ask(page, 'records.create', {
    typeId: type.id,
    values: {
      [field('x_title')]: `${batch} unrated`,
      [field('x_price')]: { amount: 50000, currency: UNRATED },
    },
  });
  await goTo(page, `/p/${money}?batch=${batch}`);
  const form = page.locator('[data-slot="form-block"]');
  const currency = form.getByLabel('Currency');
  await expect(currency).toHaveValue(base);
  await form.getByLabel('Title').fill(`${batch} typed`);
  await form.getByLabel('Price').fill('100.40');
  await currency.selectOption(second);
  await form.getByRole('button', { name: 'Save' }).click();

  // The value with about how much it is, and the total with the currency that is left over.
  const value = page.locator(`[data-slot="detail-block"] [data-field="${field('x_price')}"]`);
  await expect(value.locator('[data-slot="money-converted"] [aria-hidden]')).toHaveText(
    `≈ 1,129.50 ${base}`,
  );
  const figure = page.locator('[data-slot="figure-block"]');
  await expect(figure.locator('[data-slot="figure-value"]')).toHaveText([
    amountIn(base, 1129.5),
    amountIn(UNRATED, 500),
  ]);
  await expect(figure.locator('[data-slot="converted-note"]')).toContainText('converted');
  await expect(page.locator('[data-slot="list-block"]')).toContainText(`${batch} typed`);
  await scanState(page, 'gallery page with field, value and figure');
  expect(await page.evaluate(() => 'sameDocument' in window)).toBe(true);

  // Leave the workspace as it was. A company cannot be removed, and the default one not archived.
  const typed = await page.locator('[data-record-id]').first().getAttribute('data-record-id');
  for (const id of [unrated.id as string, typed as string]) {
    const { version } = await ask(page, 'records.get', { typeId: type.id, id });
    await ask(page, 'records.remove', { typeId: type.id, id, expectedVersion: version });
  }
  await ask(page, 'money.rates.remove', { rateType: 'spot', base: second, quote: base, day });
  await ask(page, 'money.currencies.set', { codes: enabled });
  const { entities } = await ask(page, 'money.entities.list');
  const made = (entities as Company[]).find((e) => e.code === code) as Company;
  if (!made.isDefault)
    await ask(page, 'money.entities.setArchived', { id: made.id, archived: true });
  await page.context().close();
});
