import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { expect, test } from '@playwright/test';
import { api, apiSignIn, call, signIn, tenantHost, unique } from './helpers';

const HOST = tenantHost('acme');

/** What tools/seed/index.mjs gives one of the two workspaces and not the other (e2e/README.md). */
const ONLY = {
  acme: ['inbox.core', 'inbox.test', 'inbox.ai.reply', 'schedule.core', 'calendar.view'],
  globex: ['views.core', 'records.formulas', 'ai.builder'],
};
const DEMO_TYPES = ['lead', 'inbox_conversation', 'inbox_message', 'schedule_booking'];
/** The time in every generic record that has one (`valueFor` in tools/seed/index.mjs). */
const GENERIC_TIME = '2030-01-01T10:';

/**
 * The workspace has its own features and none of the other's; generic records of the four types of
 * the inbox and the meetings are in globex, and not in acme, which has those of its demo.
 */
async function expectAsSeeded(name: 'acme' | 'globex'): Promise<void> {
  const { call: ask } = await apiSignIn(`admin@${name}.test`, tenantHost(name));
  const { features } = (await ask('me.get')).data as { features: string[] };
  expect([...ONLY.acme, ...ONLY.globex].filter((key) => features.includes(key))).toEqual(
    ONLY[name],
  );
  const types = (await ask('config.resolved')).data.config.recordTypes as {
    id: string;
    key: string;
  }[];
  for (const key of DEMO_TYPES) {
    const typeId = types.find((t) => t.key === key)?.id;
    const { status, data } = await ask('records.list', { typeId, limit: 200 });
    expect(status, key).toBe(200);
    expect(data.rows.length, key).toBeGreaterThan(0);
    const generic = JSON.stringify(data.rows).includes(GENERIC_TIME);
    expect(generic, `${key} of ${name}`).toBe(name === 'globex');
  }
}

test('the API answers through the client app', async () => {
  const res = await api(HOST, '/api/health');
  expect(res.status).toBe(200);
});

test('the start page loads', async ({ page }) => {
  const res = await page.goto(`http://${HOST}`);
  expect(res?.ok()).toBe(true);
  await expect(page.locator('#root')).not.toBeEmpty();
});

test('sign-in works and me.get returns the tenant', async ({ page }) => {
  await signIn(page, 'admin@acme.test', HOST);
  const me = await call(page, HOST, 'me.get');
  expect(me.status).toBe(200);
  expect(me.data.tenant.subdomain).toBe('acme');
  await expectAsSeeded('acme');
  await expectAsSeeded('globex');
});

// A fresh database every run: the record this test creates is not there at the start of the next
// run. The name of the record goes to a file in .tmp; the next run (the file runs twice) must not
// find it.
const COMPANY = '0190f200-0000-7000-8000-000000000101';
const COMPANY_NAME = '0190f200-0000-7000-8000-000000011101';
const marker = join(import.meta.dirname, '..', '.tmp', 'e2e-smoke-record.txt');

test('a record created by an earlier run is gone', async ({ page }) => {
  await signIn(page, 'admin@acme.test', HOST);
  const rpc = async (procedure: string, input: unknown) => {
    const r = await call(page, HOST, procedure, input);
    expect(r.status).toBe(200);
    return r.data as { rows?: { values: Record<string, unknown> }[] };
  };
  const names = async () =>
    ((await rpc('records.list', { typeId: COMPANY, limit: 200 })).rows ?? []).map(
      (r) => r.values[COMPANY_NAME],
    );

  const before = await names();
  expect(before).toHaveLength(10);
  if (existsSync(marker)) expect(before).not.toContain(readFileSync(marker, 'utf8'));

  const name = unique('smoke');
  await rpc('records.create', { typeId: COMPANY, values: { [COMPANY_NAME]: name } });
  expect(await names()).toContain(name);
  mkdirSync(dirname(marker), { recursive: true });
  writeFileSync(marker, name);
});
