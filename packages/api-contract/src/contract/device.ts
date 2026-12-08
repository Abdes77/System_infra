// `device`: the device copy (docs/design/part-13.md §4.1, F17). The tenant's own switch
// (`settingsGet`, `settingsSet`, grant `customize`) keeps nothing on its users' devices when set
// to `memory`. All of it needs the feature `device.copy`.
import { z } from 'zod';
import { procedure } from '../meta.ts';

const manage = { feature: 'device.copy', scope: 'tenant', grant: 'customize' } as const;

/** `device`: the browser may keep a sealed copy; `memory`: it keeps nothing between starts. */
export const deviceModeSchema = z.enum(['device', 'memory']);

const modeObject = z.object({ mode: deviceModeSchema });

export const device = {
  /** The tenant's setting; `device` while the tenant never set one. */
  settingsGet: procedure(manage).output(modeObject),
  /** Stores the tenant's setting; every call writes one audit row `device.settings_set`. */
  settingsSet: procedure(manage).input(modeObject).output(modeObject),
};
