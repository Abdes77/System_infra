// Isolation inputs of `settings.module.*` (TSETS05; autobuild/SPEC.md Q37.123, Q37.125). The
// procedures take no id: the tenant is the request's. This file registers its own fixture module
// `isolation_probe` (one setting a tenant may change, one it may not) in the server's registry of
// this test process, so each call reaches the store. A's valid calls write only A's row; the
// suite's fingerprint of every tenant table proves B's rows (`tenant.module_settings`, audit,
// outbox) unchanged, and every answer is checked for B's data. The calls run in path order
// (`get`, `list`, `reset`, `set`) and in either order answer 200: a reset of a value that does not exist
// writes nothing, and the first set names "no row yet".
import { defineModule, defineSetting, f } from '@erp/settings-registry';
import { moduleSettingsRegistry, registerModuleSettings } from '../../src/settings-module/index.ts';
import type { ProcedureInputs } from './types.ts';

export const ISOLATION_PROBE = 'isolation_probe';

if (moduleSettingsRegistry().module(ISOLATION_PROBE) === undefined) {
  registerModuleSettings(
    defineModule(ISOLATION_PROBE, [
      defineSetting({
        module: ISOLATION_PROBE,
        key: 'greeting',
        field: f.text({ minLength: 1, maxLength: 200 }),
        default: 'Hello',
        tenantEditable: true,
        labelKey: 'tset:isolation.greeting',
      }),
      defineSetting({
        module: ISOLATION_PROBE,
        key: 'quota',
        field: f.number({ min: 0, max: 1000, integer: true }),
        default: 10,
        labelKey: 'tset:isolation.quota',
      }),
    ]),
  );
}

export const procedures: ProcedureInputs = {
  'settings.module.get': { input: () => ({ module: ISOLATION_PROBE }), swap: {} },
  'settings.module.list': { input: () => undefined, swap: {} },
  // A's first value of `greeting` (no row yet), or the same row again after a reset: version 1
  // exists only if a set came first, and then this reset clears it.
  'settings.module.reset': {
    input: () => ({ module: ISOLATION_PROBE, key: 'greeting', expectedVersion: 1 }),
    swap: {},
  },
  'settings.module.set': {
    input: (t) => ({
      module: ISOLATION_PROBE,
      key: 'greeting',
      value: `${t.subdomain} greeting`,
      expectedVersion: null,
    }),
    swap: {},
  },
};
