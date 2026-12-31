// A checklist from its template to the lock (step TPREP1S06; docs/design/part-50.md 5.1 and 6),
// through the procedures alone, as a client calls them. Only what no procedure offers comes from
// elsewhere: the job that scans an upload, and the module that attaches and locks.
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import {
  attachChecklists,
  type ChecklistView,
  lockChecklist,
  type SaveAnswer,
  type Subject,
} from '../../src/checklists/index.ts';
import { scanUpload } from '../../src/jobs/file-jobs.ts';
import { testApp } from '../../src/testing.ts';
import { contextOf } from '../files/jobs-support.ts';
import { sha256Hex, useLocalStore } from '../files/support.ts';
import { FEATURES, trailText } from './save-support.ts';
import {
  CAR,
  CAR_NAME,
  type ChecklistOffice,
  checklistOffice,
  DEAL,
  DEAL_NAME,
  docOf,
  inChange,
  point,
  setFeature,
  trailOf,
} from './support.ts';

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

/** `lead` writes the template and changes everything, `second` changes cars, `reader` reads deals. */
type Who = 'lead' | 'second' | 'reader';
let office: ChecklistOffice<Who>;
beforeAll(async () => {
  office = await checklistOffice<Who>(
    { lead: { customize: true }, second: {}, reader: {} },
    {
      lead: { car: 'change', deal: 'change' },
      second: { car: 'change', deal: 'none' },
      reader: { car: 'none', deal: 'read' },
    },
  );
  await setFeature(office.tenantId, 'files.attachments', true);
}, 60_000);

const app = testApp();
const ask = (who: Who, path: string, input: unknown) =>
  app.as(office.sessions[who], office.host).call(path, input);
/** The answer of a call that works. */
async function call<T>(who: Who, path: string, input: unknown): Promise<T> {
  const { status, data } = await ask(who, path, input);
  expect(status, `${path} ${JSON.stringify(data)}`).toBe(200);
  return data as T;
}
/** A call as every change has it: with a command of its own. */
const change = <T>(who: Who, procedure: string, input: Record<string, unknown>): Promise<T> =>
  call<T>(who, `checklists.${procedure}`, { commandId: newId(), ...input });

const PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
  0x89,
]);
/** A picture sent and scanned as a browser and the worker do it; answers the id of its file. */
async function picture(who: Who): Promise<string> {
  const { fileId, upload } = await call<{
    fileId: string;
    upload: { url: string; method: string; headers: Record<string, string> };
  }>(who, 'files.uploadStart', {
    ...{ name: 'front.png', size: PNG.byteLength, contentType: 'image/png' },
    sha256: sha256Hex(PNG),
  });
  const { method, headers } = upload;
  const sent = await app.fetch(
    new Request(new URL(upload.url, `https://${office.host}`), {
      ...{ method, headers },
      body: PNG as BodyInit,
    }),
  );
  expect(sent.status).toBe(200);
  await call(who, 'files.uploadComplete', { fileId });
  await scanUpload(contextOf('files.scan', office.db, { fileId }));
  return fileId;
}
const record = async (typeId: string, field: string, name: string): Promise<Subject> => {
  const { id } = await call<{ id: string }>('lead', 'records.create', {
    ...{ typeId, values: { [field]: name } },
  });
  return { typeId, id };
};
const answer = (itemKey: string, state: string, note: string, base: number | null = null) => ({
  ...{ itemKey, base, state, value: null, note },
  answeredAt: '2026-05-06T07:08:09.123Z',
});

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
/** Every text in a JSON value. */
function textsIn(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  return typeof value === 'object' && value !== null ? Object.values(value).flatMap(textsIn) : [];
}

it('goes from the template to the lock, and is read from its second record', async () => {
  // The template.
  const templateId = newId();
  await change('lead', 'templates.save', {
    ...{ id: templateId, expectedVersion: null, name: { en: 'Arrival' } },
    ...{ typeIds: [CAR], classKeys: [] },
    doc: docOf(point('damage'), point('keys'), point('front', 'The front', { kind: 'photo' })),
  });
  await change('lead', 'templates.publish', { id: templateId, expectedVersion: 1 });

  // The start, a photo and an answer of each of two people.
  const car = await record(CAR, CAR_NAME, 'Red');
  const deal = await record(DEAL, DEAL_NAME, 'Sale');
  const id = newId();
  await change('lead', 'start', { id, template: { templateId }, subject: car });
  const photoId = newId();
  const photo = { id: photoId, itemKey: 'front', fileId: await picture('lead'), takenAt: null };
  await change('lead', 'save', {
    ...{ id, photos: [photo] },
    answers: [answer('damage', 'ok', 'note one'), answer('keys', 'ok', 'note two')],
  });
  const second = await change<SaveAnswer>('second', 'save', {
    ...{ id, photos: [], complete: true },
    answers: [answer('damage', 'fail', 'note three')],
  });
  expect(second).toMatchObject({
    ...{ complete: false, reason: 'two_answers', items: [{ outcome: 'rival' }] },
  });

  // Decided, completed, opened again, corrected and completed.
  const chosen = await change<{ answerVersion: number }>('lead', 'choose', {
    ...{ id, itemKey: 'damage', take: 'rival', expectedVersion: second.items[0]?.version },
  });
  const complete = () =>
    change<SaveAnswer>('lead', 'save', { id, answers: [], photos: [], complete: true });
  const first = await complete();
  expect(first).toMatchObject({ complete: true, missing: [] });
  const reopened = await change<{ version: number }>('second', 'reopen', {
    ...{ id, reason: 'note four', expectedVersion: first.version },
  });
  expect(reopened.version).toBe(first.version + 1);
  await change('second', 'save', {
    ...{ id, photos: [] },
    answers: [answer('damage', 'remark', 'note five', chosen.answerVersion)],
  });
  const done = await complete();
  expect(done.complete).toBe(true);

  // The module: the checklists of the car are on the deal too, and this one is locked for it.
  const actor = { userId: office.users.lead, staffId: null, requestId: 'whole-test' };
  const locked = await inChange({ db: office.db, actor }, async (c) => {
    expect(await attachChecklists(c, { from: car, to: deal })).toEqual({ count: 1 });
    return lockChecklist({ ...c, features: FEATURES }, { id, by: deal });
  });
  expect(locked).toEqual({ version: done.version });

  // Who reads one of the two records reads all of it, and learns only that there is another.
  const read = await call<{
    checklist: ChecklistView;
    can: Record<string, boolean>;
    history: { note: string | null; why: string }[] | null;
    reopenings: { reason: string; by: string | null }[];
  }>('reader', 'checklists.get', { id, historyOf: 'damage' });
  expect(read.checklist).toMatchObject({
    ...{ complete: true, locked: true, version: done.version, subjects: [deal], hiddenSubjects: 1 },
  });
  expect(JSON.stringify(read)).not.toContain(car.id);
  const items = read.checklist.sections.flatMap((section) => section.items);
  const itemOf = (key: string) => items.find((item) => item.key === key);
  expect(itemOf('damage')?.answer).toMatchObject({
    state: 'remark',
    note: 'note five',
    rival: null,
  });
  expect(itemOf('keys')?.answer).toMatchObject({ state: 'ok', note: 'note two' });
  expect(itemOf('front')?.photos).toMatchObject([{ id: photoId, scan: 'clean', setAside: null }]);
  expect(Object.values(read.can)).not.toContain(true);
  expect(read.reopenings).toMatchObject([{ reason: 'note four', by: expect.any(String) }]);
  expect(read.history?.map(({ note, why }) => [note, why]).sort()).toEqual([
    ['note one', 'not_chosen'],
    ['note three', 'replaced'],
  ]);
  const { photos } = await call<{ photos: unknown }>('reader', 'checklists.photoLinks', {
    ...{ id, photoIds: [photoId] },
  });
  expect(JSON.stringify(photos)).toContain('"url"');

  // Nothing changes it any more.
  for (const [who, procedure, input, status] of [
    ['lead', 'save', { photos: [], answers: [answer('keys', 'fail', 'note six')] }, 422],
    ['lead', 'reopen', { reason: 'note six', expectedVersion: done.version }, 422],
    ['lead', 'removeDraft', {}, 422],
    ['lead', 'setPhotoAside', { photoId, reason: 'note six' }, 422],
    ['reader', 'save', { photos: [], answers: [answer('keys', 'fail', 'note six')] }, 403],
  ] as const) {
    const refused = await ask(who, `checklists.${procedure}`, {
      ...{ commandId: newId(), id, ...input },
    });
    expect(refused.status, `${who} ${procedure}`).toBe(status);
  }

  // What it left in the log: ids, keys, codes and numbers, and nothing anybody typed.
  const { audit } = await trailOf(office.tenantId);
  const own = audit.filter(({ detail }) => detail.checklistId === id);
  expect(new Set(own.map(({ action }) => action))).toEqual(
    new Set([
      ...['checklist.start', 'checklist.save', 'checklist.choose', 'checklist.reopen'],
      ...['checklist.attach', 'checklist.lock'],
    ]),
  );
  for (const { action, detail } of audit) {
    for (const text of textsIn(detail)) {
      expect(UUID.test(text) || /^[a-z][a-z_]*$/.test(text), `${action}: ${text}`).toBe(true);
    }
  }
  expect(await trailText(office.tenantId)).not.toMatch(/note (one|two|three|four|five|six)/);
});
