// The live check of the Meta connectors (step TINB2S03; docs/design/part-36.md D7): runs
// `account_check` and `templates_list` of `whatsapp_cloud` with a real token through the real
// gate (the token injected by the gate into the `authorization` header only). Run with
// `pnpm test:live inbox-meta`; skipped without META_LIVE_ACCESS_TOKEN, META_LIVE_PHONE_NUMBER_ID
// and META_LIVE_BUSINESS_ACCOUNT_ID (and unless ERP_LIVE=1, which `pnpm test:live` sets).
import { writeSync } from 'node:fs';
import type { JsonObject } from '@erp/config';
import { egressFromEnv } from '@erp/egress';
import { describe, expect, it } from 'vitest';
import { policyFor, settingIssues, whatsappCloud } from '../../src/connectors/index.ts';

const token = process.env.META_LIVE_ACCESS_TOKEN?.trim() ?? '';
const phoneNumberId = process.env.META_LIVE_PHONE_NUMBER_ID?.trim() ?? '';
const businessAccountId = process.env.META_LIVE_BUSINESS_ACCOUNT_ID?.trim() ?? '';
const ready =
  process.env.ERP_LIVE === '1' && token !== '' && phoneNumberId !== '' && businessAccountId !== '';

// Vitest drops console output of a file whose tests are all skipped, so the line goes to fd 1.
if (!ready) writeSync(1, 'live inbox-meta: skipped\n');

const settings = { phoneNumberId, businessAccountId };

/** One operation of `whatsapp_cloud` through the real gate, as `callConnector` sends it. */
async function run(operation: string, input: JsonObject) {
  const op = whatsappCloud.operations.find((o) => o.key === operation);
  if (!op) throw new Error(`no operation ${operation}`);
  const { policy: extra, ...req } = op.build({ host: '', settings }, input);
  const secrets = {
    accessToken: token,
    ...(whatsappCloud.deriveSecrets?.({ accessToken: token }) ?? {}),
  };
  const bounds = policyFor(whatsappCloud, settings);
  const res = await egressFromEnv().request(
    { ...req, secrets },
    { ...extra, hosts: bounds.hosts, ports: bounds.ports },
  );
  expect(JSON.stringify(res.call)).not.toContain(token);
  return { res, op };
}

describe.skipIf(!ready)('live inbox-meta', () => {
  it('reads the business account’s numbers with the token, and the number is one of them', async () => {
    expect(settingIssues(whatsappCloud, settings)).toEqual([]);
    const { res, op } = await run('account_check', {});
    expect(res.status, JSON.stringify(op.readError?.(res))).toBe(200);
    const output = op.read(res) as { phoneNumbers: { id: string }[] };
    expect(output.phoneNumbers.map((n) => n.id)).toContain(phoneNumberId);
  });

  it('lists the first page of message templates', async () => {
    const { res, op } = await run('templates_list', {});
    expect(res.status, JSON.stringify(op.readError?.(res))).toBe(200);
    const output = op.read(res) as { templates: unknown[]; after: string | null };
    expect(Array.isArray(output.templates)).toBe(true);
  });
});
