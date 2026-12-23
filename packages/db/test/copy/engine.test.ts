// The copy engine as a whole (docs/design/part-30.md 2.19 to 2.21), on two databases: the bulk copy,
// writes of the tenant through the product's own paths, the rounds and the final one. Then the
// verification finds nothing to repair, but for the changes no round can see, which it repairs.
import { beforeAll, describe, expect, it } from 'vitest';
import {
  createRecordStore,
  type RecordRow,
  type RecordStore,
  type RecordTypeDef,
} from '../../../records/src/index.ts';
import { systemPolicy } from '../../../records/src/system.ts';
import { sampleSchema } from '../../../records/src/testing.ts';
import type { Actor, Row } from '../../src/contract.ts';
import { copyTenant } from '../../src/copy/bulk.ts';
import { catchUpRound, enough, readHorizon } from '../../src/copy/catchup.ts';
import type { TableName } from '../../src/copy/policies.ts';
import { writeTenant } from '../../src/copy/session.ts';
import { tenantSums, verifyAndRepair } from '../../src/copy/verify.ts';
import { newId } from '../../src/id.ts';
import { tenantDbFor } from '../../src/tenant-db.ts';
import { newTenantId } from '../../src/testing.ts';
import { commitChange } from '../../src/write-path.ts';
import {
  addRows,
  COPIED_TABLES,
  copyPair,
  FAST,
  horizonPassed,
  newRow,
  registerTenant,
  rowsByTable,
  sameTenant,
  seedEveryTable,
} from './kit.ts';

const pair = copyPair('engine');
const ACTOR: Actor = { userId: newId(), staffId: null, requestId: 'test.engine' };
const sample = sampleSchema();
const type = sample.types.find((t) => t.storage === 'json') as RecordTypeDef;
const TEXT = type.fields.find((f) => f.key === 'text')?.id as string;

describe('a tenant that works while it is copied', () => {
  const [tenantId, atSource, atTarget] = [newTenantId(), newTenantId(), newTenantId()];
  /** Rows with a time of long ago, which no round reads again. */
  const [gone, unread, late] = ['tenant.activity', 'tenant.notifications', 'tenant.activity'].map(
    (name) => ({ ...newRow(name as TableName, tenantId), id: `00000000-${newId().slice(9)}` }),
  ) as [Row, Row, Row];
  let store: RecordStore;
  let records: RecordRow[];
  let from: bigint;
  let roundStart: number;
  let neighbours: Awaited<ReturnType<typeof sumsOfNeighbours>>;

  const sumsOfNeighbours = async () => [
    await tenantSums(pair.source, atSource),
    await tenantSums(pair.target, atTarget),
  ];
  const round = async (final: boolean) => {
    const options = { ...pair, tenantId, from, roundStart, final, throttle: FAST };
    const result = await catchUpRound(options);
    [from, roundStart] = [result.next, result.startedAt];
    return result;
  };
  const create = async (text: string) =>
    void records.push(await store.create(type.id, { values: { [TEXT]: text } }));
  const update = async (at: number, text: string) => {
    const { id, version } = records[at] as RecordRow;
    records[at] = await store.update(type.id, id, {
      expectedVersion: version,
      values: { [TEXT]: text },
    });
  };
  const setLimit = (days: number) =>
    commitChange(tenantDbFor(tenantId, 'client', pair.source.db.env), {
      actor: ACTOR,
      action: 'settings.set',
      object: { kind: 'test', id: newId() },
      authorize: async () => {},
      validate: async () => {},
      apply: (tx) =>
        tx.query('update tenant.offline_settings set max_days = $2 where tenant_id = $1::uuid', [
          tenantId,
          days,
        ]),
      audit: () => ({}),
      events: () => [{ topic: 'test.changed', payload: {} }],
    });
  const verify = (rounds?: number) =>
    verifyAndRepair({ ...pair, tenantId, rounds, throttle: FAST });
  const nothing = { ok: true, rounds: 0, repaired: [], differing: [] };

  beforeAll(async () => {
    registerTenant(pair.source, tenantId);
    store = createRecordStore({
      db: tenantDbFor(tenantId, 'client', pair.source.db.env),
      schema: { types: [type] },
      policy: systemPolicy(),
      actor: ACTOR,
    });
    await seedEveryTable(pair.source.lane, tenantId);
    await seedEveryTable(pair.source.lane, atSource);
    await seedEveryTable(pair.target.lane, atTarget);
    await addRows(pair.source, 'tenant.activity', [gone]);
    await addRows(pair.source, 'tenant.notifications', [
      { ...unread, read_at: '2026-01-02T03:04:05Z' },
    ]);
    records = [];
    for (let n = 0; n < 5; n++) await create(`record ${n}`);
    neighbours = await sumsOfNeighbours();

    await horizonPassed(pair.source.lane);
    from = await readHorizon(pair.source.lane);
    roundStart = Date.now();
    await copyTenant({ ...pair, tenantId, throttle: FAST, save: async () => {} });

    await create('made after the copy');
    await update(0, 'changed after the copy');
    await setLimit(5);
    await horizonPassed(pair.source.lane);
  }, 60_000);

  it('is the same on both sides after the rounds, with nothing to repair', async () => {
    const online = await round(false);
    expect(online.recordIds).toBe(2);
    expect(enough(online)).toBe(true);

    const removed = records[1] as RecordRow;
    await store.remove(type.id, removed.id, { expectedVersion: removed.version });
    await update(2, 'changed after the first round');
    await setLimit(6);
    expect((await round(true)).recordIds).toBeGreaterThanOrEqual(2);

    expect(await verify()).toEqual(nothing);
    expect(Object.keys(await sameTenant(pair.source, pair.target, tenantId))).toEqual(
      COPIED_TABLES,
    );
    expect(await tenantSums(pair.target, tenantId)).toEqual(
      await tenantSums(pair.source, tenantId),
    );
  });

  it('is repaired where no round sees a change, and only there', async () => {
    await writeTenant(pair.source.lane, tenantId, async (tx) => {
      await tx.query('delete from tenant.activity where id = $1::uuid', [gone.id]);
      await tx.query('update tenant.notifications set read_at = null where id = $1::uuid', [
        unread.id,
      ]);
    });
    // A row of a transaction that stayed open for longer than the rounds look back.
    await addRows(pair.source, 'tenant.activity', [late]);
    await update(3, 'changed before the last round');
    await round(true);

    const before = await rowsByTable(pair.source, tenantId);
    const result = await verify(1);
    expect(result).toMatchObject({ ok: true, rounds: 1, differing: [] });
    expect(result.repaired.map(({ table }) => table).sort()).toEqual([
      'tenant.activity',
      'tenant.notifications',
    ]);
    expect(await verify()).toEqual(nothing);
    await sameTenant(pair.source, pair.target, tenantId);
    expect(await rowsByTable(pair.source, tenantId)).toEqual(before);
  });

  it('left the neighbours as they were', async () => {
    expect(await sumsOfNeighbours()).toEqual(neighbours);
    for (const [side, id] of [
      [pair.target, atSource],
      [pair.source, atTarget],
    ] as const) {
      const rows = Object.values(await tenantSums(side, id)).map((sum) => sum.rows);
      expect(Math.max(...rows)).toBe(0);
    }
  });
});
