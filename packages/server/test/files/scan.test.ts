// The scan adapter (design part 3, section 4.5): the EICAR stand-in over the local store, and
// the three states of the GuardDuty tag read with a fake S3 client.
import { GetObjectTaggingCommand } from '@aws-sdk/client-s3';
import { newId } from '@erp/db/id';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  EICAR_TEST_STRING,
  type ObjectStore,
  ObjectStoreError,
  objectStore,
  scanFile,
} from '../../src/adapters/index.ts';
import { bytesOf, useLocalStore, useS3Store } from './support.ts';

afterEach(() => vi.unstubAllEnvs());

const ref = () => ({ tenantId: newId(), fileId: newId() });

describe('the EICAR stand-in', () => {
  it('answers infected for bytes holding the EICAR string, also inside other bytes', async () => {
    useLocalStore();
    const store = objectStore() as ObjectStore;
    expect(EICAR_TEST_STRING).toHaveLength(68);
    for (const text of [EICAR_TEST_STRING, `header\n${EICAR_TEST_STRING}\ntrailer`]) {
      const r = ref();
      await store.write({ ...r, contentType: 'text/plain', bytes: bytesOf(text) });
      expect(await scanFile(r)).toEqual({ verdict: 'infected', detail: 'EICAR test file' });
    }
  });

  it('answers clean for any other bytes, a part of the string included', async () => {
    useLocalStore();
    const store = objectStore() as ObjectStore;
    for (const bytes of [
      bytesOf('a plain text file'),
      bytesOf(EICAR_TEST_STRING.slice(0, 67)),
      new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3]),
      new Uint8Array(0),
    ]) {
      const r = ref();
      await store.write({ ...r, contentType: 'application/octet-stream', bytes });
      expect(await scanFile(r)).toEqual({ verdict: 'clean' });
    }
  });

  it('rejects for an object that does not exist and for an id that is not a uuid', async () => {
    useLocalStore();
    await expect(scanFile(ref())).rejects.toThrow(ObjectStoreError);
    await expect(scanFile({ tenantId: 'x', fileId: newId() })).rejects.toThrow(ObjectStoreError);
  });
});

describe('GuardDuty (FILES_SCAN=guardduty, fake client)', () => {
  const tagged = (tags: { Key: string; Value: string }[]) => {
    const sent: Record<string, unknown>[] = [];
    return {
      sent,
      client: {
        async send(command: unknown) {
          expect(command).toBeInstanceOf(GetObjectTaggingCommand);
          sent.push((command as GetObjectTaggingCommand).input as Record<string, unknown>);
          return { TagSet: tags };
        },
      },
    };
  };

  it('reads the tag of the object key: none yet is pending, NO_THREATS_FOUND clean, THREATS_FOUND infected', async () => {
    useS3Store('erp-files-test');
    vi.stubEnv('FILES_SCAN', 'guardduty');
    const r = ref();
    const other = { Key: 'project', Value: 'erp' };

    const none = tagged([other]);
    expect(await scanFile(r, { client: none.client })).toEqual({ verdict: 'pending' });
    expect(none.sent).toEqual([{ Bucket: 'erp-files-test', Key: `t/${r.tenantId}/${r.fileId}` }]);

    const clean = tagged([other, { Key: 'GuardDutyMalwareScanStatus', Value: 'NO_THREATS_FOUND' }]);
    expect(await scanFile(r, { client: clean.client })).toEqual({ verdict: 'clean' });

    const infected = tagged([{ Key: 'GuardDutyMalwareScanStatus', Value: 'THREATS_FOUND' }]);
    expect(await scanFile(r, { client: infected.client })).toEqual({
      verdict: 'infected',
      detail: 'THREATS_FOUND',
    });
  });

  it('never answers clean for the other GuardDuty states', async () => {
    useS3Store();
    vi.stubEnv('FILES_SCAN', 'guardduty');
    for (const value of ['UNSUPPORTED', 'ACCESS_DENIED', 'FAILED']) {
      const { client } = tagged([{ Key: 'GuardDutyMalwareScanStatus', Value: value }]);
      expect(await scanFile(ref(), { client })).toEqual({ verdict: 'pending', detail: value });
    }
  });

  it('turns an S3 error into a store error without its message', async () => {
    useS3Store();
    vi.stubEnv('FILES_SCAN', 'guardduty');
    const client = {
      send: async () => {
        throw Object.assign(new Error('https://b.s3.amazonaws.com/?X-Amz-Signature=abc'), {
          name: 'AccessDenied',
          $metadata: { httpStatusCode: 403 },
        });
      },
    };
    await expect(scanFile(ref(), { client })).rejects.toThrow(
      'object-store: scan failed: AccessDenied (403)',
    );
  });

  it('needs a bucket', async () => {
    useLocalStore();
    vi.stubEnv('FILES_SCAN', 'guardduty');
    await expect(scanFile(ref())).rejects.toThrow(ObjectStoreError);
  });
});
