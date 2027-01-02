// `settings.module.list`, `.get`, `.set` and `.reset` against the test app (step TSETS05; autobuild/SPEC.md
// Q37.123, Q37.125; design part 37 section 4): the feature key off answers NOT_FOUND like an
// unknown path, a member without `customize` FORBIDDEN, `get` shows each setting's value with its
// source (default, preset, tenant) and an invalid stored row as an issue without its value, `set`
// then `get` shows the tenant value and version, a setting a tenant may not change is refused,
// an invalid value is refused with one issue per problem at `value.<path>`, a stale version is a
// CONFLICT, `reset` returns to the inherited value, and the audit rows and events of a sensitive
// setting hold no value. `list` (TUI08S01) names exactly the modules `get` answers for.
// setting hold no value. A setting only staff know of (`staffOnly`, TWS1S08d) is not there for a tenant:
// not in the view, its issues or its hash, nor for `set` and `reset`.
import { contract } from '@erp/api-contract';
import { getTenantDb } from '@erp/db';
import { closeConnections, withConn } from '@erp/db/testing';
import {
  defineModule,
  defineSetting,
  f,
  hashValue,
  KEY_PATTERN,
  MAX_VALUE_BYTES,
  MODULE_PATTERN,
  type SettingDeclaration,
} from '@erp/settings-registry';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { z } from 'zod';
import {
  createModuleSettingsReader,
  MODULE_SETTINGS,
  moduleSettingsRegistry,
  registerModuleSettings,
} from '../../src/settings-module/index.ts';
import { type TestSession, testApp, unregisterModuleSettings } from '../../src/testing.ts';
import { grantFeatures } from '../inbox/support.ts';
import {
  assignPreset,
  auditOf,
  dropPresets,
  eventsOf,
  fixtureModule,
  insertRaw,
  moduleName,
  putPreset,
  RUN,
  storedRow,
} from '../settings-module/fixtures.ts';
import { answer, crmWorkspace, type Workspace } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

interface Issue {
  path: string;
  code: string;
}
interface Entry {
  key: string;
  labelKey: string;
  helpKey: string | null;
  field: Record<string, unknown>;
  default: unknown;
  scopes: string[];
  tenantEditable: boolean;
  value: unknown;
  source: 'default' | 'preset' | 'tenant';
  inherited: { value: unknown; source: 'default' | 'preset' };
  tenant: { value: unknown; version: number | null; valid: boolean } | null;
  tenantVersion: number | null;
}
interface View {
  module: string;
  hash: string;
  settings: Entry[];
  issues: { layer: string; key: string; reason: string; codes: string[] }[];
}
interface ModuleList {
  modules: { module: string; settings: number; editable: number }[];
}
interface Refusal {
  code?: string;
  data?: { issues?: Issue[]; reason?: string };
}

const app = testApp();
/** `settings.module` granted, a named preset of its own assigned. */
let ws: Workspace;
/** No `settings.module`. */
let plain: Workspace;
/** The module `get` is shown on; nothing writes it through the API. */
const shown = moduleName('tsets05_view');
/** The module the writes go to. */
const written = moduleName('tsets05_write');
const preset = `tsets05_${RUN}`;

const call = <T = unknown>(path: string, input?: unknown, w: Workspace = ws, as?: TestSession) =>
  answer<T>(app.as(as ?? w.members.admin.session, w.host).call(path, input));
const get = (module: string, w: Workspace = ws) => call<View>('settings.module.get', { module }, w);
const set = (key: string, value: unknown, expectedVersion: number | null, module = written) =>
  call<{ version: number; changed: boolean } & Refusal>('settings.module.set', {
    module,
    key,
    value,
    expectedVersion,
  });
const reset = (key: string, expectedVersion: number, module = written) =>
  call<{ removed: boolean } & Refusal>('settings.module.reset', { module, key, expectedVersion });
const entryOf = (view: View, key: string): Entry => {
  const entry = view.settings.find((s) => s.key === key);
  if (!entry) throw new Error(`no setting ${key}`);
  return entry;
};

beforeAll(async () => {
  registerModuleSettings(fixtureModule(shown));
  registerModuleSettings(fixtureModule(written));
  [ws, plain] = await Promise.all([crmWorkspace(), crmWorkspace()]);
  // The runtime of a tenant is cached by the request path: the key is set before any call.
  await grantFeatures(ws.tenantId, ['settings.module']);
  await assignPreset(ws.tenantId, preset);
  await putPreset(preset, shown, { 'reply.tone': 'formal', 'plan.quota': 250 });
  await putPreset(preset, written, { 'reply.tone': 'formal' });
}, 180_000);

afterAll(async () => {
  await assignPreset(ws.tenantId, null);
  await dropPresets([shown, written]);
  unregisterModuleSettings(shown);
  unregisterModuleSettings(written);
});

describe('who may call settings.module.*', () => {
  const calls: [string, Record<string, unknown> | undefined][] = [
    ['settings.module.list', undefined],
    ['settings.module.get', { module: written }],
    [
      'settings.module.set',
      { module: written, key: 'reply.greeting', value: 'Hi', expectedVersion: null },
    ],
    ['settings.module.reset', { module: written, key: 'reply.greeting', expectedVersion: 1 }],
  ];

  it('answers NOT_FOUND to a tenant without the feature settings.module, like an unknown path', async () => {
    for (const [path, input] of calls) {
      const res = await call<Refusal>(path, input, plain);
      expect(res.status, path).toBe(404);
      expect(res.data.code, path).toBe('NOT_FOUND');
    }
    expect(await storedRow(plain.tenantId, written, 'reply.greeting')).toBeUndefined();
  });

  it('answers FORBIDDEN to a member without the grant customize, and writes nothing', async () => {
    for (const [path, input] of calls) {
      const res = await call<Refusal>(path, input, ws, ws.members.sales.session);
      expect(res.status, path).toBe(403);
      expect(res.data.code, path).toBe('FORBIDDEN');
    }
    expect(await storedRow(ws.tenantId, written, 'reply.greeting')).toBeUndefined();
  });

  it('answers NOT_FOUND for an unknown module or key, and 400 for a malformed name', async () => {
    const unknown = `tsets05_none_${RUN}`;
    expect((await get(unknown)).status).toBe(404);
    expect((await set('reply.greeting', 'Hi', null, unknown)).status).toBe(404);
    expect((await reset('reply.greeting', 1, unknown)).status).toBe(404);
    expect((await set('reply.nothing', 'Hi', null)).status).toBe(404);
    expect((await reset('reply.nothing', 1)).status).toBe(404);
    expect((await call('settings.module.get', { module: 'Not A Module' })).status).toBe(400);
    expect((await set('Bad Key', 'Hi', null)).status).toBe(400);
  });
});

describe('settings.module.list', () => {
  const list = () => call<ModuleList>('settings.module.list');

  // Not the modules of settings only staff know of: the cases of `staffOnly` below.
  it('names every module of the registry in its order, with its settings and how many a tenant may change', async () => {
    const res = await list();
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(Object.keys(res.data)).toEqual(['modules']);
    const names = res.data.modules.map((m) => m.module);
    expect(names).toEqual(
      moduleSettingsRegistry()
        .modules()
        .filter((m) => m.settings.length === 0 || m.settings.some((s) => !s.staffOnly))
        .map((m) => m.module),
    );
    expect(names).toEqual(expect.arrayContaining(['shell', shown, written]));
    // The fixture module declares 15 settings; `plan.quota` and `plan.style` are the staff's.
    expect(res.data.modules.find((m) => m.module === shown)).toEqual({
      module: shown,
      settings: 15,
      editable: 13,
    });
    // `modules.locked` is the staff's.
    expect(res.data.modules.find((m) => m.module === 'shell')).toEqual({
      module: 'shell',
      settings: 4,
      editable: 3,
    });
  });

  it('lists exactly what get answers for: each listed module opens with those counts, and one get refuses is not listed', async () => {
    const gone = moduleName('tsets05_gone');
    registerModuleSettings(fixtureModule(gone));
    try {
      const { modules } = (await list()).data;
      expect(modules.map((m) => m.module)).toContain(gone);
      for (const listed of modules) {
        const view = await get(listed.module);
        expect(view.status, listed.module).toBe(200);
        expect(view.data.settings, listed.module).toHaveLength(listed.settings);
        expect(view.data.settings.filter((s) => s.tenantEditable)).toHaveLength(listed.editable);
      }
    } finally {
      unregisterModuleSettings(gone);
    }
    expect((await get(gone)).status).toBe(404);
    expect((await list()).data.modules.map((m) => m.module)).not.toContain(gone);
  });
});

describe('settings.module.get', () => {
  it('shows each setting in declaration order with its default, preset and tenant source, and an invalid stored row as an issue', async () => {
    await insertRaw(ws.tenantId, shown, [
      { key: 'reply.limit', value: 42 },
      { key: 'reply.ratio', value: 'not a number' },
    ]);
    const res = await get(shown);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const view = res.data;
    expect(view.module).toBe(shown);
    expect(view.hash).toMatch(/\S/);
    expect(view.settings.map((s) => s.key)).toEqual(
      fixtureModule(shown).settings.map((s) => s.key),
    );

    expect(entryOf(view, 'reply.greeting')).toEqual({
      key: 'reply.greeting',
      labelKey: 'tset:settings.greeting',
      helpKey: null,
      field: expect.objectContaining({ kind: 'text' }),
      default: 'Hello',
      scopes: ['preset', 'tenant'],
      tenantEditable: true,
      value: 'Hello',
      source: 'default',
      inherited: { value: 'Hello', source: 'default' },
      tenant: null,
      tenantVersion: null,
    });
    expect(entryOf(view, 'reply.tone')).toMatchObject({
      value: 'formal',
      source: 'preset',
      inherited: { value: 'formal', source: 'preset' },
      tenant: null,
    });
    expect(entryOf(view, 'reply.tone').field).toMatchObject({ kind: 'choice' });
    expect(entryOf(view, 'plan.quota')).toMatchObject({
      value: 250,
      source: 'preset',
      scopes: ['preset'],
      tenantEditable: false,
    });
    expect(entryOf(view, 'reply.limit')).toMatchObject({
      value: 42,
      source: 'tenant',
      inherited: { value: 10, source: 'default' },
      tenant: { value: 42, version: 1, valid: true },
      tenantVersion: 1,
    });
    // The invalid row is shown as stored (so it can be fixed or reset); the default applies.
    expect(entryOf(view, 'reply.ratio')).toMatchObject({
      value: 0.5,
      source: 'default',
      tenant: { value: 'not a number', version: 1, valid: false },
      tenantVersion: 1,
    });
    expect(view.issues).toEqual([
      { layer: 'tenant', key: 'reply.ratio', reason: 'invalid_value', codes: ['invalid_type'] },
    ]);
    expect(JSON.stringify(view.issues)).not.toContain('not a number');
  });
});

describe('settings.module.set and .reset', () => {
  it('sets a value, then get shows it with its version; the same value again changes nothing', async () => {
    const first = await set('reply.greeting', '  Welcome  ', null);
    expect(first.status, JSON.stringify(first.data)).toBe(200);
    expect(first.data).toEqual({ version: 1, changed: true });
    const view = (await get(written)).data;
    expect(entryOf(view, 'reply.greeting')).toMatchObject({
      value: 'Welcome',
      source: 'tenant',
      inherited: { value: 'Hello', source: 'default' },
      tenant: { value: 'Welcome', version: 1, valid: true },
      tenantVersion: 1,
    });
    const again = await set('reply.greeting', 'Welcome', 1);
    expect(again.data).toEqual({ version: 1, changed: false });
    const next = await set('reply.greeting', 'Good day', 1);
    expect(next.data).toEqual({ version: 2, changed: true });
    expect(entryOf((await get(written)).data, 'reply.greeting').tenantVersion).toBe(2);
  });

  it('refuses a setting a tenant may not change with a plain FORBIDDEN, and writes nothing', async () => {
    for (const key of ['plan.quota', 'plan.style']) {
      const value = key === 'plan.quota' ? 5 : 'rich';
      const setRes = await set(key, value, null);
      expect(setRes.status, key).toBe(403);
      expect(setRes.data.code).toBe('FORBIDDEN');
      expect(setRes.data.data).toBeUndefined();
      const resetRes = await reset(key, 1);
      expect(resetRes.status, key).toBe(403);
      expect(resetRes.data.code).toBe('FORBIDDEN');
      expect(resetRes.data.data).toBeUndefined();
      expect(await storedRow(ws.tenantId, written, key)).toBeUndefined();
    }
  });

  it('refuses an invalid value with one VALIDATION issue per problem at value.<path>', async () => {
    const window = await set('reply.window', { open: '25:00', close: 3 }, null);
    expect(window.status, JSON.stringify(window.data)).toBe(422);
    expect(window.data.code).toBe('VALIDATION');
    const paths = (window.data.data?.issues ?? []).map((i) => i.path).sort();
    expect(paths).toEqual(['value.close', 'value.open']);

    const limit = await set('reply.limit', 'many', null);
    expect(limit.status).toBe(422);
    expect(limit.data.data?.issues).toEqual([{ path: 'value', code: 'invalid_type' }]);
    expect(await storedRow(ws.tenantId, written, 'reply.window')).toBeUndefined();
    expect(await storedRow(ws.tenantId, written, 'reply.limit')).toBeUndefined();

    // Over the size limit: refused by the contract before the store.
    const huge = await set('reply.greeting', 'x'.repeat(20_000), 2);
    expect(huge.status).toBe(400);
  });

  it('answers CONFLICT to a stale version and to "no row yet" when a row exists', async () => {
    await set('reply.limit', 7, null);
    const stale = await set('reply.limit', 8, null);
    expect(stale.status).toBe(409);
    expect(stale.data.code).toBe('CONFLICT');
    expect(stale.data.data?.reason).toBe('version');
    const wrong = await set('reply.limit', 8, 5);
    expect(wrong.status).toBe(409);
    const staleReset = await reset('reply.limit', 5);
    expect(staleReset.status).toBe(409);
    expect((await storedRow(ws.tenantId, written, 'reply.limit'))?.value).toBe(7);
  });

  it('resets a value to what applies without it: the preset, and the tombstone version counts on', async () => {
    const changed = await set('reply.tone', 'direct', null);
    expect(changed.data).toEqual({ version: 1, changed: true });
    expect(entryOf((await get(written)).data, 'reply.tone')).toMatchObject({
      value: 'direct',
      source: 'tenant',
    });
    const removed = await reset('reply.tone', 1);
    expect(removed.status, JSON.stringify(removed.data)).toBe(200);
    expect(removed.data).toEqual({ removed: true });
    expect(entryOf((await get(written)).data, 'reply.tone')).toMatchObject({
      value: 'formal',
      source: 'preset',
      inherited: { value: 'formal', source: 'preset' },
      tenant: null,
      tenantVersion: 2,
    });
    expect((await reset('reply.tone', 2)).data).toEqual({ removed: false });
    // An old version cannot write after the reset.
    expect((await set('reply.tone', 'friendly', 1)).status).toBe(409);
    expect((await set('reply.tone', 'friendly', 2)).data).toEqual({ version: 3, changed: true });
  });

  it('writes an audit row and an event for each change, with no value of a sensitive setting anywhere', async () => {
    const secret = `boss-${RUN}@acme-roofing.test`;
    const other = `chief-${RUN}@acme-roofing.test`;
    const first = await set('alerts.recipient', secret, null);
    expect(first.data).toEqual({ version: 1, changed: true });
    expect(JSON.stringify(first.data)).not.toContain(secret);
    const invalid = await set('alerts.recipient', `not-an-email-${RUN}`, 1);
    expect(invalid.status).toBe(422);
    expect(JSON.stringify(invalid.data)).not.toContain(`not-an-email-${RUN}`);
    expect((await set('alerts.recipient', other, 1)).data).toEqual({ version: 2, changed: true });
    expect((await reset('alerts.recipient', 2)).data).toEqual({ removed: true });

    const audit = await auditOf(ws.tenantId, written, 'alerts.recipient');
    expect(audit.map((a) => a.action)).toEqual([
      'settings.module.set',
      'settings.module.set',
      'settings.module.reset',
    ]);
    for (const row of audit) {
      expect(row.object_kind).toBe('module_setting');
      expect(row.actor_user_id).toBe(ws.members.admin.userId);
      expect(row.detail).toMatchObject({ module: written, key: 'alerts.recipient', changed: true });
    }
    const events = (await eventsOf(ws.tenantId, written)).filter(
      (e) => e.payload.key === 'alerts.recipient',
    );
    expect(events.map((e) => e.payload)).toEqual([
      { module: written, key: 'alerts.recipient', version: 1 },
      { module: written, key: 'alerts.recipient', version: 2 },
      { module: written, key: 'alerts.recipient', version: 3 },
    ]);
    const trail = JSON.stringify({ audit, events });
    expect(trail).not.toContain(secret);
    expect(trail).not.toContain(other);

    // A setting that is not sensitive keeps its before and after in the audit row.
    const greeting = await auditOf(ws.tenantId, written, 'reply.greeting');
    expect(greeting[0]?.detail).toMatchObject({ before: null, after: 'Welcome', version: 1 });
  });
});

describe('a setting only staff know of', () => {
  const CHOICES = ['until_shut', 'keep', 'until_restricted'] as const;
  /** A module with one such setting beside two that are shown, and the same module without it. */
  const mixed = moduleName('tws1_mixed');
  const plainOne = moduleName('tws1_plain');
  /** A module of nothing else. */
  const hidden = moduleName('tws1_hidden');
  const shownOnes = (module: string) =>
    fixtureModule(module).settings.filter(({ key }) =>
      ['reply.greeting', 'reply.tone'].includes(key),
    );
  const secret = (module: string) =>
    defineSetting({
      module,
      key: 'unpaid.website',
      field: f.choice(CHOICES.map((value) => ({ value, labelKey: `tset:unpaid.${value}` }))),
      default: 'until_shut',
      scopes: ['preset'],
      staffOnly: true,
      labelKey: 'tset:settings.unpaid',
    });
  beforeAll(async () => {
    const [greeting, tone] = shownOnes(mixed) as [SettingDeclaration, SettingDeclaration];
    registerModuleSettings(defineModule(mixed, [greeting, secret(mixed), tone]));
    registerModuleSettings(defineModule(plainOne, shownOnes(plainOne)));
    registerModuleSettings(defineModule(hidden, [secret(hidden)]));
  });
  afterAll(async () => {
    await dropPresets([mixed, plainOne, hidden]);
    for (const module of [mixed, plainOne, hidden]) unregisterModuleSettings(module);
    // By this preset's own name: other files write choices for `sites` at the same time.
    await dropRow('sites');
  });
  const dropRow = (module: string) =>
    withConn('migrator', 'platform', (c) =>
      c.query('delete from platform.module_setting_presets where preset = $1 and module = $2', [
        preset,
        module,
      ]),
    );

  it('is in no view: not the key, the value, an issue, a word of it or another hash, whatever staff chose', async () => {
    const without = (await get(plainOne)).data;
    const answers = new Set<string>();
    // The last one is no choice, and leaves an issue behind the scenes.
    for (const value of [undefined, ...CHOICES, 'never']) {
      if (value !== undefined) await putPreset(preset, mixed, { 'unpaid.website': value });
      const res = await get(mixed);
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      expect(res.data.settings.map(({ key }) => key)).toEqual(['reply.greeting', 'reply.tone']);
      expect(res.data.issues).toEqual([]);
      expect({ ...res.data, module: plainOne }).toEqual(without);
      answers.add(JSON.stringify(res.data));
    }
    expect(answers.size).toBe(1);
    const [text] = answers;
    for (const word of ['unpaid', 'until_', 'keep', 'never']) expect(text).not.toContain(word);

    // A row of the tenant's own, written past the store.
    await insertRaw(ws.tenantId, mixed, [
      { key: 'unpaid.website', value: 'keep' },
      { key: 'reply.tone', value: 'shouting' },
    ]);
    const planted = (await get(mixed)).data;
    expect(planted.issues.map(({ key }) => key)).toEqual(['reply.tone']);
    expect(JSON.stringify(planted)).not.toContain('unpaid');
    expect(planted.hash).toBe(without.hash);
  });

  it('is not in the list: not counted, and a module of nothing else is not named, whatever staff chose', async () => {
    const list = () => call<ModuleList>('settings.module.list');
    const before = (await list()).data;
    await putPreset(preset, mixed, { 'unpaid.website': 'keep' });
    await putPreset(preset, 'sites', { 'unpaid.website': 'keep' });
    const res = await list();
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toEqual(before);
    const names = res.data.modules.map((m) => m.module);
    expect(names).not.toContain(hidden);
    const of = (module: string) => res.data.modules.find((m) => m.module === module);
    expect(of(plainOne)).toEqual({ module: plainOne, settings: 2, editable: 2 });
    expect(of(mixed)).toEqual({ ...of(plainOne), module: mixed });
    // The websites have two beside it that the workspace sets itself: those alone are counted.
    expect(of('sites')).toEqual({ module: 'sites', settings: 2, editable: 2 });
    // What a tenant sees and cannot change stays, and is counted: `modules.locked`.
    expect(of('shell')).toEqual({ module: 'shell', settings: 4, editable: 3 });
  });

  it('a module of nothing else is answered as one that is not there', async () => {
    const unknown = `tws1_none_${RUN}`;
    const answers = async (module: string) => [
      await get(module),
      // Also a value that is none: a refusal of the value would tell that the setting is there.
      await set('unpaid.website', 'until_restricted', null, module),
      await set('unpaid.website', 'never', null, module),
      await reset('unpaid.website', 1, module),
    ];
    const got = await answers(hidden);
    expect(got).toEqual(await answers(unknown));
    for (const { status } of got) expect(status).toBe(404);
    expect(await storedRow(ws.tenantId, hidden, 'unpaid.website')).toBeUndefined();
    expect(await auditOf(ws.tenantId, hidden, 'unpaid.website')).toEqual([]);
  });

  it("the websites' one is answered as one that is not there, beside the one the workspace sets", async () => {
    const before = await get('sites');
    await putPreset(preset, 'sites', { 'unpaid.website': 'keep' });
    const view = await get('sites');
    expect(view).toEqual(before);
    expect(view.status).toBe(200);
    expect(view.data.settings.map(({ key }) => key)).toEqual(['binding', 'booking.per_day']);
    expect(JSON.stringify(view)).not.toContain('unpaid');
    const answers = async (key: string) => [
      await set(key, 'until_restricted', null, 'sites'),
      await set(key, 'never', null, 'sites'),
      await reset(key, 1, 'sites'),
    ];
    const got = await answers('unpaid.website');
    expect(got).toEqual(await answers('no.such'));
    for (const { status } of got) expect(status).toBe(404);
    expect(await storedRow(ws.tenantId, 'sites', 'unpaid.website')).toBeUndefined();
    expect(await auditOf(ws.tenantId, 'sites', 'unpaid.website')).toEqual([]);
    expect((await set('unpaid.website', 'keep', null, mixed)).status).toBe(404);
  });

  it('the bookings a day on a website: a whole number from 0 to 500, 30 or what its plan has', async () => {
    const key = 'booking.per_day';
    const now = async () => {
      const found = (await get('sites')).data.settings.find((one) => one.key === key);
      return [found?.value, found?.source];
    };
    expect(await now()).toEqual([30, 'default']);
    await putPreset(preset, 'sites', { 'unpaid.website': 'keep', [key]: 12 });
    expect(await now()).toEqual([12, 'preset']);
    let version: number | null = null;
    for (const value of [0, 500, 31]) {
      const res = await set(key, value, version, 'sites');
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      version = (await storedRow(ws.tenantId, 'sites', key))?.version ?? null;
      expect(await now()).toEqual([value, 'tenant']);
    }
    for (const value of [-1, 501, 1.5, '30', null, true]) {
      expect((await set(key, value, version, 'sites')).status, String(value)).toBe(422);
    }
    expect(await now()).toEqual([31, 'tenant']);
    expect((await reset(key, version ?? 0, 'sites')).status).toBe(200);
    expect(await now()).toEqual([12, 'preset']);
  });

  it('every other module answers what it did: all its settings, and the hash of all of them', async () => {
    const reader = createModuleSettingsReader({ db: getTenantDb(ws.tenantId), planKey: 'none' });
    for (const { module, settings } of [...MODULE_SETTINGS, fixtureModule(shown)]) {
      if (settings.some(({ staffOnly }) => staffOnly)) {
        expect(module).toBe('sites');
        continue;
      }
      const view = (await get(module)).data;
      expect(view.settings.map(({ key }) => key)).toEqual(settings.map(({ key }) => key));
      expect(view.hash).toBe((await reader.resolve(module)).hash);
      expect(view.hash).toBe(
        hashValue(Object.fromEntries(view.settings.map((s) => [s.key, s.value]))),
      );
    }
    const shell = (await get('shell')).data;
    expect(entryOf(shell, 'modules.locked')).toMatchObject({ value: 'show', scopes: ['preset'] });
  });
});

describe('the bounds of the contract and of the registry', () => {
  // The contract cannot import @erp/settings-registry: its copies of the name patterns and the
  // size limit must accept exactly what the registry and the store accept.
  it('accept the same module names, keys and value sizes', () => {
    const set = contract.settings.module.set['~orpc'].inputSchema as z.ZodType;
    const valid = (module: string, key: string, value: unknown) =>
      set.safeParse({ module, key, value, expectedVersion: null }).success;
    const modules = ['a', 'a'.repeat(40), 'a'.repeat(41), 'mod_1', '1mod', 'Mod', 'a-b', 'a.b', ''];
    for (const module of modules) {
      expect(valid(module, 'k', 1), module).toBe(MODULE_PATTERN.test(module));
    }
    const keys = [
      'k',
      'a.b_c.d1',
      'k'.repeat(64),
      'k'.repeat(65),
      'a..b',
      '.a',
      'a.',
      'A',
      'a.1b',
      '',
    ];
    for (const key of keys) expect(valid('m', key, 1), key).toBe(KEY_PATTERN.test(key));
    // `"` and `"` around the text: the JSON of a string of n ASCII characters is n + 2 bytes.
    expect(valid('m', 'k', 'x'.repeat(MAX_VALUE_BYTES - 2))).toBe(true);
    expect(valid('m', 'k', 'x'.repeat(MAX_VALUE_BYTES - 1))).toBe(false);
    expect(valid('m', 'k', undefined)).toBe(false);
  });
});
