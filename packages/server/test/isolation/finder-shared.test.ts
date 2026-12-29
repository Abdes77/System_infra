// K1, shared reading in the file store (design part 39, section 9.2; TLFCS07): `readShared` is the
// one method of the store that takes a key, so no key may reach a tenant's file with it, and the
// tenants' own methods may not reach a shared file. Tenants A and B each have a file and the
// platform has one under `p/finder/`; every case runs on S3 (a bucket in memory that forgives
// every spelling: it decodes, folds and normalises a key before it looks) and on the local
// stand-in. Each attack has a control that shows the bytes would come out if the key got through.
import {
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { GetObjectCommand } from '@aws-sdk/client-s3';
import { newId } from '@erp/db/id';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  createLocalObjectStore,
  createS3ObjectStore,
  type LocalObjectStore,
  type ObjectRef,
  type ObjectStore,
  ObjectStoreError,
  objectKey,
  readLocalToken,
  signLocalToken,
} from '../../src/adapters/object-store.ts';
import {
  forgivingKey,
  type MemoryBucket,
  memoryBucket,
  refusedKeys,
} from '../files/shared-support.ts';
import { bytesOf, sha256Hex } from '../files/support.ts';

const SHARED = 'p/finder/places/2026-12-17.0/no/index.json.gz';
const SHARED_BYTES = bytesOf('the catalogue of places');

let a: ObjectRef;
let b: ObjectRef;
let bucket: MemoryBucket;
let dir: string;
let s3: ObjectStore;
let local: LocalObjectStore;

const secretOf = (ref: ObjectRef): Uint8Array => bytesOf(`secret of ${ref.tenantId}`);

beforeEach(async () => {
  a = { tenantId: newId(), fileId: newId() };
  b = { tenantId: newId(), fileId: newId() };
  bucket = memoryBucket(forgivingKey);
  dir = mkdtempSync(join(tmpdir(), 'erp-k1-shared-'));
  s3 = createS3ObjectStore({
    bucket: 'erp-files-test',
    client: bucket,
    presign: async () => 'https://example.invalid/',
  });
  local = createLocalObjectStore(dir);
  for (const store of [s3, local]) {
    for (const ref of [a, b]) {
      await store.write({ ...ref, contentType: 'text/plain', bytes: secretOf(ref) });
      expect(await store.read(ref)).toEqual(secretOf(ref));
    }
  }
  bucket.objects.set(SHARED, SHARED_BYTES);
  mkdirSync(dirname(join(dir, SHARED)), { recursive: true });
  writeFileSync(join(dir, SHARED), SHARED_BYTES);
  bucket.sent.length = 0;
});

/** The code of the store error a call ends with (thrown or rejected), or its answer. */
async function outcome(run: () => Promise<unknown>): Promise<unknown> {
  try {
    return await run();
  } catch (e) {
    expect(e).toBeInstanceOf(ObjectStoreError);
    for (const ref of [a, b]) {
      expect((e as Error).message).not.toContain(ref.tenantId);
      expect((e as Error).message).not.toContain(ref.fileId);
    }
    return (e as ObjectStoreError).code;
  }
}

describe('readShared and the files of tenants', () => {
  it('refuses every spelling built from the ids of A and of B, on both stores', async () => {
    for (const ref of [a, b]) {
      for (const { name, key } of refusedKeys(objectKey(ref))) {
        for (const store of [s3, local]) {
          expect(
            await outcome(() => store.readShared(key as string)),
            `${store.kind}: ${name}`,
          ).toBe('bad_input');
        }
      }
    }
    expect(bucket.sent).toEqual([]);
  });

  it('control: the same spellings do reach the file of a store that takes them as they are', async () => {
    let reached = 0;
    for (const { key } of refusedKeys(objectKey(a))) {
      if (typeof key !== 'string') continue;
      const answer = (await bucket
        .send(new GetObjectCommand({ Bucket: 'erp-files-test', Key: key }))
        .catch(() => null)) as { Body: { transformToByteArray(): Promise<Uint8Array> } } | null;
      const bytes = await answer?.Body.transformToByteArray();
      if (bytes && sha256Hex(bytes) === sha256Hex(secretOf(a))) reached++;
    }
    expect(reached).toBeGreaterThanOrEqual(15);
    expect(new Uint8Array(readFileSync(join(dir, `p/finder/../../${objectKey(a)}`)))).toEqual(
      secretOf(a),
    );
  });

  it('finds nothing at a good key made of the ids', async () => {
    for (const ref of [a, b]) {
      for (const key of [
        `p/finder/${objectKey(ref)}`,
        `p/finder/${ref.tenantId}/${ref.fileId}`,
        `p/finder/${ref.tenantId}`,
        `p/finder/${ref.fileId}`,
        `p/finder/${ref.fileId}.json`,
      ]) {
        for (const store of [s3, local]) expect(await store.readShared(key)).toBeNull();
      }
    }
  });

  it('follows no link inside p/finder/ to a file of a tenant', async () => {
    const folder = join(dir, 'p/finder');
    const reaching: string[] = [];
    for (const [who, ref] of Object.entries({ a, b })) {
      const file = join(dir, objectKey(ref));
      symlinkSync(file, join(folder, `${who}-absolute`));
      symlinkSync(`../../${objectKey(ref)}`, join(folder, `${who}-relative`));
      symlinkSync(`${who}-relative`, join(folder, `${who}-chain`));
      symlinkSync(dirname(file), join(folder, `${who}-folder`));
      symlinkSync(join(dir, 't'), join(folder, `${who}-tenants`));
      linkSync(file, join(folder, `${who}-hard`));
      const keys = [
        `p/finder/${who}-absolute`,
        `p/finder/${who}-relative`,
        `p/finder/${who}-chain`,
        `p/finder/${who}-folder/${ref.fileId}`,
        `p/finder/${who}-tenants/${ref.tenantId}/${ref.fileId}`,
        `p/finder/${who}-hard`,
      ];
      // Control: each link does lead to the tenant's bytes.
      for (const key of keys) {
        expect(new Uint8Array(readFileSync(join(dir, key)))).toEqual(secretOf(ref));
      }
      reaching.push(...keys, `p/finder/${who}-folder`, `p/finder/${who}-tenants`);
    }
    for (const key of reaching) {
      expect(await outcome(() => local.readShared(key)), key).toBe('store_failed');
    }
    expect(await local.readShared(SHARED)).toEqual(SHARED_BYTES);
  });
});

describe('the methods of a tenant and the shared files', () => {
  it('removeTenant(A) leaves the shared files and the files of B', async () => {
    for (const store of [s3, local]) {
      await store.removeTenant(a.tenantId);
      expect(await store.read(a)).toBeNull();
      expect(await store.read(b)).toEqual(secretOf(b));
      expect(await store.readShared(SHARED)).toEqual(SHARED_BYTES);
    }
  });

  it('no method that takes ids reaches a shared file, whatever the ids say', async () => {
    const name = 'places/2026-12-17.0/no/index.json.gz';
    const refs: ObjectRef[] = [
      { tenantId: a.tenantId, fileId: SHARED },
      { tenantId: a.tenantId, fileId: `../../${SHARED}` },
      { tenantId: a.tenantId, fileId: `..%2f..%2f${SHARED}` },
      { tenantId: '../p/finder', fileId: name },
      { tenantId: '../p', fileId: `finder/${name}` },
      { tenantId: '..', fileId: SHARED },
      { tenantId: 'p/finder', fileId: name },
    ];
    // Control: joined as they are, the ids lead to the shared file.
    expect(readFileSync(join(dir, 't', a.tenantId, '../..', SHARED))).toEqual(
      Buffer.from(SHARED_BYTES),
    );
    const link = { contentType: 'text/plain', expiresInS: 60 };
    for (const store of [s3, local]) {
      for (const ref of refs) {
        for (const run of [
          () => store.read(ref),
          () => store.readRange({ ...ref, from: 0, to: 8 }),
          () => store.stat(ref),
          () => store.write({ ...ref, contentType: 'text/plain', bytes: bytesOf('changed') }),
          () => store.remove(ref),
          () => store.signDownload({ ...ref, ...link, fileName: 'x', inline: false }),
          () => store.signUpload({ ...ref, ...link, size: 1, sha256: 'a'.repeat(64) }),
        ]) {
          expect(await outcome(run)).toBe('bad_input');
        }
      }
      for (const id of ['../p', '../p/finder', 'p/finder', '..', '']) {
        expect(await outcome(() => store.removeTenant(id))).toBe('bad_input');
      }
      expect(await store.readShared(SHARED)).toEqual(SHARED_BYTES);
    }
    // Nor does a link of the stand-in's routes, even one signed with the right key.
    for (const ref of refs) {
      const facts = { ...ref, contentType: 'text/plain', expires: Date.now() / 1000 + 60 };
      const token = signLocalToken({
        ...facts,
        expires: Math.floor(facts.expires),
        purpose: 'download',
        disposition: 'attachment',
      });
      expect(readLocalToken(token, 'download')).toBeNull();
    }
  });
});
