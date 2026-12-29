// `heldFiles` and `heldFileDownload` (step T20BS05a) with an access that no request made: a store,
// schema, policy and database written here. A file listed and signed, and each refusal once. What
// the functions read and enforce over a real tenant is `procedures.test.ts` and
// `attachments.test.ts`.
import { newId } from '@erp/db/id';
import { type AttachmentAccess, NotFoundError } from '@erp/records';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LOCAL_DOWNLOAD_PATH, readLocalToken } from '../../src/adapters/object-store.ts';
import { heldFileDownload, heldFiles } from '../../src/files/held.ts';
import { useLocalStore } from './support.ts';

const TENANT = newId();
const TYPE = newId();
const RECORD = newId();
const FIELD = newId();
const FILE = newId();
const CREATED = '2026-12-01T10:00:00.000Z';

interface Options {
  status?: string;
  scan_detail?: string;
  /** The caller's store knows no such record. */
  unreadable?: boolean;
  /** The field is hidden from the caller. */
  hidden?: boolean;
}

function access({
  status = 'clean',
  scan_detail,
  unreadable,
  hidden,
}: Options = {}): AttachmentAccess {
  const row = {
    id: FILE,
    name: 'offer.pdf',
    size: '12',
    content_type: 'application/pdf',
    status,
    created_at: CREATED,
    deleted_at: null,
    scan_detail: scan_detail ?? null,
  };
  return {
    db: { tenantId: TENANT, read: async () => [row] },
    store: {
      get: async () =>
        unreadable ? null : { id: RECORD, typeId: TYPE, values: { [FIELD]: [FILE] } },
    },
    schema: { types: [{ id: TYPE, fields: [{ id: FIELD, type: 'attachment' }] }] },
    policy: { types: { [TYPE]: { hidden: hidden ? [FIELD] : [] } } },
  } as unknown as AttachmentAccess;
}

/** The contract errors of a caller: the code and the data it was raised with. */
const errors = {
  CONFLICT: (options?: { data?: unknown }) =>
    Object.assign(new Error('CONFLICT'), { code: 'CONFLICT', data: options?.data }),
};

const input = { typeId: TYPE, recordId: RECORD, fieldId: FIELD };
const download = (of: AttachmentAccess, more: { fileId?: string; inline?: boolean } = {}) =>
  heldFileDownload(of, { ...input, fileId: FILE, ...more }, errors);
const conflict = (reason: string) => ({ code: 'CONFLICT', data: { reason } });

beforeEach(() => {
  useLocalStore();
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe('heldFiles', () => {
  it('lists the files of the field', async () => {
    expect(await heldFiles(access(), input)).toEqual({
      files: [
        {
          id: FILE,
          name: 'offer.pdf',
          size: 12,
          contentType: 'application/pdf',
          status: 'clean',
          createdAt: CREATED,
        },
      ],
    });
  });

  it('refuses a record the caller does not read and a hidden field', async () => {
    await expect(heldFiles(access({ unreadable: true }), input)).rejects.toThrow(NotFoundError);
    await expect(heldFiles(access({ hidden: true }), input)).rejects.toThrow(NotFoundError);
  });
});

describe('heldFileDownload', () => {
  it('signs a link for 60 seconds of the tenant of the access', async () => {
    const before = Date.now();
    const link = await download(access(), { inline: true });
    expect(link.url.startsWith(LOCAL_DOWNLOAD_PATH)).toBe(true);
    const facts = readLocalToken(link.url.slice(LOCAL_DOWNLOAD_PATH.length), 'download');
    expect(facts).toMatchObject({ tenantId: TENANT, fileId: FILE });
    const expires = Date.parse(link.expiresAt);
    expect(expires).toBeGreaterThanOrEqual(before + 59_000);
    expect(expires).toBeLessThanOrEqual(Date.now() + 61_000);
  });

  it('refuses an id that is not in the value', async () => {
    await expect(download(access(), { fileId: newId() })).rejects.toThrow(NotFoundError);
  });

  it('refuses a file still scanning and a file that is not clean', async () => {
    await expect(download(access({ status: 'scanning' }))).rejects.toMatchObject(
      conflict('file_not_ready'),
    );
    await expect(download(access({ status: 'infected' }))).rejects.toMatchObject(
      conflict('file_blocked'),
    );
  });

  it('says of a file nobody could check that it was not checked, and gives no link', async () => {
    const kept = { status: 'failed', scan_detail: 'cannot be scanned' };
    expect((await heldFiles(access(kept), input)).files).toMatchObject([
      { status: 'failed', uncheckable: true },
    ]);
    await expect(download(access(kept))).rejects.toMatchObject(conflict('file_not_checkable'));
    await expect(download(access({ status: 'failed' }))).rejects.toMatchObject(
      conflict('file_blocked'),
    );
  });

  it('refuses without an object store', async () => {
    vi.stubEnv('APP_ENV', 'production');
    vi.stubEnv('NODE_ENV', 'production');
    await expect(download(access())).rejects.toMatchObject(conflict('files_not_configured'));
  });
});
