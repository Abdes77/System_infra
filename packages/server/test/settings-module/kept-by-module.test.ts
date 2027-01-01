// A module that keeps its settings itself (TBLK4S01; autobuild/SPEC.md Q60.60) is none of the
// server's registry: with a bound list handed in here (the repository's own is a list of its
// time), the reader refuses it on `resolve`, `view` and `value` with an error a developer can act
// on, the API answers `NOT_FOUND` as for any unknown module and writes nothing, and its name
// cannot be registered.
import { closeConnections } from '@erp/db/testing';
import {
  defineBoundModule,
  defineModule,
  defineSetting,
  f,
  SettingDeclarationError,
} from '@erp/settings-registry';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  createModuleSettingsReader,
  moduleSettingsFor,
  moduleSettingsRegistry,
  registerModuleSettings,
  SettingNotFoundError,
} from '../../src/settings-module/index.ts';
import { testApp } from '../../src/testing.ts';
import { grantFeatures } from '../inbox/support.ts';
import { answer, crmWorkspace, type Workspace } from '../procedures/support.ts';
import { auditOf, eventsOf, failure, freshTenant, insertRaw, storedRow } from './fixtures.ts';

const KEPT = 'kept_desk';
const NOBODY = 'kept_nobody';

vi.mock('@erp/module-registry/settings', async () => {
  const registry = await import('@erp/settings-registry');
  return {
    BOUND_SETTINGS: registry.defineBoundList([
      registry.defineBoundModule(
        'kept_desk',
        {
          page: '/settings/desk',
          read: { procedure: 'desk.settingsGet', pick: () => ({ values: {}, version: null }) },
          write: { procedure: 'desk.settingsSet', input: () => null, paths: { mode: 'mode' } },
        },
        [
          registry.defineSetting({
            module: 'kept_desk',
            key: 'mode',
            field: registry.f.boolean(),
            default: false,
            scopes: ['tenant'],
            tenantEditable: true,
            labelKey: 'tset:kept.mode',
          }),
        ],
      ),
    ]),
  };
});

const app = testApp();
let ws: Workspace;
beforeAll(async () => {
  ws = await crmWorkspace();
  await grantFeatures(ws.tenantId, ['settings.module']);
}, 120_000);
afterAll(() => closeConnections());

describe('the reader', () => {
  it('refuses the module on resolve, view and value, and says whose code reads it', async () => {
    const { db, planKey } = await freshTenant();
    const readers = [
      moduleSettingsFor({ db, runtime: { planKey } }),
      createModuleSettingsReader({ db, planKey }),
    ];
    for (const reader of readers) {
      for (const read of [
        reader.resolve(KEPT),
        reader.view(KEPT),
        reader.value(KEPT, 'mode'),
        reader.value(KEPT, 'none'),
      ]) {
        const error = await failure(read);
        expect(error).toBeInstanceOf(SettingNotFoundError);
        expect(error).toMatchObject({
          name: 'SettingKeptByModuleError',
          message: expect.stringMatching(/kept_desk keeps its settings itself.*desk\.settingsGet/),
        });
      }
      expect(await failure(reader.resolve(NOBODY))).toMatchObject({ name: 'SettingNotFoundError' });
    }
  });
});

describe('settings.module.*', () => {
  const call = (path: string, input?: unknown) =>
    answer<{ code?: string }>(
      app.as(ws.members.admin.session, ws.host).call(`settings.module.${path}`, input),
    );
  /** One write of each sort, and a read. */
  const calls = (module: string): [string, object][] => [
    ['get', { module }],
    ['set', { module, key: 'mode', value: true, expectedVersion: null }],
    ['set', { module, key: 'mode', value: true, expectedVersion: 1 }],
    ['reset', { module, key: 'mode', expectedVersion: 1 }],
  ];

  it('get, set and reset answer NOT_FOUND, word for word as for an unknown module', async () => {
    for (const [i, [path, input]] of calls(KEPT).entries()) {
      const res = await call(path, input);
      expect(res.status, path).toBe(404);
      expect(res.data.code, path).toBe('NOT_FOUND');
      expect(JSON.stringify(res.data)).not.toMatch(/kept|desk/);
      const unknown = await call(...(calls(NOBODY)[i] as [string, object]));
      expect(res).toEqual(unknown);
    }
  });

  it('write nothing: no row, no audit row, no event, and a row that lies there stays', async () => {
    const all = async () => ({
      row: await storedRow(ws.tenantId, KEPT, 'mode'),
      audit: await auditOf(ws.tenantId, KEPT, 'mode'),
      events: await eventsOf(ws.tenantId, KEPT),
    });
    for (const [path, input] of calls(KEPT)) await call(path, input);
    expect(await all()).toEqual({ row: undefined, audit: [], events: [] });
    await insertRaw(ws.tenantId, KEPT, [{ key: 'mode', value: false }]);
    const before = await all();
    expect(before.row).toMatchObject({ value: false, version: 1 });
    for (const [path, input] of calls(KEPT)) expect((await call(path, input)).status).toBe(404);
    expect(await all()).toEqual(before);
  });

  it('the list does not name it', async () => {
    const res = await answer<{ modules: { module: string }[] }>(
      app.as(ws.members.admin.session, ws.host).call('settings.module.list'),
    );
    expect(res.data.modules.map(({ module }) => module)).toEqual(
      moduleSettingsRegistry()
        .modules()
        // Nor a module of settings only staff know of (procedures/settings-module.test.ts).
        .filter(({ settings }) => settings.some(({ staffOnly }) => !staffOnly))
        .map(({ module }) => module),
    );
    expect(res.data.modules.map(({ module }) => module)).not.toContain(KEPT);
  });
});

describe('registerModuleSettings', () => {
  const declared = (module: string) => [
    defineSetting({
      module,
      key: 'mode',
      field: f.boolean(),
      default: false,
      scopes: ['tenant'],
      tenantEditable: true,
      labelKey: 'tset:kept.mode',
    }),
  ];

  it('refuses the name of a bound module, and a bound module under any name', () => {
    const again = () => registerModuleSettings(defineModule(KEPT, declared(KEPT)));
    expect(again).toThrow(SettingDeclarationError);
    expect(again).toThrow(/kept_desk keeps its settings itself/);
    const strayed = defineBoundModule(
      NOBODY,
      {
        page: '/settings/x',
        read: { procedure: 'x.get', pick: () => ({ values: {}, version: null }) },
        write: { procedure: 'x.set', input: () => null, paths: { mode: 'mode' } },
      },
      declared(NOBODY),
    );
    expect(() => registerModuleSettings(strayed)).toThrow(/kept_nobody keeps its settings itself/);
    for (const name of [KEPT, NOBODY]) {
      expect(moduleSettingsRegistry().module(name)).toBeUndefined();
    }
  });
});
