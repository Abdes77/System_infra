// Helpers of the tests of a member's e-mails and web pages (TAS12S03): a workspace whose deals hold
// files, an upload the way the browser does it, and a mail and a page that hold a script.
import type { ConfigObject } from '@erp/config';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { testApp } from '../../src/testing.ts';
import { answer, crmWorkspace, DEAL, NAME, STAGE, type Workspace } from '../procedures/support.ts';
import { bytesOf, sha256Hex } from './support.ts';

export const MAIL = 'message/rfc822';
export const SCRIPT = '<script>alert(document.cookie)</script>';
export const PAGE_BYTES = bytesOf(
  `<!doctype html><html><body>${SCRIPT}<p>Prices</p></body></html>`,
);
export const MAIL_BYTES = bytesOf(
  'From: Ann <ann@example.com>\r\nTo: bob@example.com\r\nSubject: Prices\r\nMIME-Version: 1.0\r\n' +
    `Content-Type: text/html; charset=utf-8\r\n\r\n<p>Prices</p>${SCRIPT}\r\n`,
);
export const PNG_BYTES = Uint8Array.from([
  ...[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52],
  ...[0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 0x1f, 0x15, 0xc4, 0x89],
]);
/** The start of a Windows program. */
export const PROGRAM_BYTES = Uint8Array.from([
  ...[0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00, 0x04, 0x00, 0x00, 0x00, 0xff, 0xff, 0, 0],
]);

export const FILES = newId();
const FIELD = {
  id: FILES,
  kind: 'field',
  key: 'x_files',
  rev: 1,
  body: { typeId: DEAL, type: 'attachment', name: { en: 'x_files' }, order: 200 },
} as ConfigObject;

export interface Failure {
  code?: string;
  data?: { reason?: string; issues?: { path: string; code: string }[] };
}
interface Started {
  fileId: string;
  upload: { url: string; method: string; headers: Record<string, string> };
}
export interface FileRow {
  name: string;
  content_type: string;
  status: string;
}

export interface MemberSpace {
  ws: Workspace;
  call<T>(path: string, input: unknown): Promise<{ status: number; data: T }>;
  /** `files.uploadStart` as the admin. */
  start(
    name: string,
    bytes: Uint8Array,
    contentType: string,
  ): Promise<{ status: number; data: Started & Failure }>;
  /** Start, the bytes to the link, complete: the answer of the last, and the id of the file. */
  send(
    name: string,
    bytes: Uint8Array,
    contentType: string,
  ): Promise<{ fileId: string; status: number; data: Failure }>;
  row(fileId: string): Promise<FileRow | undefined>;
  /** A deal that holds a file sent so, found clean by the scan. */
  held(
    name: string,
    bytes: Uint8Array,
    contentType: string,
  ): Promise<{ fileId: string; recordId: string }>;
  /** A request to the workspace's host. */
  fetch(url: string, init?: RequestInit): Promise<Response>;
}

/** Needs a local store (`useLocalStore`) at each upload. */
export async function memberSpace(extra: ConfigObject[] = []): Promise<MemberSpace> {
  const app = testApp();
  const ws = await crmWorkspace('standard', [FIELD, ...extra]);
  const feature = 'files.attachments';
  await withConn('migrator', 'platform', async (c) => {
    await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
      feature,
    ]);
    await c.query(
      'insert into platform.tenant_overrides (tenant_id, features) values ($1::uuid, $2::jsonb)',
      [ws.tenantId, JSON.stringify({ [feature]: true })],
    );
  });
  const client = app.as(ws.members.admin.session, ws.host);
  const inTenant = <T>(sql: string, params: unknown[]) =>
    withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
      const rows = await c.query(sql, params);
      await c.query('commit');
      return rows as T[];
    });
  const space: MemberSpace = {
    ws,
    call: <T>(path: string, input: unknown) => answer<T>(client.call(path, input)),
    start: (name, bytes, contentType) =>
      space.call('files.uploadStart', {
        name,
        size: bytes.byteLength,
        contentType,
        sha256: sha256Hex(bytes),
      }),
    async send(name, bytes, contentType) {
      const { status, data } = await space.start(name, bytes, contentType);
      if (status !== 200) throw new Error(`${name}: ${JSON.stringify(data)}`);
      const { url, method, headers } = data.upload;
      const put = await space.fetch(url, { method, headers, body: bytes as BodyInit });
      if (put.status !== 200) throw new Error(`${name}: the link answered ${put.status}`);
      const { fileId } = data;
      return { fileId, ...(await space.call<Failure>('files.uploadComplete', { fileId })) };
    },
    row: async (fileId) =>
      (
        await inTenant<FileRow>(
          'select name, content_type, status from tenant.file_objects where id = $1::uuid',
          [fileId],
        )
      )[0],
    async held(name, bytes, contentType) {
      const { fileId, status, data } = await space.send(name, bytes, contentType);
      if (status !== 200) throw new Error(`${name}: ${JSON.stringify(data)}`);
      await inTenant(`update tenant.file_objects set status = 'clean' where id = $1::uuid`, [
        fileId,
      ]);
      const deal = await space.call<{ id: string }>('records.create', {
        typeId: DEAL,
        values: { [NAME]: 'With a file', [STAGE]: 'lead', [FILES]: [fileId] },
      });
      if (deal.status !== 200) throw new Error(JSON.stringify(deal.data));
      return { fileId, recordId: deal.data.id };
    },
    fetch: (url, init) => app.fetch(new Request(new URL(url, `https://${ws.host}`), init)),
  };
  return space;
}
