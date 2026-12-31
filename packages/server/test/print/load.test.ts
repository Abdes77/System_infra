// `loadPrintCtx` (step T10AS16; design part 10, 2.16, 4.2 "Server"): the data of a template read
// through the person's store. Lists in pages of 200 until `max` (a list with more rows counts as
// truncated, `$typeId` never reaches the store); a record need follows `via` over two references
// and a hidden reference ends the path; labels of the references loaded; names of people by
// `listPeople`; `usedFieldIds` hold image, filter (`refFieldId`) and sort fields.

import type { ConfigObject } from '@erp/config';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import { linesNeed } from '@erp/print/blocks';
import type { LinesSettings } from '@erp/print/blocks/settings';
import type { PrintNeed, Scope } from '@erp/print/walk';
import {
  type AccessPolicy,
  ForbiddenError,
  type ListQuery,
  type ListResult,
  QueryLimitError,
  type RecordRow,
  type RecordStore,
  type SchemaView,
} from '@erp/records';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { listPeople } from '../../src/notifications/people.ts';
import { loadPrintCtx, PRINT_LIST_PAGE } from '../../src/print/index.ts';
import type { LoadPrintInput } from '../../src/print/load.ts';
import { COMPANY, DEAL, NAME, objectOf, PROBABILITY, STAGE } from '../procedures/support.ts';
import {
  accessOf,
  dealField,
  IMAGE_FIELD,
  type PrintWorkspace,
  printWorkspace,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

vi.mock('../../src/notifications/people.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/notifications/people.ts')>()),
  listPeople: vi.fn(async (_tenantId: string, q: { ids?: readonly string[] } = {}) =>
    (q.ids ?? []).map((id) => ({ id, name: `Person ${id.slice(-4)}` })),
  ),
}));

const CONTACT = objectOf('record_type', 'contact').id;
const DEAL_CONTACT = objectOf('field', 'contact', DEAL).id;
const DEAL_COMPANY = objectOf('field', 'company', DEAL).id;
const DEAL_OWNER = objectOf('field', 'owner', DEAL).id;
const CONTACT_COMPANY = objectOf('field', 'company', CONTACT).id;
const CONTACT_LAST = objectOf('field', 'last_name', CONTACT).id;
const COMPANY_NAME = objectOf('field', 'name', COMPANY).id;
const PARENT = newId();
/** Reads deals, contacts and companies; never sees the deal's contact. */
const NO_CONTACT_ROLE = newId();

const allow = { allow: true };
const noContactRole = {
  id: NO_CONTACT_ROLE,
  kind: 'role',
  key: 'x_print_no_contact',
  rev: 1,
  body: {
    name: { en: 'No contact' },
    grants: {},
    rules: {
      [DEAL]: { read: allow, fields: { [DEAL_CONTACT]: 'hidden' } },
      [CONTACT]: { read: allow },
      [COMPANY]: { read: allow },
    },
  },
} as ConfigObject;

const NOW = '2026-12-10T09:00:00.000Z';
const scopeOf = (typeId: string, id: string, userId: string | null = null): Scope => ({
  user: { id: userId },
  now: NOW,
  today: '2026-12-10',
  page: { id, $typeId: typeId },
});

// ---------- lists, against a store that only lists ----------

const LINE = newId();
const LINE_REF = newId();
const LINE_NAME = newId();
const lineSchema = {
  types: [
    {
      id: LINE,
      key: 'line',
      storage: 'json',
      fields: [
        { id: LINE_REF, key: 'order', type: 'reference', targetTypeId: newId() },
        { id: LINE_NAME, key: 'name', type: 'text' },
      ],
    },
  ],
} as SchemaView;
const linePolicy = {
  types: {
    [LINE]: {
      read: allow,
      create: allow,
      update: allow,
      delete: allow,
      hidden: [],
      readonly: [],
    },
  },
} as AccessPolicy;

/** A store holding `count` lines; it records every `list` query. */
function listingStore(count: number): { store: RecordStore; calls: ListQuery[] } {
  const calls: ListQuery[] = [];
  const rows: RecordRow[] = Array.from({ length: count }, (_, i) => ({
    id: newId(),
    typeId: LINE,
    ownerId: null,
    createdAt: NOW,
    createdBy: null,
    updatedAt: NOW,
    updatedBy: null,
    version: 1,
    values: { [LINE_NAME]: `Line ${i}` },
  }));
  const refuse = () => {
    throw new Error('not used by this test');
  };
  const store = {
    async list(q: ListQuery): Promise<ListResult> {
      calls.push(structuredClone(q));
      const from = q.cursor ? Number(q.cursor) : 0;
      const to = Math.min(rows.length, from + (q.limit ?? 50));
      return { rows: rows.slice(from, to), nextCursor: to < rows.length ? String(to) : null };
    },
    get: refuse,
    totals: refuse,
    labels: refuse,
    getMany: refuse,
    create: refuse,
    update: refuse,
    remove: refuse,
    history: refuse,
  } as unknown as RecordStore;
  return { store, calls };
}

const linesOf = (maxRows: number) =>
  linesNeed(
    {
      typeId: LINE,
      refFieldId: LINE_REF,
      columns: [{ key: 'name', fieldId: LINE_NAME }],
      sort: [{ field: LINE_NAME, dir: 'asc' }],
      maxRows,
    } as LinesSettings,
    scopeOf(newId(), 'order-1'),
  ) as Extract<PrintNeed, { kind: 'list' }>;

async function loadLines(count: number, max: number) {
  const { store, calls } = listingStore(count);
  const need = linesOf(max);
  const loaded = await loadPrintCtx({
    store,
    schema: lineSchema,
    policy: linePolicy,
    needs: [need],
    scope: scopeOf(newId(), 'order-1'),
    lang: 'en',
    timeZone: 'UTC',
    tenantId: newId(),
    db: undefined as never,
    recordTypes: [],
  });
  return { loaded, calls, need };
}

describe('loadPrintCtx: lists', () => {
  it('reads pages of 200 until max and counts a list with more rows as truncated', async () => {
    expect(PRINT_LIST_PAGE).toBe(200);
    const { loaded, calls, need } = await loadLines(1000, 450);
    expect(calls.map((c) => c.limit)).toEqual([200, 200, 50]);
    expect(calls.map((c) => c.cursor)).toEqual([undefined, '200', '400']);
    expect(loaded.ctx.list(need)).toHaveLength(450);
    expect(loaded.truncated).toBe(1);
    // The filter of the lines and its scope: the page without `$typeId`.
    for (const c of calls) {
      expect(c.typeId).toBe(LINE);
      expect(c.filter).toEqual(need.filter);
      expect(c.sort).toEqual([{ field: LINE_NAME, dir: 'asc' }]);
      expect(c.scope?.page).toEqual({ id: 'order-1' });
      expect(JSON.stringify(c.scope)).not.toContain('$typeId');
    }
  });

  it('is not truncated when the rows end at max', async () => {
    const { loaded, calls, need } = await loadLines(400, 400);
    expect(calls.map((c) => c.limit)).toEqual([200, 200]);
    expect(loaded.ctx.list(need)).toHaveLength(400);
    expect(loaded.truncated).toBe(0);
    const fewer = await loadLines(3, 400);
    expect(fewer.calls).toHaveLength(1);
    expect(fewer.loaded.ctx.list(fewer.need)).toHaveLength(3);
    expect(fewer.loaded.truncated).toBe(0);
  });

  it('counts one row over max as truncated', async () => {
    const { loaded, need } = await loadLines(401, 400);
    expect(loaded.ctx.list(need)).toHaveLength(400);
    expect(loaded.truncated).toBe(1);
  });

  it('holds a record once that moves from the first page to the second between two reads', async () => {
    const name = (row: RecordRow) => String(row.values[LINE_NAME]);
    const lines = async (max: number) => {
      const held = (await listingStore(300).store.list({ typeId: LINE, limit: 300 })).rows.map(
        (row, i) => ({ ...row, values: { [LINE_NAME]: `Line ${String(i).padStart(3, '0')}` } }),
      );
      const moved = held[10] as RecordRow;
      let calls = 0;
      // As the record store pages: the rows after the last one given, in the order of now.
      const store = {
        async list(q: ListQuery): Promise<ListResult> {
          calls += 1;
          const rest = held
            .filter((row) => !q.cursor || name(row) > q.cursor)
            .sort((a, b) => (name(a) < name(b) ? -1 : 1));
          const rows = rest.slice(0, q.limit).map((row) => structuredClone(row));
          const last = rows.at(-1);
          if (calls === 1) moved.values[LINE_NAME] = 'Line 220 moved';
          return { rows, nextCursor: rest.length > rows.length && last ? name(last) : null };
        },
      } as unknown as RecordStore;
      const need = linesOf(max);
      const { ctx, truncated } = await loadPrintCtx({
        store,
        schema: lineSchema,
        policy: linePolicy,
        needs: [need],
        scope: scopeOf(newId(), 'order-1'),
        lang: 'en',
        timeZone: 'UTC',
        tenantId: newId(),
        db: undefined as never,
        recordTypes: [],
      });
      const rows = ctx.list(need) ?? [];
      return { rows, truncated, calls, moved: rows.filter((row) => row.id === moved.id) };
    };
    const all = await lines(400);
    expect(all.calls).toBe(2);
    expect(all.rows).toHaveLength(300);
    expect(new Set(all.rows.map((row) => row.id)).size).toBe(300);
    expect(all.truncated).toBe(0);
    // The row that was read first stays, in its place.
    expect(all.moved.map(name)).toEqual(['Line 010']);
    expect(all.rows[10]).toBe(all.moved[0]);
    // The row skipped does not count for the most a list may hold.
    const some = await lines(250);
    expect(new Set(some.rows.map((row) => row.id)).size).toBe(250);
    expect(some.rows).toHaveLength(250);
    expect(some.truncated).toBe(1);
  });
});

// ---------- records, labels and people, through a person's store ----------

let ws: PrintWorkspace;
let admin: Awaited<ReturnType<typeof accessOf>>;
let deal: RecordRow;
let contact: RecordRow;
let company: RecordRow;

beforeAll(async () => {
  ws = await printWorkspace([
    dealField(PARENT, 'x_parent', { type: 'reference', targetTypeId: DEAL, onDelete: 'clear' }),
    noContactRole,
  ]);
  admin = await accessOf(ws, ws.members.admin.userId);
  company = await admin.store.create(COMPANY, { values: { [COMPANY_NAME]: 'Acme Two' } });
  contact = await admin.store.create(CONTACT, {
    values: { [CONTACT_LAST]: 'Lovelace', [CONTACT_COMPANY]: company.id },
  });
  deal = await admin.store.create(DEAL, {
    values: {
      [NAME]: 'Loaded deal',
      [STAGE]: 'lead',
      [DEAL_CONTACT]: contact.id,
      [DEAL_COMPANY]: company.id,
      [DEAL_OWNER]: ws.members.admin.userId,
    },
  });
  await setUserRoles(
    ws.db,
    { userId: null, staffId: null, requestId: 'print-load-seed' },
    ws.mover.userId,
    [NO_CONTACT_ROLE],
  );
}, 180_000);

beforeEach(() => {
  vi.mocked(listPeople).mockClear();
});

type As = Awaited<ReturnType<typeof accessOf>>;
const load = (
  as: As,
  needs: PrintNeed[],
  userId: string | null = null,
  more: Partial<LoadPrintInput> = {},
) =>
  loadPrintCtx({
    store: as.store,
    schema: as.access.schema,
    policy: as.access.policy,
    needs,
    scope: scopeOf(DEAL, deal.id, userId),
    lang: 'en',
    timeZone: 'UTC',
    tenantId: ws.tenantId,
    db: ws.db,
    recordTypes: as.access.config.recordTypes,
    ...more,
  });

const viaNeed: PrintNeed = {
  source: 'records',
  kind: 'record',
  typeId: DEAL,
  id: '',
  fields: [COMPANY_NAME],
  via: [DEAL_CONTACT, CONTACT_COMPANY],
};

describe('loadPrintCtx: records', () => {
  it('follows via over two references, each by get of its target type', async () => {
    const { ctx, usedFieldIds, hiddenFieldIds } = await load(admin, [{ ...viaNeed, id: deal.id }]);
    expect(ctx.record(DEAL, deal.id)?.values[NAME]).toBe('Loaded deal');
    expect(ctx.record(CONTACT, contact.id)?.values[CONTACT_LAST]).toBe('Lovelace');
    expect(ctx.record(COMPANY, company.id)?.values[COMPANY_NAME]).toBe('Acme Two');
    expect(usedFieldIds).toEqual([DEAL_CONTACT, CONTACT_COMPANY, COMPANY_NAME].sort());
    expect(hiddenFieldIds).toEqual([]);
  });

  it('ends the path at a hidden reference', async () => {
    const mover = await accessOf(ws, ws.mover.userId);
    const { ctx, hiddenFieldIds } = await load(mover, [{ ...viaNeed, id: deal.id }]);
    const row = ctx.record(DEAL, deal.id);
    expect(row?.values[NAME]).toBe('Loaded deal');
    expect(row && Object.hasOwn(row.values, DEAL_CONTACT)).toBe(false);
    // The contact and the company are readable to them, but the path to them is hidden.
    expect(await mover.store.get(CONTACT, contact.id)).not.toBeNull();
    expect(ctx.record(CONTACT, contact.id)).toBeNull();
    expect(ctx.record(COMPANY, company.id)).toBeNull();
    expect(hiddenFieldIds).toEqual([DEAL_CONTACT]);
  });

  it('loads the labels of every reference value loaded', async () => {
    const { ctx } = await load(admin, [
      { source: 'records', kind: 'record', typeId: DEAL, id: deal.id, fields: [DEAL_COMPANY] },
    ]);
    expect(ctx.label(COMPANY, company.id)).toBe('Acme Two');
    expect(ctx.label(CONTACT, contact.id)).toBe('Lovelace');
    expect(ctx.format({ type: 'reference', targetTypeId: COMPANY }, company.id)).toBe('Acme Two');
    expect(ctx.label(COMPANY, newId())).toBeUndefined();
  });

  it('loads the names of every person by listPeople', async () => {
    const userId = ws.members.admin.userId;
    const { ctx } = await load(admin, [
      { source: 'records', kind: 'record', typeId: DEAL, id: deal.id, fields: [DEAL_OWNER] },
    ]);
    expect(listPeople).toHaveBeenCalledWith(ws.tenantId, { ids: [userId] });
    expect(ctx.person(userId)).toBe(`Person ${userId.slice(-4)}`);
    expect(ctx.format({ type: 'user' }, userId)).toBe(`Person ${userId.slice(-4)}`);
  });

  it('holds image, refFieldId, sort and formula fields in usedFieldIds', async () => {
    const lines = linesNeed(
      {
        typeId: DEAL,
        refFieldId: PARENT,
        columns: [
          { key: 'name', fieldId: NAME },
          { key: 'p', formula: 'probability * 2' },
        ],
        sort: [{ field: STAGE, dir: 'desc' }],
        maxRows: 10,
      } as LinesSettings,
      scopeOf(DEAL, deal.id),
    ) as PrintNeed;
    const { usedFieldIds, hiddenFieldIds, ctx } = await load(admin, [
      lines,
      {
        source: 'image',
        ref: { kind: 'field', typeId: DEAL, id: deal.id, fieldId: IMAGE_FIELD, index: 0 },
      },
    ]);
    expect(usedFieldIds).toEqual([IMAGE_FIELD, NAME, PARENT, PROBABILITY, STAGE].sort());
    expect(hiddenFieldIds).toEqual([]);
    expect(ctx.list(lines as Extract<PrintNeed, { kind: 'list' }>)).toEqual([]);
    expect(
      ctx.image({ kind: 'field', typeId: DEAL, id: deal.id, fieldId: IMAGE_FIELD, index: 0 }),
    ).toBeNull();
  });
});

describe('a read that fails', () => {
  const lost = new Error('connection lost');
  /** Loads as admin, whose store answers with `over` in the place of some of its reads. */
  const loadWith = (
    over: Partial<RecordStore>,
    needs: PrintNeed[],
    more: Partial<LoadPrintInput> = { failOnReadError: true },
  ) => load({ ...admin, store: { ...admin.store, ...over } }, needs, null, more);
  const failing = (error: Error) => vi.fn(() => Promise.reject(error));

  const list = (more: object = {}) =>
    ({
      source: 'records',
      kind: 'list',
      typeId: DEAL,
      fields: [NAME],
      max: 10,
      ...more,
    }) as Extract<PrintNeed, { kind: 'list' }>;
  const record = (id = deal.id): PrintNeed => ({
    source: 'records',
    kind: 'record',
    typeId: DEAL,
    id,
    fields: [NAME],
  });
  const formula = (text: string): PrintNeed => ({
    source: 'formula',
    typeId: DEAL,
    id: deal.id,
    formula: text,
  });
  const none = { tooSlow: 0, refused: 0, groupsTruncated: 0 };

  it('of a list stops the load with that error', async () => {
    const read = failing(lost);
    await expect(loadWith({ list: read }, [list()])).rejects.toBe(lost);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('of a record stops it, the printed one and one behind a reference', async () => {
    await expect(loadWith({ get: failing(lost) }, [record()])).rejects.toBe(lost);
    const get: RecordStore['get'] = (typeId, id) =>
      typeId === COMPANY ? Promise.reject(lost) : admin.store.get(typeId, id);
    await expect(loadWith({ get }, [{ ...viaNeed, id: deal.id }])).rejects.toBe(lost);
  });

  it('of the labels stops it', async () => {
    const read = failing(lost);
    await expect(loadWith({ labels: read }, [record()])).rejects.toBe(lost);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('of a formula stops it, for a record and for the rows of a list', async () => {
    const text = 'company.name';
    const { ctx } = await loadWith({}, [formula(text)]);
    expect(ctx.formula(DEAL, deal.id, text)?.text).toBe('Acme Two');
    const getMany = failing(lost);
    await expect(loadWith({ getMany }, [formula(text)])).rejects.toBe(lost);
    await expect(loadWith({ getMany }, [list({ formulas: [text] })])).rejects.toBe(lost);
    expect(getMany).toHaveBeenCalledTimes(2);
  });

  it('is not an error of the formula itself, whose value stays empty', async () => {
    const text = 'probability * 2';
    const row = { ...deal, values: { ...deal.values, [PROBABILITY]: { no: 'number' } } };
    const { ctx } = await loadWith({ get: async () => row }, [formula(text), formula('1 / 0')]);
    expect(ctx.record(DEAL, deal.id)).toBe(row);
    expect(ctx.formula(DEAL, deal.id, text)).toBeNull();
    expect(ctx.formula(DEAL, deal.id, '1 / 0')).toBeNull();
  });

  it('is not a limit or a refusal: a list is empty and counted, the rest falls back', async () => {
    const slow = failing(new QueryLimitError('QUERY_TOO_SLOW', DEAL));
    const refused = failing(new ForbiddenError());
    for (const more of [{ failOnReadError: true }, {}]) {
      const limited = await loadWith({ list: slow }, [list()], more);
      expect(limited.ctx.list(list())).toBeNull();
      expect(limited.empty).toEqual({ ...none, tooSlow: 1 });
      const denied = await loadWith({ list: refused }, [list()], more);
      expect(denied.ctx.list(list())).toBeNull();
      expect(denied.empty).toEqual({ ...none, refused: 1 });
      const over = { labels: refused, getMany: refused };
      const { ctx, empty } = await loadWith(over, [record(), formula('company.name')], more);
      expect(ctx.record(DEAL, deal.id)?.values[NAME]).toBe('Loaded deal');
      expect(ctx.label(COMPANY, company.id)).toBeUndefined();
      expect(ctx.formula(DEAL, deal.id, 'company.name')).toBeNull();
      expect(empty).toEqual(none);
      const gone = await loadWith({ get: refused }, [record()], more);
      expect(gone.ctx.record(DEAL, deal.id)).toBeNull();
    }
  });

  it('prints empty without the option: a list, a record, a label and a formula', async () => {
    const read = failing(lost);
    const text = 'company.name';
    const lists = await loadWith({ list: read }, [list()], {});
    expect(lists.ctx.list(list())).toBeNull();
    expect(lists.empty).toEqual(none);
    const records = await loadWith({ get: read }, [record()], {});
    expect(records.ctx.record(DEAL, deal.id)).toBeNull();
    const over = { labels: read, getMany: read };
    const { ctx, empty } = await loadWith(over, [record(), formula(text)], {});
    expect(ctx.record(DEAL, deal.id)?.values[NAME]).toBe('Loaded deal');
    expect(ctx.label(COMPANY, company.id)).toBeUndefined();
    expect(ctx.formula(DEAL, deal.id, text)).toBeNull();
    expect(empty).toEqual(none);
    // The list, the record, the read of the formula and the labels of the deal's two references.
    expect(read).toHaveBeenCalledTimes(5);
  });
});
