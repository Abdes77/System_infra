// Reading checklists (step TPREP1S04; docs/design/part-50.md 5.1, 7 and 12; autobuild/SPEC.md
// Q50.104, Q50.119): whoever may read one of the records of a checklist reads all of it, and of the
// other records learns only how many there are; whoever may read none gets the answer of an id that
// is not there, whichever procedure is asked.
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { NotFoundError } from '@erp/records';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  type ChecklistReader,
  checklistOf,
  checklistsOn,
  type Subject,
} from '../../src/checklists/index.ts';
import { testApp } from '../../src/testing.ts';
import {
  CAR,
  callerOf,
  choice,
  DEAL,
  docOf,
  hangOn,
  nameOf,
  newCar,
  newDeal,
  point,
  publishedTemplate,
  putInState,
  type RecordOffice,
  type Role,
  recordOffice,
  started,
  startOf,
  stored,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const DOC = docOf(
  point('damage', 'No damage'),
  choice('fuel', { full: 'Full', empty: 'Empty' }),
  point('front', 'The front', { kind: 'photo' }),
  point('keys', 'Both keys'),
);

let office: RecordOffice;
let other: RecordOffice;
let owner: ChecklistReader;
let template: string;
beforeAll(async () => {
  [office, other] = await Promise.all([recordOffice(), recordOffice()]);
  owner = await callerOf(office, 'owner');
  template = await publishedTemplate(office, { doc: DOC });
}, 60_000);

const app = testApp();
const call = (who: Role, procedure: string, input: unknown) =>
  app.as(office.sessions[who], office.host).call(`checklists.${procedure}`, input);
const begin = (subject: Subject) => started(owner, { templateId: template }, subject);

const answer = (id: string, item: string, more: Record<string, unknown>) =>
  stored(
    office.tenantId,
    `insert into tenant.checklist_answers
       (tenant_id, checklist_id, item_key, state, value, note, answered_by, link_id, answered_at,
        version)
     values ($1::uuid, $2::uuid, $3, $4, $5::text::jsonb, $6, $7::uuid, $8::uuid,
             '2026-05-06T07:08:09.123Z', 2)`,
    [
      ...[id, item, more.state ?? null],
      more.value === undefined ? null : JSON.stringify(more.value),
      ...[more.note ?? null, more.by ?? null, more.link ?? null],
    ],
  );
/** A photo of an item with a file in this scan state; without one the file is gone. */
async function photo(id: string, item: string, position: number, more: Record<string, unknown>) {
  const [photoId, fileId] = [newId(), newId()];
  if (more.scan !== undefined) {
    await stored(
      office.tenantId,
      `insert into tenant.file_objects (tenant_id, id, kind, name, content_type, size, status)
       values ($1::uuid, $2::uuid, 'attachment', 'front.jpg', 'image/jpeg', 10, $3)`,
      [fileId, more.scan],
    );
  }
  await stored(
    office.tenantId,
    `insert into tenant.checklist_photos
       (tenant_id, id, checklist_id, item_key, file_id, position, added_at, link_id, set_aside_at,
        set_aside_reason)
     values ($1::uuid, $2::uuid, $3::uuid, $4, $5::uuid, $6::int, '2026-05-06T07:08:09.123Z',
             $7::uuid, case when $8::text is null then null else now() end, $8::text)`,
    [photoId, id, item, fileId, position, more.link ?? null, more.setAside ?? null],
  );
  return { id: photoId, fileId };
}

describe('a record one may not read', () => {
  it('answers `.on`, `.get` and `.start` as an invented id and that of another company', async () => {
    const deal = await newDeal(owner);
    const id = await begin(deal);
    const theirOwner = await callerOf(other, 'owner');
    const theirDeal = await newDeal(theirOwner);
    const theirCar = await newCar(theirOwner);
    const theirTemplate = await publishedTemplate(other);
    const theirs = await started(theirOwner, { templateId: theirTemplate }, theirDeal);

    const subjects: Subject[] = [
      deal,
      { typeId: DEAL, id: newId() },
      theirDeal,
      // Of a type one may read, but no record of here; a type of nobody; no ids at all.
      { typeId: CAR, id: newId() },
      theirCar,
      { typeId: CAR, id: deal.id },
      { typeId: newId(), id: newId() },
      { typeId: 'deal', id: 'x' },
    ];
    const calls: [string, unknown][] = [
      ...subjects.flatMap((subject): [string, unknown][] => [
        ['on', { subject }],
        ['start', startOf({ templateId: template }, subject)],
      ]),
      ...[id, newId(), theirs, 'x'].map((each): [string, unknown] => ['get', { id: each }]),
    ];
    const answers = [];
    for (const [procedure, input] of calls) {
      answers.push(await call('seller', procedure, input));
    }
    expect(answers[0]).toMatchObject({ status: 404, data: { code: 'NOT_FOUND' } });
    // One answer for all of them: nothing tells the record that is there from the others.
    for (const [at, { status, data }] of answers.entries()) {
      expect({ status, data }, JSON.stringify(calls[at])).toEqual({
        ...{ status: answers[0]?.status, data: answers[0]?.data },
      });
    }
    // Who may read it does get it.
    expect((await call('owner', 'get', { id })).status).toBe(200);
  });

  it('is out of reach again once it is removed', async () => {
    const car = await newCar(owner);
    const id = await begin(car);
    expect(await checklistOf(owner, id)).not.toBeNull();
    await owner.store.remove(CAR, car.id, { expectedVersion: 1 });
    expect(await checklistOf(owner, id)).toBeNull();
    await expect(checklistsOn(owner, car)).rejects.toThrow(NotFoundError);
  });
});

describe('a checklist on two records', () => {
  it('is read whole by who may read one; the other is counted and named nowhere', async () => {
    const car = await newCar(owner);
    const deal = await newDeal(owner, 'The secret deal');
    const id = await begin(car);
    await hangOn(office.tenantId, id, deal);
    await answer(id, 'damage', { state: 'fail', note: 'A scratch', by: office.users.owner });

    for (const who of ['seller', 'viewer'] as const) {
      const got = await call(who, 'get', { id });
      expect(got.status, who).toBe(200);
      const { checklist } = got.data as { checklist: Record<string, unknown> };
      expect(checklist).toMatchObject({ id, subjects: [car], hiddenSubjects: 1 });
      expect(JSON.stringify(checklist)).toContain('A scratch');
      const listed = await call(who, 'on', { subject: car });
      expect(listed.data).toMatchObject({ checklists: [{ id }] });
      for (const { data } of [got, listed]) {
        for (const secret of [deal.id, DEAL, 'secret deal']) {
          expect(JSON.stringify(data), who).not.toContain(secret);
        }
      }
    }

    const whole = await checklistOf(owner, id);
    expect(whole).toMatchObject({ subjects: [car, deal], hiddenSubjects: 0 });
    // From the other record it is the same checklist.
    expect((await checklistsOn(owner, deal)).map((head) => head.id)).toEqual([id]);
  });
});

describe('what is answered', () => {
  it('has the points of the pinned version with their answers and photos', async () => {
    const id = await begin(await newCar(owner));
    const at = '2026-05-06T07:08:09.123Z';
    await answer(id, 'damage', { state: 'ok', by: office.users.seller });
    await answer(id, 'fuel', { value: 'full', link: newId() });
    // Somebody who is no member any more.
    await answer(id, 'keys', { state: 'remark', note: 'One only', by: newId() });
    const second = await photo(id, 'front', 1, { link: newId() });
    const first = await photo(id, 'front', 0, { scan: 'clean', setAside: 'Blurred' });

    const view = await checklistOf(owner, id);
    expect(view).toMatchObject({
      ...{ id, templateId: template, title: 'Arrival', complete: false, locked: false, version: 1 },
      doc: DOC,
    });
    const [section] = view?.sections ?? [];
    expect(view?.sections).toHaveLength(1);
    expect(section).toMatchObject({ key: 'all', label: { en: 'All' } });
    const taken = { takenAt: null, addedAt: at };
    const plain = { version: 2, rival: null };
    expect(section?.items).toEqual([
      {
        ...{ key: 'damage', kind: 'check', label: { en: 'No damage' }, required: true },
        answer: { state: 'ok', value: null, note: null, by: nameOf('seller'), at, ...plain },
        photos: [],
      },
      {
        ...{ key: 'fuel', kind: 'choice', label: { en: 'fuel' }, required: true },
        answer: { state: null, value: 'full', note: null, by: null, at, ...plain },
        photos: [],
      },
      {
        ...{ key: 'front', kind: 'photo', label: { en: 'The front' }, required: true },
        answer: null,
        photos: [
          { ...first, ...taken, from: 'staff', scan: 'clean', setAside: 'Blurred' },
          { ...second, ...taken, from: 'link', scan: 'failed', setAside: null },
        ],
      },
      {
        ...{ key: 'keys', kind: 'check', label: { en: 'Both keys' }, required: true },
        answer: { state: 'remark', value: null, note: 'One only', by: null, at, ...plain },
        photos: [],
      },
    ]);
    // Nobody's id is in the answer, only names.
    expect(JSON.stringify(view)).not.toContain(office.users.seller);
  });

  it('lists the checklists of a record, the newest first, with how far each is', async () => {
    const car = await newCar(owner);
    expect(await checklistsOn(owner, car)).toEqual([]);
    const older = await begin(car);
    const newer = await begin(car);
    await answer(newer, 'damage', { state: 'ok', by: office.users.seller });
    // An empty answer and a photo that was refused or set aside answer nothing.
    await answer(newer, 'keys', { note: 'Look later' });
    await photo(newer, 'front', 0, { scan: 'infected' });
    await photo(newer, 'front', 1, { scan: 'clean', setAside: 'Blurred' });
    const heads = await checklistsOn(owner, car);
    const draft = { title: 'Arrival', state: 'draft', locked: false, asked: 4 };
    expect(heads).toEqual([
      { ...draft, id: newer, answered: 1, who: nameOf('owner'), when: expect.any(String) },
      { ...draft, id: older, answered: 0, who: nameOf('owner'), when: expect.any(String) },
    ]);
    await photo(newer, 'front', 2, { scan: 'scanning' });
    await putInState(office.tenantId, older, 'locked');
    const [first, second] = await checklistsOn(owner, car);
    expect(first).toMatchObject({ id: newer, answered: 2 });
    // It was completed by nobody one could name.
    expect(second).toMatchObject({ id: older, state: 'complete', locked: true, who: null });
    expect(Number.isNaN(Date.parse(second?.when as string))).toBe(false);
  });
});
