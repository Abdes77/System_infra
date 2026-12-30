// Helpers of the tests of documents for the assistant (TAS12S02): a workspace whose deals hold files,
// the context the API's own request path builds for its admin, and the made-up documents.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ConfigObject } from '@erp/config';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { FileForModel } from '../../src/assistant/files/index.ts';
import { type TenantContext, tenantContext } from '../../src/middleware/context.ts';
import { impl } from '../../src/procedures/base.ts';
import { procedures } from '../../src/procedures/index.ts';
import { buildMe } from '../../src/procedures/me.ts';
import { testApp } from '../../src/testing.ts';
import { answer, crmWorkspace, DEAL, NAME, STAGE, type Workspace } from '../procedures/support.ts';
import { fixture, markers } from './hostile.ts';
import { BOTH_FEATURES, inTenant, type Space, type Upload, upload as uploadTo } from './support.ts';

const DOCS = fileURLToPath(new URL('../../../intake-docs/', import.meta.url));
/** A made-up document of `@erp/intake-docs`. */
export const madeUp = (name: string): Buffer => readFileSync(join(DOCS, 'documents/files', name));
export const protectedWord = (): Buffer => readFileSync(join(DOCS, 'test/fixtures/protected.docx'));

export const PDF = 'application/pdf';
export const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export const EML = 'message/rfc822';
export const HTML = 'text/html';
/** With the switch of documents. */
export const ON = [...BOTH_FEATURES, 'intake.documents'];

const FILES = newId();
const FIELD = {
  id: FILES,
  kind: 'field',
  key: 'x_files',
  rev: 1,
  body: { typeId: DEAL, type: 'attachment', name: { en: 'x_files' }, order: 200 },
} as ConfigObject;

export interface At {
  typeId: string;
  recordId: string;
  fieldId: string;
  fileId: string;
}

let seen: TenantContext | null = null;
const app = testApp({
  router: {
    ...procedures,
    me: {
      ...procedures.me,
      get: impl.me.get.handler(({ context }) => {
        seen = tenantContext(context);
        return buildMe(seen);
      }),
    },
  } as never,
});

export interface DocumentSpace {
  ws: Workspace;
  /** The admin, in a workspace with `features` beside those of files. */
  as(features: readonly string[]): TenantContext;
  upload(spec: Partial<Upload>): Promise<string>;
  /** A file in the field of a deal of its own. */
  attached(spec: Partial<Upload>): Promise<At>;
  /** A procedure of `assistantFiles` over the API: the features the workspace itself has. */
  call(verb: 'add' | 'get', fileId: string): Promise<unknown>;
  /** The files with the assistant are taken back: a user may have 20. */
  clear(): Promise<unknown>;
}

/** A workspace that has `features`. */
export async function documentSpace(features: readonly string[]): Promise<DocumentSpace> {
  const ws = await crmWorkspace('standard', [FIELD]);
  await withConn('migrator', 'platform', async (c) => {
    for (const key of features) {
      await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
        key,
      ]);
    }
    await c.query(
      'insert into platform.tenant_overrides (tenant_id, features) values ($1::uuid, $2::jsonb)',
      [ws.tenantId, JSON.stringify(Object.fromEntries(features.map((key) => [key, true])))],
    );
  });
  const client = app.as(ws.members.admin.session, ws.host);
  await answer(client.call('me.get'));
  const ctx = seen as unknown as TenantContext;
  const upload = (spec: Partial<Upload>) =>
    uploadTo(ws as unknown as Space, { by: ws.members.admin.userId, ...spec });
  return {
    ws,
    as: (own) => ({ ...ctx, features: [...own] }) as TenantContext,
    upload,
    async attached(spec) {
      const fileId = await upload(spec);
      const { status, data } = await answer<{ id: string }>(
        client.call('records.create', {
          typeId: DEAL,
          values: { [NAME]: 'With a document', [STAGE]: 'lead', [FILES]: [fileId] },
        }),
      );
      if (status !== 200) throw new Error(JSON.stringify(data));
      return { typeId: DEAL, recordId: data.id, fieldId: FILES, fileId };
    },
    call: async (verb, fileId) =>
      (await answer(client.call(`assistantFiles.${verb}`, { fileId }))).data,
    clear: () => inTenant(ws, 'delete from tenant.assistant_files'),
  };
}

export type Texts = Exclude<FileForModel, { kind: 'picture' | 'other' }>;
export function textsOf(file: FileForModel): Texts {
  if (file.kind === 'picture' || file.kind === 'other') throw new Error(JSON.stringify(file));
  return file;
}

/** Every line as the model gets it, through all slices. */
export function allLines(file: Texts): string {
  let out = '';
  for (let from: number | null = 1; from !== null; ) {
    const { text, next } = file.lines(from, 10_000);
    out += `${text}\n`;
    from = next;
  }
  return out;
}

/** A JPEG whose header says this size. */
export function jpegOf(width: number, height: number): Buffer {
  const bytes = fixture('small.jpg');
  const frame = markers(bytes).find((m) => m.marker === 0xc0) as { at: number };
  bytes.writeUInt16BE(height, frame.at + 5);
  bytes.writeUInt16BE(width, frame.at + 7);
  return bytes;
}
