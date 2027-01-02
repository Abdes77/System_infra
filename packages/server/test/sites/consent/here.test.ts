// Whether a visitor is asked here (TWS3S04; Q45.313, Q45.314): laws, country and the setting of staff
// together. Nothing a stranger can send, and nothing that cannot be read, leaves somebody unasked who
// comes from a country that asks. `platformApi` is wrapped to count and to "not answer"; everything
// else is real. Tenants, plans and presets of this file only.
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant, type TestTenant } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PROXY_HEADERS } from '../../../src/sites/consent/country.ts';
import { asksHere, refusesBySignal } from '../../../src/sites/consent/here.ts';
import { insertRaw, putPreset } from '../../settings-module/rows.ts';
import { platformSql } from '../support.ts';
import { chooseDirect, removeDirectChoices, requestWith } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const db = vi.hoisted(() => ({ down: new Set<string>(), asked: [] as string[] }));
vi.mock('@erp/db', async (importOriginal) => {
  const original = await importOriginal<typeof import('@erp/db')>();
  const ask = (part: string): void => {
    db.asked.push(part);
    if (db.down.has(part)) throw new Error(`no answer: ${part}`);
  };
  return {
    ...original,
    platformApi: (...args: Parameters<typeof original.platformApi>) => {
      const api = original.platformApi(...args);
      return {
        ...api,
        tenant_runtime: async (tenantId: string) => {
          ask('runtime');
          return api.tenant_runtime(tenantId);
        },
        module_setting_preset_name: async (tenantId: string) => {
          ask('name');
          return api.module_setting_preset_name(tenantId);
        },
        module_setting_presets_of: async (preset: string) => {
          ask('presets');
          return api.module_setting_presets_of(preset);
        },
      };
    },
    getTenantDb: (...args: Parameters<typeof original.getTenantDb>) => {
      db.asked.push('tenant');
      return original.getTenantDb(...args);
    },
  };
});

const run = newId().replaceAll('-', '').slice(-10);
const plan = `tws3-${run}`;
const tenants: string[] = [];
/** A company of its own: nothing about it is kept from another case. */
async function company(planKey?: string): Promise<TestTenant> {
  const t = await createTestTenant(planKey === undefined ? {} : { planKey });
  tenants.push(t.tenantId);
  return t;
}
const OWN = 'www.bakery.example.test';
const FREE = 'bakery.sites.example.test';
const siteAt = (tenantId: string, host: string) => ({ tenantId, siteId: newId(), host });
const from = (country: string | null, headers: Record<string, string> = {}) =>
  requestWith(null, {
    ...(country === null ? {} : { 'x-vercel-ip-country': country }),
    ...headers,
  });

let logged: ReturnType<typeof vi.spyOn>;
beforeAll(async () => {
  await platformSql('insert into platform.plans (key, name) values ($1, $1)', [plan]);
});
beforeEach(() => {
  vi.stubEnv('VERCEL', '1');
  vi.stubEnv('CLIENT_COUNTRY_HEADER', '');
  vi.stubEnv('SITES_DOMAIN', 'sites.example.test');
  logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  db.asked.length = 0;
});
afterEach(() => {
  db.down.clear();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
afterAll(async () => {
  await removeDirectChoices();
  await platformSql('delete from platform.module_setting_presets where preset = $1', [
    `plan:${plan}`,
  ]);
  for (const id of tenants) await purgeTenant(id);
});

describe('below SITES_DOMAIN', () => {
  it('the country decides, and nothing is read', async () => {
    const site = siteAt(newId(), FREE);
    for (const [country, asks] of [
      ['US', false],
      ['SE', true],
      ['GB', true],
      ['JP', true],
      ['XX', true],
      ['us', true],
      ['US, US', true],
      [null, true],
    ] as const) {
      expect(await asksHere(from(country), site), String(country)).toBe(asks);
    }
    expect(db.asked).toEqual([]);
  });

  it.each(PROXY_HEADERS)('a request with %s asks, and on a marked own domain too', async (name) => {
    const t = await company();
    await chooseDirect(t.tenantId, true);
    for (const host of [FREE, OWN]) {
      const site = siteAt(t.tenantId, host);
      expect(await asksHere(from('US'), site), host).toBe(false);
      expect(await asksHere(from('US', { [name]: '' }), site), host).toBe(true);
      expect(await asksHere(from('US', { [name]: '192.0.2.1' }), site), host).toBe(true);
    }
  });
});

describe('an own domain', () => {
  it('off, on and off again: a change is seen after 20 s', async () => {
    const t = await company();
    const site = siteAt(t.tenantId, OWN);
    const clock = { now: Date.now() };
    vi.spyOn(Date, 'now').mockImplementation(() => clock.now);
    expect(await asksHere(from('US'), site)).toBe(true);
    for (const [value, before, after] of [
      [true, true, false],
      [undefined, false, true],
      [true, true, false],
      [false, false, true],
    ] as const) {
      await chooseDirect(t.tenantId, value);
      clock.now += 19_999;
      expect(await asksHere(from('US'), site), String(value)).toBe(before);
      clock.now += 1;
      expect(await asksHere(from('US'), site), String(value)).toBe(after);
    }
  });

  it('marked: still only for a country that does not ask', async () => {
    const t = await company();
    await chooseDirect(t.tenantId, true);
    const site = siteAt(t.tenantId, OWN);
    for (const country of ['SE', 'XX', null]) {
      expect(await asksHere(from(country), site), String(country)).toBe(true);
    }
    // For these the setting changes nothing, so it was not asked.
    expect(db.asked).toEqual([]);
    for (let n = 0; n < 50; n += 1) expect(await asksHere(from('US'), site)).toBe(false);
    expect(db.asked).toEqual(['runtime', 'name', 'presets']);
  });

  it('the setting cannot be read: asks, and the next reading counts', async () => {
    for (const part of ['runtime', 'name', 'presets']) {
      const t = await company();
      await chooseDirect(t.tenantId, true);
      const site = siteAt(t.tenantId, OWN);
      db.down.add(part);
      logged.mockClear();
      expect(await asksHere(from('US'), site), part).toBe(true);
      expect(logged.mock.calls).toEqual([
        ['sites.own_domains_unread', { tenantId: t.tenantId, error: 'Error' }],
      ]);
      db.down.clear();
      expect(await asksHere(from('US'), site), part).toBe(false);
    }
  });

  it('a value that is no yes, and a company nobody knows: asks', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    for (const value of ['true', 1, null, { on: true }]) {
      const t = await company();
      await chooseDirect(t.tenantId, value);
      expect(await asksHere(from('US'), siteAt(t.tenantId, OWN)), String(value)).toBe(true);
    }
    expect(await asksHere(from('US'), siteAt(newId(), OWN))).toBe(true);
  });

  it("the plan's preset counts; a row of the company's own does not, and is not read", async () => {
    const t = await company();
    await insertRaw(t.tenantId, 'sites', [{ key: 'visits.own_domains_direct', value: true }]);
    db.asked.length = 0;
    expect(await asksHere(from('US'), siteAt(t.tenantId, OWN))).toBe(true);
    expect(db.asked).not.toContain('tenant');
    await putPreset(`plan:${plan}`, 'sites', { 'visits.own_domains_direct': true });
    const planned = await company(plan);
    expect(await asksHere(from('US'), siteAt(planned.tenantId, OWN))).toBe(false);
  });

  it('is every host that does not lie below SITES_DOMAIN, whatever the request says of itself', async () => {
    const tenantId = (await company()).tenantId;
    for (const host of [
      OWN,
      'sites.example.test',
      'bakerysites.example.test',
      'sites.example.test.bakery.example.test',
    ]) {
      const forged = from('US', { 'x-forwarded-host': FREE, 'x-tenant': tenantId });
      expect(await asksHere(forged, siteAt(tenantId, host)), host).toBe(true);
    }
    vi.stubEnv('SITES_DOMAIN', '');
    expect(await asksHere(from('US'), siteAt(tenantId, FREE))).toBe(true);
  });
});

describe('refusesBySignal', () => {
  it('only Sec-GPC: 1, also when it is sent twice', () => {
    for (const [value, refuses] of [
      ['1', true],
      [' 1 ', true],
      ['1, 1', true],
      ['0, 1', true],
      ['0', false],
      ['', false],
      ['true', false],
      ['11', false],
    ] as const) {
      expect(refusesBySignal(requestWith(null, { 'sec-gpc': value })), value).toBe(refuses);
    }
    expect(refusesBySignal(requestWith(null, { dnt: '1' }))).toBe(false);
  });
});
