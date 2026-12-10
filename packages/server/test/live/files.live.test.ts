// Talks to the real S3 bucket of the file store. Run with `pnpm test:live files`; skipped without
// FILES_S3_BUCKET, FILES_S3_REGION, FILES_S3_ACCESS_KEY_ID and FILES_S3_SECRET_ACCESS_KEY. It
// uploads a plain file and the EICAR test file through presigned links (as a browser does), checks
// that a link uploads once only, waits for the scan (GuardDuty with FILES_SCAN=guardduty, up to
// five minutes; else the EICAR stand-in), downloads the plain file through a presigned link and
// expects the EICAR file blocked (`infected`). Everything is written under a tenant id of its own
// and removed at the end.
//
// The browser uploads to and opens links on the bucket's own host (design part 3, D16). That host
// must be in the client's Content Security Policy in `apps/client/vercel.json` (`connect-src`,
// and `img-src` for inline images) before the feature `files.attachments` is switched on; the
// owner line for it is written by T03S32.
import { createHash } from 'node:crypto';
import { newId } from '@erp/db/id';
import { afterAll, describe, expect, it } from 'vitest';
import {
  EICAR_TEST_STRING,
  type ObjectStore,
  objectStore,
  type ScanResult,
  scanFile,
} from '../../src/adapters/index.ts';

const configured = [
  'FILES_S3_BUCKET',
  'FILES_S3_REGION',
  'FILES_S3_ACCESS_KEY_ID',
  'FILES_S3_SECRET_ACCESS_KEY',
].every((name) => (process.env[name] ?? '').trim() !== '');
const WAIT_MS = 5 * 60 * 1000;

describe.skipIf(!configured)('live S3 file store', () => {
  const tenantId = newId();
  let store: ObjectStore;

  afterAll(async () => {
    await store?.removeTenant(tenantId);
  });

  async function upload(text: string): Promise<{ fileId: string; bytes: Uint8Array }> {
    const bytes = new TextEncoder().encode(text);
    const fileId = newId();
    const link = await store.signUpload({
      tenantId,
      fileId,
      contentType: 'text/plain',
      size: bytes.byteLength,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      expiresInS: 600,
    });
    const res = await fetch(link.url, { method: link.method, headers: link.headers, body: bytes });
    expect(res.status, await res.text()).toBe(200);
    // The same link writes once only (If-None-Match: *).
    const again = await fetch(link.url, {
      method: link.method,
      headers: link.headers,
      body: bytes,
    });
    expect(again.ok).toBe(false);
    return { fileId, bytes };
  }

  async function verdict(fileId: string): Promise<ScanResult> {
    const until = Date.now() + WAIT_MS;
    for (;;) {
      const result = await scanFile({ tenantId, fileId });
      if (result.verdict !== 'pending' || Date.now() > until) return result;
      await new Promise((r) => setTimeout(r, 5000));
    }
  }

  it(
    'uploads through presigned links, scans, downloads the clean file and blocks the EICAR file',
    async () => {
      const active = objectStore();
      expect(active?.kind).toBe('s3');
      store = active as ObjectStore;

      const plain = await upload('a plain text file of the live check\n');
      const eicar = await upload(EICAR_TEST_STRING);
      expect(await store.stat({ tenantId, fileId: plain.fileId })).toMatchObject({
        size: plain.bytes.byteLength,
        contentType: 'text/plain',
      });

      expect(await verdict(plain.fileId)).toEqual({ verdict: 'clean' });
      expect((await verdict(eicar.fileId)).verdict).toBe('infected');

      const link = await store.signDownload({
        tenantId,
        fileId: plain.fileId,
        fileName: 'live check.txt',
        contentType: 'text/plain',
        inline: false,
        expiresInS: 60,
      });
      const res = await fetch(link.url);
      expect(res.status).toBe(200);
      expect(new Uint8Array(await res.arrayBuffer())).toEqual(plain.bytes);
      expect(res.headers.get('content-type')).toBe('application/octet-stream');
      expect(res.headers.get('content-disposition')).toMatch(/^attachment; /);
      expect(res.headers.get('cache-control')).toBe('private, no-store');
    },
    WAIT_MS * 2 + 60_000,
  );
});
