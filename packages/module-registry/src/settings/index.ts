// The modules that keep their settings in a table of their own (design part 60, D9 and 4.6): one file
// per module beside this one and one line each here. They stand in this package and not beside the
// other settings in packages/server, because a browser runs their `pick` and `input`. The entry is
// `@erp/module-registry/settings`; names and rights alone stand in the catalogue.
import { type BoundModule, defineBoundList } from '@erp/settings-registry';
import { deviceSettings } from './device.ts';
import { emailSettings } from './email.ts';
import { scheduleSettings } from './schedule.ts';

export const BOUND_SETTINGS: readonly BoundModule[] = defineBoundList([
  deviceSettings,
  emailSettings,
  scheduleSettings,
]);
