// The values of Q41.1005. `maxResults` is measured against the largest body the gate
// sends: `test/max-results.test.ts` holds it.
import type { AdsWire } from './wire.ts';

export const constants = {
  platform: 'linkedin',
  apiVersion: '202611',
  apiVersionSunset: '2027-11-16',
  hosts: ['api.linkedin.com', 'www.linkedin.com'],
  mediaBy: 'uploadUrl',
  maxResults: 300,
} satisfies Partial<AdsWire>;
