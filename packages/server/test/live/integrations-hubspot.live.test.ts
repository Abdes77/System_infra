// Creates or updates one HubSpot contact with a `+test` address through the gate and reads it
// back. Run with `LIVE_HUBSPOT_TOKEN=<private app token> pnpm test:live integrations-hubspot`
// (a HubSpot developer test account; docs/HUMAN_TODO.md section 9); skipped without it.
import { writeSync } from 'node:fs';
import type { JsonObject } from '@erp/config';
import { egressFromEnv } from '@erp/egress';
import { describe, expect, it } from 'vitest';
import { getConnector, HUBSPOT_HOST, policyFor } from '../../src/connectors/index.ts';

const token = process.env.LIVE_HUBSPOT_TOKEN;
if (!token) {
  writeSync(
    2,
    'live integrations-hubspot: skipped, LIVE_HUBSPOT_TOKEN is not set (docs/HUMAN_TODO.md section 9)\n',
  );
}

const EMAIL = 'erp-live-check+test@example.com';

const parse = (body: Uint8Array): Record<string, unknown> =>
  JSON.parse(Buffer.from(body).toString('utf8') || '{}') as Record<string, unknown>;

describe.skipIf(!token)('live integrations-hubspot', () => {
  it('creates or updates one contact and reads it back', async () => {
    const def = getConnector('hubspot');
    if (!def) throw new Error('hubspot connector missing');
    const gate = egressFromEnv();
    const secrets = { token: token as string };
    const call = async (operation: string, input: JsonObject) => {
      const op = def.operations.find((o) => o.key === operation);
      if (!op) throw new Error(`${operation} missing`);
      const { policy, ...req } = op.build({ host: HUBSPOT_HOST, settings: {} }, input);
      const res = await gate.request({ ...req, secrets }, { ...policy, ...policyFor(def, {}) });
      return { res, output: op.read(res) };
    };

    const account = await call('account', {});
    expect(account.res.status).toBe(200);
    expect(account.output.id).toMatch(/^\d+$/);

    const stamp = new Date().toISOString();
    const properties = { email: EMAIL, firstname: 'Live check', lastname: stamp };
    const found = await call('search_contacts', { property: 'email', value: EMAIL });
    expect(found.res.status).toBe(200);
    const ids = found.output.ids as string[];
    const written =
      ids[0] === undefined
        ? await call('create_contact', { properties })
        : await call('update_contact', { id: ids[0], properties });
    expect([200, 201]).toContain(written.res.status);
    const id = written.output.id;
    expect(id).toMatch(/^\d+$/);

    // Read back by id (the search index of HubSpot lags behind a write by a few seconds).
    const read = await gate.request(
      {
        method: 'GET',
        url: `https://${HUBSPOT_HOST}/crm/v3/objects/contacts/${encodeURIComponent(String(id))}?properties=email,lastname`,
        headers: { authorization: 'Bearer {{secret:token}}' },
        secrets,
      },
      policyFor(def, {}),
    );
    expect(read.status).toBe(200);
    const props = parse(read.body).properties as Record<string, string>;
    expect(props.email).toBe(EMAIL);
    expect(props.lastname).toBe(stamp);
  });
});
