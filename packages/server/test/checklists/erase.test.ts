// Erasing a checklist at once (step TPREP1S09; docs/design/part-50.md 4; autobuild/SPEC.md Q50.111):
// everything of it goes, locked or not and whatever else it hangs on; by a module, by a person, and by
// the core alone as the restore of a workspace calls it. Who may do it over the API is
// packages/permissions/test/matrix/part-50.test.ts.
import { contract } from '@erp/api-contract';
import { ForbiddenError, type TenantWriteTx, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { NotFoundError } from '@erp/records';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../../../i18n/locales/en.json' with { type: 'json' };
import {
  attachChecklists,
  canOf,
  ERASE_REASONS,
  type ErasedWhich,
  eraseChecklist,
  eraseChecklists,
  eraseChecklistsCore,
  lockChecklist,
  openRecord,
  registerChecklistHolder,
  removeDraft,
  type Subject,
  saveChecklistAnswers,
} from '../../src/checklists/index.ts';
import { useLocalStore } from '../files/support.ts';
import {
  auditAbout,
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
import {
  FEATURES,
  issuesOf,
  type SaveOffice,
  saveAs,
  saveOffice,
  says,
  trailText,
} from './save-support.ts';
import { blockedBy, callerOf, hangOn, inChange, newDeal, putInState } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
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

const left = (id: string) => leftOf(office.tenantId, id);
const reason = 'person_asked';
const byModule = (which: ErasedWhich) =>
  inChange(office.callers.owner, (change) => eraseChecklists(change, { ...which, reason }));
const core = (which: ErasedWhich, more: { at?: Date } = {}) =>
  inChange(office.callers.owner, ({ tx, actor }) =>
    eraseChecklistsCore(tx, which, { by: actor, reason, ...more }),
  );
const byPerson = (id: string, commandId = newId()) =>
  eraseChecklist(office.callers.owner, { commandId, id, reason });

/** A locked checklist with everything on it, on a car and on a deal. */
async function onTwo() {
  const one = await fullOne(office, 'locked');
  const [car] = (await subjectsIn(office.tenantId, one.id)) as [Subject];
  const deal = await newDeal(office.callers.owner);
  await hangOn(office.tenantId, one.id, deal);
  expect(await left(one.id)).toEqual({ ...FULL, subjects: 2 });
  return { ...one, car, deal };
}

describe('an erasure', () => {
  const ways: [string, (one: { id: string; car: Subject }) => Promise<unknown>, string[]][] = [
    ['of a module, by one of its records', ({ car }) => byModule({ subject: car }), []],
    ['of a module, by its id', ({ id }) => byModule({ id }), []],
    ['of the core alone', ({ car }) => core({ subject: car }), []],
    ['of a person', ({ id }) => byPerson(id), ['checklist.removed']],
  ];
  it.each(ways)('%s takes a locked one off both records with all it has', async (_, erase, too) => {
    const { tenantId, callers, users } = office;
    const { id, files, car, deal } = await onTwo();
    await erase({ id, car });

    expect(await left(id)).toEqual(NOTHING);
    for (const subject of [car, deal]) {
      expect((await openRecord(callers.owner, subject)).checklists).toEqual([]);
    }
    expect(await filesAfterSweep(office, files)).toEqual([]);
    expect(await auditAbout(tenantId, id, 'checklist.remove')).toEqual([
      { checklistId: id, why: 'erased', reason, version: 3, answers: 1, photos: 1 },
    ]);
    expect(await goneEvents(tenantId, id)).toEqual(['checklist.erased', ...too]);
    expect(await erasuresOf(tenantId, id)).toEqual([
      { kind: 'checklist', by: users.owner, at: expect.anything() },
    ]);
    expect(await trailText(tenantId)).not.toContain(SECRET);
  });

  it('takes every checklist of the record and none of another', async () => {
    const { callers, tenantId } = office;
    const deal = await newDeal(callers.owner);
    const ids = [await office.begin(), await office.begin(), await office.begin()] as const;
    for (const id of ids.slice(0, 2)) await hangOn(tenantId, id, deal);
    await putInState(tenantId, ids[0], 'locked');
    expect(await byModule({ subject: deal })).toEqual({ count: 2 });
    expect((await Promise.all(ids.map(left))).map((row) => row?.checklists)).toEqual([0, 0, 1]);
  });

  it('that finds nothing changes nothing and is no error', async () => {
    const { callers, tenantId } = office;
    const { id, car } = await onTwo();
    await core({ subject: car });
    const before = await erasuresOf(tenantId, id);
    const others: ErasedWhich[] = [
      { subject: car },
      { id },
      { id: newId() },
      { subject: await newDeal(callers.owner) },
      // A record of a type nobody here knows.
      { subject: { typeId: newId(), id: newId() } },
    ];
    for (const which of others) {
      expect(await core(which)).toEqual({ count: 0 });
      expect(await byModule(which)).toEqual({ count: 0 });
    }
    expect(await erasuresOf(tenantId, id)).toEqual(before);
    expect(await auditAbout(tenantId, id, 'checklist.remove')).toHaveLength(1);
    expect(await goneEvents(tenantId, id)).toHaveLength(1);
  });

  it('takes a code for its reason and never text, which the audit log would keep', async () => {
    const id = await office.begin();
    const given = (code: string) =>
      inChange(office.callers.owner, ({ tx, actor }) =>
        eraseChecklistsCore(tx, { id }, { by: actor, reason: code }),
      );
    const texts = ['', ' ', 'Anna asked', 'anna@example.test', 'Anna', 'a\nb', 'a\n', '_a'];
    for (const text of [...texts, 'x'.repeat(41)]) {
      expect(await issuesOf(given(text))).toEqual([{ path: 'reason', code: 'characters' }]);
      const change = inChange(office.callers.owner, (c) =>
        eraseChecklists(c, { id, reason: text }),
      );
      expect(await issuesOf(change)).toEqual([{ path: 'reason', code: 'characters' }]);
    }
    expect((await left(id))?.checklists).toBe(1);
    expect(await given('x'.repeat(40))).toEqual({ count: 1 });
  });

  it('done again after a restore keeps the time it had', async () => {
    const id = await office.begin();
    const then = new Date('2026-05-06T07:08:09.123Z');
    expect(await core({ id }, { at: then })).toEqual({ count: 1 });
    const [row] = await erasuresOf(office.tenantId, id);
    expect(new Date(row?.at as string)).toEqual(then);
  });
});

describe('a person who erases', () => {
  it('is told how many records referred to it, those they may not read too', async () => {
    const { id } = await onTwo();
    // The seller reads no deal.
    const input = { commandId: newId(), id, reason };
    expect(await eraseChecklist(office.callers.seller, input)).toEqual({ id, records: 2 });
    expect(await auditAbout(office.tenantId, id, 'checklist.erase')).toEqual([
      { checklistId: id, records: 2 },
    ]);
  });

  it('needs read, and is a person', async () => {
    const id = await office.begin();
    const input = { commandId: newId(), id, reason };
    const key = await callerOf(office, 'owner', { userId: null });
    await expect(eraseChecklist(key, input)).rejects.toThrow(ForbiddenError);
    const nobody = await callerOf(office, 'nobody');
    await expect(eraseChecklist(nobody, input)).rejects.toThrow(NotFoundError);
    await expect(byPerson(newId())).rejects.toThrow(NotFoundError);
    await expect(byPerson('x')).rejects.toThrow(NotFoundError);
    expect((await left(id))?.checklists).toBe(1);
  });

  it('chooses from the reasons of the contract, each with a text', async () => {
    const shape = contract.checklists.erase['~orpc'].inputSchema as unknown as {
      shape: { reason: { options: readonly string[] } };
    };
    expect(shape.shape.reason.options).toEqual(ERASE_REASONS);
    expect(Object.keys(en.assistant.card.eraseReasons)).toEqual(ERASE_REASONS);
    for (const each of ERASE_REASONS) {
      const id = await office.begin();
      await eraseChecklist(office.callers.owner, { commandId: newId(), id, reason: each });
      expect(await auditAbout(office.tenantId, id, 'checklist.remove')).toMatchObject([
        { why: 'erased', reason: each },
      ]);
    }
  });

  it('is answered the same command again, although nothing is left', async () => {
    const id = await office.begin();
    const commandId = newId();
    expect(await byPerson(id, commandId)).toEqual({ id, records: 1 });
    expect(await byPerson(id, commandId)).toEqual({ id, records: 0 });
    expect(await auditAbout(office.tenantId, id, 'checklist.erase')).toHaveLength(1);
    await expect(byPerson(id)).rejects.toThrow(NotFoundError);
    // The command of somebody else is none of theirs.
    const theirs = eraseChecklist(office.callers.seller, { commandId, id, reason });
    await expect(theirs).rejects.toThrow(ValidationError);
  });

  it('is not stopped by a holder that has finished with it', async () => {
    const id = await office.begin();
    const remove = registerChecklistHolder('chk_erase', {
      mayFill: async () => false,
      holds: async (_tx, asked) => (asked === id ? 'finished' : null),
    });
    try {
      expect(await byPerson(id)).toEqual({ id, records: 1 });
    } finally {
      remove();
    }
  });

  it('is told by `can` that they may: with the grant, and as a person', () => {
    const may = (manages: boolean | undefined, userId: string | null) =>
      canOf({
        rights: { change: false, fill: false },
        checklist: { state: 'complete', locked: true },
        actor: { userId },
        manages,
      }).erase;
    expect([may(true, newId()), may(false, newId()), may(undefined, newId())]).toEqual([
      ...[true, false, false],
    ]);
    expect(may(true, null)).toBe(false);
  });
});

describe('at the same time as another change', () => {
  /** Runs `late` while the change of `first` is open and until it waits for it; answers `late`. */
  async function whileFirst<T>(
    first: (tx: TenantWriteTx) => Promise<unknown>,
    late: () => Promise<T>,
  ): Promise<T> {
    let waiting: Promise<T> | undefined;
    await inChange(office.callers.owner, async ({ tx }) => {
      await first(tx);
      waiting = late();
      waiting.catch(() => {});
      await blockedBy(tx);
    });
    return waiting as Promise<T>;
  }
  const change = (tx: TenantWriteTx) => ({ tx, actor: office.callers.owner.actor });
  const eraseIn = (id: string) => (tx: TenantWriteTx) =>
    eraseChecklists(change(tx), { id, reason });

  it('an erasure that waits for a save takes what it wrote too', async () => {
    const id = await office.begin();
    const save = { id, linkId: newId(), photos: [], answers: [says(SECRET)] };
    await whileFirst(
      (tx) => saveChecklistAnswers({ ...change(tx), features: FEATURES }, save),
      () => byPerson(id),
    );
    expect(await left(id)).toEqual(NOTHING);
    expect(await auditAbout(office.tenantId, id, 'checklist.remove')).toMatchObject([
      { version: 2, answers: 1 },
    ]);
  });

  it('an erasure that waits for a lock or an attachment is not stopped by it', async () => {
    const { owner } = office.callers;
    const [locked, attached] = [await office.begin(), await office.begin()];
    await putInState(office.tenantId, locked, 'complete');
    const by = await newDeal(owner);
    const lock = (tx: TenantWriteTx) =>
      tx.query(
        `update tenant.checklists
            set locked_at = now(), locked_by_type = $3::uuid, locked_by_id = $4::uuid
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, locked, by.typeId, by.id],
      );
    expect(await whileFirst(lock, () => byPerson(locked))).toEqual({ id: locked, records: 1 });
    expect(await left(locked)).toEqual(NOTHING);

    const [from] = (await subjectsIn(office.tenantId, attached)) as [Subject];
    const attach = (tx: TenantWriteTx) => attachChecklists(change(tx), { from, to: by });
    expect(await whileFirst(attach, () => byPerson(attached))).toEqual({
      ...{ id: attached, records: 2 },
    });
    expect(await left(attached)).toEqual(NOTHING);
  });

  it('a save, a lock, an attachment and an erasure that wait for one find nothing', async () => {
    const { owner } = office.callers;
    const to = await newDeal(owner);
    const late: [string, (id: string, from: Subject) => Promise<unknown>, unknown][] = [
      ['save', (id) => saveAs(office, 'owner', id, { answers: [says(SECRET)] }), NotFoundError],
      [
        'lock',
        (id) => inChange(owner, (c) => lockChecklist({ ...c, features: FEATURES }, { id, by: to })),
        NotFoundError,
      ],
      ['attach', (_, from) => inChange(owner, (c) => attachChecklists(c, { from, to })), 0],
      ['erase', (id) => byModule({ id }), 0],
      ['a person', (id) => byPerson(id), NotFoundError],
    ];
    for (const [name, come, outcome] of late) {
      const id = await office.begin();
      const [from] = (await subjectsIn(office.tenantId, id)) as [Subject];
      const coming = whileFirst(eraseIn(id), () => come(id, from));
      if (outcome === 0) expect(await coming, name).toEqual({ count: 0 });
      else await expect(coming, name).rejects.toThrow(NotFoundError);
      expect(await left(id), name).toEqual(NOTHING);
      expect(await auditAbout(office.tenantId, id, 'checklist.remove'), name).toHaveLength(1);
    }
  });
});

it('a draft that is removed takes the report under way and its file along too', async () => {
  const { id, files } = await fullOne(office, 'draft');
  expect(await left(id)).toEqual(FULL);
  await removeDraft(office.callers.owner, { commandId: newId(), id });
  expect(await left(id)).toEqual(NOTHING);
  expect(await filesAfterSweep(office, files)).toEqual([]);
  // Nobody was forgotten: a restore may bring it back.
  expect(await erasuresOf(office.tenantId, id)).toEqual([]);
  expect(await trailText(office.tenantId)).not.toContain(SECRET);
});
