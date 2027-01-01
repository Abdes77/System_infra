// What the browsers of a workspace keep between visits (`tenant.device_settings`), bound to the module's
// own two procedures (design part 60, 4.6). The table has no version: the last save wins.
import { defineBoundModule, defineSetting, f } from '@erp/settings-registry';

const MODULE = 'device';

export const deviceSettings = defineBoundModule(
  MODULE,
  {
    page: '/settings/device',
    read: {
      procedure: 'device.settingsGet',
      pick: (answer) => ({ values: { mode: (answer as { mode: unknown }).mode }, version: null }),
    },
    write: {
      procedure: 'device.settingsSet',
      // The procedure takes what it answers, so what a newer server added goes back with it.
      input: ({ mode }, _version, _params, answer) => ({ ...(answer as object), mode }),
      paths: { mode: 'mode' },
    },
  },
  [
    defineSetting({
      module: MODULE,
      key: 'mode',
      field: f.choice([
        { value: 'device', labelKey: 'device:copy' },
        { value: 'memory', labelKey: 'device:nothing' },
      ]),
      default: 'device',
      scopes: ['tenant'],
      tenantEditable: true,
      labelKey: 'device:choices',
      helpKey: 'device:intro',
    }),
  ],
);
