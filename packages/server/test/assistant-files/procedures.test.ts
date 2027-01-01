// `assistantFiles.add`, `.get` and `.remove` (TAS9S04) over the API with the local object store:
// who reaches which file, what each state answers, that a file is read once and only as far as
// needed, the limit of 20, and that no name or line reaches an audit row or an event.
import { readFileSync } from 'node:fs';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ObjectStore } from '../../src/adapters/object-store.ts';
import {
  addFile,
  fileStatus,
  MAX_ASSISTANT_FILES,
  mayUseFiles,
  ownFile,
} from '../../src/assistant/files/store.ts';
import { TEXT_READ_BYTES } from '../../src/assistant/files/text.ts';
import { PREVIEW_HEADER } from '../../src/context.ts';
import { FILES_SCAN_JOB, scanUpload } from '../../src/jobs/file-jobs.ts';
import { testApp } from '../../src/testing.ts';
import { supportSession } from '../device/support.ts';
import { contextOf as jobContextOf } from '../files/jobs-support.ts';
import { bytesOf, sha256Hex, useLocalStore } from '../files/support.ts';
import type { Workspace } from '../procedures/support.ts';
import { removeSupportStaff } from '../support/staff-member.ts';
import {
  claim,
  contextOf,
  giveBySql,
  givenRow,
  inTenant,
  type Person,
  type Space,
  space,
  upload,
  written,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

afterAll(removeSupportStaff);

/** The mode staff set for everyone; the stored row is one for all test files. */
vi.mock('../../src/assistant/mode.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/assistant/mode.ts')>()),
  assistantMode: async () => 'on',
}));

/** What was read from the store, and what happens before a read goes on. */
const probe = vi.hoisted(() => ({
  reads: [] as string[],
  onRead: null as (() => Promise<void>) | null,
}));
vi.mock('../../src/adapters/object-store.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/adapters/object-store.ts')>();
  return {
    ...real,
    objectStore: () => {
      const store = real.objectStore();
      if (!store) return store;
      const probed: ObjectStore = Object.create(store);
      probed.read = async (ref) => {
        probe.reads.push('all');
        await probe.onRead?.();
        return store.read(ref);
      };
      probed.readRange = async (range) => {
        probe.reads.push(`${range.from}-${range.to}`);
        await probe.onRead?.();
        return store.readRange(range);
      };
      return probed;
    },
  };
});

const app = testApp();
const PROCEDURES = ['add', 'get', 'remove'] as const;
type Verb = (typeof PROCEDURES)[number];

const call = (s: Space, who: { session: { cookie: string } }, verb: Verb, fileId: string) =>
  app.as(who.session, s.host).call(`assistantFiles.${verb}`, { fileId });

/** The answer of a call that must succeed. */
async function ok(s: Space, who: Person, verb: Verb, fileId: string): Promise<unknown> {
  const res = await call(s, who, verb, fileId);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data;
}

/** Every row of the assistant and what it wrote, to compare before and after a refusal. */
const stateOf = async (s: Space) => ({
  rows: await inTenant(s, 'select x::text from tenant.assistant_files x order by 1'),
  written: await written(s),
});

const fixture = (name: string) =>
  new Uint8Array(readFileSync(new URL(`./fixtures/${name}`, import.meta.url)));

let a: Space;
let b: Space;
beforeAll(async () => {
  [a, b] = await Promise.all([space(), space()]);
}, 60_000);
beforeEach(() => {
  useLocalStore();
  probe.reads = [];
  probe.onRead = null;
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe('a file from its upload to its removal', () => {
  it('waits for the scan, is read once, and is taken back; audit and events name only id, state and code', async () => {
    const s = await space();
    const name = 'KTAS9-NAME.txt';
    const bytes = bytesOf('KTAS9-LINE one\r\n\r\nsecond');
    const as = app.as(s.owner.session, s.host);
    const started = (
      await as.call('files.uploadStart', {
        name,
        size: bytes.byteLength,
        contentType: 'text/plain',
        sha256: sha256Hex(bytes),
      })
    ).data as { fileId: string; upload: { url: string; headers: Record<string, string> } };
    const { fileId } = started;
    // Not finished: not there.
    expect((await call(s, s.owner, 'add', fileId)).status).toBe(404);
    const put = await app.fetch(
      new Request(new URL(started.upload.url, `https://${s.host}`), {
        method: 'PUT',
        headers: started.upload.headers,
        body: bytes as BodyInit,
      }),
    );
    expect(put.status).toBe(200);
    expect((await as.call('files.uploadComplete', { fileId })).status).toBe(200);
    probe.reads = [];

    // Before `add` the other two do not know it.
    expect((await call(s, s.owner, 'get', fileId)).status).toBe(404);
    expect((await call(s, s.owner, 'remove', fileId)).status).toBe(404);
    expect(await ok(s, s.owner, 'add', fileId)).toEqual({ state: 'waiting', kind: 'text' });
    expect(await ok(s, s.owner, 'get', fileId)).toEqual({
      name,
      state: 'waiting',
      kind: 'text',
      pages: null,
      notices: [],
    });
    expect(probe.reads).toEqual([]);

    await scanUpload(jobContextOf(FILES_SCAN_JOB, contextOf(s, s.owner).db, { fileId }));
    // The scanner read the bytes too.
    probe.reads = [];
    const ready = { name, state: 'ready', kind: 'text', pages: 1, notices: [] };
    expect(await ok(s, s.owner, 'get', fileId)).toEqual(ready);
    expect(await ok(s, s.owner, 'get', fileId.toUpperCase())).toEqual(ready);
    expect(await ok(s, s.owner, 'add', fileId)).toEqual({ state: 'ready', kind: 'text' });
    expect(probe.reads).toEqual([`0-${TEXT_READ_BYTES}`]);
    expect(await givenRow(s, fileId)).toEqual({
      user_id: s.owner.id,
      kind: 'text',
      state: 'ready',
      code: null,
      sha256: sha256Hex(bytes),
      pages: 1,
      lines: [
        [1, 'KTAS9-LINE one'],
        [1, ''],
        [1, 'second'],
      ],
      notices: [],
      hours: 24,
    });

    expect(await ok(s, s.owner, 'remove', fileId)).toEqual({ removed: true });
    expect(await givenRow(s, fileId)).toBeUndefined();
    expect((await call(s, s.owner, 'remove', fileId)).status).toBe(404);
    // The upload itself stays: it can be handed over again.
    expect((await as.call('files.pending', { fileIds: [fileId] })).data).toMatchObject({
      files: [{ id: fileId }],
    });
    expect(await ok(s, s.owner, 'add', fileId)).toEqual({ state: 'ready', kind: 'text' });

    const { audit, events } = await written(s);
    const steps = (verbs: Record<string, string>) => [
      { what: `assistantFiles.${verbs.add}`, detail: { fileId, state: 'waiting' } },
      { what: `assistantFiles.${verbs.read}`, detail: { fileId, state: 'ready' } },
      { what: `assistantFiles.${verbs.remove}`, detail: { fileId, state: 'ready' } },
      { what: `assistantFiles.${verbs.add}`, detail: { fileId, state: 'waiting' } },
      { what: `assistantFiles.${verbs.read}`, detail: { fileId, state: 'ready' } },
    ];
    expect(audit).toEqual(steps({ add: 'add', read: 'read', remove: 'remove' }));
    expect(events).toEqual(steps({ add: 'added', read: 'read', remove: 'removed' }));
  });

  it('answers the kind, and the code of what cannot be read', async () => {
    const jpeg = fixture('small.jpg');
    const cases = [
      {
        spec: { contentType: 'image/jpeg', bytes: jpeg },
        answer: { state: 'ready', kind: 'picture' },
        reads: ['all'],
      },
      {
        spec: { contentType: 'image/gif', bytes: bytesOf('GIF89a') },
        answer: { state: 'unreadable', kind: 'picture', code: 'picture_kind' },
        reads: ['all'],
      },
      {
        spec: { contentType: 'text/csv', bytes: bytesOf('Name,Price\nAcme,100\n') },
        answer: { state: 'ready', kind: 'table' },
        reads: [`0-${TEXT_READ_BYTES}`],
      },
      {
        spec: { contentType: 'text/plain', bytes: bytesOf('a\0b') },
        answer: { state: 'unreadable', kind: 'text', code: 'damaged' },
        reads: [`0-${TEXT_READ_BYTES}`],
      },
      {
        // No reader for it: not a byte is read.
        spec: { contentType: 'application/zip', bytes: bytesOf('PK') },
        answer: { state: 'unreadable', kind: 'other', code: 'kind_not_readable' },
        reads: [],
      },
      {
        // The bytes are missing.
        spec: { contentType: 'image/png', bytes: null },
        answer: { state: 'unreadable', kind: 'picture', code: 'damaged' },
        reads: ['all'],
      },
      ...(['infected', 'failed'] as const).flatMap((status) =>
        [true, false].map((deleted) => ({
          spec: { status, deleted },
          answer: { state: 'unreadable', kind: 'text', code: 'file_blocked' },
          reads: [],
        })),
      ),
    ];
    for (const { spec, answer, reads } of cases) {
      probe.reads = [];
      const id = await upload(a, { by: a.owner.id, ...spec });
      expect(await ok(a, a.owner, 'add', id), JSON.stringify(answer)).toEqual(answer);
      expect(await ok(a, a.owner, 'get', id)).toMatchObject({ name: 'note.txt', ...answer });
      expect(probe.reads, JSON.stringify(answer)).toEqual(reads);
      const row = await givenRow(a, id);
      expect(row).toMatchObject({ state: answer.state, kind: answer.kind });
      if (answer.kind === 'picture') expect(row).toMatchObject({ pages: null, lines: null });
      expect(await ok(a, a.owner, 'remove', id)).toEqual({ removed: true });
    }
  });

  it('is unknown to all three once the time of the row is over', async () => {
    const id = await upload(a, { by: a.owner.id });
    await giveBySql(a, id, a.owner.id, '-1 second');
    expect((await call(a, a.owner, 'get', id)).status).toBe(404);
    expect((await call(a, a.owner, 'remove', id)).status).toBe(404);
  });
});

describe('whose file', () => {
  it('every file that is not the caller’s own free upload is NOT_FOUND, also with a row of the assistant', async () => {
    const own = { by: a.owner.id };
    const files: Record<string, string> = {
      unknown: newId(),
      'no id': 'not-an-id',
      "a colleague's": await upload(a, { by: a.colleague.id }),
      "another tenant's": await upload(b, { by: b.owner.id }),
      held: await upload(a, { ...own, held: true }),
      'attached without a record': await upload(a, { ...own, attachedOnly: true }),
      'held and infected': await upload(a, { ...own, held: true, status: 'infected' }),
      'older than 24 hours': await upload(a, { ...own, age: '24 hours 1 minute' }),
      'old and failed': await upload(a, { ...own, age: '25 hours', status: 'failed' }),
      uploading: await upload(a, { ...own, status: 'uploading' }),
      'clean and removed': await upload(a, { ...own, deleted: true }),
      'scanning and removed': await upload(a, { ...own, status: 'scanning', deleted: true }),
      'a logo': await upload(a, { ...own, kind: 'logo' }),
      'a print': await upload(a, { ...own, kind: 'print_output' }),
    };
    const first = await call(a, a.owner, 'get', files.unknown as string);
    expect(first.status).toBe(404);
    const refused = async (label: string) => {
      const before = [await stateOf(a), await stateOf(b)];
      for (const [name, id] of Object.entries(files)) {
        for (const verb of PROCEDURES) {
          const res = await call(a, a.owner, verb, id);
          expect(res, `${label}: ${verb} ${name}`).toEqual(first);
        }
      }
      expect([await stateOf(a), await stateOf(b)], label).toEqual(before);
    };
    await refused('without a row');
    for (const [name, id] of Object.entries(files)) {
      if (name === 'unknown' || name === 'no id') continue;
      if (name === "another tenant's") await giveBySql(b, id, b.owner.id);
      else await giveBySql(a, id, name === "a colleague's" ? a.colleague.id : a.owner.id);
    }
    await refused('with a row');
    expect(probe.reads).toEqual([]);
    // The control: the same rows are there for those whose files they are.
    expect(await ok(a, a.colleague, 'get', files["a colleague's"] as string)).toMatchObject({
      state: 'ready',
    });
    expect(await ok(b, b.owner, 'get', files["another tenant's"] as string)).toMatchObject({
      state: 'ready',
    });
    await inTenant(a, 'delete from tenant.assistant_files');
  });

  it('a file a record takes after `add` is reached by nobody, its row untouched', async () => {
    const id = await upload(a, { by: a.owner.id, status: 'scanning' });
    await ok(a, a.owner, 'add', id);
    await claim(a, id);
    await inTenant(a, `update tenant.file_objects set status = 'clean' where id = $1::uuid`, [id]);
    const before = await stateOf(a);
    for (const verb of PROCEDURES) {
      expect((await call(a, a.owner, verb, id)).status, verb).toBe(404);
    }
    expect(probe.reads).toEqual([]);
    expect(await stateOf(a)).toEqual(before);
  });

  it('a file a record takes while it is being read is NOT_FOUND and nothing of it is stored', async () => {
    const id = await upload(a, { by: a.owner.id });
    probe.onRead = async () => {
      await claim(a, id);
    };
    expect((await call(a, a.owner, 'add', id)).status).toBe(404);
    expect(probe.reads).toHaveLength(1);
    expect(await givenRow(a, id)).toMatchObject({ state: 'waiting', lines: null, sha256: null });
    await inTenant(a, 'delete from tenant.assistant_files where file_id = $1::uuid', [id]);
  });
});

describe('who', () => {
  /** All three with an extra header; the statuses in the order add, get, remove. */
  const statuses = async (
    s: Space,
    cookie: string,
    fileId: string,
    headers: Record<string, string> = {},
  ) => {
    const out: number[] = [];
    for (const verb of PROCEDURES) {
      const res = await app.fetch(
        new Request(`https://${s.host}/api/rpc/assistantFiles/${verb}`, {
          method: 'POST',
          headers: {
            origin: `https://${s.host}`,
            'content-type': 'application/json',
            cookie,
            ...headers,
          },
          body: JSON.stringify({ json: { fileId } }),
        }),
      );
      out.push(res.status);
    }
    return out;
  };

  it('a support session and a preview get NOT_FOUND from all three, the user himself does not', async () => {
    const id = await upload(a, { by: a.owner.id });
    await giveBySql(a, id, a.owner.id);
    const { cookie } = a.owner.session;
    const support = await supportSession(app, a.owner.id, a as unknown as Workspace);
    expect((await app.as(support, a.host).call('me.get')).status).toBe(200);
    const before = await stateOf(a);
    expect(await statuses(a, support.cookie, id)).toEqual([404, 404, 404]);
    for (const value of ['1', 'live']) {
      expect(await statuses(a, cookie, id, { [PREVIEW_HEADER]: value }), value).toEqual([
        404, 404, 404,
      ]);
    }
    expect(await stateOf(a)).toEqual(before);
    expect(await statuses(a, cookie, id)).toEqual([200, 200, 200]);
  });

  it('both features are needed', async () => {
    for (const feature of ['assistant.files', 'files.attachments']) {
      const s = await space([feature]);
      const id = await upload(s, { by: s.owner.id });
      await giveBySql(s, id, s.owner.id);
      expect(await statuses(s, s.owner.session.cookie, id), feature).toEqual([404, 404, 404]);
      const ctx = { ...contextOf(s, s.owner), features: [feature] };
      expect(mayUseFiles(ctx)).toBe(false);
      await expect(ownFile(ctx, id)).rejects.toMatchObject({ name: 'NotFoundError' });
    }
    expect(mayUseFiles(contextOf(a, a.owner))).toBe(true);
  }, 30_000);

  it('without an object store all three answer files_not_configured', async () => {
    const id = await upload(a, { by: a.owner.id });
    await giveBySql(a, id, a.owner.id);
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('FILES_S3_BUCKET', '');
    for (const verb of PROCEDURES) {
      const res = await call(a, a.owner, verb, id);
      expect(res.status, verb).toBe(409);
      expect(res.data).toMatchObject({ data: { reason: 'files_not_configured' } });
    }
  });
});

describe('reading', () => {
  it('of a text of 25 MB only the first megabyte is asked for; the hash is the original’s', async () => {
    const bytes = new Uint8Array(25 * 1024 * 1024).fill(0x61);
    for (let i = 99; i < bytes.length; i += 100) bytes[i] = 0x0a;
    const id = await upload(a, { by: a.owner.id, bytes });
    await ok(a, a.owner, 'add', id);
    expect(probe.reads).toEqual([`0-${TEXT_READ_BYTES}`]);
    expect(await givenRow(a, id)).toMatchObject({
      state: 'ready',
      notices: ['text_cut'],
      sha256: sha256Hex(bytes),
    });
    // A row of the file without a hash: it is made from the whole object.
    probe.reads = [];
    const bare = await upload(a, { by: a.owner.id, bytes, hash: false });
    await ok(a, a.owner, 'add', bare);
    expect(probe.reads).toEqual([`0-${TEXT_READ_BYTES}`, 'all']);
    expect((await givenRow(a, bare))?.sha256).toBe(sha256Hex(bytes));
  });

  it('a store that fails leaves the row waiting; the next `get` reads it', async () => {
    const id = await upload(a, { by: a.owner.id });
    probe.onRead = async () => {
      throw new Error('the store is away');
    };
    expect((await call(a, a.owner, 'add', id)).status).toBe(500);
    expect((await call(a, a.owner, 'get', id)).status).toBe(500);
    expect(await givenRow(a, id)).toMatchObject({ state: 'waiting', code: null });
    probe.onRead = null;
    expect(await ok(a, a.owner, 'get', id)).toMatchObject({ state: 'ready', pages: 1 });
  });

  it('two `get` at once store one reading and answer the same', async () => {
    const id = await upload(a, { by: a.owner.id, status: 'scanning' });
    await ok(a, a.owner, 'add', id);
    await inTenant(a, `update tenant.file_objects set status = 'clean' where id = $1::uuid`, [id]);
    // Both hold the bytes before either stores what it read.
    let arrived = 0;
    let open = () => {};
    const both = new Promise<void>((resolve) => {
      open = resolve;
    });
    probe.onRead = () => {
      arrived += 1;
      if (arrived === 2) open();
      return both;
    };
    const [one, two] = await Promise.all([ok(a, a.owner, 'get', id), ok(a, a.owner, 'get', id)]);
    expect(arrived).toBe(2);
    expect(one).toMatchObject({ state: 'ready', pages: 1 });
    expect(two).toEqual(one);
    const { audit, events } = await written(a);
    for (const list of [audit, events]) {
      const ofFile = list.filter((w) => (w.detail as { fileId?: string }).fileId === id);
      expect(ofFile.map((w) => w.what.split('.')[1])).toHaveLength(2);
      expect(ofFile.filter((w) => w.what === 'assistantFiles.read')).toHaveLength(1);
    }
  });

  it('happens outside any transaction', async () => {
    const id = await upload(a, { by: a.owner.id, status: 'scanning' });
    const ctx = contextOf(a, a.owner);
    await addFile(ctx, id);
    await inTenant(a, `update tenant.file_objects set status = 'clean' where id = $1::uuid`, [id]);
    let open = 0;
    let reads = 0;
    const db = new Proxy(ctx.db, {
      get: (target, key) =>
        key === 'read'
          ? async (fn: never) => {
              open += 1;
              reads += 1;
              try {
                return await target.read(fn);
              } finally {
                open -= 1;
              }
            }
          : Reflect.get(target, key),
    });
    let openAtRead = -1;
    probe.onRead = async () => {
      openAtRead = open;
      throw new Error('seen enough');
    };
    await expect(fileStatus({ ...ctx, db }, id)).rejects.toThrow('seen enough');
    expect({ openAtRead, reads }).toEqual({ openAtRead: 0, reads: 1 });
  });

  it('`ownFile` gives the numbered lines, under the same rules', async () => {
    const id = await upload(a, { by: a.owner.id, bytes: bytesOf('one\ntwo') });
    const ctx = contextOf(a, a.owner);
    await expect(ownFile(ctx, id)).rejects.toMatchObject({ name: 'NotFoundError' });
    await addFile(ctx, id);
    expect(await ownFile(ctx, id)).toEqual({
      name: 'note.txt',
      contentType: 'text/plain',
      state: 'ready',
      kind: 'text',
      code: null,
      pages: 1,
      lines: [
        { n: 1, page: 1, text: 'one' },
        { n: 2, page: 1, text: 'two' },
      ],
      notices: [],
      sha256: sha256Hex(bytesOf('one\ntwo')),
    });
    await expect(ownFile(contextOf(a, a.colleague), id)).rejects.toMatchObject({
      name: 'NotFoundError',
    });
    await claim(a, id);
    await expect(ownFile(ctx, id)).rejects.toMatchObject({ name: 'NotFoundError' });
  });
});

describe('the limit', () => {
  it(`of ${MAX_ASSISTANT_FILES} files per user holds under two \`add\` at once; held, removed and expired ones do not count`, async () => {
    const s = await space();
    const given: string[] = [];
    for (let i = 0; i < MAX_ASSISTANT_FILES - 1; i++) {
      const id = await upload(s, { by: s.owner.id, bytes: null });
      await giveBySql(s, id, s.owner.id);
      given.push(id);
    }
    // None of these takes a place.
    const free = [
      await upload(s, { by: s.owner.id, held: true }),
      await upload(s, { by: s.owner.id, status: 'infected', deleted: true }),
    ];
    for (const id of free) await giveBySql(s, id, s.owner.id);
    const late = await upload(s, { by: s.owner.id });
    await giveBySql(s, late, s.owner.id, '-1 minute');

    const pair = [await upload(s, { by: s.owner.id }), await upload(s, { by: s.owner.id })];
    const answers = await Promise.all(pair.map((id) => call(s, s.owner, 'add', id)));
    expect(answers.map((r) => r.status).sort()).toEqual([200, 422]);
    expect(answers.find((r) => r.status === 422)?.data).toMatchObject({
      data: { issues: [{ path: '', code: 'too_many' }] },
    });
    // One that is there already is answered at the limit too, and a colleague has his own 20.
    expect(await ok(s, s.owner, 'add', given[0] as string)).toMatchObject({ state: 'ready' });
    await ok(s, s.colleague, 'add', await upload(s, { by: s.colleague.id }));
    // A record that takes one frees its place.
    await claim(s, given[1] as string);
    const refused = pair[answers.findIndex((r) => r.status === 422)] as string;
    expect(await ok(s, s.owner, 'add', refused)).toMatchObject({ state: 'ready' });
  }, 30_000);

  it('the same file added twice at once is one row and one event', async () => {
    const id = await upload(a, { by: a.owner.id, status: 'scanning' });
    const answers = await Promise.all([ok(a, a.owner, 'add', id), ok(a, a.owner, 'add', id)]);
    expect(answers).toEqual(Array(2).fill({ state: 'waiting', kind: 'text' }));
    const { events } = await written(a);
    expect(events.filter((e) => (e.detail as { fileId?: string }).fileId === id)).toHaveLength(1);
  });
});
