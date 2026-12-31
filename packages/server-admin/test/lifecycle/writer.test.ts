// The resumable gzip-member writer (design part 11, 2.14): a file written in slices by writers
// that each start from the last cursor reads back as one gzip stream equal to the input; a
// writer that dies after `append` costs nothing; `finish` answers the real size and SHA-256;
// `abort` leaves nothing behind. Slices are a few MiB of noise, so members are about as large as
// their input and S3 parts reach 5 MiB.
import { existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { newId } from '@erp/db/id';
import { describe, expect, it } from 'vitest';
import {
  createLocalOpsStore,
  createS3OpsStore,
  exportKey,
  type OpsStore,
  retainedKey,
} from '../../src/lifecycle/ops-store.ts';
import {
  MIN_PART_BYTES,
  openWriter,
  PART_BYTES,
  type WriterCursor,
} from '../../src/lifecycle/writer.ts';
import { type FakeS3, fakeS3, MiB, noise, sha256Hex, tempDir } from './support.ts';

const A = newId();

interface Setup {
  name: 'local' | 's3';
  store: OpsStore;
  fake?: FakeS3;
}
const local = (): Setup => ({ name: 'local', store: createLocalOpsStore({ dir: tempDir() }) });
const s3 = (): Setup => {
  const fake = fakeS3();
  return { name: 's3', store: createS3OpsStore({ bucket: 'erp-ops-test', client: fake }), fake };
};

/** A cursor as the operation keeps it: through JSON. */
const kept = (cursor: WriterCursor): WriterCursor => JSON.parse(JSON.stringify(cursor));

/** Writes `slices` with one writer per slice, each from the previous cursor; answers the result. */
async function inSlices(store: OpsStore, key: string, slices: Buffer[]) {
  let cursor: WriterCursor | undefined;
  for (const [i, slice] of slices.entries()) {
    const writer = await openWriter(store, key, cursor);
    await writer.append(slice);
    if (i === slices.length - 1) return writer.finish();
    cursor = kept(await writer.checkpoint());
  }
  throw new Error('no slices');
}

describe.each([local, s3])('writer', (make) => {
  it(`${make().name}: ten slices by ten writers read back as one gzip stream`, async () => {
    const { name, store, fake } = make();
    const key = exportKey(A, newId());
    const slices = Array.from({ length: 10 }, () => noise(1.5 * MiB));
    const done = await inSlices(store, key, slices);
    const file = (await store.read(key)) as Uint8Array;
    expect(gunzipSync(file).equals(Buffer.concat(slices))).toBe(true);
    expect(done).toEqual({ bytes: file.byteLength, sha256: sha256Hex(file) });
    expect(await store.stat(`${key}.pending`)).toBeNull();
    if (name === 's3') {
      const sizes = fake?.completed.get(key) as number[];
      expect(sizes.length).toBeGreaterThan(1);
      for (const size of sizes.slice(0, -1)) expect(size).toBeGreaterThanOrEqual(MIN_PART_BYTES);
      expect(sizes.at(-1)).toBeLessThan(MIN_PART_BYTES);
      expect(fake?.uploads.size).toBe(0);
    } else {
      const dir = dirname(join((store as { dir: string }).dir, key));
      expect(readdirSync(dir)).toEqual([key.split('/').at(-1)]);
    }
  });

  it(`${make().name}: a writer cut off after append, resumed from the last cursor, gives the same file`, async () => {
    const { name, store, fake } = make();
    // Nearly all the time goes into the gzip of noise (32 ms a MiB), so only what has to be large is:
    // on S3 the kept slices reach one part of 5 MiB, and what the dead writer adds makes it hold the
    // 13 MiB at which a part leaves while appending.
    const slices = [noise(MiB), noise(name === 's3' ? 4.5 * MiB : 3 * MiB), noise(MiB / 2)];
    const reference = exportKey(A, newId());
    await inSlices(store, reference, slices);

    const key = exportKey(A, newId());
    const first = await openWriter(store, key);
    await first.append(slices[0] as Buffer);
    const cursor = kept(await first.checkpoint());
    // This writer dies after appending, without a checkpoint.
    const dead = await openWriter(store, key, cursor);
    await dead.append(slices[1] as Buffer);
    await dead.append(noise(name === 's3' ? 8 * MiB : MiB));
    const partsSent = () => fake?.commands.filter((c) => c.name === 'UploadPartCommand').length;
    if (name === 's3') expect(partsSent()).toBeGreaterThan(0);
    const next = await openWriter(store, key, cursor);
    await next.append(slices[1] as Buffer);
    const after = kept(await next.checkpoint());
    const last = await openWriter(store, key, after);
    await last.append(slices[2] as Buffer);
    const done = await last.finish();

    const file = (await store.read(key)) as Uint8Array;
    const expected = (await store.read(reference)) as Uint8Array;
    expect(Buffer.from(file).equals(Buffer.from(expected))).toBe(true);
    expect(gunzipSync(file).equals(Buffer.concat(slices))).toBe(true);
    expect(done).toEqual({ bytes: file.byteLength, sha256: sha256Hex(file) });
    // The upload the dead writer started (its cursor had none) does not outlive the file.
    if (name === 's3') expect(fake?.uploads.size).toBe(0);
  });

  it(`${make().name}: a checkpoint the operation did not keep costs nothing`, async () => {
    const { store } = make();
    const slices = [noise(2 * MiB), noise(2 * MiB), noise(MiB), noise(MiB)];
    const key = retainedKey(A, 'audit', '2026-01-archive');
    const w1 = await openWriter(store, key);
    await w1.append(slices[0] as Buffer);
    const kept1 = kept(await w1.checkpoint());
    // A slice whose checkpoint was answered but never kept (the tick died before its update).
    const lost = await openWriter(store, key, kept1);
    await lost.append(noise(2 * MiB));
    await lost.checkpoint();
    let cursor = kept1;
    for (const slice of slices.slice(1, -1)) {
      const w = await openWriter(store, key, cursor);
      await w.append(slice);
      cursor = kept(await w.checkpoint());
    }
    const end = await openWriter(store, key, cursor);
    await end.append(slices.at(-1) as Buffer);
    await end.finish();
    const file = (await store.read(key)) as Uint8Array;
    expect(gunzipSync(file).equals(Buffer.concat(slices))).toBe(true);
    expect(cursor.members).toBe(3);
    expect(cursor.rawBytes).toBe(5 * MiB);
  });

  it(`${make().name}: an empty file is one empty gzip member`, async () => {
    const { store } = make();
    const key = exportKey(A, newId());
    const writer = await openWriter(store, key);
    const done = await writer.finish();
    const file = (await store.read(key)) as Uint8Array;
    expect(gunzipSync(file).byteLength).toBe(0);
    expect(done).toEqual({ bytes: file.byteLength, sha256: sha256Hex(file) });
  });

  it(`${make().name}: abort leaves no pending object and aborts the upload`, async () => {
    const { name, store, fake } = make();
    const key = exportKey(A, newId());
    const w1 = await openWriter(store, key);
    // On S3 a checkpoint of 6 MiB sends the first part, so an upload exists to abort.
    await w1.append(noise(name === 's3' ? 6 * MiB : MiB));
    const cursor = kept(await w1.checkpoint());
    const w2 = await openWriter(store, key, cursor);
    await w2.append(noise(MiB));
    await w2.checkpoint();
    await w2.abort();
    expect(await store.stat(`${key}.pending`)).toBeNull();
    expect(await store.stat(key)).toBeNull();
    await expect(w2.append(noise(1))).rejects.toThrow(/finished or aborted/);
    if (name === 's3') {
      expect(cursor.uploadId).toBeTruthy();
      expect(fake?.uploads.size).toBe(0);
      expect(fake?.commands.filter((c) => c.name === 'AbortMultipartUploadCommand')).toEqual([
        expect.objectContaining({ input: expect.objectContaining({ UploadId: cursor.uploadId }) }),
      ]);
      expect([...(fake?.objects.keys() ?? [])]).toEqual([]);
    } else {
      expect(existsSync(join((store as { dir: string }).dir, `${key}.pending`))).toBe(false);
    }
  });

  it(`${make().name}: refuses a cursor of another key or store, and a key that is not the store's`, async () => {
    const { store } = make();
    const key = exportKey(A, newId());
    const w = await openWriter(store, key);
    await w.append(noise(1000));
    const cursor = kept(await w.checkpoint());
    await expect(openWriter(store, exportKey(A, newId()), cursor)).rejects.toThrow(TypeError);
    await expect(
      openWriter(store, key, { ...cursor, store: cursor.store === 's3' ? 'local' : 's3' }),
    ).rejects.toThrow(TypeError);
    await expect(openWriter(store, key, { ...cursor, bytes: cursor.bytes + 1 })).rejects.toThrow(
      TypeError,
    );
    await expect(openWriter(store, `t/${A}/${newId()}`)).rejects.toThrow(TypeError);
    await expect(openWriter(store, `${key}.pending`)).rejects.toThrow(TypeError);
  });
});

describe('writer on S3', () => {
  it('a resumed writer sends a part while appending, and the file reads back as one', async () => {
    const { store, fake } = s3();
    const key = exportKey(A, newId());
    const slices = [noise(MiB), noise(12.5 * MiB), noise(MiB / 2)];
    const [start, big, end] = slices as [Buffer, Buffer, Buffer];
    const first = await openWriter(store, key);
    await first.append(start);
    const next = await openWriter(store, key, kept(await first.checkpoint()));
    await next.append(big);
    const sent = () => fake?.commands.filter((c) => c.name === 'UploadPartCommand').length;
    expect(sent()).toBe(1);
    const after = kept(await next.checkpoint());
    expect(sent()).toBe(2);
    const last = await openWriter(store, key, after);
    await last.append(end);
    const done = await last.finish();

    const file = (await store.read(key)) as Uint8Array;
    expect(gunzipSync(file).equals(Buffer.concat(slices))).toBe(true);
    expect(done).toEqual({ bytes: file.byteLength, sha256: sha256Hex(file) });
    const sizes = fake?.completed.get(key) as number[];
    expect(sizes).toHaveLength(3);
    expect(sizes[0]).toBe(PART_BYTES);
    expect(sizes[1]).toBeGreaterThanOrEqual(MIN_PART_BYTES);
    expect(sizes[2]).toBeLessThan(MIN_PART_BYTES);
    expect(fake?.uploads.size).toBe(0);
  });

  it('refuses to resume when the pending object does not match the cursor', async () => {
    const { store, fake } = s3();
    const key = exportKey(A, newId());
    const w = await openWriter(store, key);
    await w.append(noise(1000));
    const cursor = kept(await w.checkpoint());
    expect(cursor.pendingBytes).toBeGreaterThan(0);
    fake?.objects.set(`${key}.pending`, Buffer.alloc(cursor.pendingBytes));
    await expect(openWriter(store, key, cursor)).rejects.toThrow(/does not match/);
  });
});

describe('writer on S3, after a failure', () => {
  it('a writer whose part upload failed can still abort, and leaves nothing behind', async () => {
    const fake = fakeS3();
    let failParts = false;
    const client = {
      send: (command: unknown) =>
        failParts && (command as object).constructor.name === 'UploadPartCommand'
          ? Promise.reject(Object.assign(new Error('x'), { name: 'SlowDown' }))
          : fake.send(command),
    };
    const store = createS3OpsStore({ bucket: 'erp-ops-test', client });
    const key = exportKey(A, newId());
    const w1 = await openWriter(store, key);
    await w1.append(noise(6 * MiB));
    const cursor = kept(await w1.checkpoint());
    expect(cursor.uploadId).toBeTruthy();
    const w2 = await openWriter(store, key, cursor);
    await w2.append(noise(MiB));
    await w2.checkpoint();
    failParts = true;
    await expect(w2.append(noise(13 * MiB))).rejects.toThrow(/upload part failed/);
    await expect(w2.append(noise(1))).rejects.toThrow(/finished or aborted/);
    await w2.abort();
    expect(fake.uploads.size).toBe(0);
    expect([...fake.objects.keys()]).toEqual([]);
    await expect(w2.abort()).rejects.toThrow(/finished or aborted/);
  });

  it('a stray upload of the key from a lost checkpoint is aborted at finish, others are kept', async () => {
    const { store, fake } = s3();
    const key = exportKey(A, newId());
    const other = exportKey(A, newId());
    const w1 = await openWriter(store, key);
    await w1.append(noise(MiB));
    const cursor = kept(await w1.checkpoint());
    // A lost checkpoint that sent the first part: its upload is known to no kept cursor.
    const lost = await openWriter(store, key, cursor);
    await lost.append(noise(6 * MiB));
    expect((await lost.checkpoint()).uploadId).toBeTruthy();
    const unrelated = await (
      store as { createMultipart(k: string): Promise<string> }
    ).createMultipart(other);
    const next = await openWriter(store, key, cursor);
    await next.append(noise(MiB));
    await next.finish();
    expect([...(fake?.uploads.keys() ?? [])]).toEqual([unrelated]);
  });
});
