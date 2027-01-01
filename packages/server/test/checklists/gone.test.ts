// The job `checklists.subject_gone` (step TPREP1S09; docs/design/part-50.md 4 and 14; autobuild/SPEC.md
// Q50.111): a checklist goes 30 days after the last of its records was deleted, and not before. The
// times are set back in the rows of the records; the clock is the database's.

import type { TenantWriteTx } from '@erp/db';
import { OUTBOX_SOURCE } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { type JobContext, jobByName, subscribersOf } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { NotFoundError } from '@erp/records';
import { testRecordTable } from '@erp/records/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { attachChecklists, eraseChecklists, type Subject } from '../../src/checklists/index.ts';
import {
  CHECKLISTS_GONE_JOB,
  type ChecklistsGoneOptions,
  checklistsGone,
  registerChecklistsGoneJob,
} from '../../src/jobs/checklists-gone.ts';
import { contextOf } from '../files/jobs-support.ts';
import { useLocalStore } from '../files/support.ts';
import {
  auditAbout,
  deletedAgo,
  erasuresOf,
  FULL,
  filesAfterSweep,
  fullOne,
  goneEvents,
  leftOf,
  NOTHING,
  SECRET,
  subjectsIn,
} from './gone-support.ts';
import { type SaveOffice, saveOffice, trailText } from './save-support.ts';
import {
  blockedBy,
  hangOn,
  inChange,
  newCar,
  newDeal,
  publishedTemplate,
  setChecklists,
  started,
  stored,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeJobsHarness();
  resetJobs();
  await closeConnections();
  vi.resetModules();
});
beforeEach(() => {
  useLocalStore();
});
afterEach(() => {
  vi.unstubAllEnvs();
});

let office: SaveOffice;
beforeAll(async () => {
  office = await saveOffice();
}, 60_000);

const run = (subject: Subject, options?: ChecklistsGoneOptions, signal?: AbortSignal) =>
  checklistsGone(
    contextOf(CHECKLISTS_GONE_JOB, office.db, { ...subject }, signal ? { signal } : {}),
    options,
  );
const onDeleted = (subject: Subject) => {
  const ctx = contextOf(CHECKLISTS_GONE_JOB, office.db, { ...subject, version: 2 });
  const event = { ...(ctx.event as NonNullable<JobContext['event']>), topic: 'record.deleted' };
  return checklistsGone({ ...ctx, event });
};
const remove = ({ typeId, id }: Subject) =>
  office.callers.owner.store.remove(typeId, id, { expectedVersion: 1 });
const gone = (subject: Subject, ago: string | null) => deletedAgo(office.tenantId, subject, ago);
const isThere = async (id: string) => (await leftOf(office.tenantId, id))?.checklists === 1;

/** A new checklist on a new car. */
async function onCar(): Promise<{ id: string; car: Subject }> {
  const id = await office.begin();
  const [car] = (await subjectsIn(office.tenantId, id)) as [Subject];
  return { id, car };
}
async function onTwo() {
  const one = await onCar();
  const deal = await newDeal(office.callers.owner);
  await hangOn(office.tenantId, one.id, deal);
  return { ...one, deal };
}
/** As the record store does, whoever writes a record holds its row first. */
async function setDeleted(tx: TenantWriteTx, { typeId, id }: Subject, at: 'now()' | 'null') {
  const row = 'where tenant_id = $1::uuid and type_id = $2::uuid and id = $3::uuid';
  const ids = [tx.tenantId, typeId, id];
  await tx.query(`select 1 from ${testRecordTable()} ${row} for update`, ids);
  await tx.query(`update ${testRecordTable()} set deleted_at = ${at} ${row}`, ids);
}
/** The runs of the job that wait for this record. */
const waitingFor = ({ id }: Subject) =>
  stored<{ payload: unknown; days: number }>(
    office.tenantId,
    `select o.payload, extract(epoch from o.available_at - r.deleted_at)::float8 / 86400 as days
       from ${OUTBOX_SOURCE} o
       left join ${testRecordTable()} r on r.tenant_id = o.tenant_id and r.id = $2::uuid
      where o.tenant_id = $1::uuid and o.topic = $3::text and o.payload ->> 'id' = $2::text
        and o.processed_at is null`,
    [id, `job.${CHECKLISTS_GONE_JOB}`],
  );

describe('a record that is deleted', () => {
  it('has the job queued for 30 days after its deletion', async () => {
    const { id, car } = await onCar();
    await remove(car);
    await onDeleted(car);
    const waiting = await waitingFor(car);
    expect(waiting).toEqual([{ payload: car, days: expect.closeTo(30, 4) }]);
    expect(await isThere(id)).toBe(true);
  });

  it('has none queued without a checklist, nor when it is there again', async () => {
    const plain = await newCar(office.callers.owner);
    await remove(plain);
    await onDeleted(plain);
    expect(await waitingFor(plain)).toEqual([]);
    const { car } = await onCar();
    await onDeleted(car);
    expect(await waitingFor(car)).toEqual([]);
  });
});

describe('nothing is missed, although only a record with a checklist has the job', () => {
  const attach = (from: Subject, to: Subject) =>
    inChange(office.callers.owner, (change) => attachChecklists(change, { from, to }));

  it('a checklist attached while the record is being deleted: the deletion comes after it', async () => {
    const { car } = await onCar();
    const deal = await newDeal(office.callers.owner);
    let removal: Promise<unknown> | undefined;
    await inChange(office.callers.owner, async (change) => {
      expect(await attachChecklists(change, { from: car, to: deal })).toEqual({ count: 1 });
      removal = remove(deal);
      removal.catch(() => {});
      await blockedBy(change.tx);
    });
    await removal;
    await onDeleted(deal);
    expect(await waitingFor(deal)).toHaveLength(1);
  });

  it('a record deleted while a checklist comes to it: none is attached or started', async () => {
    const { owner } = office.callers;
    const { car, id } = await onCar();
    const deal = await newDeal(owner);
    const bare = await newCar(owner);
    const templateId = await publishedTemplate(office);
    const late: [Subject, () => Promise<unknown>][] = [
      [deal, () => attach(car, deal)],
      [bare, () => started(owner, { templateId }, bare)],
    ];
    for (const [subject, come] of late) {
      let coming: Promise<unknown> | undefined;
      await inChange(owner, async ({ tx }) => {
        await setDeleted(tx, subject, 'now()');
        coming = come();
        coming.catch(() => {});
        await blockedBy(tx);
      });
      await expect(coming).rejects.toThrow(NotFoundError);
      await expect(come()).rejects.toThrow(NotFoundError);
      await onDeleted(subject);
      expect(await waitingFor(subject)).toEqual([]);
    }
    expect(await subjectsIn(office.tenantId, id)).toEqual([car]);
  });

  it('a record restored, given a checklist and deleted again has the job from then on', async () => {
    const { owner } = office.callers;
    const car = await newCar(owner);
    await remove(car);
    await onDeleted(car);
    expect(await waitingFor(car)).toEqual([]);
    await gone(car, null);
    const id = await started(owner, { templateId: await publishedTemplate(office) }, car);
    await owner.store.remove(car.typeId, car.id, { expectedVersion: 2 });
    await onDeleted(car);
    expect(await waitingFor(car)).toHaveLength(1);
    await gone(car, '30 days');
    await run(car);
    expect(await isThere(id)).toBe(false);
  });
});

describe('after 30 days', () => {
  it('a locked checklist goes with everything on it, and nobody was forgotten', async () => {
    const { tenantId } = office;
    const { id, files } = await fullOne(office, 'locked');
    expect(await leftOf(tenantId, id)).toEqual(FULL);
    const [car] = (await subjectsIn(tenantId, id)) as [Subject];
    await remove(car);
    await gone(car, '30 days');
    expect(await run(car)).toBeUndefined();

    expect(await leftOf(tenantId, id)).toEqual(NOTHING);
    expect(await filesAfterSweep(office, files)).toEqual([]);
    expect(await auditAbout(tenantId, id, 'checklist.remove')).toEqual([
      { checklistId: id, why: 'subject_gone', version: 3, answers: 1, photos: 1 },
    ]);
    expect(await goneEvents(tenantId, id)).toEqual(['checklist.removed']);
    expect(await erasuresOf(tenantId, id)).toEqual([]);
    expect(await trailText(tenantId)).not.toContain(SECRET);
    // The same event once more.
    expect(await run(car)).toBeUndefined();
    expect(await goneEvents(tenantId, id)).toHaveLength(1);
  });

  it('it stays on a record that was restored in time', async () => {
    const { id, car } = await onCar();
    await remove(car);
    await gone(car, null);
    expect(await run(car)).toBeUndefined();
    expect(await isThere(id)).toBe(true);
  });

  it('it stays while one of its records is there', async () => {
    const { id, car } = await onTwo();
    await remove(car);
    await gone(car, '90 days');
    expect(await run(car)).toBeUndefined();
    expect(await isThere(id)).toBe(true);
  });

  it('one record deleted on day 0 and the other on day 29: nothing goes before day 59', async () => {
    const { id, car, deal } = await onTwo();
    await remove(car);
    await remove(deal);
    // Day 30, the job of the first: the other one has a job of its own.
    await gone(car, '30 days');
    await gone(deal, '1 day');
    expect(await run(car)).toBeUndefined();
    // An hour before day 59, the job of the second is early and waits the rest.
    await gone(car, '58 days 23 hours');
    await gone(deal, '29 days 23 hours');
    const early = (await run(deal)) as { again: { afterSeconds: number } };
    expect(early.again.afterSeconds).toBeGreaterThan(3500);
    expect(early.again.afterSeconds).toBeLessThanOrEqual(3600);
    expect(await isThere(id)).toBe(true);
    await gone(car, '59 days');
    await gone(deal, '30 days');
    expect(await run(deal)).toBeUndefined();
    expect(await isThere(id)).toBe(false);
  });

  it('deleted on day 0, restored on day 5, deleted on day 10: nothing goes before day 40', async () => {
    const { id, car } = await onCar();
    await remove(car);
    // Day 30, the job of the first deletion.
    await gone(car, '20 days');
    expect(await run(car)).toBeUndefined();
    expect(await isThere(id)).toBe(true);
    // Day 40, that of the second.
    await gone(car, '30 days');
    await run(car);
    expect(await isThere(id)).toBe(false);
  });

  it('a record without a row is gone for long', async () => {
    const { id, car } = await onCar();
    const lost = { typeId: newId(), id: newId() };
    await hangOn(office.tenantId, id, lost);
    await run(lost);
    expect(await isThere(id)).toBe(true);
    await remove(car);
    await gone(car, '31 days');
    await run(lost);
    expect(await isThere(id)).toBe(false);
  });

  it.each([
    ['restored', 'null'],
    ['restored and deleted again', 'now()'],
  ] as const)('it stays when the record is %s while the job looks', async (_, at) => {
    const { id, car } = await onCar();
    await remove(car);
    await gone(car, '40 days');
    let job: ReturnType<typeof run> | undefined;
    await inChange(office.callers.owner, async ({ tx }) => {
      await setDeleted(tx, car, at);
      job = run(car);
      job.catch(() => {});
      await blockedBy(tx);
    });
    expect(await job).toBeUndefined();
    expect(await isThere(id)).toBe(true);
  });

  it('it stays when a module hangs it on a second record while the job looks', async () => {
    const { owner } = office.callers;
    const { id, car } = await onCar();
    const deal = await newDeal(owner);
    await remove(car);
    await gone(car, '40 days');
    let job: ReturnType<typeof run> | undefined;
    await inChange(owner, async (change) => {
      expect(await attachChecklists(change, { from: car, to: deal })).toEqual({ count: 1 });
      job = run(car);
      job.catch(() => {});
      await blockedBy(change.tx);
    });
    expect(await job).toBeUndefined();
    expect(await isThere(id)).toBe(true);
  });
});

it('a checklist erased while the job looks is removed once, as an erasure', async () => {
  const { tenantId } = office;
  const { id, car } = await onCar();
  await remove(car);
  await gone(car, '40 days');
  let job: ReturnType<typeof run> | undefined;
  await inChange(office.callers.owner, async (change) => {
    expect(await eraseChecklists(change, { id, reason: 'not_needed' })).toEqual({ count: 1 });
    job = run(car);
    job.catch(() => {});
    await blockedBy(change.tx);
  });
  expect(await job).toBeUndefined();
  expect(await auditAbout(tenantId, id, 'checklist.remove')).toMatchObject([{ why: 'erased' }]);
  expect(await goneEvents(tenantId, id)).toEqual(['checklist.erased']);
});

describe('a record with many', () => {
  /** A car deleted long ago with three checklists. */
  async function three() {
    const { id, car } = await onCar();
    const ids = [id, await office.begin(), await office.begin()];
    for (const other of ids.slice(1)) {
      await stored(
        office.tenantId,
        `update tenant.checklist_subjects set record_id = $3::uuid
          where tenant_id = $1::uuid and checklist_id = $2::uuid`,
        [other, car.id],
      );
    }
    await remove(car);
    await gone(car, '40 days');
    const there = async () => (await Promise.all(ids.map(isThere))).filter(Boolean).length;
    return { car, ids, there };
  }

  it('goes on after a run that was killed half-way, and does nothing twice', async () => {
    const { car, ids, there } = await three();
    const killed = new AbortController();
    let looks = 0;
    const clock = () => {
      looks += 1;
      // Asked at the start, and again before the second one.
      if (looks === 2) killed.abort();
      return 0;
    };
    await expect(run(car, { clock }, killed.signal)).rejects.toThrow('run cut off');
    expect(await there()).toBe(2);
    await run(car);
    await run(car);
    expect(await there()).toBe(0);
    for (const id of ids) {
      expect(await auditAbout(office.tenantId, id, 'checklist.remove')).toHaveLength(1);
    }
  });

  /** `count` more checklists like `id`, on the same records, as the test's own rows. */
  const more = (id: string, count: number) =>
    stored<{ id: string }>(
      office.tenantId,
      `with made as (
         insert into tenant.checklists (tenant_id, id, template_version_id, title)
         select c.tenant_id, n.id, c.template_version_id, c.title
           from tenant.checklists c, unnest($3::uuid[]) as n(id)
          where c.tenant_id = $1::uuid and c.id = $2::uuid returning id)
       insert into tenant.checklist_subjects (tenant_id, type_id, record_id, checklist_id)
       select s.tenant_id, s.type_id, s.record_id, made.id
         from tenant.checklist_subjects s, made
        where s.tenant_id = $1::uuid and s.checklist_id = $2::uuid`,
      [id, Array.from({ length: count }, () => newId())],
    );
  const countOn = async ({ typeId, id }: Subject) =>
    (
      await stored<{ n: number }>(
        office.tenantId,
        `select count(*)::int as n from tenant.checklist_subjects
          where tenant_id = $1::uuid and type_id = $2::uuid and record_id = $3::uuid`,
        [typeId, id],
      )
    )[0]?.n;

  it('of which 500 stay on a second record looks at none of them, and takes the one that goes', async () => {
    const { id, car, deal } = await onTwo();
    await more(id, 499);
    const last = await office.begin();
    await stored(
      office.tenantId,
      `update tenant.checklist_subjects set record_id = $3::uuid
        where tenant_id = $1::uuid and checklist_id = $2::uuid`,
      [last, car.id],
    );
    await remove(car);
    await gone(car, '40 days');
    // Asked at the start, and after each that is looked at when there is another.
    let looks = 0;
    const clock = () => {
      looks += 1;
      return looks;
    };
    expect(await run(car, { sliceMs: 0, clock })).toBeUndefined();
    expect(looks).toBe(1);
    expect(await isThere(last)).toBe(false);
    expect([await countOn(car), await countOn(deal)]).toEqual([500, 500]);

    // The other record was deleted later: still none, for its own job comes.
    await remove(deal);
    await gone(deal, '10 days');
    expect(await run(car, { sliceMs: 0, clock })).toBeUndefined();
    expect(looks).toBe(2);
    expect(await countOn(car)).toBe(500);
  });

  it('of which 500 go is worked off in slices, each ending with `again`', async () => {
    const { id, car } = await onCar();
    await more(id, 499);
    await remove(car);
    await gone(car, '31 days');
    // A hundred checklists, one of them a tick, to a slice.
    let now = 0;
    const clock = () => {
      now += 1;
      return now;
    };
    const left: (number | undefined)[] = [];
    for (;;) {
      const result = await run(car, { sliceMs: 100, clock });
      left.push(await countOn(car));
      if (result === undefined) break;
      expect(result).toEqual({ again: { afterSeconds: 0 } });
    }
    expect(left).toEqual([400, 300, 200, 100, 0]);
  }, 60_000);

  it('is worked off in slices by the queue, also with the feature off', async () => {
    const { tenantId } = office;
    resetJobs();
    registerChecklistsGoneJob({ sliceMs: 0 });
    registerChecklistsGoneJob();
    const job = jobByName(CHECKLISTS_GONE_JOB);
    expect(job).toMatchObject({ queue: 'bulk', feature: 'core', account: 'records' });
    expect(subscribersOf('record.deleted')).toEqual([job]);
    // What the cases above deleted is taken first.
    await runJobsUntilIdle({ tenantIds: [tenantId] });
    const { there } = await three();
    await setChecklists(tenantId, false);
    try {
      const ran = await runJobsUntilIdle({ tenantIds: [tenantId] });
      const outcomes = ran.flatMap((r) => (r.job === CHECKLISTS_GONE_JOB ? [r.outcome] : []));
      // The deletion queues the run that was due ten days ago; it takes one checklist at a time.
      expect(outcomes).toEqual(['done', 'again', 'again', 'done']);
    } finally {
      await setChecklists(tenantId, true);
    }
    expect(await there()).toBe(0);
  }, 60_000);
});
