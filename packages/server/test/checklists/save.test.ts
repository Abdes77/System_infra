// `checklists.save` (step TPREP1S05; docs/design/part-50.md 6.2 and 12; autobuild/SPEC.md Q50.105,
// Q50.118): each point of the design for people, who may save, a command that comes twice, what is
// refused before anything is written, and that no answer is in an audit row, an event or an error.
import { ForbiddenError } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { NotFoundError } from '@erp/records';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  type AnswerInput,
  type ChecklistCan,
  openChecklist,
  type PhotoInput,
  registerChecklistHolder,
  type SaveInput,
  saveChecklist,
} from '../../src/checklists/index.ts';
import { testApp } from '../../src/testing.ts';
import { useLocalStore } from '../files/support.ts';
import {
  at,
  damageOf,
  FEATURES,
  issuesOf,
  PEOPLE,
  type Person,
  personOf,
  pointsFor,
  refusalOf,
  rowsOf,
  type SaveOffice,
  saveAs,
  saveOffice,
  says,
  trailOf,
  trailText,
  upload,
} from './save-support.ts';
import { callerOf, giveTo, nameOf, putInState, type Role } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

let office: SaveOffice;
beforeAll(async () => {
  office = await saveOffice();
}, 60_000);
const undo: (() => void)[] = [];
afterEach(() => {
  for (const remove of undo.splice(0)) remove();
  vi.unstubAllEnvs();
});

const begin = () => office.begin();
const save = (who: Person, id: string, input: Partial<SaveInput>, commandId = newId()) =>
  saveAs(office, who, id, input, commandId);
const rows = (id: string) => rowsOf(office.tenantId, id);
const trail = (id: string) => trailOf(office.tenantId, id);

describe('each point of the design, for people', () => {
  pointsFor(
    () => office,
    () => PEOPLE.map((who) => personOf(office, who)),
  );

  it('1: a complete and a locked one take nothing', async () => {
    for (const state of ['complete', 'locked'] as const) {
      const id = await begin();
      await putInState(office.tenantId, id, state);
      const before = await rows(id);
      expect(await issuesOf(save('owner', id, { answers: [says('A')] }))).toEqual([
        { path: 'id', code: state },
      ]);
      expect(await issuesOf(save('owner', id, { complete: true }))).toEqual([
        { path: 'id', code: state },
      ]);
      expect(await rows(id)).toEqual(before);
    }
  });

  it('6: photos are only added, and the same id is one photo', async () => {
    useLocalStore();
    const id = await begin();
    const photo = async (): Promise<PhotoInput> => ({
      ...{ id: newId(), itemKey: 'damage', takenAt: at(1) },
      fileId: await upload(office.tenantId, office.users.viewer),
    });
    const first = await photo();
    const one = await save('viewer', id, { photos: [first] });
    expect(one).toMatchObject({ version: 2, items: [], repeated: false });
    // Another command with the same photo: nothing is new.
    expect(await save('viewer', id, { photos: [first] })).toMatchObject({ version: 2 });
    expect(await save('viewer', id, { photos: [first, await photo()] })).toMatchObject({
      version: 3,
    });
    const { audit, events } = await trail(id);
    expect(audit.map(({ detail }) => detail.photos)).toEqual([1, 0, 1]);
    expect(events.filter(({ topic }) => topic === 'checklist.photos.added')).toHaveLength(2);
  });
});

describe('what a save answers', () => {
  it('is the outcome of each answer and the version of the stored one', async () => {
    const id = await begin();
    const keys = (note: string | null) => says(note, { itemKey: 'keys' });
    expect(await save('owner', id, { answers: [says('A'), keys(null)] })).toEqual({
      ...{ version: 2, complete: false, missing: [], reason: null, repeated: false },
      items: [
        { itemKey: 'damage', version: 2, outcome: 'stored' },
        { itemKey: 'keys', version: 2, outcome: 'stored' },
      ],
    });
    expect(await save('seller', id, { answers: [says('B'), keys(null)] })).toEqual({
      ...{ version: 3, complete: false, reason: null, repeated: false },
      items: [
        { itemKey: 'damage', version: 3, outcome: 'rival' },
        { itemKey: 'keys', version: 2, outcome: 'same' },
      ],
      missing: [{ itemKey: 'damage', missing: 'two_answers' }],
    });
    const third = await save('viewer', id, { answers: [says('C')] });
    expect(third.items).toEqual([{ itemKey: 'damage', version: 3, outcome: 'kept_in_history' }]);
  });

  it('names all that stands in the way, and who completed it once nothing does', async () => {
    const id = await begin();
    expect(await save('owner', id, { complete: true })).toMatchObject({
      ...{ version: 1, complete: false, reason: 'missing' },
      missing: [
        { itemKey: 'damage', missing: 'answer' },
        { itemKey: 'keys', missing: 'answer' },
      ],
    });
    // Every answer and the end in one call are one version.
    const answers = [says('A'), says(null, { itemKey: 'keys' })];
    expect(await save('viewer', id, { answers, complete: true })).toMatchObject({
      ...{ version: 2, complete: true, missing: [], reason: null },
      items: [
        { itemKey: 'damage', version: 2 },
        { itemKey: 'keys', version: 2 },
      ],
    });
    expect(await rows(id)).toMatchObject({ state: 'complete', by: office.users.viewer });
  });

  it('is on the checklist by name: the answer, the other one and, when asked, the earlier', async () => {
    const id = await begin();
    await save('owner', id, { answers: [says('A1')] });
    await save('owner', id, { answers: [says('A2', { base: 2, answeredAt: at(2) })] });
    await save('seller', id, { answers: [says('B', { answeredAt: at(3) })] });
    await save('viewer', id, { answers: [says('C', { answeredAt: at(4) })] });
    const { checklist, history } = await openChecklist(office.callers.viewer, id, 'damage');
    const view = (note: string, who: Role, minute: number) => ({
      ...{ state: 'ok', value: null, note, by: nameOf(who), at: at(minute).toISOString() },
    });
    expect(checklist.sections[0]?.items[0]?.answer).toEqual({
      ...{ ...view('A2', 'owner', 2), version: 4, rival: view('B', 'seller', 3) },
    });
    // The newest first.
    expect(history).toEqual([
      { ...view('C', 'viewer', 4), why: 'third' },
      { ...view('A1', 'owner', 1), why: 'replaced' },
    ]);
    expect((await openChecklist(office.callers.viewer, id)).history).toBeNull();
    expect((await openChecklist(office.callers.viewer, id, 'keys')).history).toEqual([]);
    expect(await issuesOf(openChecklist(office.callers.viewer, id, 'no_such'))).toEqual([
      { path: 'historyOf', code: 'unknown_item' },
    ]);
  });
});

describe('a command that comes twice', () => {
  it('has one effect, and the second answer is the state as it is by then', async () => {
    const id = await begin();
    const commandId = newId();
    const mine = { answers: [says('A')] };
    expect(await save('owner', id, mine, commandId)).toMatchObject({ version: 2, repeated: false });
    // Somebody else changes it before the answer to the first arrives.
    await save('seller', id, { answers: [says('B', { base: 2 })] });
    const before = [await rows(id), await trail(id)];
    expect(await save('owner', id, mine, commandId)).toEqual({
      ...{ version: 3, complete: false, reason: null, repeated: true },
      items: [{ itemKey: 'damage', version: 3, outcome: 'kept_in_history' }],
      missing: [{ itemKey: 'keys', missing: 'answer' }],
    });
    expect([await rows(id), await trail(id)]).toEqual(before);
  });

  it('is answered also when it changed nothing the first time, or was refused to complete', async () => {
    const id = await begin();
    const commandId = newId();
    expect((await save('owner', id, { complete: true }, commandId)).reason).toBe('missing');
    await save('seller', id, { answers: [says('A'), says(null, { itemKey: 'keys' })] });
    // It would be complete now, and it is not completed by a call from before.
    expect(await save('owner', id, { complete: true }, commandId)).toMatchObject({
      ...{ version: 2, complete: false, missing: [], reason: null, repeated: true },
    });
    expect((await rows(id)).state).toBe('draft');
  });

  it('tells a completed one, also to who may not fill in any more', async () => {
    const id = await begin();
    const commandId = newId();
    const all = { answers: [says('A'), says(null, { itemKey: 'keys' })], complete: true };
    expect((await save('viewer', id, all, commandId)).complete).toBe(true);
    await giveTo(office.tenantId, id, null);
    expect(await save('viewer', id, all, commandId)).toMatchObject({
      ...{ version: 2, complete: true, missing: [], reason: null, repeated: true },
      items: [{ outcome: 'same' }, { outcome: 'same' }],
    });
  });

  it('is free again when the first was refused', async () => {
    const id = await begin();
    const commandId = newId();
    const wrong = { answers: [says('A', { itemKey: 'no_such' })] };
    await refusalOf(save('owner', id, wrong, commandId));
    expect(await save('owner', id, { answers: [says('A')] }, commandId)).toMatchObject({
      ...{ version: 2, repeated: false },
    });
  });
});

describe('what is refused before anything is written', () => {
  it('is an unknown point, a value that does not fit and an unknown option, by path and code', async () => {
    const id = await begin();
    const secret = 'zebra crossing';
    const wrong: [Partial<AnswerInput>, string, string][] = [
      [{ itemKey: 'no_such', note: secret }, 'itemKey', 'unknown_item'],
      [{ itemKey: 'fuel', state: null, value: secret }, 'value', 'unknown_option'],
      [{ itemKey: 'keys', value: secret }, 'value', 'value_not_allowed'],
      [{ itemKey: 'keys', state: 'not_applicable' }, 'note', 'note_needed'],
      [{ itemKey: 'keys', note: `${secret}\0` }, 'note', 'characters'],
      [{ itemKey: 'keys', answeredAt: new Date(Number.NaN) }, 'answeredAt', 'invalid_date'],
      [{ itemKey: 'damage' }, 'itemKey', 'duplicate_item'],
    ];
    for (const [more, member, code] of wrong) {
      const answers = [says('A'), says(null, more)];
      const error = await refusalOf(save('owner', id, { answers }));
      expect(error.issues.map((issue) => [issue.path, issue.code])).toEqual([
        [`answers.1.${member}`, code],
      ]);
      expect(JSON.stringify([error.message, error.issues])).not.toContain(secret);
    }
    expect(await rows(id)).toMatchObject({ version: 1, answers: [], past: [] });
    expect(await trail(id)).toEqual({ audit: [], events: [] });
  });

  it('is a save over the limits', async () => {
    const id = await begin();
    const photo = { itemKey: 'damage', takenAt: null };
    const photos = Array.from({ length: 101 }, () => ({ ...photo, id: newId(), fileId: newId() }));
    const answers = Array.from({ length: 101 }, () => says('A'));
    const long = [says('x'.repeat(256 * 1024))];
    for (const [input, path] of [
      [{ answers }, 'answers'],
      [{ photos }, 'photos'],
      [{ answers: long }, 'answers'],
    ] as const) {
      expect(await issuesOf(save('owner', id, input))).toEqual([{ path, code: 'too_large' }]);
    }
  });

  it('is a photo that cannot be taken, with the answers beside it', async () => {
    useLocalStore();
    const id = await begin();
    const photos = [{ id: newId(), itemKey: 'damage', fileId: newId(), takenAt: null }];
    await refusalOf(save('owner', id, { answers: [says('A')], photos }));
    expect(await rows(id)).toMatchObject({ version: 1, answers: [] });
  });
});

describe('who may save', () => {
  const app = testApp();
  const through = (who: Role, id: string) =>
    app.as(office.sessions[who], office.host).call('checklists.save', {
      ...{ commandId: newId(), id, photos: [] },
      answers: [{ ...says(`from ${who}`), answeredAt: at(1).toISOString() }],
    });
  const canFill = async (who: Role, id: string) => {
    const got = await app.as(office.sessions[who], office.host).call('checklists.get', { id });
    return (got.data as { can: ChecklistCan }).can.fill;
  };

  it('is the person it was given to, without the right to change the record', async () => {
    const id = await begin();
    expect(await canFill('viewer', id)).toBe(true);
    const { status, data } = await through('viewer', id);
    expect([status, data]).toMatchObject([200, { version: 2, items: [{ outcome: 'stored' }] }]);
    // Another reader of the same record, and one who may not read it.
    expect((await through('buyer', id)).status).toBe(403);
    expect((await through('nobody', id)).status).toBe(404);
    // Given to one who may not read the record: still nothing is there.
    await giveTo(office.tenantId, id, office.users.nobody);
    expect((await through('nobody', id)).status).toBe(404);
    expect((await through('viewer', id)).status).toBe(403);
    expect(await damageOf(office.tenantId, id)).toMatchObject({ checklist: 2 });
  });

  it('is whom a holder names, only with read on the record', async () => {
    const id = await begin();
    await giveTo(office.tenantId, id, null);
    expect((await through('buyer', id)).status).toBe(403);
    undo.push(
      registerChecklistHolder('chk_save', {
        mayFill: async (_c, checklistId) => checklistId === id,
        holds: async () => null,
      }),
    );
    expect(await canFill('buyer', id)).toBe(true);
    expect((await through('buyer', id)).status).toBe(200);
    expect((await through('nobody', id)).status).toBe(404);
  });

  it('gets the errors of the module', async () => {
    const id = await begin();
    const buyer = { ...(await callerOf(office, 'buyer')), features: FEATURES };
    const nobody = { ...(await callerOf(office, 'nobody')), features: FEATURES };
    const input = { commandId: newId(), id, answers: [says('A')], photos: [] };
    await expect(saveChecklist(buyer, input)).rejects.toThrow(ForbiddenError);
    await expect(saveChecklist(nobody, input)).rejects.toThrow(NotFoundError);
    await expect(saveChecklist(buyer, { ...input, id: newId() })).rejects.toThrow(NotFoundError);
  });
});

it('no answer and no note is in an audit row, an event or an error', async () => {
  const id = await begin();
  // The last one is of the answers that were refused above.
  const words = ['walrus', 'pelican', 'ostrich', 'ferret', 'zebra'];
  const [note, other, text, third] = words as [string, string, string, string];
  const remarks = says(null, { itemKey: 'remarks', state: null, value: text });
  await save('owner', id, { answers: [says(note), remarks] });
  await save('seller', id, { answers: [says(other)] });
  await save('viewer', id, { answers: [says(third)], complete: true });
  const { audit } = await trail(id);
  expect(audit[1]).toEqual({
    action: 'checklist.save',
    detail: {
      ...{ checklistId: id, version: 3, completed: false, photos: 0 },
      items: [{ itemKey: 'damage', version: 3, outcome: 'rival' }],
    },
  });
  const everything = await trailText(office.tenantId);
  // It is the text the rows are in.
  expect(everything).toContain(id);
  for (const word of words) expect(everything).not.toContain(word);

  await putInState(office.tenantId, id, 'locked');
  const refused = await refusalOf(save('owner', id, { answers: [says(note)] }));
  expect(JSON.stringify([refused.message, refused.issues])).not.toContain(note);
});
