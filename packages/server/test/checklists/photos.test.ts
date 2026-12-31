// The photos of a checklist (step TPREP1S07b; docs/design/part-50.md 5.1, 6.1 and 12;
// autobuild/SPEC.md Q50.107, Q50.108, Q50.123), with real files, real locks and the real local store:
// - a photo is a file of who adds it, once however often its id comes, within the limits of the call,
//   of the point and of the checklist, also when two calls come at once;
// - it is shown for 60 seconds to who may read the checklist, and only when its file is clean;
// - it is set aside with a reason until the lock, stays and keeps its first reason;
// - without the feature or a file store there are no photos, and checklists work.
import { fileURLToPath } from 'node:url';
import { AUDIT_LOG_SOURCE, ForbiddenError, OUTBOX_SOURCE, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { NotFoundError } from '@erp/records';
import { build } from 'esbuild';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { objectStore } from '../../src/adapters/object-store.ts';
import {
  addChecklistPhotos,
  addPhotos,
  type ChecklistReader,
  checklistOf,
  holdChecklist,
  LINK_FILE_HOLDER,
  openChecklist,
  PHOTO_LINKS_MAX,
  type PhotoInput,
  type PhotoLink,
  photoLinks,
  photosPossible,
  setPhotoAside,
} from '../../src/checklists/index.ts';
import { registerFileHolder } from '../../src/files/take.ts';
import { testApp } from '../../src/testing.ts';
import { bytesOf, useLocalStore } from '../files/support.ts';
import {
  CHECKLISTS_FEATURE,
  callerOf,
  docOf,
  giveTo,
  inChange,
  newCar,
  photoOf,
  point,
  publishedTemplate,
  putInState,
  type RecordOffice,
  type Role,
  recordOffice,
  setFeature,
  started,
  stored,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const FILES_FEATURE = 'files.attachments';
const ON = [CHECKLISTS_FEATURE, FILES_FEATURE];

/** `front` takes two photos, `text` none, `damage` says nothing of them; `p1` to `p5` take 20. */
const FIVE = ['p1', 'p2', 'p3', 'p4', 'p5'];
const DOC = docOf(
  point('front', 'The front', { kind: 'photo', photos: { least: 1, most: 2 } }),
  point('damage'),
  point('text', 'A text', { kind: 'text', photos: { least: 0, most: 0 } }),
  ...FIVE.map((key) => point(key, key, { photos: { least: 0, most: 20 } })),
);

let office: RecordOffice;
let other: RecordOffice;
let template: string;
const callers = {} as Record<'owner' | 'viewer' | 'nobody', ChecklistReader>;
let theirs: { id: string; photo: string };
/** The files each link has, as TPREP4 will keep them. */
const ofLink = new Map<string, string[]>();
let unregister = () => {};
beforeAll(async () => {
  [office, other] = await Promise.all([recordOffice(), recordOffice()]);
  for (const who of ['owner', 'viewer', 'nobody'] as const) {
    callers[who] = await callerOf(office, who);
  }
  template = await publishedTemplate(office, { doc: DOC });
  const theirOwner = await callerOf(other, 'owner');
  const theirTemplate = await publishedTemplate(other, { doc: DOC });
  const id = await started(theirOwner, { templateId: theirTemplate }, await newCar(theirOwner));
  theirs = { id, photo: (await photoOf(other.tenantId, id, 'front')).id };
  unregister = registerFileHolder(LINK_FILE_HOLDER, {
    giveUp: async (_tx, { id: link, fileIds }) =>
      fileIds.filter((fileId) => ofLink.get(link)?.includes(fileId)),
  });
}, 60_000);
afterAll(() => unregister());
beforeEach(() => {
  useLocalStore();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

// ---------- what the tests do ----------

const begin = async () =>
  started(callers.owner, { templateId: template }, await newCar(callers.owner));

/** `count` files of the workspace that were uploaded and checked, or are being checked. */
async function uploads(
  count: number,
  spec: { by?: string | null; type?: string; status?: string } = {},
): Promise<string[]> {
  const ids = Array.from({ length: count }, () => newId());
  const { by = office.users.owner, type = 'image/jpeg', status = 'clean' } = spec;
  await stored(
    office.tenantId,
    `insert into tenant.file_objects
       (tenant_id, id, kind, name, content_type, size, status, uploaded_by, attached_at)
     select $1::uuid, id, 'attachment', 'IMG 1.jpg', $3, 10, $4, $5::uuid,
            case when $5::uuid is null then now() end
       from unnest($2::uuid[]) as id`,
    [ids, type, status, by],
  );
  return ids;
}
const upload = async (spec?: Parameters<typeof uploads>[1]) =>
  (await uploads(1, spec))[0] as string;
const photo = (itemKey: string, fileId: string, more: Partial<PhotoInput> = {}): PhotoInput => ({
  ...{ id: newId(), itemKey, fileId, takenAt: null },
  ...more,
});

/** Adds photos as a save does: the right is asked, the rows are held, then they are written. */
const add = (id: string, photos: PhotoInput[], features: readonly string[] = ON) =>
  inChange(callers.owner, async ({ tx, actor }) => {
    const person = { actor, access: callers.owner.access };
    const checklist = await holdChecklist(tx, person, id, 'fill');
    return addPhotos({ tx, features }, { checklist, photos, from: { userId: actor.userId } });
  });
const addByLink = (
  id: string,
  linkId: string,
  fileIds: string[],
  { itemKey = 'front', features = ON as readonly string[] } = {},
) =>
  inChange(callers.owner, (change) =>
    addChecklistPhotos(
      { ...change, features },
      { id, itemKey, linkId, files: fileIds.map((fileId) => ({ fileId, takenAt: null })) },
    ),
  );
/** A link with files of its own. */
async function linkWith(count: number) {
  const linkId = newId();
  const files = await uploads(count, { by: null });
  ofLink.set(linkId, files);
  return { linkId, files };
}

const issuesOf = async (run: Promise<unknown>) => {
  const error = await run.then(
    () => null,
    (thrown: unknown) => thrown,
  );
  if (!(error instanceof ValidationError)) throw new Error(`no refusal: ${String(error)}`);
  return error.issues.map(({ path, code }) => ({ path, code }));
};

interface PhotoRow {
  id: string;
  itemKey: string;
  fileId: string;
  position: number;
  by: string | null;
  linkId: string | null;
  asideBy: string | null;
  reason: string | null;
}
const photosOf = (id: string) =>
  stored<PhotoRow>(
    office.tenantId,
    `select id::text as id, item_key as "itemKey", file_id::text as "fileId", position,
            added_by::text as by, link_id::text as "linkId", set_aside_by::text as "asideBy",
            set_aside_reason as reason
       from tenant.checklist_photos where tenant_id = $1::uuid and checklist_id = $2::uuid
      order by position, id`,
    [id],
  );
const versionOf = async (id: string) => {
  const [row] = await stored<{ version: number }>(
    office.tenantId,
    'select version from tenant.checklists where tenant_id = $1::uuid and id = $2::uuid',
    [id],
  );
  return Number(row?.version);
};
/** Who has a file: `upload` nobody but its uploader, `held` a module. */
const holderOf = async (fileId: string) => {
  const [row] = await stored<{ held: boolean; by: string | null }>(
    office.tenantId,
    `select attached_at is not null as held, uploaded_by::text as by from tenant.file_objects
      where tenant_id = $1::uuid and id = $2::uuid`,
    [fileId],
  );
  return row?.held && row.by === null ? 'held' : 'upload';
};
/** The audit rows and the events with `action` as action or topic about one checklist. */
const trailOf = async (id: string, action: string) => ({
  audit: await stored<{ by: string | null; detail: Record<string, unknown> }>(
    office.tenantId,
    `select actor_user_id::text as by, detail from ${AUDIT_LOG_SOURCE} a
      where tenant_id = $1::uuid and action = $3 and object_id::text = $2::text order by id`,
    [id, action],
  ),
  events: await stored<{ topic: string; payload: unknown }>(
    office.tenantId,
    `select topic, payload from ${OUTBOX_SOURCE} o
      where tenant_id = $1::uuid and topic like 'checklist.photo%' and payload ->> 'id' = $2::text
      order by id`,
    [id],
  ),
});

/** Rows of photos without files, which count for the checklist and for no point. */
const fill = (id: string, count: number) =>
  stored(
    office.tenantId,
    `insert into tenant.checklist_photos (tenant_id, id, checklist_id, item_key, file_id, position)
     select $1::uuid, gen_random_uuid(), $2::uuid, 'damage', gen_random_uuid(), n
       from generate_series(0, $3::int - 1) as n`,
    [id, count],
  );

/** Of two calls at once one went through and the other was refused with this. */
async function oneOf(both: Promise<unknown>[], refusal: { path: string; code: string }) {
  const ended = await Promise.allSettled(both);
  expect(ended.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
  for (const each of ended) {
    if (each.status === 'rejected') {
      expect(await issuesOf(Promise.reject(each.reason))).toEqual([refusal]);
    }
  }
}

// ---------- the tests ----------

describe('adding photos', () => {
  it('takes the files and writes the photos in the order given', async () => {
    const id = await begin();
    const [a, b, c] = [await upload(), await upload({ status: 'scanning' }), await upload()];
    const first = [photo('front', a), photo('damage', b)];
    expect(await add(id, first)).toEqual(first.map((p) => p.id));
    const last = photo('front', c);
    expect(await add(id, [last])).toEqual([last.id]);
    const mine = { by: office.users.owner, linkId: null, asideBy: null, reason: null };
    expect(await photosOf(id)).toEqual([
      { ...mine, id: first[0]?.id, itemKey: 'front', fileId: a, position: 0 },
      { ...mine, id: first[1]?.id, itemKey: 'damage', fileId: b, position: 1 },
      { ...mine, id: last.id, itemKey: 'front', fileId: c, position: 2 },
    ]);
    for (const file of [a, b, c]) expect(await holderOf(file)).toBe('held');
    // The state of the scan comes along with each photo.
    const view = await checklistOf(callers.owner, id);
    const scans = view?.sections[0]?.items.flatMap(({ photos }) => photos.map(({ scan }) => scan));
    expect(scans).toEqual(['clean', 'clean', 'scanning']);
    expect(await add(id, [])).toEqual([]);
  });

  it('makes one photo of the same id, in one call, again later and with another upload', async () => {
    const id = await begin();
    const [file, again, third] = await uploads(3);
    const one = photo('front', file as string);
    expect(await add(id, [one, one])).toEqual([one.id]);
    expect(await add(id, [{ ...one, fileId: again as string }])).toEqual([]);
    const two = photo('front', third as string);
    expect(await add(id, [one, two])).toEqual([two.id]);
    expect((await photosOf(id)).map((p) => [p.id, p.fileId])).toEqual([
      [one.id, file],
      [two.id, third],
    ]);
    // The second upload is nobody's photo: the sweep has it.
    expect(await holderOf(again as string)).toBe('upload');
  });

  it('makes one photo when the same one comes twice at once', async () => {
    const id = await begin();
    const one = photo('front', await upload());
    const added = await Promise.all([add(id, [one]), add(id, [one])]);
    expect(added.flat()).toEqual([one.id]);
    expect(await photosOf(id)).toHaveLength(1);
  });

  it('refuses an id that is another photo, of another point or of another checklist', async () => {
    const id = await begin();
    const one = photo('front', await upload());
    await add(id, [one]);
    const taken = [{ path: 'photos.0.id', code: 'photo_id_taken' }];
    const fileId = await upload();
    expect(await issuesOf(add(id, [{ ...one, itemKey: 'damage', fileId }]))).toEqual(taken);
    expect(await issuesOf(add(await begin(), [{ ...one, fileId }]))).toEqual(taken);
    expect(await holderOf(fileId)).toBe('upload');
  });

  it('refuses what is no photo for this checklist, and takes nothing of the call', async () => {
    const id = await begin();
    const [good, text, foreign] = [
      await upload(),
      await upload({ type: 'application/pdf' }),
      await upload({ by: office.users.seller }),
    ];
    const cases: [PhotoInput, { path: string; code: string }][] = [
      [photo('nothing', good), { path: 'photos.1.itemKey', code: 'unknown_item' }],
      [photo('damage', text), { path: 'photos.1.fileId', code: 'file_type' }],
      [photo('damage', foreign), { path: 'fileIds', code: 'unknown_file' }],
      [photo('damage', newId()), { path: 'fileIds', code: 'unknown_file' }],
      [photo('damage', 'x'), { path: 'photos.1.fileId', code: 'unknown_file' }],
      [photo('damage', good, { id: 'x' }), { path: 'photos.1.id', code: 'invalid_format' }],
      // One file is one photo.
      [photo('damage', good), { path: 'fileIds', code: 'unknown_file' }],
    ];
    for (const [bad, refusal] of cases) {
      expect(await issuesOf(add(id, [photo('front', good), bad])), bad.fileId).toEqual([refusal]);
    }
    expect(await photosOf(id)).toEqual([]);
    for (const file of [good, text, foreign]) expect(await holderOf(file)).toBe('upload');
  });

  it('refuses the upload of a person to who is none, as an API key', async () => {
    const id = await begin();
    const fileId = await upload();
    const run = inChange(callers.owner, async ({ tx, actor }) => {
      const person = { actor, access: callers.owner.access };
      const checklist = await holdChecklist(tx, person, id, 'fill');
      const photos = [photo('front', fileId)];
      return addPhotos({ tx, features: ON }, { checklist, photos, from: { userId: null } });
    });
    expect(await issuesOf(run)).toEqual([{ path: 'photos', code: 'unknown_file' }]);
    expect(await holderOf(fileId)).toBe('upload');
  });

  it('keeps the time of the device, never one that is still to come or none', async () => {
    const id = await begin();
    const files = await uploads(5);
    const times = [
      new Date('2026-05-06T07:08:09.000Z'),
      new Date('2999-01-01T00:00:00.000Z'),
      new Date(8.64e15),
      new Date(Number.NaN),
      new Date(-1),
    ];
    await add(
      id,
      files.map((file, n) => photo('damage', file, { takenAt: times[n] as Date })),
    );
    const rows = await stored<{ taken: string | null; now: boolean | null }>(
      office.tenantId,
      `select to_char(taken_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS') as taken,
              taken_at = added_at as now
         from tenant.checklist_photos where tenant_id = $1::uuid and checklist_id = $2::uuid
        order by position`,
      [id],
    );
    expect(rows).toMatchObject([
      { taken: '2026-05-06T07:08:09', now: false },
      { now: true },
      { now: true },
      { taken: null },
      { taken: null },
    ]);
  });

  it('is refused on a complete and on a locked checklist', async () => {
    const fileId = await upload();
    for (const state of ['complete', 'locked'] as const) {
      const id = await begin();
      await putInState(office.tenantId, id, state);
      const refusal = [{ path: 'id', code: state }];
      expect(await issuesOf(add(id, [photo('front', fileId)]))).toEqual(refusal);
      const { linkId, files } = await linkWith(1);
      expect(await issuesOf(addByLink(id, linkId, files))).toEqual(refusal);
    }
    expect(await holderOf(fileId)).toBe('upload');
  });
});

describe('the limits', () => {
  const FULL = { path: 'photos', code: 'too_many_photos' };
  const POINT_FULL = { path: 'photos.0.itemKey', code: 'too_many_for_item' };

  it('of a call: 100 go in, the 101st is refused', async () => {
    const id = await begin();
    const files = await uploads(101);
    const photos = files.map((file, n) => photo(FIVE[n % 5] as string, file));
    expect(await issuesOf(add(id, photos))).toEqual([{ path: 'photos', code: 'too_many_in_call' }]);
    expect(await add(id, photos.slice(0, 100))).toHaveLength(100);
    // Each of the five points is full now.
    expect(await issuesOf(add(id, photos.slice(100)))).toEqual([POINT_FULL]);
    const link = await linkWith(101);
    expect(await issuesOf(addByLink(id, link.linkId, link.files))).toEqual([
      { path: 'photos', code: 'too_many_in_call' },
    ]);
  });

  it('of a checklist: the 301st is refused, also when two come at once', async () => {
    const id = await begin();
    await fill(id, 299);
    const files = await uploads(4);
    const [a, b, c, d] = files.map((file) => photo('p1', file)) as PhotoInput[];
    // Two in one call, with room for one: neither goes in.
    expect(await issuesOf(add(id, [a as PhotoInput, b as PhotoInput]))).toEqual([FULL]);
    await oneOf([add(id, [c as PhotoInput]), add(id, [d as PhotoInput])], FULL);
    expect(await photosOf(id)).toHaveLength(300);
    expect(await issuesOf(add(id, [a as PhotoInput]))).toEqual([FULL]);
    // One that is there already is no new one.
    const [there] = (await photosOf(id)).filter(({ itemKey }) => itemKey === 'p1');
    const again = photo('p1', a?.fileId as string, { id: there?.id as string });
    expect(await add(id, [again])).toEqual([]);
  });

  it('of a point: one more than its `most` is refused, also when two come at once', async () => {
    const id = await begin();
    await add(id, [photo('front', await upload())]);
    const [a, b, c] = (await uploads(3)).map((file) => photo('front', file)) as PhotoInput[];
    await oneOf([add(id, [a as PhotoInput]), add(id, [b as PhotoInput])], POINT_FULL);
    expect(await photosOf(id)).toHaveLength(2);
    expect(await issuesOf(add(id, [c as PhotoInput]))).toEqual([POINT_FULL]);
    const none = photo('text', await upload());
    expect(await issuesOf(add(id, [none]))).toEqual([POINT_FULL]);
    // A point that says nothing of photos takes 20.
    const files = await uploads(21);
    const twenty = files.slice(0, 20).map((file) => photo('damage', file));
    expect(await add(id, twenty)).toHaveLength(20);
    expect(await issuesOf(add(id, [photo('damage', files[20] as string)]))).toEqual([POINT_FULL]);
  });

  it('of a point count no photo that was refused or set aside', async () => {
    const id = await begin();
    await photoOf(office.tenantId, id, 'front', { scan: 'infected' });
    await photoOf(office.tenantId, id, 'front', { scan: 'failed' });
    await photoOf(office.tenantId, id, 'front', { setAside: 'Blurred' });
    const files = await uploads(3);
    const [a, b, c] = files.map((file) => photo('front', file)) as PhotoInput[];
    expect(await add(id, [a as PhotoInput, b as PhotoInput])).toHaveLength(2);
    expect(await issuesOf(add(id, [c as PhotoInput]))).toEqual([POINT_FULL]);
    // Setting one aside makes room for the right one.
    await setPhotoAside(callers.owner, {
      ...{ commandId: newId(), id, photoId: (a as PhotoInput).id, reason: 'The wrong side' },
    });
    expect(await add(id, [c as PhotoInput])).toEqual([c?.id]);
  });
});

describe('photos through a link', () => {
  it('are those of that link, once, with an audit row and an event', async () => {
    const id = await begin();
    const { linkId, files } = await linkWith(2);
    const before = await versionOf(id);
    await addByLink(id, linkId, files);
    expect(await photosOf(id)).toMatchObject(
      files.map((fileId, position) => ({ fileId, position, by: null, linkId, itemKey: 'front' })),
    );
    expect(await versionOf(id)).toBe(before + 1);
    // The same files again are the same photos, and nothing is written.
    await addByLink(id, linkId, files);
    await addByLink(id, linkId, []);
    expect(await photosOf(id)).toHaveLength(2);
    expect(await versionOf(id)).toBe(before + 1);
    expect(await trailOf(id, 'checklist.photos.add')).toEqual({
      audit: [
        {
          by: office.users.owner,
          detail: { checklistId: id, itemKey: 'front', linkId, count: 2, version: before + 1 },
        },
      ],
      events: [{ topic: 'checklist.photos.added', payload: { id } }],
    });
    const view = await checklistOf(callers.owner, id);
    expect(view?.sections[0]?.items[0]?.photos.map(({ from }) => from)).toEqual(['link', 'link']);
  });

  it('keep to the limit of the point when two links send at once', async () => {
    const id = await begin();
    await add(id, [photo('front', await upload())]);
    const [one, two] = [await linkWith(1), await linkWith(1)];
    await oneOf([addByLink(id, one.linkId, one.files), addByLink(id, two.linkId, two.files)], {
      path: 'photos.0.itemKey',
      code: 'too_many_for_item',
    });
    expect(await photosOf(id)).toHaveLength(2);
  });

  it('are refused from another link, from a person, and for a checklist that is not there', async () => {
    const id = await begin();
    const { linkId, files } = await linkWith(1);
    const unknown = [{ path: 'fileIds', code: 'unknown_file' }];
    expect(await issuesOf(addByLink(id, newId(), files))).toEqual(unknown);
    expect(await issuesOf(addByLink(id, linkId, [await upload()]))).toEqual(unknown);
    expect(await issuesOf(add(id, [photo('front', files[0] as string)]))).toEqual(unknown);
    for (const nothing of [newId(), theirs.id, 'x']) {
      await expect(addByLink(nothing, linkId, files), nothing).rejects.toThrow(NotFoundError);
    }
    expect(await photosOf(id)).toEqual([]);
  });
});

describe('looking at photos', () => {
  const look = (who: 'owner' | 'viewer' | 'nobody', id: string, photoIds: string[]) =>
    photoLinks({ ...callers[who], features: ON }, { id, photoIds });
  const reasonOf = (link: PhotoLink | undefined) =>
    link === undefined ? 'nothing' : 'reason' in link ? link.reason : 'shown';

  it('gives an address of 60 seconds to who may read, and the bytes behind it', async () => {
    const id = await begin();
    const { id: photoId, fileId } = await photoOf(office.tenantId, id, 'front');
    const bytes = bytesOf('a picture');
    const { tenantId } = office;
    await objectStore()?.write({ tenantId, fileId, contentType: 'image/jpeg', bytes });

    // The clock stands still while it is signed.
    const now = Math.floor(Date.now() / 1000) * 1000;
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
    const [shown] = await look('viewer', id, [photoId]);
    clock.mockRestore();
    if (shown === undefined || !('url' in shown)) throw new Error('the photo is not shown');
    expect(shown.expiresAt).toBe(new Date(now + 60_000).toISOString());
    const app = testApp();
    const got = await app.fetch(new Request(new URL(shown.url, `https://${office.host}`)));
    expect(got.status).toBe(200);
    expect(got.headers.get('content-type')).toBe('image/jpeg');
    expect(got.headers.get('content-disposition')).toMatch(/^inline/);
    expect(new Uint8Array(await got.arrayBuffer())).toEqual(bytes);
    // A minute after it was signed it opens nothing.
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse(shown.expiresAt));
    const late = await app.fetch(new Request(new URL(shown.url, `https://${office.host}`)));
    expect(late.status).toBe(403);
  });

  it('signs only clean photos of this checklist, and says why not for each other', async () => {
    const [id, another] = [await begin(), await begin()];
    const make = async (spec: Parameters<typeof photoOf>[3], of = id) =>
      (await photoOf(office.tenantId, of, 'front', spec)).id;
    const cases: [string, string][] = [
      [await make({}), 'shown'],
      [await make({ setAside: 'Blurred' }), 'shown'],
      [await make({ scan: 'scanning' }), 'scanning'],
      [await make({ scan: 'infected' }), 'refused'],
      [await make({ scan: 'failed' }), 'refused'],
      [await make({ scan: null }), 'refused'],
      [await make({ released: true }), 'refused'],
      [await make({}, another), 'unknown'],
      [theirs.photo, 'unknown'],
      [newId(), 'unknown'],
      ['x', 'unknown'],
    ];
    const ids = cases.map(([photoId]) => photoId);
    const links = await look('viewer', id, ids);
    expect(links.map(reasonOf)).toEqual(cases.map(([, reason]) => reason));
    // One asked for twice is answered twice, in its place.
    const twice = await look('viewer', id, [ids[10], ids[0], ids[0]] as string[]);
    expect(twice.map(reasonOf)).toEqual(['unknown', 'shown', 'shown']);
    expect(await look('viewer', id, [])).toEqual([]);
  });

  it('is `not_found` for who may not read the checklist, and for one of another company', async () => {
    const id = await begin();
    const photoId = (await photoOf(office.tenantId, id, 'front')).id;
    await expect(look('nobody', id, [photoId])).rejects.toThrow(NotFoundError);
    await expect(look('owner', theirs.id, [theirs.photo])).rejects.toThrow(NotFoundError);
    await expect(look('owner', newId(), [photoId])).rejects.toThrow(NotFoundError);
  });

  it('takes 60 at a time', async () => {
    const id = await begin();
    const ids = Array.from({ length: PHOTO_LINKS_MAX + 1 }, () => newId());
    expect(await issuesOf(look('owner', id, ids))).toEqual([
      { path: 'photoIds', code: 'too_many' },
    ]);
    const as = testApp().as(office.sessions.owner, office.host);
    const ask = (photoIds: string[]) => as.call('checklists.photoLinks', { id, photoIds });
    expect((await ask(ids.slice(1))).status).toBe(200);
    const more = await ask(ids);
    expect(more.status).toBeGreaterThanOrEqual(400);
    expect(more.status).toBeLessThan(500);
  });
});

describe('setting a photo aside', () => {
  const aside = (id: string, photoId: string, more: Record<string, unknown> = {}) => ({
    ...{ commandId: newId(), id, photoId, reason: 'The wrong boat' },
    ...more,
  });
  const ACTION = 'checklist.photo.set_aside';
  const LOCKED = [{ path: 'id', code: 'locked' }];

  it('marks it with the reason, and it stays', async () => {
    const id = await begin();
    const { id: photoId, fileId } = await photoOf(office.tenantId, id, 'front');
    const before = await versionOf(id);
    const as = testApp().as(office.sessions.owner, office.host);
    const res = await as.call('checklists.setPhotoAside', aside(id, photoId));
    expect(res).toMatchObject({ status: 200, data: { photoId, setAside: 'The wrong boat' } });
    expect(await photosOf(id)).toMatchObject([
      { id: photoId, fileId, asideBy: office.users.owner, reason: 'The wrong boat' },
    ]);
    expect(await holderOf(fileId)).toBe('held');
    const version = before + 1;
    expect(await versionOf(id)).toBe(version);
    // Ids and keys only: the reason stands on the photo and nowhere else.
    expect(await trailOf(id, ACTION)).toEqual({
      audit: [
        { by: office.users.owner, detail: { checklistId: id, photoId, itemKey: 'front', version } },
      ],
      events: [{ topic: ACTION, payload: { id } }],
    });
    const view = await checklistOf(callers.viewer, id);
    expect(view?.sections[0]?.items[0]?.photos).toMatchObject([
      { id: photoId, setAside: 'The wrong boat' },
    ]);
  });

  it('keeps the first reason when it is set aside twice, one after the other or at once', async () => {
    const id = await begin();
    const [a, b] = [
      (await photoOf(office.tenantId, id, 'front')).id,
      (await photoOf(office.tenantId, id, 'front')).id,
    ];
    const { owner } = callers;
    const first = { photoId: a, setAside: 'The wrong boat' };
    expect(await setPhotoAside(owner, aside(id, a))).toEqual(first);
    expect(await setPhotoAside(owner, aside(id, a, { reason: 'Blurred' }))).toEqual(first);
    const [one, two] = await Promise.all([
      setPhotoAside(owner, aside(id, b, { reason: 'One' })),
      setPhotoAside(owner, aside(id, b, { reason: 'Two' })),
    ]);
    expect(one).toEqual(two);
    expect((await photosOf(id)).map(({ reason }) => reason)).toEqual([
      'The wrong boat',
      one?.setAside,
    ]);
    const { audit, events } = await trailOf(id, ACTION);
    expect([audit.length, events.length]).toEqual([2, 2]);
  });

  it('is there for a complete checklist and refused after the lock', async () => {
    const id = await begin();
    const [a, b] = [
      (await photoOf(office.tenantId, id, 'front')).id,
      (await photoOf(office.tenantId, id, 'front')).id,
    ];
    const { owner } = callers;
    await putInState(office.tenantId, id, 'complete');
    const input = aside(id, a);
    const done = await setPhotoAside(owner, input);
    await putInState(office.tenantId, id, 'locked');
    const after = await photosOf(id);
    expect(await issuesOf(setPhotoAside(owner, aside(id, b)))).toEqual(LOCKED);
    expect(await issuesOf(setPhotoAside(owner, aside(id, a)))).toEqual(LOCKED);
    // The same command again only says what it did before the lock.
    expect(await setPhotoAside(owner, input)).toEqual(done);
    expect(await photosOf(id)).toEqual(after);
  });

  it('needs the right to change the checklist, and a photo of this one', async () => {
    const [id, another] = [await begin(), await begin()];
    const { id: photoId } = await photoOf(office.tenantId, id, 'front');
    const elsewhere = (await photoOf(office.tenantId, another, 'front')).id;
    const { owner, viewer, nobody } = callers;
    // Who only fills it in sets nothing aside.
    await giveTo(office.tenantId, id, office.users.viewer);
    await expect(setPhotoAside(viewer, aside(id, photoId))).rejects.toThrow(ForbiddenError);
    await expect(setPhotoAside(nobody, aside(id, photoId))).rejects.toThrow(NotFoundError);
    for (const none of [elsewhere, theirs.photo, newId(), 'x']) {
      await expect(setPhotoAside(owner, aside(id, none)), none).rejects.toThrow(NotFoundError);
    }
    await expect(setPhotoAside(owner, aside(theirs.id, theirs.photo))).rejects.toThrow(
      NotFoundError,
    );
    expect((await photosOf(id)).map(({ reason }) => reason)).toEqual([null]);
    expect((await photosOf(another)).map(({ reason }) => reason)).toEqual([null]);
  });

  it('refuses a reason that says nothing, is too long or cannot be stored', async () => {
    const id = await begin();
    const { id: photoId } = await photoOf(office.tenantId, id, 'front');
    const cases: [string, string][] = [
      ['', 'empty'],
      [' \n', 'empty'],
      ['x'.repeat(2001), 'too_long'],
      ['a\0b', 'characters'],
    ];
    for (const [reason, code] of cases) {
      const run = setPhotoAside(callers.owner, aside(id, photoId, { reason }));
      expect(await issuesOf(run), JSON.stringify(reason.slice(0, 5))).toEqual([
        { path: 'reason', code },
      ]);
    }
    const longest = '\u{1F6A2}'.repeat(2000);
    const done = await setPhotoAside(callers.owner, aside(id, photoId, { reason: longest }));
    expect(done.setAside).toBe(longest);
  });

  it('takes a command for one photo only', async () => {
    const id = await begin();
    const [a, b] = [
      (await photoOf(office.tenantId, id, 'front')).id,
      (await photoOf(office.tenantId, id, 'front')).id,
    ];
    const { commandId } = aside(id, a);
    await setPhotoAside(callers.owner, aside(id, a, { commandId }));
    expect(await issuesOf(setPhotoAside(callers.owner, aside(id, b, { commandId })))).toEqual([
      { path: 'commandId', code: 'key_reused' },
    ]);
  });
});

describe('a workspace without photos', () => {
  const NONE = [{ path: 'photos', code: 'no_photos_here' }];
  /** A checklist works, and a photo is refused and not shown. */
  async function worksWithout(features: readonly string[]) {
    expect(photosPossible({ features })).toBe(false);
    const { owner } = callers;
    const id = await begin();
    const fileId = await upload();
    expect(await issuesOf(add(id, [photo('front', fileId)], features))).toEqual(NONE);
    expect(await holderOf(fileId)).toBe('upload');
    const { linkId, files } = await linkWith(1);
    expect(await issuesOf(addByLink(id, linkId, files, { features }))).toEqual(NONE);
    const { id: photoId } = await photoOf(office.tenantId, id, 'front');
    expect(await photoLinks({ ...owner, features }, { id, photoIds: [photoId, newId()] })).toEqual([
      { reason: 'no_photos_here' },
      { reason: 'no_photos_here' },
    ]);
    expect((await openChecklist(owner, id)).can.fill).toBe(true);
    // Whoever finds a photo wrong still says so.
    const reason = 'Blurred';
    expect(await setPhotoAside(owner, { commandId: newId(), id, photoId, reason })).toEqual({
      photoId,
      setAside: reason,
    });
  }

  it('because the feature is off', async () => {
    await worksWithout([CHECKLISTS_FEATURE]);
  });

  it('because there is no file store', async () => {
    expect(photosPossible({ features: ON })).toBe(true);
    vi.stubEnv('APP_ENV', 'production');
    expect(objectStore()).toBeNull();
    await worksWithout(ON);
  });

  it('says so through the procedure too, until the feature is on', async () => {
    const id = await begin();
    const photoIds = [(await photoOf(office.tenantId, id, 'front')).id];
    const ask = async (who: Role) => {
      const as = testApp().as(office.sessions[who], office.host);
      const { status, data } = await as.call('checklists.photoLinks', { id, photoIds });
      return { status, photos: (data as { photos?: unknown }).photos };
    };
    expect(await ask('viewer')).toEqual({ status: 200, photos: [{ reason: 'no_photos_here' }] });
    await setFeature(office.tenantId, FILES_FEATURE, true);
    try {
      expect(await ask('viewer')).toEqual({
        status: 200,
        photos: [{ url: expect.any(String), expiresAt: expect.any(String) }],
      });
      expect((await ask('nobody')).status).toBe(404);
    } finally {
      await setFeature(office.tenantId, FILES_FEATURE, false);
    }
  });
});

describe('what a link brings into the portal', () => {
  it.each(['photos.ts', 'index.ts'])(
    'checklists/%s bundles without better-auth, auth/, billing/ or procedures/',
    async (file) => {
      const entry = `../../src/checklists/${file}`;
      const result = await build({
        entryPoints: [fileURLToPath(new URL(entry, import.meta.url))],
        bundle: true,
        write: false,
        metafile: true,
        outdir: 'out',
        platform: 'node',
        format: 'esm',
        packages: 'bundle',
        logLevel: 'silent',
      });
      const inputs = Object.keys(result.metafile.inputs).map((f) => f.replaceAll('\\', '/'));
      expect(inputs.some((f) => f.endsWith('/checklists/photos.ts'))).toBe(true);
      const offending = inputs.filter(
        (f) =>
          /better-auth/.test(f) || /packages\/server\/src\/(auth|billing|procedures)\//.test(f),
      );
      expect(offending).toEqual([]);
    },
    60_000,
  );
});
