// Asks Storecove's sandbox: looks up one participant and the status of an unknown id. Run with
// `STORECOVE_API_KEY=<sandbox key> pnpm test:live einvoice`; skipped unless ERP_LIVE=1 and
// STORECOVE_API_KEY is set. It never registers a sender and never sends.
import { describe, expect, it } from 'vitest';
import { type EInvoiceAdapter, einvoiceAdapter } from '../../src/adapters/einvoice.ts';

const live = process.env.ERP_LIVE === '1' && (process.env.STORECOVE_API_KEY ?? '') !== '';

describe.skipIf(!live)('live Storecove', () => {
  const adapter = (): EInvoiceAdapter =>
    einvoiceAdapter({ ...process.env, EINVOICE_SOURCE: 'storecove' }) as EInvoiceAdapter;
  const participant = (process.env.EINVOICE_LIVE_PARTICIPANT ?? '').trim();

  it.skipIf(participant === '')(
    'looks up a participant',
    async () => {
      const r = await adapter().lookup(participant);
      expect(typeof r.reachable).toBe('boolean');
      expect(Array.isArray(r.documentTypes)).toBe(true);
    },
    60_000,
  );

  it('reports an unknown id as not found', async () => {
    await expect(adapter().status('00000000-0000-0000-0000-000000000000')).rejects.toMatchObject({
      code: 'not_found',
    });
  }, 60_000);
});
