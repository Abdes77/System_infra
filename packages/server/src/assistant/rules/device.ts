// The rows of `device` (packages/api-contract/src/contract/device.ts).
import { defineRules } from './registry.ts';

defineRules('device', {
  open: {
    class: 'never',
    why: 'It returns a key of the device.',
    page: '/settings/device',
  },
  settingsGet: {
    class: 'never',
    why: 'It is about what browsers keep on a device, shown on the device settings page.',
    page: '/settings/device',
  },
  settingsSet: {
    class: 'never',
    why: 'It decides what browsers keep on a device, set on the device settings page.',
    page: '/settings/device',
  },
});
