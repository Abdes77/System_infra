// The tag `financial` on the amounts of invoices and products, on a device (step T15IS17; the rules
// are `docs/contracts/permissions.md` 5.3 and 5.6): `device.open` and `offline.check` name every one of
// them as a field that stays off the device, for an admin too, and the browser stores no row with one.
// The tags themselves are judged in `packages/config/test/templates/crm-financial-tags.test.ts`, and
// what a role that hides by them gets in `packages/permissions/test/matrix/part-15-invoicing.test.ts`.
import { setUserRoles } from '@erp/permissions/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { stripRow } from '../../../runtime/src/device/persist.ts';
import { testApp } from '../../src/testing.ts';
import { grantOffline, rpc, seedDevice } from '../offline/support.ts';
import {
  type DocumentMaker,
  documentMaker,
  fieldId,
  type InvoicingWorkspace,
  invoicingWorkspace,
  memberOf,
  post,
  SEK,
  storedRows,
  TYPES,
  templateRole,
} from './support.ts';

const AMOUNTS = {
  invoice: [
    ...['net_total', 'tax_total', 'total', 'net_total_base', 'tax_total_base', 'total_base'],
    ...['paid_amount', 'credited_amount', 'open_amount'],
  ],
  line: ['unit_price', 'net_amount', 'net_base'],
  tax: ['taxable', 'tax', 'taxable_base', 'tax_base'],
  product: ['unit_price'],
} as const;
type Tagged = keyof typeof AMOUNTS;
const TAGGED = Object.keys(AMOUNTS) as Tagged[];
/** Digits of no id, version or date, in every amount of the documents below. */
const PRICE = 7_654_321;

interface Row {
  id: string;
  version: number;
  typeId: string;
  values: Record<string, unknown>;
}
interface Named {
  types: { typeId: string; offDevice: string[] }[];
}

const app = testApp();
let w: InvoicingWorkspace;
let to: DocumentMaker;
/** One record of each of the four types. */
let ids: Record<Tagged, string>;

const call = async <T>(procedure: string, input: unknown): Promise<T> => {
  const { session } = w.ws.members.admin;
  const { status, data } = await rpc<T>(app, session, w.ws.host, procedure, input);
  expect(status, `${procedure} ${JSON.stringify(data)}`).toBe(200);
  return data;
};
const offDeviceOf = ({ types }: Named, type: Tagged) =>
  types.find(({ typeId }) => typeId === TYPES[type])?.offDevice ?? [];

beforeAll(async () => {
  w = await invoicingWorkspace();
  const admin = await memberOf(w, templateRole('admin'));
  to = documentMaker(w, admin);
  await grantOffline(w.ws.tenantId);
  await setUserRoles(w.ws.db, w.ctx.actor, w.ws.members.admin.userId, [templateRole('admin').id]);
  await call('offline.settingsSet', { allowed: true, maxDays: 3, roleIds: null });
  const product = await to.product({ unit_price: SEK(PRICE) });
  const { id } = await to.draft({ legal_entity: await to.sweden(), buyer_name: 'Kim Berg' }, [
    { product, unit_price: SEK(PRICE) },
  ]);
  expect((await post(admin, { id })).refused).toBeNull();
  const rowOf = async (table: Parameters<typeof storedRows>[1]) =>
    (await storedRows(w.ws.tenantId, table, id))[0]?.id ?? '';
  const [line, tax] = [await rowOf('rt_invoice_line'), await rowOf('rt_invoice_tax')];
  ids = { invoice: id, line, tax, product };
}, 120_000);

describe('the amounts on a device', () => {
  it('are named by device.open and offline.check as fields that stay off it, for an admin too', async () => {
    const opened = await call<Named>('device.open', { storeId: null, index: null });
    const deviceId = await seedDevice(w.ws, w.ws.members.admin.userId);
    const items = TAGGED.map((type) => ({ typeId: TYPES[type], id: ids[type], version: 0 }));
    const checked = await call<Named>('offline.check', { deviceId, items });
    for (const answer of [opened, checked]) {
      for (const type of TAGGED) {
        const amounts = AMOUNTS[type].map((key) => fieldId(type, key));
        expect(offDeviceOf(answer, type), type).toEqual(expect.arrayContaining(amounts));
      }
    }
  });

  it('are in no stored row: the browser takes them out, and leaves the rest', async () => {
    const opened = await call<Named>('device.open', { storeId: null, index: null });
    for (const type of TAGGED) {
      const row = await call<Row>('records.get', { typeId: TYPES[type], id: ids[type] });
      const amounts = AMOUNTS[type].map((key) => fieldId(type, key));
      // The control: the admin sees them while there is a connection.
      expect(Object.keys(row.values), type).toEqual(expect.arrayContaining(amounts));
      const { values } = stripRow(row, offDeviceOf(opened, type)) as Row;
      for (const field of amounts) expect(values, type).not.toHaveProperty(field);
      const kept = Object.entries(row.values).filter(([field]) => !amounts.includes(field));
      expect(values).toEqual(Object.fromEntries(kept));
      expect(kept.length).toBeGreaterThan(0);
    }
  });
});
