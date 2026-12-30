// The time of a posting (step T15IS07, Q15.65; KI1 of design part 15, section 9, logged as KINV1):
// an invoice of 50 lines with two rates, posted through the procedure, one after another.
//   - With `ERP_KINV=1`: 100 postings; the last line printed is `KINV1 p95=<ms> max=<ms> n=100`. The
//     target is a p95 of at most 800 ms. It is reported, never asserted.
//   - Without it (`pnpm verify`): 3 postings and no word on the time, which says nothing there.
import { newId } from '@erp/db/id';
import { beforeAll, describe, expect, it } from 'vitest';
import { testApp } from '../../src/testing.ts';
import {
  type DocumentMaker,
  documentMaker,
  type InvoicingWorkspace,
  invoicingWorkspace,
  memberOf,
  postByCall,
  sql,
  storedInvoice,
  TYPES,
  templateRole,
} from './support.ts';

const LINES = 50;

let w: InvoicingWorkspace;
let to: DocumentMaker;
let tenantId = '';
let seller = '';

beforeAll(async () => {
  w = await invoicingWorkspace();
  tenantId = w.ws.tenantId;
  to = documentMaker(w, await memberOf(w, templateRole('admin')));
  seller = await to.sweden();
}, 120_000);

/** A draft of 50 lines of 100.00 SEK, planted in one statement; every second one has 12 %. */
async function draft(): Promise<string> {
  const { id } = await to.draft({ legal_entity: seller, buyer_name: 'Kim Berg' }, []);
  await sql(
    tenantId,
    `insert into tenant.rt_invoice_line
       (tenant_id, id, type_id, invoice_id, position, description, quantity, unit_price,
        unit_price_currency, tax_code)
     select $1::uuid, gen_random_uuid(), $2::uuid, $3::uuid, n, 'Line ' || n, 1, 10000, 'SEK',
            case n % 2 when 0 then 'S25' else 'S12' end
       from generate_series(1, $4::int) n`,
    [tenantId, TYPES.line, id, LINES],
    true,
  );
  return id;
}

/** Posts `n` invoices one after another; the milliseconds of each call. */
async function measure(n: number): Promise<number[]> {
  const client = testApp().as(w.ws.members.admin.session, w.ws.host);
  const times: number[] = [];
  const timed = {
    call: async (path: string, input: unknown) => {
      const from = performance.now();
      const answer = await client.call(path, input);
      times.push(performance.now() - from);
      return answer;
    },
  };
  for (let i = 0; i < n; i += 1) {
    const id = await draft();
    const { version } = await storedInvoice(tenantId, id);
    const input = { id, commandId: newId(), expectedVersion: Number(version) };
    const answer = await postByCall(tenantId, timed, input);
    expect(answer.status, JSON.stringify(answer.data)).toBe(200);
    // 25 lines at 25 % and 25 at 12 %.
    expect(await storedInvoice(tenantId, id)).toMatchObject({
      status: 'posted',
      net_total: 500_000,
      tax_total: 92_500,
      total: 592_500,
    });
  }
  return times;
}

/** The value at fraction `p` of the sorted list (nearest rank). */
function percentile(values: number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(1, Math.ceil(p * sorted.length)) - 1] as number;
}

describe('KINV1: posting an invoice of 50 lines', () => {
  it.runIf(process.env.ERP_KINV !== '1')(
    'three are posted, with the right totals',
    async () => {
      expect(await measure(3)).toHaveLength(3);
    },
    30_000,
  );

  it.runIf(process.env.ERP_KINV === '1')(
    '100 are posted and timed',
    async () => {
      const times = await measure(100);
      expect(times).toHaveLength(100);
      const p95 = Math.round(percentile(times, 0.95));
      process.stdout.write(`KINV1 p95=${p95} max=${Math.round(Math.max(...times))} n=100\n`);
    },
    600_000,
  );
});
