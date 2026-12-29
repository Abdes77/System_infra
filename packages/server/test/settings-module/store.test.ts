// The store of a tenant's module settings (TSETS04; autobuild/SPEC.md Q37.122, Q37.125), against
// the test database. Ported cases of the owner's packages/settings/src/server/settings.db.test.ts
// (THIRD_PARTY.md): every kind of JSON value stored and read unchanged; text that looks like JSON
// stays text; versions and audit; no write when the value is in force; a reset keeps counting
// versions; a stale `expectedVersion` conflicts; a sensitive setting's audit says "changed" only.
// The source's "two saves at once both succeed one after the other" is replaced by its opposite:
// two saves naming the same `expectedVersion` (or two first saves with null) give exactly one
// success and conflicts for the rest.

import { ValidationError } from '@erp/db';
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  SettingConflictError,
  SettingNotEditableError,
  SettingNotFoundError,
} from '../../src/settings-module/errors.ts';
import { registerModuleSettings } from '../../src/settings-module/registry.ts';
import { createModuleSettingsReader } from '../../src/settings-module/resolver.ts';
import {
  readTenantValues,
  resetTenantValue,
  setTenantValue,
} from '../../src/settings-module/store.ts';
import { unregisterModuleSettings } from '../../src/testing.ts';
import {
  actorOf,
  auditOf,
  eventsOf,
  failure,
  fixtureModule,
  freshTenant,
  insertRaw,
  moduleName,
  storedRow,
} from './fixtures.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const M = moduleName('store');
beforeAll(() => registerModuleSettings(fixtureModule(M)));
afterAll(() => {
  unregisterModuleSettings(M);
});

type Tenant = Awaited<ReturnType<typeof freshTenant>>;
let t: Tenant;
beforeAll(async () => {
  t = await freshTenant();
}, 60_000);

const set = (key: string, value: unknown, expectedVersion: number | null, tenant: Tenant = t) =>
  setTenantValue(tenant.db, actorOf(), { module: M, key, value, expectedVersion });
const reset = (key: string, expectedVersion: number, tenant: Tenant = t) =>
  resetTenantValue(tenant.db, actorOf(), { module: M, key, expectedVersion });
const reader = (tenant: Tenant = t) =>
  createModuleSettingsReader({ db: tenant.db, planKey: tenant.planKey });

describe('setTenantValue', () => {
  it('validates, tidies, versions, records the actor, audits and sends an event without the value', async () => {
    const actor = actorOf();
    const first = await setTenantValue(t.db, actor, {
      module: M,
      key: 'reply.greeting',
      value: '  Riley  ',
      expectedVersion: null,
    });
    expect(first).toEqual({ version: 1, changed: true });
    expect(await storedRow(t.tenantId, M, 'reply.greeting')).toMatchObject({
      value: 'Riley', // tidied
      version: 1,
      cleared_at: null,
      updated_by: actor.userId,
    });
    expect(await set('reply.greeting', 'Jordan', 1)).toEqual({ version: 2, changed: true });

    const audit = await auditOf(t.tenantId, M, 'reply.greeting');
    expect(audit).toHaveLength(2);
    expect(audit[0]).toMatchObject({
      action: 'settings.module.set',
      object_kind: 'module_setting',
      object_id: `${M}.reply.greeting`,
      actor_user_id: actor.userId,
      detail: { module: M, key: 'reply.greeting', version: 1, before: null, after: 'Riley' },
    });
    expect(audit[1]?.detail).toMatchObject({ version: 2, before: 'Riley', after: 'Jordan' });

    const events = (await eventsOf(t.tenantId, M)).filter(
      (e) => e.payload.key === 'reply.greeting',
    );
    expect(events.map((e) => e.payload)).toEqual([
      { module: M, key: 'reply.greeting', version: 1 },
      { module: M, key: 'reply.greeting', version: 2 },
    ]);

    const resolved = await reader().resolve(M);
    expect(resolved.settings['reply.greeting']).toMatchObject({
      value: 'Jordan',
      source: 'tenant',
      version: 2,
    });
    expect(resolved.settings['reply.greeting']?.updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T.*Z$/);
  });

  it('stores and reads every kind of JSON value unchanged', async () => {
    const own = await freshTenant();
    const values: Record<string, unknown> = {
      'reply.greeting': 'Jo "the fixer" O\'Neil',
      'reply.limit': 35,
      'reply.ratio': 0.75,
      'reply.enabled': false,
      'reply.release': null,
      'reply.banned': ['cheap', 'unfortunately'],
      'reply.window': { open: '08:30', close: '18:00' },
      'pricing.max_discount': { amount: 12_345, currency: 'USD' },
      'reply.channels': ['sms', 'chat'], // the order of the options
    };
    for (const [key, value] of Object.entries(values)) {
      expect(await set(key, value, null, own), key).toEqual({ version: 1, changed: true });
    }
    const resolved = await reader(own).resolve(M);
    expect(resolved.issues).toEqual([]);
    for (const [key, value] of Object.entries(values)) {
      expect(resolved.settings[key]?.value, key).toEqual(value);
      expect(resolved.settings[key]?.source, key).toBe('tenant');
    }
    // The explicit null is a value, not an absent row nor a tombstone.
    expect(await storedRow(own.tenantId, M, 'reply.release')).toMatchObject({
      value: null,
      cleared_at: null,
      version: 1,
    });
    const stored = await readTenantValues(own.db, M);
    expect(stored.find((row) => row.key === 'reply.release')).toMatchObject({
      value: null,
      version: 1,
    });
    expect(stored.find((row) => row.key === 'reply.release')?.cleared).toBeUndefined();
  }, 30_000);

  it('text that looks like JSON stays text', async () => {
    const own = await freshTenant();
    const cases: [string, string][] = [
      ['text.zip', '55408'],
      ['reply.greeting', 'true'],
      ['text.note', '{"tone": "dry"}'],
    ];
    for (const [key, value] of cases) await set(key, value, null, own);
    const resolved = await reader(own).resolve(M);
    expect(resolved.issues).toEqual([]);
    for (const [key, value] of cases) {
      expect(resolved.settings[key]?.value, key).toBe(value);
      expect(resolved.settings[key]?.source, key).toBe('tenant');
    }
    // The store compares with what is stored: saving the same values again changes nothing.
    for (const [key, value] of cases) {
      expect(await set(key, value, 1, own), key).toEqual({ version: 1, changed: false });
    }
    // More look-alikes, one after the other on one key; the audit shows the same text.
    let version = 1;
    for (const value of ['null', '24', '[1, 2]', '"quoted"', 'false']) {
      version = (await set('text.zip', value, version, own)).version;
      expect(await storedRow(own.tenantId, M, 'text.zip'), value).toMatchObject({ value });
    }
    const audit = await auditOf(own.tenantId, M, 'text.zip');
    expect(audit.at(-1)?.detail).toMatchObject({ before: '"quoted"', after: 'false' });
    const view = await reader(own).view(M);
    expect(view.entries.find((e) => e.key === 'text.zip')?.tenant?.value).toBe('false');
  }, 30_000);

  it('writes nothing when the value is already in force', async () => {
    await set('reply.channels', ['sms', 'email'], null);
    // The same set in another order is the same value.
    expect(await set('reply.channels', ['email', 'sms'], 1)).toEqual({
      version: 1,
      changed: false,
    });
    expect(await auditOf(t.tenantId, M, 'reply.channels')).toHaveLength(1);
    expect(
      (await eventsOf(t.tenantId, M)).filter((e) => e.payload.key === 'reply.channels'),
    ).toHaveLength(1);
    expect(await storedRow(t.tenantId, M, 'reply.channels')).toMatchObject({
      value: ['email', 'sms'],
      version: 1,
    });
  });

  it('refuses a stale form with a conflict (expectedVersion)', async () => {
    const key = 'reply.tone';
    // The form was drawn when there was no row.
    await set(key, 'formal', null);
    const stale = await failure(set(key, 'direct', null));
    expect(stale).toBeInstanceOf(SettingConflictError);
    expect((stale as SettingConflictError).reason).toBe('version');
    expect((await storedRow(t.tenantId, M, key))?.value).toBe('formal');
    // With the current version it goes through; the old version then conflicts.
    expect(await set(key, 'direct', 1)).toEqual({ version: 2, changed: true });
    expect(await failure(set(key, 'friendly', 1))).toBeInstanceOf(SettingConflictError);
    // Even with the value in force, a stale version is a conflict, not "unchanged".
    expect(await failure(set(key, 'direct', 1))).toBeInstanceOf(SettingConflictError);
    expect(await failure(set(key, 'direct', 99))).toBeInstanceOf(SettingConflictError);
    expect(await failure(set(key, 'direct', 1.5))).toBeInstanceOf(SettingConflictError);
    expect(await failure(set(key, 'direct', 0))).toBeInstanceOf(SettingConflictError);
    expect(await storedRow(t.tenantId, M, key)).toMatchObject({ value: 'direct', version: 2 });
    expect(await auditOf(t.tenantId, M, key)).toHaveLength(2);
  });

  it('two sets naming the same expectedVersion: exactly one succeeds, the others conflict', async () => {
    const key = 'reply.limit';
    await set(key, 1, null);
    const results = await Promise.allSettled([11, 12, 13, 14, 15].map((v) => set(key, v, 1)));
    const won = results.filter((r) => r.status === 'fulfilled');
    const lost = results.filter((r) => r.status === 'rejected');
    expect(won).toHaveLength(1);
    expect(won[0]).toMatchObject({ value: { version: 2, changed: true } });
    expect(lost).toHaveLength(4);
    for (const r of lost) expect(r.reason).toBeInstanceOf(SettingConflictError);
    const row = await storedRow(t.tenantId, M, key);
    expect(row?.version).toBe(2);
    expect([11, 12, 13, 14, 15]).toContain(row?.value);
    expect(await auditOf(t.tenantId, M, key)).toHaveLength(2);
  });

  it('two racing first sets (expectedVersion null): exactly one succeeds, the others conflict', async () => {
    const key = 'reply.ratio';
    const results = await Promise.allSettled(
      [0.1, 0.2, 0.3, 0.4, 0.5].map((v) => set(key, v, null)),
    );
    const won = results.filter((r) => r.status === 'fulfilled');
    const lost = results.filter((r) => r.status === 'rejected');
    expect(won).toHaveLength(1);
    expect(won[0]).toMatchObject({ value: { version: 1, changed: true } });
    expect(lost).toHaveLength(4);
    for (const r of lost) expect(r.reason).toBeInstanceOf(SettingConflictError);
    expect((await storedRow(t.tenantId, M, key))?.version).toBe(1);
    expect(await auditOf(t.tenantId, M, key)).toHaveLength(1);
  });

  it('refuses an unknown module or key, a setting a tenant may not change and an invalid value', async () => {
    expect(
      await failure(
        setTenantValue(t.db, actorOf(), {
          module: moduleName('nosuch'),
          key: 'reply.tone',
          value: 'formal',
          expectedVersion: null,
        }),
      ),
    ).toBeInstanceOf(SettingNotFoundError);
    expect(await failure(set('no.such', 1, null))).toBeInstanceOf(SettingNotFoundError);
    expect(await failure(set('__proto__', 1, null))).toBeInstanceOf(SettingNotFoundError);
    // Preset only, and a setting tenantEditable leaves false.
    expect(await failure(set('plan.quota', 5, null))).toBeInstanceOf(SettingNotEditableError);
    expect(await failure(set('plan.style', 'rich', null))).toBeInstanceOf(SettingNotEditableError);
    expect(await failure(reset('plan.style', 1))).toBeInstanceOf(SettingNotEditableError);

    const wrongType = await failure(set('reply.enabled', 'yes', null));
    expect(wrongType).toBeInstanceOf(ValidationError);
    expect((wrongType as ValidationError).issues).toEqual([
      { path: 'value', code: 'invalid_type' },
    ]);
    const nested = await failure(
      set('reply.window', { open: '25:00', close: 7, extra: true }, null),
    );
    expect(nested).toBeInstanceOf(ValidationError);
    const issues = (nested as ValidationError).issues;
    expect(issues.length).toBeGreaterThanOrEqual(2);
    for (const issue of issues) expect(issue.path).toMatch(/^value(\.|$)/);
    expect(issues.map((i) => i.path)).toEqual(
      expect.arrayContaining(['value.open', 'value.close']),
    );
    const tooBig = await failure(
      set('reply.banned', Array(100).fill('x'.repeat(40)).concat(['y']), null),
    );
    expect(tooBig).toBeInstanceOf(ValidationError);
    for (const key of ['reply.enabled', 'reply.window', 'reply.banned', 'plan.quota']) {
      expect(await storedRow(t.tenantId, M, key), key).toBeUndefined();
      expect(await auditOf(t.tenantId, M, key), key).toEqual([]);
    }
  });

  it('records that a sensitive setting changed, not what it changed to', async () => {
    const own = await freshTenant();
    await set('alerts.recipient', '  dana@summit.test ', null, own);
    await set('alerts.recipient', 'lee@summit.test', 1, own);
    await reset('alerts.recipient', 2, own);
    const audit = await auditOf(own.tenantId, M, 'alerts.recipient');
    expect(audit.map((a) => a.action)).toEqual([
      'settings.module.set',
      'settings.module.set',
      'settings.module.reset',
    ]);
    for (const entry of audit) {
      expect(JSON.stringify(entry)).not.toContain('dana');
      expect(JSON.stringify(entry)).not.toContain('lee@');
      expect(entry.detail).toEqual({
        module: M,
        key: 'alerts.recipient',
        version: entry.detail.version,
        changed: true,
      });
    }
    const events = await eventsOf(own.tenantId, M);
    expect(JSON.stringify(events)).not.toContain('summit');
    expect(events.map((e) => e.payload)).toEqual([
      { module: M, key: 'alerts.recipient', version: 1 },
      { module: M, key: 'alerts.recipient', version: 2 },
      { module: M, key: 'alerts.recipient', version: 3 },
    ]);
  }, 30_000);
});

describe('resetTenantValue', () => {
  it('keeps a tombstone, versions keep counting, and an old expectedVersion conflicts after it', async () => {
    const key = 'reply.greeting';
    const own = await freshTenant();
    await set(key, 'Simple', null, own);
    expect(await reset(key, 1, own)).toEqual({ removed: true });
    const tomb = await storedRow(own.tenantId, M, key);
    expect(tomb).toMatchObject({ value: null, version: 2 });
    expect(tomb?.cleared_at).toBeInstanceOf(Date);
    expect((await readTenantValues(own.db, M)).find((r) => r.key === key)).toMatchObject({
      value: null,
      version: 2,
      cleared: true,
    });
    const resolved = await reader(own).resolve(M);
    expect(resolved.settings[key]).toMatchObject({ value: 'Hello', source: 'default' });
    const view = await reader(own).view(M);
    expect(view.entries.find((e) => e.key === key)).toMatchObject({
      tenant: null,
      tenantVersion: 2,
    });

    // Resetting what is not set changes nothing; with a stale version it conflicts.
    expect(await reset(key, 2, own)).toEqual({ removed: false });
    expect(await failure(reset(key, 1, own))).toBeInstanceOf(SettingConflictError);
    // The versions before the reset cannot write any more, nor can "no row yet".
    expect(await failure(set(key, 'Old form', 1, own))).toBeInstanceOf(SettingConflictError);
    expect(await failure(set(key, 'Old form', null, own))).toBeInstanceOf(SettingConflictError);
    // The tombstone's version can.
    expect(await set(key, 'Advanced', 2, own)).toEqual({ version: 3, changed: true });
    expect(await storedRow(own.tenantId, M, key)).toMatchObject({
      value: 'Advanced',
      version: 3,
      cleared_at: null,
    });
    // A reset with a stale version of a live row conflicts too.
    expect(await failure(reset(key, 2, own))).toBeInstanceOf(SettingConflictError);

    const audit = await auditOf(own.tenantId, M, key);
    expect(audit.map((a) => [a.action, a.detail.version])).toEqual([
      ['settings.module.set', 1],
      ['settings.module.reset', 2],
      ['settings.module.set', 3],
    ]);
    expect(audit[1]?.detail).toMatchObject({ before: 'Simple' });
    expect(audit[2]?.detail).toMatchObject({ before: null, after: 'Advanced' });
    expect((await eventsOf(own.tenantId, M)).map((e) => e.payload.version)).toEqual([1, 2, 3]);
  }, 30_000);

  it('a reset of a value never set writes nothing', async () => {
    expect(await reset('text.note', 1)).toEqual({ removed: false });
    expect(await storedRow(t.tenantId, M, 'text.note')).toBeUndefined();
    expect(await auditOf(t.tenantId, M, 'text.note')).toEqual([]);
  });

  it('resets an invalid row written behind the store’s back', async () => {
    const own = await freshTenant();
    await insertRaw(own.tenantId, M, [{ key: 'reply.tone', value: 'SHOUTING' }]);
    expect(await reset('reply.tone', 1, own)).toEqual({ removed: true });
    expect(await storedRow(own.tenantId, M, 'reply.tone')).toMatchObject({
      value: null,
      version: 2,
    });
  });

  it('two resets naming the same version: exactly one removes, the others conflict', async () => {
    const own = await freshTenant();
    await set('reply.limit', 50, null, own);
    const results = await Promise.allSettled([1, 2, 3].map(() => reset('reply.limit', 1, own)));
    const won = results.filter((r) => r.status === 'fulfilled');
    expect(won).toEqual([{ status: 'fulfilled', value: { removed: true } }]);
    for (const r of results.filter((x) => x.status === 'rejected')) {
      expect(r.reason).toBeInstanceOf(SettingConflictError);
    }
    expect((await storedRow(own.tenantId, M, 'reply.limit'))?.version).toBe(2);
  });
});
