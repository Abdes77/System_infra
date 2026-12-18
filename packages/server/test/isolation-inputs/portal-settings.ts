// Isolation inputs of `portalSettings.*` (T20AS11): neither procedure takes an id, so both are the
// valid call as A's owner and answer nothing of B (B's portal settings row carries B's sentinel in
// its title). `set` carries the version A's row has: `prepare` reads it again through
// `portalSettings.get` before each call (`portalSettingsVersion`, 1 as the world seeds it), and
// keeps A's portal on, so a later procedure still finds it enabled.
import type { ProcedureInputs } from './types.ts';

export const procedures: ProcedureInputs = {
  'portalSettings.get': { input: () => undefined, swap: {} },
  'portalSettings.set': {
    input: (t) => ({
      enabled: true,
      title: { en: `${t.subdomain} portal` },
      sessionHours: 12,
      rememberDays: 30,
      version: t.portalSettingsVersion,
    }),
    swap: {},
    prepare: async (call, t) => {
      const res = (await call('portalSettings.get')) as {
        status: number;
        data?: { version?: unknown };
      };
      if (res.status !== 200 || typeof res.data?.version !== 'number') {
        throw new Error(`portalSettings.get answered ${res.status} while preparing the set`);
      }
      t.portalSettingsVersion = res.data.version;
    },
  },
};
