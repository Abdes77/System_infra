import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { expect, test } from '@playwright/test';
import { api, call, signIn, tenantHost, unique } from './helpers';

const HOST = tenantHost('acme');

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
