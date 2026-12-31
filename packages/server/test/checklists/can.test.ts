// Who may do what with a checklist (step TPREP1S04; docs/design/part-50.md 6.1, "What a person may do
// comes from the server"; autobuild/SPEC.md Q50.104, Q50.110): `access.ts` before and inside a
// change, the person a checklist was given to, the holders, and for every role `can` against what
// the procedures do.
import { ForbiddenError } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { NotFoundError } from '@erp/records';
import { testRecordTable } from '@erp/records/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CHECKLIST_ACTIONS } from '../../src/checklists/can.ts';
import { heldBy } from '../../src/checklists/holders.ts';
import {
  accessTo,
  type ChecklistCan,
  type ChecklistHolder,
  type ChecklistReader,
  canOf,
  holdChecklist,
  openChecklist,
  registerChecklistHolder,
  type Subject,
} from '../../src/checklists/index.ts';
import { testApp } from '../../src/testing.ts';
import {
  blockedBy,
  CAR,
  callerOf,
  disagreeOn,
  giveTo,
  hangOn,
  inChange,
  newCar,
  newDeal,
  photoOf,
  publishedTemplate,
  putInState,
  type RecordOffice,
  RIGHTS,
  ROLES,
  type Role,
  recordOffice,
  started,
  startOf,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const undo: (() => void)[] = [];
afterEach(() => {
  for (const remove of undo.splice(0)) remove();
});
const holder = (key: string, more: Partial<ChecklistHolder>): void => {
  const nothing: ChecklistHolder = { mayFill: async () => false, holds: async () => null };
  undo.push(registerChecklistHolder(key, { ...nothing, ...more }));
};

let office: RecordOffice;
const callers = {} as Record<Role, ChecklistReader>;
let template: string;
beforeAll(async () => {
  office = await recordOffice();
  for (const who of ROLES) callers[who] = await callerOf(office, who);
  template = await publishedTemplate(office);
}, 60_000);

const begin = (subject: Subject) => started(callers.owner, { templateId: template }, subject);
const hold = (who: Role, id: string, right: 'read' | 'change' | 'fill') =>
  inChange(callers[who], ({ tx, actor }) =>
    holdChecklist(tx, { actor, access: callers[who].access }, id, right),
  );
const outcomeOf = (run: Promise<unknown>): Promise<string> =>
  run.then(
    () => 'ok',
    (error: unknown) => {
      if (error instanceof NotFoundError) return 'not_found';
      if (error instanceof ForbiddenError) return 'forbidden';
      throw error;
    },
  );
/** The answers of `holdChecklist` for the three rights. */
const heldRights = async (who: Role, id: string) => ({
  read: await outcomeOf(hold(who, id, 'read')),
  change: await outcomeOf(hold(who, id, 'change')),
  fill: await outcomeOf(hold(who, id, 'fill')),
});
const yes = (can: ChecklistCan) => CHECKLIST_ACTIONS.filter((action) => can[action]);

describe('the rights on a checklist', () => {
  it('come from the records it hangs on', async () => {
    const id = await begin(await newCar(callers.owner));
    for (const who of ROLES) {
      const { car } = RIGHTS[who];
      if (car === 'none') {
        await expect(accessTo(callers[who], id), who).rejects.toThrow(NotFoundError);
      } else {
        const { rights } = await accessTo(callers[who], id);
        const change = car === 'change';
        expect(rights, who).toMatchObject({ change, fill: change, hiddenSubjects: 0 });
      }
      const refused = car === 'none' ? 'not_found' : car === 'read' ? 'forbidden' : 'ok';
      expect(await heldRights(who, id), who).toEqual({
        ...{ read: car === 'none' ? 'not_found' : 'ok', change: refused, fill: refused },
      });
    }
    for (const nothing of [newId(), 'x']) {
      expect(await outcomeOf(accessTo(callers.owner, nothing))).toBe('not_found');
      expect(await outcomeOf(hold('owner', nothing, 'read'))).toBe('not_found');
    }
  });

  it('come from the first record by type and id that gives them', async () => {
    const cars = [await newCar(callers.owner), await newCar(callers.owner)];
    const deal = await newDeal(callers.owner);
    const id = await begin(deal);
    for (const car of cars) await hangOn(office.tenantId, id, car);
    const [first] = cars.map((car) => car.id).sort();
    // The type of the cars comes before that of the deals.
    const through = async (who: Role, right: 'read' | 'change' | 'fill') =>
      (await hold(who, id, right)).through;
    expect(await through('owner', 'change')).toEqual({ typeId: CAR, id: first });
    expect(await through('viewer', 'read')).toEqual({ typeId: CAR, id: first });
    // Who only reads cars changes it through the deal.
    expect(await through('buyer', 'change')).toEqual(deal);
    expect(await through('buyer', 'fill')).toEqual(deal);
    expect((await accessTo(callers.buyer, id)).rights).toMatchObject({ change: true });
  });

  it('are gone with the record, also between the answer and the change', async () => {
    const car = await newCar(callers.owner);
    const id = await begin(car);
    expect((await accessTo(callers.owner, id)).rights.change).toBe(true);
    await callers.owner.store.remove(CAR, car.id, { expectedVersion: 1 });
    expect(await outcomeOf(accessTo(callers.owner, id))).toBe('not_found');
    expect(await heldRights('owner', id)).toEqual({
      ...{ read: 'not_found', change: 'not_found', fill: 'not_found' },
    });
  });

  it('hold the record until the change ends', async () => {
    const car = await newCar(callers.owner);
    const id = await begin(car);
    const { owner } = callers;
    let removed = false;
    let removal: Promise<unknown> | undefined;
    await inChange(owner, async ({ tx, actor }) => {
      const held = await holdChecklist(tx, { actor, access: owner.access }, id, 'change');
      expect(held).toMatchObject({ id, state: 'draft', locked: false, through: car });
      removal = owner.store.remove(CAR, car.id, { expectedVersion: 1 }).then(() => {
        removed = true;
      });
      await blockedBy(tx);
      expect(removed).toBe(false);
    });
    await removal;
    expect(removed).toBe(true);
  });

  it('are judged by what a removal under way leaves, by the next record if there is one', async () => {
    for (const more of [0, 1]) {
      const cars = [await newCar(callers.owner), await newCar(callers.owner)];
      const [first, second] = cars.sort((a, b) => (a.id < b.id ? -1 : 1)) as [Subject, Subject];
      const id = await begin(first);
      if (more === 1) await hangOn(office.tenantId, id, second);
      let waiting: Promise<unknown> | undefined;
      await inChange(callers.owner, async ({ tx }) => {
        // As the record store removes: the row `for update`, then its `deleted_at`.
        const table = testRecordTable();
        const where = 'where tenant_id = $1::uuid and id = $2::uuid';
        await tx.query(`select 1 from ${table} ${where} for update`, [tx.tenantId, first.id]);
        await tx.query(`update ${table} set deleted_at = now() ${where}`, [tx.tenantId, first.id]);
        // It still saw the record, and now waits for it.
        waiting = hold('owner', id, 'change').then(
          ({ through }) => through,
          (error: unknown) => error,
        );
        await blockedBy(tx);
      });
      expect(await waiting).toEqual(more === 1 ? second : expect.any(NotFoundError));
    }
  });

  it('hold the checklist too: a second change waits for the first and reads what it left', async () => {
    const id = await begin(await newCar(callers.owner));
    let second: ReturnType<typeof hold> | undefined;
    await inChange(callers.owner, async ({ tx, actor }) => {
      await holdChecklist(tx, { actor, access: callers.owner.access }, id, 'change');
      second = hold('owner', id, 'change');
      await blockedBy(tx);
      await tx.query(
        `update tenant.checklists set version = 7 where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, id],
      );
    });
    expect((await second)?.version).toBe(7);
  });

  it('are asked again once the checklist is held: the record is off it, or another fills it in', async () => {
    for (const [who, right, sql] of [
      [
        'owner',
        'change',
        'delete from tenant.checklist_subjects where tenant_id = $1::uuid and checklist_id = $2::uuid',
      ],
      [
        'viewer',
        'fill',
        'update tenant.checklists set filler_id = null where tenant_id = $1::uuid and id = $2::uuid',
      ],
    ] as const) {
      const id = await begin(await newCar(callers.owner));
      await giveTo(office.tenantId, id, office.users.viewer);
      let waiting: Promise<string> | undefined;
      await inChange(callers.owner, async ({ tx, actor }) => {
        await holdChecklist(tx, { actor, access: callers.owner.access }, id, 'change');
        // It saw the record and the person it was given to, and now waits for the checklist.
        waiting = outcomeOf(hold(who, id, right));
        await blockedBy(tx);
        await tx.query(sql, [tx.tenantId, id]);
      });
      expect(await waiting, who).toBe(who === 'owner' ? 'not_found' : 'forbidden');
    }
  });
});

describe('who fills it in without the right to change the record', () => {
  it('is the person it was given to: fill in, and nothing else', async () => {
    const id = await begin(await newCar(callers.owner));
    await giveTo(office.tenantId, id, office.users.viewer);
    expect((await accessTo(callers.viewer, id)).rights).toMatchObject({
      change: false,
      fill: true,
    });
    expect(await heldRights('viewer', id)).toEqual({
      ...{ read: 'ok', change: 'forbidden', fill: 'ok' },
    });
    expect(yes((await openChecklist(callers.viewer, id)).can)).toEqual(['fill', 'complete']);
    // Another reader of the car has nothing of it.
    expect(await heldRights('buyer', id)).toEqual({
      ...{ read: 'ok', change: 'forbidden', fill: 'forbidden' },
    });
    expect(yes((await openChecklist(callers.buyer, id)).can)).toEqual([]);
  });

  it('is not the person it was given to when they may not read the record', async () => {
    const id = await begin(await newCar(callers.owner));
    await giveTo(office.tenantId, id, office.users.nobody);
    expect(await outcomeOf(accessTo(callers.nobody, id))).toBe('not_found');
    expect((await heldRights('nobody', id)).fill).toBe('not_found');
  });

  it('is whom a holder names, only with read on the record', async () => {
    const [mine, other] = [
      await begin(await newCar(callers.owner)),
      await begin(await newCar(callers.owner)),
    ];
    const asked: (string | null)[] = [];
    holder('chk_holder', {
      mayFill: async ({ db, actor }, id) => {
        // The handle reads in the workspace, inside a change in its transaction.
        const [row] = await db.read((tx) => tx.query<{ n: number }>('select 1 as n'));
        asked.push(actor.userId);
        return row?.n === 1 && id === mine;
      },
    });
    expect((await accessTo(callers.viewer, mine)).rights).toMatchObject({
      ...{ change: false, fill: true },
    });
    expect(yes((await openChecklist(callers.viewer, mine)).can)).toEqual(['fill', 'complete']);
    expect(await heldRights('viewer', mine)).toEqual({
      ...{ read: 'ok', change: 'forbidden', fill: 'ok' },
    });
    expect((await heldRights('viewer', other)).fill).toBe('forbidden');
    expect(await outcomeOf(accessTo(callers.nobody, mine))).toBe('not_found');
    expect((await heldRights('nobody', mine)).fill).toBe('not_found');
    expect(asked).not.toContain(office.users.nobody);
    for (const remove of undo.splice(0)) remove();
    expect((await heldRights('viewer', mine)).fill).toBe('forbidden');
  });

  it('knows each holder once, and `finished` comes before `open`', async () => {
    expect(() => holder('Not a key', {})).toThrow(TypeError);
    holder('chk_first', { holds: async () => 'open' });
    expect(() => holder('chk_first', {})).toThrow('there already');
    const ask = () => inChange(callers.owner, ({ tx }) => heldBy(tx, newId()));
    expect(await ask()).toBe('open');
    holder('chk_second', { holds: async () => 'finished' });
    expect(await ask()).toBe('finished');
    for (const remove of undo.splice(0)) remove();
    expect(await ask()).toBeNull();
  });
});

describe('`can`', () => {
  it('lets nobody fill in a complete or a locked one', () => {
    const rights = { change: true, fill: true };
    const actor = { userId: newId() };
    const fill = (state: 'draft' | 'complete', locked: boolean) =>
      canOf({ rights, actor, checklist: { state, locked } }).fill;
    expect(fill('draft', false)).toBe(true);
    expect(fill('complete', false)).toBe(false);
    expect(fill('complete', true)).toBe(false);
    // A photo may be set aside until the lock, by who may change the checklist.
    const setAside = (change: boolean, locked: boolean) =>
      canOf({ rights: { change, fill: true }, actor, checklist: { state: 'complete', locked } })
        .setPhotoAside;
    expect([setAside(true, false), setAside(true, true), setAside(false, false)]).toEqual([
      ...[true, false, false],
    ]);
    const none = canOf({
      ...{ rights: { change: false, fill: false }, checklist: { state: 'draft', locked: false } },
      actor,
    });
    expect(yes(none)).toEqual([]);
    // Opening one again needs a person: an API key with the same rights is nobody.
    const reopen = (userId: string | null) =>
      canOf({ rights, actor: { userId }, checklist: { state: 'complete', locked: false } }).reopen;
    expect([reopen(actor.userId), reopen(null)]).toEqual([true, false]);
  });

  it('says for a support session why something is not there', async () => {
    const id = await begin(await newCar(callers.owner));
    const support = await callerOf(office, 'owner', { staffId: newId() });
    const own = await openChecklist(callers.owner, id);
    const theirs = await openChecklist(support, id);
    expect([own.blocked, theirs.blocked]).toEqual([null, 'support']);
    // What their own rights give stays.
    expect([theirs.can.fill, theirs.can.start]).toEqual([true, true]);
  });

  // Each action whose procedure is there, for every role and state, against what that procedure
  // answers. A step that brings a procedure adds its action here.
  const app = testApp();
  const STATES = ['draft', 'complete', 'locked'] as const;
  const cases = ROLES.flatMap((who) =>
    (['car', 'deal'] as const).flatMap((on) => STATES.map((state) => ({ who, on, state }))),
  );
  it.each(cases)('is what the procedures do: $who, a $on, $state', async ({ who, on, state }) => {
    const { owner } = callers;
    const subject = await (on === 'car' ? newCar(owner) : newDeal(owner));
    const id = await begin(subject);
    const photo = await photoOf(office.tenantId, id, 'damage');
    await putInState(office.tenantId, id, state);
    const as = app.as(office.sessions[who], office.host);
    const right = RIGHTS[who][on];

    const got = await as.call('checklists.get', { id });
    const listed = await as.call('checklists.on', { subject });
    const begun = await as.call('checklists.start', startOf({ templateId: template }, subject));
    const setAside = await as.call('checklists.setPhotoAside', {
      ...{ commandId: newId(), id, photoId: photo.id, reason: 'Blurred' },
    });
    const saved = await as.call('checklists.save', {
      ...{ commandId: newId(), id, photos: [] },
      answers: [
        {
          ...{ itemKey: 'damage', base: null, state: 'ok', value: null, note: null },
          answeredAt: '2026-05-06T07:08:09.123Z',
        },
      ],
    });
    // The end of a checklist, each on one of its own in the same state.
    const own = async (rival: boolean) => {
      const other = await begin(subject);
      if (rival) await disagreeOn(office.tenantId, other);
      await putInState(office.tenantId, other, state);
      return other;
    };
    const chosen = await as.call('checklists.choose', {
      ...{ commandId: newId(), id: await own(true), itemKey: 'damage', take: 'stored' },
      expectedVersion: 2,
    });
    const completed = await as.call('checklists.save', {
      ...{ commandId: newId(), id: await own(false), photos: [], complete: true },
      answers: [],
    });
    const reopened = await as.call('checklists.reopen', {
      ...{ commandId: newId(), id: await own(false), reason: 'A mistake', expectedVersion: 1 },
    });
    const removed = await as.call('checklists.removeDraft', {
      ...{ commandId: newId(), id: await own(false) },
    });
    const ends = [chosen, completed, reopened, removed];
    if (right === 'none') {
      for (const { status } of [got, listed, begun, setAside, saved, ...ends]) {
        expect(status).toBe(404);
      }
      return;
    }
    expect([got.status, listed.status]).toEqual([200, 200]);
    const { can } = got.data as { can: ChecklistCan };
    const list = listed.data as {
      checklists: { id: string; can: ChecklistCan }[];
      can: { start: boolean };
    };
    // The list says the same as the checklist itself.
    expect(list.checklists).toMatchObject([{ id, can }]);
    expect(list.can.start).toBe(can.start);

    expect(begun.status).toBe(can.start ? 200 : 403);
    // Who may change it is told `locked` or `complete`; who may only read it is refused whatever its state.
    const refused = right === 'read' ? 403 : 422;
    expect(setAside.status).toBe(can.setPhotoAside ? 200 : refused);
    expect(saved.status).toBe(can.fill ? 200 : refused);
    expect(ends.map(({ status }) => status)).toEqual(
      [can.choose, can.complete, can.reopen, can.removeDraft].map((may) => (may ? 200 : refused)),
    );
    const allowed = {
      draft: ['fill', 'choose', 'complete', 'setPhotoAside', 'removeDraft', 'start'],
      complete: ['reopen', 'setPhotoAside', 'start'],
      locked: ['start'],
    }[state];
    expect(yes(can)).toEqual(right === 'read' ? [] : allowed);
  });
});
