// Creates or updates one Housecall Pro customer with a `+test` address through the gate and reads
// it back. Run with `LIVE_HOUSECALL_PRO_API_KEY=<API key> pnpm test:live
// integrations-housecall-pro` (a Housecall Pro company on the MAX plan with API access;
// docs/HUMAN_TODO.md section 9); skipped without it.
import { writeSync } from 'node:fs';
import type { JsonObject } from '@erp/config';
import { egressFromEnv } from '@erp/egress';
import { describe, expect, it } from 'vitest';
import { getConnector, HOUSECALL_PRO_HOST, policyFor } from '../../src/connectors/index.ts';

const apiKey = process.env.LIVE_HOUSECALL_PRO_API_KEY;
const ready = Boolean(apiKey);
if (!ready) {
  writeSync(
    2,
    'live integrations-housecall-pro: skipped, LIVE_HOUSECALL_PRO_API_KEY is not set (docs/HUMAN_TODO.md section 9)\n',
  );
}

const EMAIL = 'erp-live-check+test@example.com';

const parse = (body: Uint8Array): Record<string, unknown> =>
  JSON.parse(Buffer.from(body).toString('utf8') || '{}') as Record<string, unknown>;

describe.skipIf(!ready)('live integrations-housecall-pro', () => {
  it('reads the company, finds or creates one customer and reads it back', async () => {
    const def = getConnector('housecall_pro');
    if (!def) throw new Error('housecall_pro connector missing');
    const gate = egressFromEnv();
    const secrets = { apiKey: apiKey as string };
    const settings: JsonObject = {};
    const call = async (operation: string, input: JsonObject) => {
      const op = def.operations.find((o) => o.key === operation);
      if (!op) throw new Error(`${operation} missing`);
      const { policy, ...req } = op.build({ host: HOUSECALL_PRO_HOST, settings }, input);
      const res = await gate.request(
        { ...req, secrets },
        { ...policy, ...policyFor(def, settings) },
      );
      return { res, output: op.read(res) };
    };

    const company = await call('company', {});
    expect(company.res.status).toBe(200);

    const stamp = new Date().toISOString();
    const found = await call('search_customers', { value: EMAIL });
    expect(found.res.status).toBe(200);
    const hit = Array.isArray(found.output.customers)
      ? (found.output.customers as { id: string; email: string | null }[]).find(
          (c) => c.email?.toLowerCase() === EMAIL,
        )
      : undefined;
    const written = hit
      ? await call('update_customer', {
          id: hit.id,
          fields: { first_name: 'Live check', last_name: stamp },
        })
      : await call('create_customer', {
          fields: { first_name: 'Live check', last_name: stamp, email: EMAIL },
        });
    expect([200, 201]).toContain(written.res.status);
    const id = written.output.id;
    expect(typeof id).toBe('string');

    // Read back by id.
    const read = await gate.request(
      {
        method: 'GET',
        url: `https://${HOUSECALL_PRO_HOST}/customers/${encodeURIComponent(String(id))}`,
        headers: { authorization: 'Token {{secret:apiKey}}' },
        secrets,
      },
      policyFor(def, settings),
    );
    expect(read.status).toBe(200);
    const customer = parse(read.body);
    expect(String(customer.email).toLowerCase()).toBe(EMAIL);
    expect(customer.last_name).toBe(stamp);
  });
});
