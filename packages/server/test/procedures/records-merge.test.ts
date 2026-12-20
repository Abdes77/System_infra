// Merging of concurrent saves over the API (step T03S04; docs/contracts/records.md §6.9, §6.11,
// permissions.md §4.4; design part 03, D5): `records.update` with an older `expectedVersion` is
// merged when no field clashes, otherwise CONFLICT carries `current` and `fields`, the clashing
// field ids the caller sent. The tenant is the CRM template with the role `limited`, which never
// sees the amount of a deal.
import { beforeAll, describe, expect, it } from 'vitest';
import { testApp } from '../../src/testing.ts';
import {
  AMOUNT,
  answer,
  crmWorkspace,
  DEAL,
  type Member,
  NAME,
  PROBABILITY,
  STAGE,
  type Workspace,
} from './support.ts';

interface Row {
  id: string;
  version: number;
  values: Record<string, unknown>;
}
interface Failure {
  code: string;
  data?: { current?: Row; fields?: string[]; reason?: string };
}

const app = testApp();
let ws: Workspace;
const as = (m: Member) => app.as(m.session, ws.host);
const money = (amount: number) => ({ amount, currency: 'EUR' });

beforeAll(async () => {
  ws = await crmWorkspace();
});

const create = async (name: string, amount: number) => {
  const res = await answer<Row>(
    as(ws.members.admin).call('records.create', {
      typeId: DEAL,
      values: { [NAME]: name, [STAGE]: 'lead', [AMOUNT]: money(amount) },
    }),
  );
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data;
};
const update = <T>(m: Member, id: string, expectedVersion: number, values: object) =>
  answer<T>(as(m).call('records.update', { typeId: DEAL, id, expectedVersion, values }));

describe('records.update with an older expectedVersion', () => {
  it('merges a save that shares no field with the saves since', async () => {
    const row = await create('Merge me', 1000);
    const first = await update<Row>(ws.members.admin, row.id, 1, { [NAME]: 'Renamed' });
    expect(first.status).toBe(200);
    const merged = await update<Row>(ws.members.admin, row.id, 1, { [PROBABILITY]: 40 });
    expect(merged.status, JSON.stringify(merged.data)).toBe(200);
    expect(merged.data.version).toBe(3);
    expect(merged.data.values).toMatchObject({ [NAME]: 'Renamed', [PROBABILITY]: 40 });
  });

  it('refuses a clash with CONFLICT carrying current and the sorted clashing fields', async () => {
    const row = await create('Clash', 2000);
    await update<Row>(ws.members.admin, row.id, 1, { [NAME]: 'Theirs', [PROBABILITY]: 10 });
    const stale = await update<Failure>(ws.members.admin, row.id, 1, {
      [PROBABILITY]: 20,
      [NAME]: 'Mine',
      [STAGE]: 'lead',
    });
    expect(stale.status).toBe(409);
    expect(stale.data.code).toBe('CONFLICT');
    expect(stale.data.data?.fields).toEqual([NAME, PROBABILITY].sort());
    expect(stale.data.data?.current).toMatchObject({ id: row.id, version: 2 });
    expect(stale.data.data?.current?.values[NAME]).toBe('Theirs');
  });

  it('a CONFLICT without a clash (version ahead) carries no fields', async () => {
    const row = await create('Ahead', 3000);
    const ahead = await update<Failure>(ws.members.admin, row.id, 5, { [NAME]: 'Later' });
    expect(ahead.status).toBe(409);
    expect(ahead.data.data?.current).toMatchObject({ id: row.id, version: 1 });
    expect(ahead.data.data && 'fields' in ahead.data.data).toBe(false);
  });

  it('never names or reveals a hidden field: the amount changed by another does not block', async () => {
    const row = await create('Hidden', 987654);
    await update<Row>(ws.members.admin, row.id, 1, { [AMOUNT]: money(123456), [NAME]: 'Other' });
    const limited = ws.members.limited;
    // The amount is sent too; it is dropped for `limited`, so it neither clashes nor is written.
    const merged = await update<Row>(limited, row.id, 1, {
      [PROBABILITY]: 30,
      [AMOUNT]: money(1),
    });
    expect(merged.status, JSON.stringify(merged.data)).toBe(200);
    expect(merged.data.version).toBe(3);
    expect(AMOUNT in merged.data.values).toBe(false);
    const clash = await update<Failure>(limited, row.id, 1, {
      [NAME]: 'Mine',
      [AMOUNT]: money(2),
    });
    expect(clash.status).toBe(409);
    expect(clash.data.data?.fields).toEqual([NAME]);
    expect(JSON.stringify(clash.data)).not.toContain(AMOUNT);
    expect(JSON.stringify(clash.data)).not.toContain('123456');
    const asAdmin = await answer<Row>(
      as(ws.members.admin).call('records.get', { typeId: DEAL, id: row.id }),
    );
    expect(asAdmin.data.values[AMOUNT]).toEqual(money(123456));
  });
});
