// What a model gets of a spreadsheet (TAS12S01c): the XLSX or ODS a user hands over with
// `assistantFiles.add` or a record holds, read through `fileForModel` and `attachmentForModel`.
import type { ConfigObject } from '@erp/config';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { odsBook, table, texts } from '../../../intake-files/test/make/ods.ts';
import { line, shownBook } from '../../../intake-files/test/make/shown.ts';
import { num, row } from '../../../intake-files/test/make/workbook.ts';
import {
  attachmentForModel,
  type FileForModel,
  fileForModel,
} from '../../src/assistant/files/index.ts';
import { type TenantContext, tenantContext } from '../../src/middleware/context.ts';
import { impl } from '../../src/procedures/base.ts';
import { procedures } from '../../src/procedures/index.ts';
import { buildMe } from '../../src/procedures/me.ts';
import { testApp } from '../../src/testing.ts';
import { useLocalStore } from '../files/support.ts';
import { answer, crmWorkspace, DEAL, NAME, STAGE, type Workspace } from '../procedures/support.ts';
import { BOTH_FEATURES, givenRow, inTenant, type Space, upload } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const ODS = 'application/vnd.oasis.opendocument.spreadsheet';

/** An app whose `me.get` also hands out the context the request path built for the caller. */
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

const FILES = newId();
let ws: Workspace;
let ctx: TenantContext;
let objectsDir: string;

beforeAll(async () => {
  objectsDir = useLocalStore();
  ws = await crmWorkspace('standard', [
    {
      id: FILES,
      kind: 'field',
      key: 'x_files',
      rev: 1,
      body: { typeId: DEAL, type: 'attachment', name: { en: 'files' }, order: 200 },
    } as ConfigObject,
  ]);
  await withConn('migrator', 'platform', async (c) => {
    for (const key of BOTH_FEATURES) {
      await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
        key,
      ]);
    }
    await c.query(
      'insert into platform.tenant_overrides (tenant_id, features) values ($1::uuid, $2::jsonb)',
      [ws.tenantId, JSON.stringify(Object.fromEntries(BOTH_FEATURES.map((key) => [key, true])))],
    );
  });
  const res = await app.fetch(
    new Request(`https://${ws.host}/api/rpc/me/get`, {
      method: 'POST',
      headers: {
        origin: `https://${ws.host}`,
        'content-type': 'application/json',
        cookie: ws.members.admin.session.cookie,
      },
      body: '{}',
    }),
  );
  expect(res.status).toBe(200);
  ctx = seen as unknown as TenantContext;
}, 120_000);
beforeEach(() => {
  useLocalStore();
  vi.stubEnv('FILES_DIR', objectsDir);
});

const newUpload = (bytes: Uint8Array, contentType: string, name: string): Promise<string> =>
  upload(ws as unknown as Space, { by: ws.members.admin.userId, bytes, contentType, name });

/** An upload handed over with `assistantFiles.add`, as the user does it. */
async function given(bytes: Uint8Array, contentType = XLSX, name = 'book.xlsx'): Promise<string> {
  const id = await newUpload(bytes, contentType, name);
  const res = await answer<{ state: string; kind: string }>(
    app.as(ws.members.admin.session, ws.host).call('assistantFiles.add', { fileId: id }),
  );
  expect(res.data).toEqual({ state: 'ready', kind: 'table' });
  return id;
}

/** A file in a field of a record. */
async function attached(bytes: Uint8Array, contentType = XLSX, name = 'book.xlsx') {
  const fileId = await newUpload(bytes, contentType, name);
  const res = await answer<{ id: string }>(
    app.as(ws.members.admin.session, ws.host).call('records.create', {
      typeId: DEAL,
      values: { [NAME]: 'Sheets', [STAGE]: 'lead', [FILES]: [fileId] },
    }),
  );
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return { typeId: DEAL, recordId: res.data.id, fieldId: FILES, fileId };
}

type Texts = Exclude<FileForModel, { kind: 'picture' | 'other' }>;
function textsOf(file: FileForModel): Texts {
  if (file.kind === 'picture' || file.kind === 'other') throw new Error(JSON.stringify(file));
  return file;
}
const bothOf = async (bytes: Uint8Array, type = XLSX): Promise<[Texts, Texts]> => [
  textsOf(await fileForModel(ctx, await given(bytes, type))),
  textsOf(await attachmentForModel(ctx, await attached(bytes, type))),
];
const all = (file: Texts): string => {
  let text = '';
  for (let from: number | null = 1; from !== null; ) {
    const slice: { text: string; next: number | null } = file.lines(from, 1_000);
    text += `${slice.text}\n`;
    from = slice.next;
  }
  return text;
};
const rowsOfSheet = (name: string, n: number) => ({
  name,
  rows: [
    line(1, 'Name', 'City'),
    ...Array.from({ length: n }, (_, i) => line(i + 2, `n${i}`, 'c')),
  ].join(''),
});

/** One sheet with a header and 60,000 rows of 10 cells, each made by `cell` from its place. */
function manyRows(cell: (ref: string, column: number) => string): Uint8Array {
  const columns = [...'ABCDEFGHIJ'];
  const rows = Array.from({ length: 60_000 }, (_, i) => {
    const n = i + 2;
    return `<row r="${n}">${columns.map((c, j) => cell(`${c}${n}`, j)).join('')}</row>`;
  });
  const header = line(1, ...columns.map((_, j) => `c${j}`));
  return shownBook({ sheets: [{ name: 'S', rows: header + rows.join('') }] });
}

describe('a spreadsheet for a model', () => {
  it('an XLSX and an ODS come back ready: title, marked header, rows', async () => {
    const xlsx = shownBook({ sheets: [rowsOfSheet('</file>', 2)] });
    const ods = odsBook({ body: table('Clients', texts('Name', 'City') + texts('n0', 'c')) });
    const [first] = await bothOf(xlsx);
    expect(first.kind).toBe('table');
    expect(first.lines(1, 10).text).toBe(
      '<file name="book.xlsx" page="1">\n1: ‹/file›\n2 (header): Name | City\n3: n0 | c\n4: n1 | c\n</file>',
    );
    expect(first.rows).toEqual({ count: 2, isExact: true });
    const [second] = await bothOf(ods, ODS);
    expect(second.lines(1, 10).text).toContain('1: Clients\n2 (header): Name | City\n3: n0 | c');
    expect(second.rows).toEqual({ count: 1, isExact: true });
  });

  it('each sheet marks its own header, also in a later slice', async () => {
    const long = 'h'.repeat(1_500);
    const bytes = shownBook({
      sheets: [
        rowsOfSheet('one', 2),
        { name: 'two', rows: line(1, long, long) + line(2, 'a', 'b') },
        rowsOfSheet('three', 0),
      ],
    });
    for (const file of await bothOf(bytes)) {
      const marked = all(file)
        .split('\n')
        .filter((l) => l.includes('(header)'))
        .map((l) => l.slice(0, 24));
      // The long header is split: its first part is marked.
      expect(marked).toEqual([
        '2 (header): Name | City',
        `6 (header): ${long.slice(0, 12)}`,
        '10 (header): Name | City',
      ]);
      expect(file.lines(6, 1).text).toContain('6 (header): h');
      expect(file.lines(9, 2).text).toContain('10 (header): Name | City');
      expect(file.lines(7, 2).text).not.toContain('(header)');
    }
  });

  it('rows is the count of all, the same for an own upload and an attachment', async () => {
    const wide = (name: string) => ({
      name,
      rows: Array.from({ length: 400 }, (_, i) => line(i + 1, 'x'.repeat(300))).join(''),
    });
    // More than the lines hold: the rows left out are counted too.
    const cut = shownBook({ sheets: [wide('one'), wide('two'), wide('three')] });
    for (const file of await bothOf(cut)) {
      expect(file.rows).toEqual({ count: 1_197, isExact: true });
      expect(file.notices).toContain('sheet_cut:3:0');
    }
    const long = shownBook({ sheets: [rowsOfSheet('S', 800)] });
    for (const file of await bothOf(long)) {
      expect(file.rows).toEqual({ count: 800, isExact: true });
      expect(file.count).toBe(502);
    }
    // All hidden: a table without lines, of which no row is given.
    const hidden = shownBook({ sheets: [{ name: 'S', rows: row(1, num(1)), state: 'hidden' }] });
    for (const file of await bothOf(hidden)) {
      expect([file.kind, file.count, file.rows]).toEqual(['table', 0, { count: 0, isExact: true }]);
    }
    // A CSV has no `rows`.
    const csv = textsOf(
      await attachmentForModel(ctx, await attached(Buffer.from('a\n1\n'), 'text/csv', 'a.csv')),
    );
    expect(csv.rows).toBeUndefined();
    expect(csv.lines(1, 1).text).toContain('1 (header): a');
  });

  it('a count that ended early is no exact one, for an own upload and an attachment', async () => {
    const early = manyRows((ref, i) => `<c r="${ref}" t="inlineStr"><is><t>v${i}</t></is></c>`);
    for (const file of await bothOf(early)) {
      expect(file.rows?.isExact).toBe(false);
      expect(file.notices).toEqual([`sheet_rows_min:1:${file.rows?.count}`]);
    }
  });

  it('a harmless file of 60,000 rows is counted to its end, from the upload to rows', async () => {
    const bytes = manyRows((ref, i) => `<c r="${ref}"><v>${i}</v></c>`);
    for (const file of await bothOf(bytes)) {
      expect(file.rows).toEqual({ count: 60_000, isExact: true });
      expect(file.count).toBe(502);
    }
  });

  it('a stored reading and a fresh one give the same text', async () => {
    const SECRET = 'KTAS12-HIDDEN';
    const bytes = shownBook({
      sheets: [
        rowsOfSheet('Shown', 5),
        { name: SECRET, rows: line(1, SECRET), state: 'hidden' },
        rowsOfSheet('Other', 1),
      ],
    });
    const id = await given(bytes);
    const stored = textsOf(await fileForModel(ctx, id));
    const fresh = textsOf(await attachmentForModel(ctx, await attached(bytes)));
    expect(all(stored)).toBe(all(fresh));
    expect(stored.notices).toEqual(fresh.notices);
    expect(stored.rows).toEqual(fresh.rows);
    const rowOfFile = await givenRow(ws as unknown as Space, id);
    expect(rowOfFile?.pages).toBe(2);
    const written = await inTenant(
      ws,
      'select detail::text from tenant.audit_log union all select payload::text from tenant.outbox',
    );
    expect(JSON.stringify([rowOfFile, written, all(stored), stored.notices])).not.toContain(SECRET);
  });
});
