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
  scanMode,
} from '../../src/adapters/index.ts';
import { cannotBeScanned, guardDutyVerdict } from '../../src/adapters/scan.ts';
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

  it('only UNSUPPORTED is an answer that never changes', () => {
    const final = (value: string | undefined) => cannotBeScanned(guardDutyVerdict(value));
    expect(final('UNSUPPORTED')).toBe(true);
    for (const value of [undefined, 'ACCESS_DENIED', 'FAILED', 'NO_THREATS_FOUND', 'THREATS_FOUND'])
      expect(final(value)).toBe(false);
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

// Repair F5 of the chain F review: the stand-in is a scanner only when it is named, and never on
// the hosted production; without a scanner no file is called clean.
describe('no scanner (FILES_SCAN unset, unknown, or the stand-in on the hosted production)', () => {
  const exe = new Uint8Array([0x4d, 0x5a, 0x90, 0, 3, 0, 0, 0]);

  it('reads the setting: guardduty, the named stand-in, or no scanner', () => {
    expect(scanMode({ FILES_SCAN: ' GuardDuty ' })).toBe('guardduty');
    expect(scanMode({ FILES_SCAN: 'eicar', APP_ENV: 'test' })).toBe('eicar');
    expect(scanMode({ FILES_SCAN: 'EICAR', APP_ENV: ' Development ' })).toBe('eicar');
    for (const value of [undefined, '', '  ', 'guard-duty', 'on', 'true', 'none', 'clamav']) {
      expect(scanMode({ FILES_SCAN: value, APP_ENV: 'test' })).toBeNull();
    }
    // The stand-in is no scanner where real files arrive.
    expect(scanMode({ FILES_SCAN: 'eicar', APP_ENV: 'production' })).toBeNull();
    expect(scanMode({ FILES_SCAN: 'eicar', APP_ENV: 'test', VERCEL_ENV: 'production' })).toBeNull();
    expect(scanMode({ FILES_SCAN: 'guardduty', APP_ENV: 'production' })).toBe('guardduty');
  });

  it('takes the stand-in only without a bucket and only where the environment says it is local', () => {
    const local = { FILES_SCAN: 'eicar', APP_ENV: 'test' };
    expect(scanMode(local)).toBe('eicar');
    expect(scanMode({ ...local, VERCEL_ENV: 'development' })).toBe('eicar');
    // A host whose APP_ENV is missing or mistyped, with and without a bucket.
    for (const APP_ENV of [undefined, '', ' ', 'prod', 'live', 'staging', 'preview', 'tset']) {
      expect(scanMode({ ...local, APP_ENV })).toBeNull();
      expect(scanMode({ ...local, APP_ENV, NODE_ENV: 'production' })).toBeNull();
    }
    // A real bucket, whatever the environment says.
    expect(scanMode({ ...local, FILES_S3_BUCKET: 'erp-files' })).toBeNull();
    expect(scanMode({ ...local, APP_ENV: 'development', FILES_S3_BUCKET: 'b' })).toBeNull();
    // A host that carries a copied local environment file.
    expect(scanMode({ ...local, VERCEL_ENV: 'preview' })).toBeNull();
    expect(scanMode({ ...local, RENDER: 'true' })).toBeNull();
    expect(scanMode({ ...local, NODE_ENV: 'production' })).toBeNull();
  });

  it('answers pending, never clean, for an unset or unknown setting', async () => {
    useLocalStore();
    const store = objectStore() as ObjectStore;
    const r = ref();
    await store.write({ ...r, contentType: 'application/octet-stream', bytes: exe });
    for (const value of ['', 'guard-duty', 'on', 'true']) {
      vi.stubEnv('FILES_SCAN', value);
      expect(await scanFile(r)).toEqual({ verdict: 'pending', detail: 'no scanner' });
    }
  });

  it('answers pending on the hosted production for the stand-in, with and without a bucket', async () => {
    const dir = useLocalStore();
    const store = objectStore() as ObjectStore;
    const r = ref();
    await store.write({ ...r, contentType: 'application/octet-stream', bytes: exe });
    expect(dir).not.toBe('');
    for (const env of [{ APP_ENV: 'production' }, { APP_ENV: 'test', VERCEL_ENV: 'production' }]) {
      for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
      for (const value of ['', 'eicar', 'on']) {
        vi.stubEnv('FILES_SCAN', value);
        expect(await scanFile(r, { store })).toEqual({ verdict: 'pending', detail: 'no scanner' });
      }
      useS3Store();
      vi.stubEnv('FILES_SCAN', '');
      expect(await scanFile(r)).toEqual({ verdict: 'pending', detail: 'no scanner' });
      vi.stubEnv('FILES_S3_BUCKET', '');
      vi.stubEnv('VERCEL_ENV', '');
    }
  });
});
