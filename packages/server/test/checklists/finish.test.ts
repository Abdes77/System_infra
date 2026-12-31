// The end of a checklist (step TPREP1S06; docs/design/part-50.md 5.1; autobuild/SPEC.md Q50.106,
// Q50.109, Q50.117): deciding between two answers, opening a complete one again, the lock of a module
// and removing a draft, each also at the same time as a save or a holder that changes its mind.
import {
  AUDIT_LOG_SOURCE,
  ForbiddenError,
  OUTBOX_SOURCE,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { NotFoundError } from '@erp/records';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type ObjectStore, objectStore } from '../../src/adapters/object-store.ts';
import {
  ChecklistConflictError,
  type ChecklistHolder,
  type ChooseInput,
  chooseAnswer,
  holdChecklist,
  lockChecklist,
  openChecklist,
  REOPEN_REASON_MAX,
  registerChecklistHolder,
  removeDraft,
  reopenChecklist,
  type Subject,
  saveChecklistAnswers,
} from '../../src/checklists/index.ts';
import { sweepFiles } from '../../src/jobs/file-jobs.ts';
import { contextOf } from '../files/jobs-support.ts';
import { bytesOf, useLocalStore } from '../files/support.ts';
import {
  at,
  damageOf,
  FEATURES,
  issuesOf,
  type Person,
  rowsOf,
  type SaveOffice,
  saveAs,
  saveByLink,
  saveOffice,
  says,
  trailText,
  upload,
} from './save-support.ts';
import {
  blockedBy,
  callerOf,
  docOf,
  hangOn,
  inChange,
  nameOf,
  newCar,
  newDeal,
  type PhotoSpec,
  photoOf,
  point,
  publishedTemplate,
  started,
  stored,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const undo: (() => void)[] = [];
beforeEach(() => {
  useLocalStore();
});
afterEach(() => {
  for (const remove of undo.splice(0)) remove();
  vi.unstubAllEnvs();
});
const holds = (answer: ChecklistHolder['holds']): void => {
  undo.push(registerChecklistHolder('chk_step', { mayFill: async () => false, holds: answer }));
};

let office: SaveOffice;
beforeAll(async () => {
  office = await saveOffice();
}, 60_000);

// ---------- what the tests do ----------

const ALL = [says('A'), says(null, { itemKey: 'keys' })];
/** A checklist the owner completed. */
async function completed(): Promise<{ id: string; version: number }> {
  const id = await office.begin();
  const { version, complete } = await saveAs(office, 'owner', id, { answers: ALL, complete: true });
  expect(complete).toBe(true);
  return { id, version };
}
const reopen = (id: string, expectedVersion: number, who: Person = 'owner', commandId = newId()) =>
  reopenChecklist(office.callers[who], { commandId, id, reason: 'secret slip', expectedVersion });
const lock = (id: string, by: Subject) =>
  inChange(office.callers.owner, (change) =>
    lockChecklist({ ...change, features: FEATURES }, { id, by }),
  );
const remove = (id: string, who: Person = 'owner', commandId = newId()) =>
  removeDraft(office.callers[who], { commandId, id });
const choose = (id: string, more: Partial<ChooseInput>, who: Person = 'owner') =>
  chooseAnswer(office.callers[who], {
    ...{ commandId: newId(), id, itemKey: 'damage', take: 'stored', expectedVersion: 3 },
    ...more,
  });
/** A checklist on which the owner said `mine` (version 2) and the seller `other` (version 3). */
async function disagreed(): Promise<string> {
  const id = await office.begin();
  await saveAs(office, 'owner', id, { answers: [says('mine')] });
  await saveAs(office, 'seller', id, { answers: [says('other', { answeredAt: at(2) })] });
  return id;
}

const lockOf = async (id: string) => {
  const [row] = await stored<{ typeId: string | null; id: string | null }>(
    office.tenantId,
    `select locked_by_type::text as "typeId", locked_by_id::text as id from tenant.checklists
      where tenant_id = $1::uuid and id = $2::uuid`,
    [id],
  );
  return row;
};
const subjectsOf = (id: string) =>
  stored<Subject>(
    office.tenantId,
    `select type_id::text as "typeId", record_id::text as id from tenant.checklist_subjects
      where tenant_id = $1::uuid and checklist_id = $2::uuid order by type_id, record_id`,
    [id],
  );
/** The rows of the audit log with this action about the checklist. */
const auditOf = (id: string, action: string) =>
  stored<{ detail: Record<string, unknown> }>(
    office.tenantId,
    `select detail from ${AUDIT_LOG_SOURCE} a where tenant_id = $1::uuid and action = $3::text
        and detail ->> 'checklistId' = $2::text order by id`,
    [id, action],
  );
const eventsOf = async (id: string, topic: string) =>
  (
    await stored<{ payload: unknown }>(
      office.tenantId,
      `select payload from ${OUTBOX_SOURCE} o where tenant_id = $1::uuid and topic = $3::text
          and payload ->> 'id' = $2::text order by id`,
      [id, topic],
    )
  ).map(({ payload }) => payload);

/** Runs `first` in a change, starts `second`, and commits once `second` waits for it. */
async function whileFirst<T>(
  first: (tx: TenantWriteTx) => Promise<unknown>,
  second: () => Promise<T>,
): Promise<T> {
  let waiting: Promise<T> | undefined;
  await inChange(office.callers.owner, async ({ tx }) => {
    await first(tx);
    waiting = second();
    // A refusal is looked at by the test, after the change.
    waiting.catch(() => {});
    await blockedBy(tx);
  });
  return waiting as Promise<T>;
}

// ---------- the cases ----------

describe('two answers', () => {
  it.each([
    ['stored', 'mine', 'other', 'seller'],
    ['rival', 'other', 'mine', 'owner'],
  ] as const)('are decided for the %s one, the other is kept', async (take, now, gone, who) => {
    const id = await disagreed();
    expect(await choose(id, { take })).toEqual({ version: 4, itemKey: 'damage', answerVersion: 4 });
    const after = await damageOf(office.tenantId, id);
    expect(after).toMatchObject({ checklist: 4, version: 4, rival: null });
    expect(after.stored?.[0]).toBe(now);
    expect(after.past).toEqual([[gone, office.users[who], 'not_chosen']]);
    expect(await auditOf(id, 'checklist.choose')).toEqual([
      { detail: { checklistId: id, itemKey: 'damage', take, version: 4 } },
    ]);
    expect(await eventsOf(id, 'checklist.saved')).toHaveLength(3);
    // Nothing is left to decide.
    expect(await issuesOf(choose(id, { expectedVersion: 4 }))).toEqual([
      { path: 'itemKey', code: 'no_second_answer' },
    ]);
  });

  it('that changed since they were shown are not decided', async () => {
    const id = await disagreed();
    await saveAs(office, 'seller', id, { answers: [says('other now', { answeredAt: at(3) })] });
    const before = await rowsOf(office.tenantId, id);
    await expect(choose(id, { take: 'rival' })).rejects.toThrow(ChecklistConflictError);
    expect(await rowsOf(office.tenantId, id)).toEqual(before);
    expect(await choose(id, { take: 'rival', expectedVersion: 4 })).toMatchObject({ version: 5 });
    expect(await damageOf(office.tenantId, id)).toMatchObject({
      stored: ['other now', office.users.seller],
    });
  });

  it('are decided by who may change the checklist, not by who may only fill it in', async () => {
    const id = await disagreed();
    await expect(choose(id, {}, 'viewer')).rejects.toThrow(ForbiddenError);
    expect(await choose(id, {}, 'seller')).toMatchObject({ version: 4 });
  });

  it('are decided once per command, which tells the state of now when it comes again', async () => {
    const id = await disagreed();
    const command = { commandId: newId(), take: 'rival' as const };
    await choose(id, command);
    await saveAs(office, 'owner', id, { answers: [says('later', { base: 4 })] });
    const before = await rowsOf(office.tenantId, id);
    const again = await choose(id, command);
    expect(again).toEqual({ version: 5, itemKey: 'damage', answerVersion: 5 });
    expect(await rowsOf(office.tenantId, id)).toEqual(before);
  });

  it('are left on a complete or a locked one, and a point without two has no choice', async () => {
    const { id } = await completed();
    const at2 = { expectedVersion: 2 };
    expect(await issuesOf(choose(id, at2))).toEqual([{ path: 'id', code: 'complete' }]);
    await lock(id, await newDeal(office.callers.owner));
    expect(await issuesOf(choose(id, at2))).toEqual([{ path: 'id', code: 'locked' }]);
    const draft = await office.begin();
    for (const itemKey of ['damage', 'no_such']) {
      expect(await issuesOf(choose(draft, { itemKey }))).toEqual([
        { path: 'itemKey', code: 'no_second_answer' },
      ]);
    }
  });

  it('two choices at once: the second is told that it did not see the first', async () => {
    const id = await disagreed();
    const { owner } = office.callers;
    const both = await whileFirst(
      (tx) => holdChecklist(tx, { actor: owner.actor, access: owner.access }, id, 'change'),
      () =>
        Promise.allSettled([
          choose(id, { take: 'stored' }),
          choose(id, { take: 'rival' }, 'seller'),
        ]),
    );
    expect(both.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
    const [refused] = both.flatMap((one) => (one.status === 'rejected' ? [one.reason] : []));
    expect(refused).toBeInstanceOf(ChecklistConflictError);
    expect((await damageOf(office.tenantId, id)).past).toHaveLength(1);
  });
});

describe('opening again', () => {
  it('makes a complete one a draft, which can be answered and completed again', async () => {
    const { id, version } = await completed();
    expect(await reopen(id, version)).toEqual({ version: version + 1, complete: false });
    expect(await rowsOf(office.tenantId, id)).toMatchObject({
      ...{ state: 'draft', by: null, version: version + 1 },
    });
    expect(await eventsOf(id, 'checklist.reopened')).toEqual([{ id }]);
    expect(await auditOf(id, 'checklist.reopen')).toEqual([
      { detail: { checklistId: id, version: version + 1 } },
    ]);
    const answers = [says('A better one', { base: 2 })];
    expect(await saveAs(office, 'owner', id, { answers, complete: true })).toMatchObject({
      ...{ complete: true, version: version + 2 },
    });
    expect(await trailText(office.tenantId)).not.toContain('secret slip');
  });

  it('asks for a reason, a person, the right to change it and the version that was shown', async () => {
    const { id, version } = await completed();
    const { owner } = office.callers;
    for (const [reason, code] of [
      [' \n', 'empty'],
      ['x'.repeat(REOPEN_REASON_MAX + 1), 'too_long'],
      ['a\u0000b', 'characters'],
    ] as const) {
      const input = { commandId: newId(), id, reason, expectedVersion: version };
      expect(await issuesOf(reopenChecklist(owner, input))).toEqual([{ path: 'reason', code }]);
    }
    const key = await callerOf(office, 'owner', { userId: null });
    const input = { commandId: newId(), id, reason: 'x', expectedVersion: version };
    await expect(reopenChecklist(key, input)).rejects.toThrow(ForbiddenError);
    // It was given to them to fill in, which is not enough.
    await expect(reopen(id, version, 'viewer')).rejects.toThrow(ForbiddenError);
    await expect(reopen(id, version - 1)).rejects.toThrow(ChecklistConflictError);
    await expect(reopen(newId(), 1)).rejects.toThrow(NotFoundError);
    expect(await rowsOf(office.tenantId, id)).toMatchObject({ state: 'complete', version });
  });

  it('keeps every reason with the checklist, for who may read it and nowhere else', async () => {
    const { id, version } = await completed();
    const { callers, users, tenantId } = office;
    const long = `secret ${'é'.repeat(REOPEN_REASON_MAX - 7)}`;
    const because = (who: Person, reason: string, expectedVersion: number) =>
      reopenChecklist(callers[who], { commandId: newId(), id, reason, expectedVersion });
    await because('owner', '  secret slip\n', version);
    const again = await saveAs(office, 'owner', id, { complete: true });
    await because('seller', long, again.version);

    const { reopenings } = await openChecklist(callers.viewer, id);
    expect(reopenings).toEqual([
      { reason: long, by: nameOf('seller'), at: expect.stringMatching(/^\d{4}-.*Z$/) },
      { reason: '  secret slip\n', by: nameOf('owner'), at: expect.any(String) },
    ]);
    const rows = await stored(
      tenantId,
      `select checklist_version as version, reopened_by::text as "by"
         from tenant.checklist_reopenings
        where tenant_id = $1::uuid and checklist_id = $2::uuid order by checklist_version`,
      [id],
    );
    expect(rows).toEqual([
      { version: version + 1, by: users.owner },
      { version: again.version + 1, by: users.seller },
    ]);
    // One that is refused keeps none, and none of it stands in the log or in an event.
    const refused = because('owner', 'secret no', 1);
    await expect(refused).rejects.toThrow(ValidationError);
    expect((await openChecklist(callers.viewer, id)).reopenings).toHaveLength(2);
    expect(await trailText(tenantId)).not.toContain('secret');
    // Another one has none of them.
    expect((await openChecklist(callers.viewer, await office.begin())).reopenings).toEqual([]);
  });

  it('answers the newest hundred reasons', async () => {
    const id = await office.begin();
    await stored(
      office.tenantId,
      `insert into tenant.checklist_reopenings
         (tenant_id, id, checklist_id, checklist_version, reason, reopened_by)
       select $1::uuid, gen_random_uuid(), $2::uuid, n, 'reason ' || n, $3::uuid
         from generate_series(1, 101) as n`,
      [id, newId()],
    );
    const { reopenings } = await openChecklist(office.callers.owner, id);
    expect(reopenings).toHaveLength(100);
    // Of nobody who is a member.
    expect(reopenings[0]).toMatchObject({ reason: 'reason 101', by: null });
    expect(reopenings[99]).toMatchObject({ reason: 'reason 2' });
  });

  it('is done once per command, also when it was completed again since', async () => {
    const { id, version } = await completed();
    const commandId = newId();
    await reopen(id, version, 'owner', commandId);
    expect(await reopen(id, version, 'owner', commandId)).toEqual({
      ...{ version: version + 1, complete: false },
    });
    await saveAs(office, 'owner', id, { complete: true });
    expect(await reopen(id, version, 'owner', commandId)).toEqual({
      ...{ version: version + 2, complete: true },
    });
    expect(await eventsOf(id, 'checklist.reopened')).toHaveLength(1);
  });

  it('is not there for a draft, and never for a locked one', async () => {
    const draft = await office.begin();
    expect(await issuesOf(reopen(draft, 1))).toEqual([{ path: 'id', code: 'draft' }]);
    const { id, version } = await completed();
    await lock(id, await newDeal(office.callers.owner));
    expect(await issuesOf(reopen(id, version))).toEqual([{ path: 'id', code: 'locked' }]);
    expect((await rowsOf(office.tenantId, id)).state).toBe('complete');
  });

  it('waits for a lock under way, and is refused', async () => {
    const { id, version } = await completed();
    const by = await newDeal(office.callers.owner);
    const { actor } = office.callers.owner;
    const late = whileFirst(
      (tx) => lockChecklist({ tx, actor, features: FEATURES }, { id, by }),
      () => reopen(id, version),
    );
    expect(await issuesOf(late)).toEqual([{ path: 'id', code: 'locked' }]);
  });

  it('is refused while a holder has finished with it, and not while it is open', async () => {
    const { id, version } = await completed();
    let answer: 'open' | 'finished' = 'finished';
    holds(async (_tx, asked) => (asked === id ? answer : null));
    expect(await issuesOf(reopen(id, version))).toEqual([{ path: 'id', code: 'belongs_to_step' }]);
    answer = 'open';
    expect(await reopen(id, version)).toMatchObject({ complete: false });
  });

  // The step of the holder is a row of its own here: another checklist, by its title.
  const stepSays = async () => {
    const step = await office.begin();
    holds(async (tx) => {
      const [row] = await tx.query<{ title: string }>(
        'select title from tenant.checklists where tenant_id = $1::uuid and id = $2::uuid',
        [tx.tenantId, step],
      );
      return row?.title === 'finished' ? 'finished' : 'open';
    });
    /** As a module finishes a step: its own row, then the checklist `for share`. */
    return async (tx: TenantWriteTx, id: string) => {
      await tx.query(
        `update tenant.checklists set title = 'finished'
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, step],
      );
      const [row] = await tx.query<{ state: string }>(
        `select state from tenant.checklists where tenant_id = $1::uuid and id = $2::uuid
          for share`,
        [tx.tenantId, id],
      );
      return row?.state;
    };
  };

  it('sees a holder that finishes at the same moment', async () => {
    const { id, version } = await completed();
    const finish = await stepSays();
    const late = whileFirst(
      (tx) => finish(tx, id),
      () => reopen(id, version),
    );
    expect(await issuesOf(late)).toEqual([{ path: 'id', code: 'belongs_to_step' }]);
    expect(await rowsOf(office.tenantId, id)).toMatchObject({ state: 'complete', version });
  });

  it('is seen by a holder that comes to finish after it', async () => {
    const { id, version } = await completed();
    const finish = await stepSays();
    let finishing: Promise<string | undefined> | undefined;
    // Asked under the lock on the checklist: from here on the holder waits for the reopening.
    undo.push(
      registerChecklistHolder('chk_waits', {
        mayFill: async () => false,
        holds: async (tx) => {
          finishing = inChange(office.callers.owner, (change) => finish(change.tx, id));
          finishing.catch(() => {});
          await blockedBy(tx as TenantWriteTx);
          return null;
        },
      }),
    );
    expect(await reopen(id, version)).toMatchObject({ complete: false });
    expect(await finishing).toBe('draft');
  });
});

describe('the lock', () => {
  it('ends every change and hangs the checklist on the record it is for', async () => {
    const { id, version } = await completed();
    const { owner } = office.callers;
    const deal = await newDeal(owner);
    expect(await lock(id, deal)).toEqual({ version });
    expect(await lockOf(id)).toEqual(deal);
    expect(await subjectsOf(id)).toContainEqual(deal);
    expect(await eventsOf(id, 'checklist.locked')).toEqual([{ id }]);
    expect(await auditOf(id, 'checklist.lock')).toEqual([
      { detail: { checklistId: id, version, typeId: deal.typeId, recordId: deal.id } },
    ]);
    const before = await rowsOf(office.tenantId, id);
    const locked = [{ path: 'id', code: 'locked' }];
    expect(await issuesOf(saveAs(office, 'owner', id, { answers: [says('late')] }))).toEqual(
      locked,
    );
    expect(await issuesOf(remove(id))).toEqual(locked);
    expect(await saveByLink(office, newId(), id, { answers: [says('late')] })).toMatchObject({
      reason: 'locked',
    });
    expect(await rowsOf(office.tenantId, id)).toEqual(before);
  });

  it('answers the same when it is asked again, and hangs it on a second record too', async () => {
    const { id, version } = await completed();
    const { owner } = office.callers;
    const [deal, other] = [await newDeal(owner), await newDeal(owner)];
    await lock(id, deal);
    expect(await lock(id, deal)).toEqual({ version });
    expect(await lock(id, other)).toEqual({ version });
    expect(await lockOf(id)).toEqual(deal);
    const subjects = await subjectsOf(id);
    expect(subjects).toHaveLength(3);
    expect(subjects).toEqual(expect.arrayContaining([deal, other]));
    expect(await eventsOf(id, 'checklist.locked')).toHaveLength(1);
    expect(await auditOf(id, 'checklist.lock')).toHaveLength(1);
  });

  it('is refused for a draft, with what is missing, and for one that is not there', async () => {
    const deal = await newDeal(office.callers.owner);
    const id = await office.begin();
    await saveAs(office, 'owner', id, { answers: [says('A')] });
    expect(await issuesOf(lock(id, deal))).toEqual([
      { path: 'id', code: 'not_complete' },
      { path: 'items.keys', code: 'answer' },
    ]);
    // Every point is answered, and nobody completed it.
    await saveAs(office, 'owner', id, { answers: [says(null, { itemKey: 'keys' })] });
    expect(await issuesOf(lock(id, deal))).toEqual([{ path: 'id', code: 'not_complete' }]);
    expect(await subjectsOf(id)).toHaveLength(1);
    await expect(lock(newId(), deal)).rejects.toThrow(NotFoundError);
    await expect(lock('x', deal)).rejects.toThrow(NotFoundError);
  });

  it('is refused for a photo the virus check refused since, until it is repaired', async () => {
    const { owner } = office.callers;
    const templateId = await publishedTemplate(office, {
      doc: docOf(point('damage'), point('front', 'The front', { kind: 'photo' })),
    });
    const id = await started(owner, { templateId }, await newCar(owner));
    const deal = await newDeal(owner);
    const { tenantId, users } = office;
    const picture = async () => ({
      ...{ id: newId(), itemKey: 'front', takenAt: null },
      fileId: await upload(tenantId, users.owner),
    });
    const first = await picture();
    const save = { answers: [says('A')], photos: [first], complete: true };
    const { version, complete } = await saveAs(office, 'owner', id, save);
    expect(complete).toBe(true);
    await stored(
      tenantId,
      `update tenant.file_objects set status = 'infected' where tenant_id = $1::uuid
          and id = $2::uuid`,
      [first.fileId],
    );
    expect(await issuesOf(lock(id, deal))).toEqual([
      { path: 'id', code: 'not_complete' },
      { path: 'items.front', code: 'photo' },
    ]);
    expect(await lockOf(id)).toEqual({ typeId: null, id: null });

    const reopened = await reopen(id, version);
    const repaired = await saveAs(office, 'owner', id, {
      ...{ photos: [await picture()], complete: true },
    });
    expect(repaired).toMatchObject({ complete: true, version: reopened.version + 1 });
    expect(await lock(id, deal)).toEqual({ version: repaired.version });
  });

  /** A complete checklist with these photos, as the test's own rows, of points that ask for them. */
  const withPhotos = async (photos: [itemKey: string, scan: PhotoSpec['scan']][]) => {
    const { owner } = office.callers;
    const front = point('front', 'The front', { kind: 'photo' });
    const pair = { kind: 'photo', required: false, photos: { least: 2, most: 5 } } as const;
    const templateId = await publishedTemplate(office, {
      doc: docOf(point('damage'), front, point('sides', 'Both sides', pair)),
    });
    const id = await started(owner, { templateId }, await newCar(owner));
    await saveAs(office, 'owner', id, { answers: [says('A')] });
    const files: string[] = [];
    for (const [itemKey, scan] of photos) {
      files.push((await photoOf(office.tenantId, id, itemKey, { scan })).fileId);
    }
    const { complete, version } = await saveAs(office, 'owner', id, { complete: true });
    expect(complete).toBe(true);
    const judge = (n: number, scan: 'clean' | 'infected') =>
      stored(
        office.tenantId,
        'update tenant.file_objects set status = $3 where tenant_id = $1::uuid and id = $2::uuid',
        [files[n], scan],
      );
    return { id, version, judge, deal: await newDeal(owner) };
  };
  const notChecked = (itemKey: string) => [
    { path: 'id', code: 'not_complete' },
    { path: `items.${itemKey}`, code: 'photo_not_checked' },
  ];

  it('waits for the virus check of a photo that is needed, and takes it once it is clean', async () => {
    const { id, version, judge, deal } = await withPhotos([['front', 'scanning']]);
    expect(await issuesOf(lock(id, deal))).toEqual(notChecked('front'));
    expect(await lockOf(id)).toEqual({ typeId: null, id: null });
    expect(await subjectsOf(id)).not.toContainEqual(deal);
    await judge(0, 'clean');
    expect(await lock(id, deal)).toEqual({ version });
  });

  it('says that the photo is missing once the check refused the one it waited for', async () => {
    const { id, judge, deal } = await withPhotos([['front', 'scanning']]);
    expect(await issuesOf(lock(id, deal))).toEqual(notChecked('front'));
    await judge(0, 'infected');
    expect(await issuesOf(lock(id, deal))).toEqual([
      { path: 'id', code: 'not_complete' },
      { path: 'items.front', code: 'photo' },
    ]);
  });

  it('waits for no photo the points can do without', async () => {
    const { id, version, deal } = await withPhotos([
      ['front', 'clean'],
      ['front', 'scanning'],
    ]);
    expect(await lock(id, deal)).toEqual({ version });
  });

  it('waits where the check can leave one photo of two', async () => {
    // None at all would do, and so would both.
    const { id, version, judge, deal } = await withPhotos([
      ['front', 'clean'],
      ['sides', 'scanning'],
      ['sides', 'scanning'],
    ]);
    expect(await issuesOf(lock(id, deal))).toEqual(notChecked('sides'));
    await judge(1, 'clean');
    expect(await issuesOf(lock(id, deal))).toEqual(notChecked('sides'));
    await judge(2, 'clean');
    expect(await lock(id, deal)).toEqual({ version });
  });

  it('asks for no photo where the company takes none', async () => {
    const { id, version, deal } = await withPhotos([['front', 'scanning']]);
    const locked = await inChange(office.callers.owner, (change) =>
      lockChecklist({ ...change, features: [] }, { id, by: deal }),
    );
    expect(locked).toEqual({ version });
  });
});

describe('at the same time as a save', () => {
  it('a save that waits for the completion is refused', async () => {
    const id = await office.begin();
    const { actor } = office.callers.owner;
    const link = { id, linkId: newId(), photos: [] };
    const late = whileFirst(
      (tx) =>
        saveChecklistAnswers(
          { tx, actor, features: FEATURES },
          { ...link, answers: ALL, complete: true },
        ),
      () => saveAs(office, 'seller', id, { answers: [says('late')] }),
    );
    expect(await issuesOf(late)).toEqual([{ path: 'id', code: 'complete' }]);
    expect(JSON.stringify(await rowsOf(office.tenantId, id))).not.toContain('late');
  });

  it('a completion that waits for a save has it, or says what it left open', async () => {
    const id = await office.begin();
    await saveAs(office, 'owner', id, { answers: ALL });
    const { actor } = office.callers.owner;
    const link = { id, linkId: newId(), photos: [] };
    const late = await whileFirst(
      (tx) =>
        saveChecklistAnswers({ tx, actor, features: FEATURES }, { ...link, answers: [says('B')] }),
      () => saveAs(office, 'owner', id, { complete: true }),
    );
    expect(late).toMatchObject({ complete: false, reason: 'two_answers' });
    const { answers, state } = await rowsOf(office.tenantId, id);
    expect(state).toBe('draft');
    expect(JSON.stringify(answers)).toContain('"B"');
  });

  it('a save that waits for the lock is refused, by a person as through a link', async () => {
    const { actor } = office.callers.owner;
    for (const through of ['person', 'link'] as const) {
      const { id } = await completed();
      const by = await newDeal(office.callers.owner);
      const before = await rowsOf(office.tenantId, id);
      const answers = [says('late')];
      const late = whileFirst(
        (tx) => lockChecklist({ tx, actor, features: FEATURES }, { id, by }),
        (): Promise<unknown> =>
          through === 'person'
            ? saveAs(office, 'seller', id, { answers })
            : saveByLink(office, newId(), id, { answers }),
      );
      if (through === 'person') {
        expect(await issuesOf(late)).toEqual([{ path: 'id', code: 'locked' }]);
      } else {
        expect(await late).toMatchObject({ reason: 'locked' });
      }
      expect(await rowsOf(office.tenantId, id)).toEqual(before);
    }
  });

  it('a lock that waits for the save that completes it has all of it', async () => {
    const id = await office.begin();
    const by = await newDeal(office.callers.owner);
    const { actor } = office.callers.owner;
    const link = { id, linkId: newId(), photos: [] };
    const locked = await whileFirst(
      (tx) =>
        saveChecklistAnswers(
          { tx, actor, features: FEATURES },
          { ...link, answers: ALL, complete: true },
        ),
      () => lock(id, by),
    );
    const { version, answers } = await rowsOf(office.tenantId, id);
    expect(locked).toEqual({ version });
    expect(answers.map(({ itemKey }) => itemKey)).toEqual(['damage', 'keys']);
  });
});

describe('removing a draft', () => {
  /** How many rows of the checklist every table has. */
  const left = async (id: string) => {
    const [row] = await stored<Record<string, number>>(
      office.tenantId,
      `select (select count(*)::int from tenant.checklists
                where tenant_id = $1::uuid and id = $2::uuid) as checklists,
              (select count(*)::int from tenant.checklist_subjects
                where tenant_id = $1::uuid and checklist_id = $2::uuid) as subjects,
              (select count(*)::int from tenant.checklist_answers
                where tenant_id = $1::uuid and checklist_id = $2::uuid) as answers,
              (select count(*)::int from tenant.checklist_answer_history
                where tenant_id = $1::uuid and checklist_id = $2::uuid) as history,
              (select count(*)::int from tenant.checklist_photos
                where tenant_id = $1::uuid and checklist_id = $2::uuid) as photos,
              (select count(*)::int from tenant.checklist_reports
                where tenant_id = $1::uuid and checklist_id = $2::uuid) as reports,
              (select count(*)::int from tenant.checklist_reopenings
                where tenant_id = $1::uuid and checklist_id = $2::uuid) as reopenings`,
      [id],
    );
    return row;
  };
  const NOTHING = {
    ...{ checklists: 0, subjects: 0, answers: 0, history: 0, photos: 0, reports: 0 },
    reopenings: 0,
  };
  /** A reason for which it was opened again, as the test's own row. */
  const reopenedBy = (id: string, userId: string) =>
    stored(
      office.tenantId,
      `insert into tenant.checklist_reopenings
         (tenant_id, id, checklist_id, checklist_version, reason, reopened_by)
       values ($1::uuid, $3::uuid, $2::uuid, 2, 'A slip', $4::uuid)`,
      [id, newId(), userId],
    );

  it('takes all of it, and its files with the next sweep', async () => {
    const { tenantId, users, db } = office;
    const store = objectStore() as ObjectStore;
    const id = await office.begin();
    const files: string[] = [];
    for (let n = 0; n < 3; n += 1) {
      const fileId = await upload(tenantId, users.owner);
      files.push(fileId);
      await store.write({ tenantId, fileId, contentType: 'image/jpeg', bytes: bytesOf(`${n}`) });
    }
    const [photo, small, report] = files as [string, string, string];
    await saveAs(office, 'owner', id, {
      answers: [says('A')],
      photos: [{ id: newId(), itemKey: 'damage', fileId: photo, takenAt: null }],
    });
    await saveAs(office, 'owner', id, { answers: [says('B', { answeredAt: at(2) })] });
    // A small picture and a report, as later steps make them, and files older than their links.
    await stored(
      tenantId,
      `update tenant.checklist_photos set small_file_id = $3::uuid
        where tenant_id = $1::uuid and checklist_id = $2::uuid`,
      [id, small],
    );
    await stored(
      tenantId,
      `insert into tenant.checklist_reports
         (tenant_id, id, checklist_id, checklist_version, user_id, perm_version, lang, state,
          file_id, expires_at)
       values ($1::uuid, $2::uuid, $3::uuid, 3, $4::uuid, 1, 'en', 'done', $5::uuid,
               now() + interval '1 day')`,
      [newId(), id, users.owner, report],
    );
    await reopenedBy(id, users.owner);
    await stored(
      tenantId,
      `update tenant.file_objects
          set created_at = now() - interval '2 days', uploaded_by = null,
              attached_at = coalesce(attached_at, now())
        where tenant_id = $1::uuid and id = any($2::uuid[])`,
      [files],
    );
    expect(await left(id)).toEqual({
      ...{ checklists: 1, subjects: 1, answers: 1, history: 1, photos: 1, reports: 1 },
      reopenings: 1,
    });
    const held = await Promise.all(files.map((fileId) => store.stat({ tenantId, fileId })));
    expect(held).not.toContain(null);

    expect(await remove(id)).toEqual({ id });
    expect(await left(id)).toEqual(NOTHING);
    expect(await eventsOf(id, 'checklist.removed')).toEqual([{ id }]);
    // The greatest number of the checklist and its answers, for a restore.
    expect(await auditOf(id, 'checklist.remove')).toEqual([
      { detail: { checklistId: id, why: 'draft', version: 3, answers: 1, photos: 1 } },
    ]);
    await sweepFiles(contextOf('files.sweep', db, undefined));
    const after = await Promise.all(files.map((fileId) => store.stat({ tenantId, fileId })));
    expect(after).toEqual([null, null, null]);
  });

  it('is refused for what is from anybody else', async () => {
    const theirs: [string, (id: string) => Promise<unknown>][] = [
      ['an answer', (id) => saveAs(office, 'seller', id, { answers: [says('S')] })],
      [
        'the second answer',
        async (id) => {
          await saveAs(office, 'owner', id, { answers: [says('A')] });
          await saveAs(office, 'seller', id, { answers: [says('S')] });
        },
      ],
      [
        'an earlier answer',
        async (id) => {
          await saveAs(office, 'seller', id, { answers: [says('S')] });
          await saveAs(office, 'owner', id, { answers: [says('A', { base: 2 })] });
        },
      ],
      ['an answer of a link', (id) => saveByLink(office, newId(), id, { answers: [says('L')] })],
      ['a photo of a link', (id) => photoOf(office.tenantId, id, 'damage', { link: newId() })],
      ['a photo of nobody', (id) => photoOf(office.tenantId, id, 'damage')],
      ['a reason to open it again', (id) => reopenedBy(id, office.users.seller)],
      [
        'the reason to set their own photo aside',
        async (id) => {
          const { id: photoId } = await photoOf(office.tenantId, id, 'damage');
          await stored(
            office.tenantId,
            `update tenant.checklist_photos
                set added_by = $3::uuid, set_aside_at = now(), set_aside_by = $4::uuid,
                    set_aside_reason = 'Blurred'
              where tenant_id = $1::uuid and id = $2::uuid`,
            [photoId, office.users.owner, office.users.seller],
          );
        },
      ],
    ];
    for (const [what, given] of theirs) {
      const id = await office.begin();
      await given(id);
      const before = await left(id);
      expect(await issuesOf(remove(id)), what).toEqual([{ path: 'id', code: 'not_only_yours' }]);
      expect(await left(id), what).toEqual(before);
    }
  });

  it('is refused while a holder has it, for a complete one and to who may only fill it in', async () => {
    const id = await office.begin();
    let answer: 'open' | 'finished' | null = 'open';
    holds(async (_tx, asked) => (asked === id ? answer : null));
    for (const held of ['open', 'finished'] as const) {
      answer = held;
      expect(await issuesOf(remove(id))).toEqual([{ path: 'id', code: 'belongs_to_step' }]);
    }
    answer = null;
    await expect(remove(id, 'viewer')).rejects.toThrow(ForbiddenError);
    const done = await completed();
    expect(await issuesOf(remove(done.id))).toEqual([{ path: 'id', code: 'complete' }]);
    await expect(remove(newId())).rejects.toThrow(NotFoundError);
    await expect(remove('x')).rejects.toThrow(NotFoundError);
    expect(await remove(id)).toEqual({ id });
  });

  it('answers a command that comes again, although the checklist is gone', async () => {
    const id = await office.begin();
    const commandId = newId();
    await remove(id, 'owner', commandId);
    expect(await remove(id, 'owner', commandId)).toEqual({ id });
    expect(await auditOf(id, 'checklist.remove')).toHaveLength(1);
    // Only that command: another one, and that of another person, finds nothing.
    await expect(remove(id)).rejects.toThrow(NotFoundError);
    await expect(remove(id, 'seller', commandId)).rejects.toThrow(ValidationError);
  });

  it('is off its other record as well', async () => {
    const id = await office.begin();
    await hangOn(office.tenantId, id, await newDeal(office.callers.owner));
    await remove(id);
    expect(await subjectsOf(id)).toEqual([]);
  });

  it('a save that waits for it finds nothing, and one it waited for keeps the draft', async () => {
    const id = await office.begin();
    const { actor } = office.callers.owner;
    const saved = await whileFirst(
      (tx) =>
        saveChecklistAnswers(
          { tx, actor, features: FEATURES },
          { id, linkId: newId(), photos: [], answers: [says('L')] },
        ),
      () => remove(id).catch((error: unknown) => error),
    );
    expect(saved).toBeInstanceOf(ValidationError);
    expect(await left(id)).toMatchObject({ checklists: 1, answers: 1 });

    const other = await office.begin();
    const [removed, late] = await Promise.allSettled([
      remove(other),
      saveAs(office, 'seller', other, { answers: [says('S')] }),
    ]);
    // Whichever came first, the other one was told.
    expect([removed.status, late.status].sort()).toEqual(['fulfilled', 'rejected']);
    expect((await left(other))?.checklists).toBe(removed.status === 'fulfilled' ? 0 : 1);
  });
});
