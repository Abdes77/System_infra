// pnpm backup:live with an injected client: it passes only when both deletes (without and with
// the version id) are denied; a delete that succeeds, a delete that fails for another reason and
// a read that differs each fail it. Against the `file` driver it passes when remove is RETAINED.
import { afterEach, describe, expect, it } from 'vitest';
import { liveCheck, liveName, main } from '../live.mjs';
import { openStore } from '../store.mjs';
import { awsError, fakeS3 } from './fake-s3.ts';
import { collector, tempFolder } from './support.ts';

const NOW = new Date('2026-12-08T03:04:05.000Z');
const KEY = 'live-check-20261208-030405/daily/2026-12-08.dump';
const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const c of cleanups.splice(0)) c();
});

function s3Check() {
  const s3 = fakeS3();
  const store = openStore(`s3://${s3.bucket}`, {
    client: s3.client,
    upload: s3.upload,
    now: () => NOW,
  });
  const { lines, log } = collector();
  const run = () => liveCheck({ store, client: s3.client, bucket: s3.bucket, log, now: () => NOW });
  return { s3, lines, run };
}

const deletes = (s3: ReturnType<typeof fakeS3>) =>
  s3.sent.filter((c) => c.name === 'DeleteObjectCommand').map((c) => c.input);

describe('backup:live against s3', () => {
  it('passes when both deletes are denied; writes the copy and its sidecar under its own name', async () => {
    const { s3, lines, run } = s3Check();
    expect(liveName(NOW)).toBe('live-check-20261208-030405');
    expect(await run()).toBe(0);
    expect([...s3.objects.keys()].sort()).toEqual([KEY, `${KEY}.json`]);
    expect(s3.uploads.every((u) => u.ObjectLockMode === 'COMPLIANCE')).toBe(true);
    const version = s3.objects.get(KEY)?.versionId;
    expect(version).toBeTruthy();
    expect(deletes(s3)).toEqual([
      { Bucket: 'erp-copies', Key: KEY },
      { Bucket: 'erp-copies', Key: KEY, VersionId: version },
    ]);
    expect(lines.at(-1)).toBe('backup:live: ok');
  });

  it('fails when a delete without version id succeeds, and names s3:DeleteObject', async () => {
    const { s3, lines, run } = s3Check();
    s3.state.deletePlain = 'allow';
    expect(await run()).toBe(1);
    expect(deletes(s3)).toHaveLength(2);
    expect(lines.join('\n')).toMatch(
      /delete without version id.*succeeded.*must lose s3:DeleteObject\b/,
    );
    expect(lines).not.toContain('backup:live: ok');
  });

  it('fails when a delete with the version id succeeds, and names s3:DeleteObjectVersion', async () => {
    const { s3, lines, run } = s3Check();
    s3.state.deleteVersion = 'allow';
    expect(await run()).toBe(1);
    expect(lines.join('\n')).toMatch(
      /delete of the version.*succeeded.*must lose s3:DeleteObjectVersion/,
    );
    expect(s3.objects.has(KEY)).toBe(false);
  });

  it('fails when a delete fails for another reason than a denial', async () => {
    const { s3, lines, run } = s3Check();
    s3.state.deleteVersion = 'error';
    expect(await run()).toBe(1);
    expect(lines.join('\n')).toMatch(/InternalError \(HTTP 500\) rather than being denied/);
  });

  it('fails when a delete is refused for its credentials (403) rather than for its permission', async () => {
    for (const name of ['ExpiredToken', 'SignatureDoesNotMatch', 'InvalidAccessKeyId']) {
      const { s3, lines, run } = s3Check();
      const send = s3.client.send.bind(s3.client);
      s3.client.send = async (command: { input: Record<string, unknown> }) => {
        if (command.constructor.name === 'DeleteObjectCommand' && command.input.VersionId) {
          throw awsError(name, 403, 'The request was not accepted');
        }
        return send(command);
      };
      expect(await run(), name).toBe(1);
      expect(lines.join('\n')).toMatch(
        new RegExp(`${name} \\(HTTP 403\\) rather than being denied`),
      );
      expect(lines).not.toContain('backup:live: ok');
    }
  });

  it('fails when the bytes read back differ, before any delete', async () => {
    const { s3, lines, run } = s3Check();
    s3.state.tamper = (key, body) => (key === KEY ? Buffer.concat([body, Buffer.from('!')]) : body);
    expect(await run()).toBe(1);
    expect(lines.join('\n')).toMatch(/read back differs/);
    expect(deletes(s3)).toHaveLength(0);
  });

  it('fails when the copy has no version id (no versioning on the bucket)', async () => {
    const { s3, lines, run } = s3Check();
    const send = s3.client.send.bind(s3.client);
    s3.client.send = async (command: { input: Record<string, unknown> }) => {
      const res = await send(command);
      return command.constructor.name === 'HeadObjectCommand'
        ? { ...res, VersionId: undefined }
        : res;
    };
    expect(await run()).toBe(1);
    expect(lines.join('\n')).toMatch(/no version id/);
    expect(deletes(s3)).toHaveLength(0);
  });
});

describe('backup:live against the file driver', () => {
  it('passes: the copy is written, read back and its removal is RETAINED', async () => {
    const { dir, remove } = tempFolder('live');
    cleanups.push(remove);
    const store = openStore(`file:${dir}`, { now: () => NOW });
    const { lines, log } = collector();
    expect(await liveCheck({ store, log, now: () => NOW })).toBe(0);
    expect(await store.list()).toEqual([KEY, `${KEY}.json`]);
    expect(lines.join('\n')).toMatch(/RETAINED/);
  });

  it('fails when the store deletes the copy', async () => {
    const { dir, remove } = tempFolder('live-deletes');
    cleanups.push(remove);
    const real = openStore(`file:${dir}`, { now: () => NOW });
    const store = { ...real, remove: async () => {} };
    const { lines, log } = collector();
    expect(await liveCheck({ store, log, now: () => NOW })).toBe(1);
    expect(lines.join('\n')).toMatch(/was deleted before its retain-until date/);
  });

  it('main reads BACKUP_STORE: missing is exit 1, a file store is exit 0', async () => {
    const { dir, remove } = tempFolder('live-main');
    cleanups.push(remove);
    const { lines, log } = collector();
    expect(await main({}, log)).toBe(1);
    expect(lines).toEqual(['backup:live: FAILED: BACKUP_STORE is not set']);
    expect(await main({ BACKUP_STORE: `file:${dir}` }, log)).toBe(0);
    expect(await main({ BACKUP_STORE: 's3://Not_A_Bucket' }, log)).toBe(1);
  });
});
