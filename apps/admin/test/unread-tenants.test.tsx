// Tenants that could not be read, on the page of a template and on that of the upgrades: they are said,
// and nobody reads a number that is too low, or an empty list, as the whole truth.
import { afterEach, expect, it, vi } from 'vitest';
import en from '../../../packages/i18n/locales/en.json';
import { refusal, renderStaff, staffApi, step, until } from './care-support';

vi.mock('@orpc/client', async () => (await import('./care-support')).orpcMock);

let page: Awaited<ReturnType<typeof renderStaff>> | undefined;
afterEach(async () => {
  await page?.unmount();
  page = undefined;
});

const { templatesPage, upgradesPage } = en.admin;
const filled = (text: string, values: Record<string, string | number>) =>
  Object.entries(values).reduce((s, [k, v]) => s.replaceAll(`{{${k}}}`, String(v)), text);
const slot = (name: string) => document.querySelector(`[data-slot="${name}"]`);
const TEMPLATE = { id: 'tpl1', key: 'crm', name: 'CRM', latestVersion: 2, draftOpen: false };
const versions = (unread: number) => ({
  versions: [2, 1].map((version) => ({
    version,
    publishedAt: null,
    publishedBy: null,
    author: null,
    pinnedBy: 3,
  })),
  unread,
});

it.each([
  [1, templatesPage.unread_one],
  [4, templatesPage.unread_other],
])('the page of a template says that %i could not be read', async (count, text) => {
  staffApi({ 'templates.get': TEMPLATE, 'templates.versions': versions(count) }, [
    'templates.read',
  ]);
  page = await renderStaff('/templates/tpl1');
  await until(() => expect(slot('versions-unread')?.textContent).toBe(filled(text, { count })));
  expect(slot('versions-unread')?.getAttribute('role')).toBe('alert');
  expect(document.querySelectorAll('[data-pinned="3"]')).toHaveLength(2);
});

it('the page of a template says nothing when all were read', async () => {
  staffApi({ 'templates.get': TEMPLATE, 'templates.versions': versions(0) }, ['templates.read']);
  page = await renderStaff('/templates/tpl1');
  await until(() => expect(document.querySelectorAll('[data-pinned="3"]')).toHaveLength(2));
  expect(slot('versions-unread')).toBeNull();
});

const company = (n: number) => ({ id: `t${n}`, name: `Company ${n}`, subdomain: `c${n}` });
async function upgrades(
  tenants: unknown[],
  unread: unknown[],
  answers: Record<string, unknown> = {},
): Promise<void> {
  staffApi(
    {
      'templates.list': { templates: [TEMPLATE] },
      'templates.versions': versions(0),
      'upgrades.candidates': { tenants, unread },
      ...answers,
    },
    ['upgrades.run', 'templates.read'],
  );
  page = await renderStaff('/upgrades');
  await until(() => expect(document.querySelector('option[value="tpl1"]')).not.toBeNull());
  const select = document.querySelector('select') as HTMLSelectElement;
  await step(async () => {
    select.value = 'tpl1';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  })();
}
const named = () => [...(slot('upgrade-unread')?.querySelectorAll('li') ?? [])];

it('the upgrades name who could not be read, beside those that are offered', async () => {
  await upgrades([{ ...company(1), version: 1 }], [company(2)]);
  await until(() => expect(named().map((li) => li.textContent)).toEqual(['Company 2 (c2)']));
  expect(slot('upgrade-unread')?.getAttribute('role')).toBe('alert');
  expect(slot('upgrade-unread')?.textContent).toContain(
    filled(upgradesPage.unread_one, { count: 1 }),
  );
  expect(document.querySelector('[data-tenant="c1"]')).not.toBeNull();
  expect(document.querySelector('[data-tenant="c2"]')).toBeNull();
});

it('the upgrades do not say that nobody runs an older version when some were not read', async () => {
  await upgrades(
    [],
    Array.from({ length: 23 }, (_, n) => company(n)),
  );
  await until(() => expect(named()).toHaveLength(20));
  const text = document.body.textContent;
  expect(text).toContain(filled(upgradesPage.unread_other, { count: 23 }));
  expect(text).toContain(filled(upgradesPage.unreadMore_other, { count: 3 }));
  expect(text).toContain(upgradesPage.noneRead);
  expect(text).not.toContain(upgradesPage.noTenants);
});

it('the upgrades say that nobody runs an older version when all were read', async () => {
  await upgrades([], []);
  await until(() => expect(document.body.textContent).toContain(upgradesPage.noTenants));
  expect(slot('upgrade-unread')).toBeNull();
});

it('the page of a template says that the versions could not be read at all', async () => {
  staffApi({ 'templates.get': TEMPLATE, 'templates.versions': refusal('FORBIDDEN') }, [
    'templates.read',
  ]);
  page = await renderStaff('/templates/tpl1');
  await until(() =>
    expect(slot('versions-failed')?.textContent).toBe(templatesPage.versionsFailed),
  );
});

it.each([
  ['templates.versions', templatesPage.versionsFailed],
  ['upgrades.candidates', upgradesPage.tenantsFailed],
])('the upgrades say that %s failed', async (name, text) => {
  await upgrades([], [], { [name]: refusal('FORBIDDEN') });
  await until(() => expect(slot('upgrade-failed')?.textContent).toBe(text));
  expect(document.body.textContent).not.toContain(upgradesPage.noTenants);
});
