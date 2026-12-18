// Creates or updates one GoHighLevel contact with a `+test` address through the gate and reads it
// back. Run with `LIVE_GOHIGHLEVEL_TOKEN=<private integration token>
// LIVE_GOHIGHLEVEL_LOCATION_ID=<location id> pnpm test:live integrations-gohighlevel` (a
// GoHighLevel sandbox location; docs/HUMAN_TODO.md section 9); skipped without them.
import { writeSync } from 'node:fs';
import type { JsonObject } from '@erp/config';
import { egressFromEnv } from '@erp/egress';
import { describe, expect, it } from 'vitest';
import {
  GHL_API_VERSION,
  GOHIGHLEVEL_HOST,
  getConnector,
  policyFor,
} from '../../src/connectors/index.ts';

const token = process.env.LIVE_GOHIGHLEVEL_TOKEN;
const locationId = process.env.LIVE_GOHIGHLEVEL_LOCATION_ID;
const ready = Boolean(token) && Boolean(locationId);
if (!ready) {
  writeSync(
    2,
    'live integrations-gohighlevel: skipped, LIVE_GOHIGHLEVEL_TOKEN or LIVE_GOHIGHLEVEL_LOCATION_ID is not set (docs/HUMAN_TODO.md section 9)\n',
  );
}

const EMAIL = 'erp-live-check+test@example.com';

const parse = (body: Uint8Array): Record<string, unknown> =>
  JSON.parse(Buffer.from(body).toString('utf8') || '{}') as Record<string, unknown>;

describe.skipIf(!ready)('live integrations-gohighlevel', () => {
  it('reads the location, upserts one contact and reads it back', async () => {
    const def = getConnector('gohighlevel');
    if (!def) throw new Error('gohighlevel connector missing');
    const gate = egressFromEnv();
    const secrets = { token: token as string };
    const settings: JsonObject = { locationId: locationId as string };
    const call = async (operation: string, input: JsonObject) => {
      const op = def.operations.find((o) => o.key === operation);
      if (!op) throw new Error(`${operation} missing`);
      const { policy, ...req } = op.build({ host: GOHIGHLEVEL_HOST, settings }, input);
      const res = await gate.request(
        { ...req, secrets },
        { ...policy, ...policyFor(def, settings) },
      );
      return { res, output: op.read(res) };
    };

    const location = await call('location', {});
    expect(location.res.status).toBe(200);
    expect(location.output.id).toBe(locationId);

    const stamp = new Date().toISOString();
    const upserted = await call('upsert_contact', {
      fields: { email: EMAIL, firstName: 'Live check', lastName: stamp },
    });
    expect([200, 201]).toContain(upserted.res.status);
    const id = upserted.output.id;
    expect(typeof id).toBe('string');

    // Read back by id.
    const read = await gate.request(
      {
        method: 'GET',
        url: `https://${GOHIGHLEVEL_HOST}/contacts/${encodeURIComponent(String(id))}`,
        headers: { authorization: 'Bearer {{secret:token}}', version: GHL_API_VERSION },
        secrets,
      },
      policyFor(def, settings),
    );
    expect(read.status).toBe(200);
    const contact = parse(read.body).contact as Record<string, unknown> | undefined;
    expect(contact?.email).toBe(EMAIL);
    expect(contact?.lastName).toBe(stamp);
  });
});
