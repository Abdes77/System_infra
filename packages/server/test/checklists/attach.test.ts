// Checklists on a second record (step TPREP1S06; docs/design/part-50.md 5.1; autobuild/SPEC.md
// Q50.106): what is attached and to how many, and the order of locks with real ones: inside a change
// that holds other rows, two at once in opposite order, and against a save of the same checklist.
import { AUDIT_LOG_SOURCE, type TenantWriteTx } from '@erp/db';
import { closeConnections } from '@erp/db/testing';
import { NotFoundError } from '@erp/records';
import { testRecordTable } from '@erp/records/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  accessTo,
  attachChecklists,
  lockChecklist,
  type Subject,
} from '../../src/checklists/index.ts';
import {
  FEATURES,
  issuesOf,
  rowsOf,
  type SaveOffice,
  saveAs,
  saveOffice,
  says,
} from './save-support.ts';
import {
  blockedBy,
  hangOn,
  inChange,
  newCar,
  newDeal,
  publishedTemplate,
  putInState,
  started,
  stored,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

let office: SaveOffice;
let templateId: string;
beforeAll(async () => {
  office = await saveOffice();
  templateId = await publishedTemplate(office);
}, 60_000);

/** A car with this many checklists, by their ids in order. */
async function carWith(count: number): Promise<{ car: Subject; ids: string[] }> {
  const { owner } = office.callers;
  const car = await newCar(owner);
  const ids: string[] = [];
  for (let n = 0; n < count; n += 1) ids.push(await started(owner, { templateId }, car));
  return { car, ids: ids.sort() };
}
const attach = (from: Subject, to: Subject) =>
  inChange(office.callers.owner, (change) => attachChecklists(change, { from, to }));
const on = async ({ typeId, id }: Subject): Promise<string[]> =>
  (
    await stored<{ id: string }>(
      office.tenantId,
      `select checklist_id::text as id from tenant.checklist_subjects
        where tenant_id = $1::uuid and type_id = $2::uuid and record_id = $3::uuid
        order by checklist_id`,
      [typeId, id],
    )
  ).map((row) => row.id);
/** Its one point is answered, as the test's own row. */
const answered = (id: string) =>
  stored(
    office.tenantId,
    `insert into tenant.checklist_answers
       (tenant_id, checklist_id, item_key, state, answered_at, version)
     values ($1::uuid, $2::uuid, 'damage', 'ok', now(), 1)`,
    [id],
  );
/** As a module holds the row of its record before it calls. */
const holdRecord = (tx: TenantWriteTx, id: string) =>
  tx.query(
    `select 1 from ${testRecordTable()} where tenant_id = $1::uuid and id = $2::uuid for update`,
    [tx.tenantId, id],
  );
/** Something two changes can wait for together. */
function gate() {
  let open = () => {};
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { open, opened };
}

describe('the checklists of one record on a second', () => {
  it('are all of them, whatever their state, once', async () => {
    const { owner, seller } = office.callers;
    const { car, ids } = await carWith(3);
    await putInState(office.tenantId, ids[0] as string, 'locked');
    const deal = await newDeal(owner);
    const [away, there] = await Promise.all([carWith(1), newDeal(owner)]);
    await hangOn(office.tenantId, ids[1] as string, deal);

    expect(await attach(car, deal)).toEqual({ count: 2 });
    expect(await on(deal)).toEqual(ids);
    expect(await on(car)).toEqual(ids);
    expect(await attach(car, deal)).toEqual({ count: 0 });
    // From a record without any there is nothing to do.
    expect(await attach(there, deal)).toEqual({ count: 0 });
    expect(await on(away.car)).toEqual(away.ids);

    // One row in the log for each that was attached, of ids alone.
    const audit = await stored<{ object: string; detail: unknown }>(
      office.tenantId,
      `select object_id as object, detail from ${AUDIT_LOG_SOURCE} a
        where tenant_id = $1::uuid and action = 'checklist.attach'
          and detail ->> 'recordId' = $2::text order by object_id`,
      [deal.id],
    );
    expect(audit).toEqual(
      [ids[0], ids[2]].map((id) => ({
        object: id,
        detail: { checklistId: id, typeId: deal.typeId, recordId: deal.id },
      })),
    );

    // Who reads the car alone learns that there is one more record, and not which.
    const { rights } = await accessTo(seller, ids[0] as string);
    expect(rights).toMatchObject({ subjects: [car], hiddenSubjects: 1 });
  });

  it('are at most on ten: the eleventh is refused and none is attached', async () => {
    const { owner } = office.callers;
    const { car, ids } = await carWith(2);
    const full = ids[1] as string;
    for (let n = 0; n < 9; n += 1) await hangOn(office.tenantId, full, await newDeal(owner));
    const deal = await newDeal(owner);
    const refused = [{ path: 'to', code: 'too_many_records' }];
    expect(await issuesOf(attach(car, deal))).toEqual(refused);
    expect(await on(deal)).toEqual([]);

    // A lock attaches the same way.
    await putInState(office.tenantId, full, 'complete');
    await answered(full);
    const lock = (by: Subject) =>
      inChange(owner, (change) =>
        lockChecklist({ ...change, features: FEATURES }, { id: full, by }),
      );
    expect(await issuesOf(lock(deal))).toEqual(refused);
    // One of the ten is no eleventh.
    expect(await lock(car)).toMatchObject({ version: expect.any(Number) });
  });

  it('are asked for with ids', async () => {
    const { car } = await carWith(1);
    await expect(attach(car, { typeId: car.typeId, id: 'x' })).rejects.toThrow(NotFoundError);
    await expect(attach({ typeId: 'x', id: car.id }, car)).rejects.toThrow(NotFoundError);
  });

  it('two at once count together: ten and not eleven', async () => {
    const { owner } = office.callers;
    const { car, ids } = await carWith(1);
    const [only] = ids as [string];
    for (let n = 0; n < 8; n += 1) await hangOn(office.tenantId, only, await newDeal(owner));
    const deals = [await newDeal(owner), await newDeal(owner)] as const;
    let second: Promise<unknown> | undefined;
    await inChange(owner, async (change) => {
      expect(await attachChecklists(change, { from: car, to: deals[0] })).toEqual({ count: 1 });
      second = attach(car, deals[1]);
      second.catch(() => {});
      await blockedBy(change.tx);
    });
    expect(await issuesOf(second as Promise<unknown>)).toEqual([
      { path: 'to', code: 'too_many_records' },
    ]);
  });
});

describe('the order of locks', () => {
  it('two changes that hold other rows attach in opposite order without a circle', async () => {
    const { owner } = office.callers;
    // Both have the same three checklists, on two records.
    const { car, ids } = await carWith(3);
    const deal = await newDeal(owner);
    await attach(car, deal);
    const targets = [await newDeal(owner), await newDeal(owner)] as const;
    const [first, second] = [gate(), gate()];
    const change = (
      own: { open: () => void },
      other: { opened: Promise<void> },
      from: Subject,
      to: Subject,
    ) =>
      inChange(owner, async (c) => {
        // The row of its own record is held already when the other change has its own too.
        await holdRecord(c.tx, to.id);
        own.open();
        await other.opened;
        return attachChecklists(c, { from, to });
      });
    const both = await Promise.all([
      change(first, second, car, targets[0]),
      change(second, first, deal, targets[1]),
    ]);
    expect(both).toEqual([{ count: 3 }, { count: 3 }]);
    for (const target of targets) expect(await on(target)).toEqual(ids);
  });

  it.each(['lock', 'attach'] as const)(
    'a save waits for a module that holds the record and then comes to %s',
    async (what) => {
      const { owner } = office.callers;
      const id = await office.begin();
      const answers = [says('A'), says(null, { itemKey: 'keys' })];
      await saveAs(office, 'owner', id, { answers, complete: what === 'lock' });
      const [car] = (await accessTo(owner, id)).rights.subjects as [Subject];
      const deal = await newDeal(owner);
      let save: Promise<unknown> | undefined;
      await inChange(owner, async (change) => {
        await holdRecord(change.tx, car.id);
        save = saveAs(office, 'seller', id, { answers: [says('S')] });
        save.catch(() => {});
        // The save waits for the record and has no checklist yet, so the module gets it.
        await blockedBy(change.tx);
        if (what === 'lock') {
          await lockChecklist({ ...change, features: FEATURES }, { id, by: deal });
        } else {
          await attachChecklists(change, { from: car, to: deal });
        }
      });
      if (what === 'lock') {
        expect(await issuesOf(save as Promise<unknown>)).toEqual([{ path: 'id', code: 'locked' }]);
      } else {
        expect(await save).toMatchObject({ items: [{ outcome: 'rival' }] });
      }
      expect(await on(deal)).toEqual([id]);
    },
  );

  it.each(['lock', 'attach'] as const)(
    'a module that comes to %s waits for a save under way, and neither fails',
    async (what) => {
      const { owner, seller } = office.callers;
      const id = await office.begin();
      const answers = [says('A'), says(null, { itemKey: 'keys' })];
      await saveAs(office, 'owner', id, { answers, complete: true });
      const [car] = (await accessTo(owner, id)).rights.subjects as [Subject];
      const deal = await newDeal(owner);
      let theirs: Promise<unknown> | undefined;
      // The locks of a save: the record for reading, then the checklist.
      await inChange(seller, async ({ tx }) => {
        await tx.query(
          `select 1 from ${testRecordTable()} where tenant_id = $1::uuid and id = $2::uuid
            for key share`,
          [tx.tenantId, car.id],
        );
        theirs = inChange(owner, async (change) => {
          await holdRecord(change.tx, car.id);
          return what === 'lock'
            ? lockChecklist({ ...change, features: FEATURES }, { id, by: deal })
            : attachChecklists(change, { from: car, to: deal });
        });
        theirs.catch(() => {});
        await blockedBy(tx);
        await tx.query(
          `select 1 from tenant.checklists where tenant_id = $1::uuid and id = $2::uuid
            for update`,
          [tx.tenantId, id],
        );
      });
      const { version } = await rowsOf(office.tenantId, id);
      expect(await theirs).toEqual(what === 'lock' ? { version } : { count: 1 });
      expect(await on(deal)).toEqual([id]);
    },
  );
});
