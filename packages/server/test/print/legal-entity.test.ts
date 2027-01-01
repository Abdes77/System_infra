// The company's name in the documents the server prints (step T14FS03): a `legalEntity` value of a
// template, of a list row, of a formula and of a report's group key prints as the name; an id that
// is no company of the workspace reads "Unknown company", another tenant's exactly as a random
// one; a person who may not see the field gets neither, and no id of it is looked up.
import type { ConfigObject } from '@erp/config';
import { pagesAsStored } from '@erp/config/server';
import { getTenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import type { PrintNeed } from '@erp/print/walk';
import type { RecordRow } from '@erp/records';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEntity } from '../../src/money/entities.ts';
import { entityNames } from '../../src/money/entity-names.ts';
import { type BuildPrintInput, buildPrint, loadPrintCtx } from '../../src/print/index.ts';
import { DEAL, NAME, STAGE } from '../procedures/support.ts';
import {
  accessOf,
  dealField,
  grantFeatures,
  inTenant,
  type PrintWorkspace,
  pageWithRoot,
  printBlock,
  printWorkspace,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

vi.mock('../../src/money/entity-names.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/money/entity-names.ts')>();
  return { ...real, entityNames: vi.fn(real.entityNames) };
});

/** The deal's company field, of the tenant's own. */
const ENTITY = newId();
/** Reads deals and never sees `ENTITY`. */
const NO_ENTITY_ROLE = newId();
const SHEET = newId();
const GROUPED = newId();
const BOTH = newId();
const THEN = newId();
const EMPTIED = newId();
const TABBED = newId();

const noEntityRole = {
  id: NO_ENTITY_ROLE,
  kind: 'role',
  key: 'x_print_no_entity',
  rev: 1,
  body: {
    name: { en: 'No company' },
    grants: {},
    rules: { [DEAL]: { read: { allow: true }, fields: { [ENTITY]: 'hidden' } } },
  },
} as ConfigObject;

const sheet = printBlock(
  'print.document',
  { typeId: DEAL },
  {
    header: [],
    body: [
      printBlock('print.field', { fieldId: ENTITY }),
      printBlock('print.value', { formula: 'x_entity', label: { en: 'By formula' } }),
      printBlock('print.text', { text: { en: 'For [{= x_entity }] only' } }),
    ],
    footer: [],
  },
);

const startsWith = (value: string) => ({
  v: 1,
  root: { op: 'startsWith', left: { field: NAME }, right: { value } },
});
const table = (groupBy: string, thenBy?: string) =>
  printBlock('report.table', {
    typeId: DEAL,
    filter: startsWith('Grouped'),
    groupBy: { field: groupBy },
    ...(thenBy ? { thenBy: { field: thenBy } } : {}),
    measures: [{ key: 'n', fn: 'count' }],
  });

/** The settings of a list of the deals whose name starts with `value`, by name alone. */
const listed = (value: string) => ({
  typeId: DEAL,
  filter: startsWith(value),
  columns: [NAME],
});

/** A report page whose root holds `blocks`: a screen container, or a `text` without words. */
const report = (
  id: string,
  key: string,
  blocks: ReturnType<typeof printBlock>[],
  root: { type: string; settings: object } = { type: 'stack', settings: {} },
) =>
  ({
    id,
    kind: 'page',
    key,
    rev: 1,
    body: {
      title: { en: key },
      params: [],
      vars: [],
      feature: 'reports.pages',
      root: { id: newId(), v: 1, ...root, children: blocks },
    },
  }) as ConfigObject;

let ws: PrintWorkspace;
let admin: Awaited<ReturnType<typeof accessOf>>;
let blind: Awaited<ReturnType<typeof accessOf>>;
let other: TestTenant;
let acme: string;
let globex: string;
let foreign: string;

type As = Awaited<ReturnType<typeof accessOf>>;

const newDeal = async (name: string, entity?: string): Promise<RecordRow> =>
  admin.store.create(DEAL, {
    values: { [NAME]: name, [STAGE]: 'lead', ...(entity ? { [ENTITY]: entity } : {}) },
  });

/** A deal that holds `id` although no save would take it. */
async function dealHolding(id: string): Promise<RecordRow> {
  const deal = await newDeal(`Forced ${newId()}`);
  // The record store's table of either layout, whichever the tenant uses.
  const [written] = await inTenant<{ n: number }>(
    ws.tenantId,
    `with flat as (
         update tenant.records set data = data || jsonb_build_object($2::text, $3::text)
          where id = $1::uuid returning 1),
       split as (
         update tenant.records_v2 set data = data || jsonb_build_object($2::text, $3::text)
          where id = $1::uuid returning 1)
     select ((select count(*) from flat) + (select count(*) from split))::int as n`,
    [deal.id, ENTITY, id],
  );
  expect(written?.n).toBe(1);
  return deal;
}

const build = (as: As, input: Partial<BuildPrintInput> & Pick<BuildPrintInput, 'pageId'>) =>
  buildPrint({
    access: as.access,
    store: as.store,
    db: ws.db,
    tenantId: ws.tenantId,
    lang: 'en',
    timeZone: 'UTC',
    root: 'print.document',
    ...input,
  });

const htmlOf = async (as: As, pageId: string, more: Partial<BuildPrintInput> = {}) =>
  (await build(as, { pageId, ...more })).document?.html ?? '';

/** Every id `entityNames` was asked for since the last reset. */
const askedIds = () => vi.mocked(entityNames).mock.calls.flatMap((c) => [...c[2]]);

beforeAll(async () => {
  ws = await printWorkspace([
    dealField(ENTITY, 'x_entity', { type: 'legalEntity' }),
    noEntityRole,
    pageWithRoot(SHEET, 'x_entity_sheet', sheet),
    report(GROUPED, 'x_entity_grouped', [table(ENTITY)]),
    report(BOTH, 'x_entity_both', [
      table(ENTITY),
      printBlock('report.list', {
        typeId: DEAL,
        filter: startsWith('Grouped acme'),
        columns: [NAME, ENTITY],
      }),
    ]),
    report(THEN, 'x_entity_then', [table(STAGE, ENTITY)]),
    report(EMPTIED, 'x_entity_emptied', [table(ENTITY)], {
      type: 'text',
      settings: { text: { en: '' } },
    }),
    // Two tabs: the label of the first names the company, no block in its slot does.
    report(TABBED, 'x_entity_tabbed', [
      printBlock(
        'tabs',
        {
          tabs: [
            { id: 'by', label: { en: 'By {= x_entity }' } },
            { id: 'all', label: { en: 'All' } },
          ],
          variable: 'tab',
        },
        {
          by: [printBlock('report.list', { ...listed('Grouped globex'), title: { en: 'By tab' } })],
          all: [printBlock('report.list', { ...listed('Grouped acme'), title: { en: 'All tab' } })],
        },
      ),
    ]),
  ]);
  await grantFeatures(ws.tenantId, ['reports.pages', 'reports.export']);
  await setUserRoles(
    ws.db,
    { userId: null, staffId: null, requestId: 'print-entity-seed' },
    ws.mover.userId,
    [NO_ENTITY_ROLE],
  );
  admin = await accessOf(ws, ws.members.admin.userId);
  blind = await accessOf(ws, ws.mover.userId);

  const money = {
    db: ws.db,
    actor: { userId: ws.members.admin.userId, staffId: null, requestId: 'print-entity-test' },
    tenant: { id: ws.tenantId, name: 'unused here' },
    limits: {},
  };
  const add = async (code: string, name: string) =>
    (await createEntity(money, { code, name, baseCurrency: 'EUR' })).id;
  acme = await add('ACME', 'Acme Holding');
  globex = await add('GLOBEX', 'Globex Trading');
  other = await createTestTenant();
  foreign = (
    await createEntity(
      { ...money, db: getTenantDb(other.tenantId), tenant: { id: other.tenantId, name: 'Other' } },
      { code: 'FOR', name: 'Secret of another', baseCurrency: 'EUR' },
    )
  ).id;
  await newDeal('Grouped acme one', acme);
  await newDeal('Grouped globex one', globex);
}, 180_000);

beforeEach(() => {
  vi.mocked(entityNames).mockClear();
});

afterAll(async () => {
  await purgeTenant(other.tenantId);
}, 60_000);

describe('a print document', () => {
  it("prints the company's name in the field, the formula and the text segment", async () => {
    const deal = await newDeal('Sheet acme', acme);
    const html = await htmlOf(admin, SHEET, { recordId: deal.id });
    expect(html.split('Acme Holding')).toHaveLength(4);
    expect(html).toContain('For [Acme Holding] only');
    expect(html).not.toContain(acme);
    expect(html).not.toContain('Unknown company');
  }, 60_000);

  it('gives a person the field is hidden from no name and no "Unknown company"', async () => {
    const deal = await newDeal('Sheet hidden', acme);
    const built = await build(blind, { pageId: SHEET, recordId: deal.id });
    const html = built.document?.html ?? '';
    expect(built.hiddenFieldIds).toEqual([ENTITY]);
    expect(html).toContain('For [] only');
    for (const absent of ['Acme Holding', 'Unknown company', acme]) {
      expect(html).not.toContain(absent);
    }
    expect(askedIds()).toEqual([]);
  }, 60_000);

  it("reads another tenant's id as a random one", async () => {
    const random = newId();
    const pages: string[] = [];
    for (const id of [foreign, random]) {
      const deal = await dealHolding(id);
      const html = await htmlOf(admin, SHEET, { recordId: deal.id });
      expect(html).toContain('Unknown company');
      expect(html).not.toContain('Secret of another');
      // The formula value that is no person and no company of the workspace prints as the neutral
      // words, never as the id.
      expect(html).toContain('For [Not available] only');
      expect(html).not.toContain(id);
      pages.push(html);
    }
    expect(pages[0]).toBe(pages[1]);
  }, 60_000);

  it('looks no company up for a formula value that is a person', async () => {
    const userId = ws.members.admin.userId;
    const deal = await newDeal('Sheet person');
    const need: PrintNeed = {
      source: 'formula',
      typeId: DEAL,
      id: deal.id,
      formula: 'created_by',
    };
    const { ctx } = await loadPrintCtx({
      store: admin.store,
      schema: admin.access.schema,
      policy: admin.access.policy,
      needs: [need],
      scope: { user: { id: userId }, now: '2026-12-22T09:00:00.000Z', page: {} },
      lang: 'en',
      timeZone: 'UTC',
      tenantId: ws.tenantId,
      db: ws.db,
      recordTypes: admin.access.config.recordTypes,
    });
    expect(ctx.formula(DEAL, deal.id, 'created_by')?.value).toBe(userId);
    expect(askedIds()).toEqual([]);
  }, 60_000);
});

describe('a report grouped by the company', () => {
  for (const [title, pageId] of [
    ['without a list', GROUPED],
    ['with a list beside it', BOTH],
    ['as the second group', THEN],
  ] as const) {
    it(`prints the names of companies no loaded row holds, ${title}`, async () => {
      const html = await htmlOf(admin, pageId, { root: 'report' });
      expect(html).toContain('Acme Holding');
      expect(html).toContain('Globex Trading');
      expect(html).not.toContain('Unknown company');
      expect(html).not.toContain(acme);
      expect(html).not.toContain(globex);

      const xlsx = await build(admin, { pageId, root: 'report', format: 'xlsx' });
      const sheets = JSON.stringify(xlsx.sheets);
      expect(sheets).toContain('Globex Trading');
      expect(sheets).not.toContain(globex);
    }, 60_000);
  }

  it('gives a person the field is hidden from no name', async () => {
    // Every block of these two pages is made of the hidden field, so the page is not there for them
    // (TUI10S04), as one that never held a report: the API answers this code `NOT_FOUND`.
    for (const pageId of [GROUPED, THEN]) {
      await expect(htmlOf(blind, pageId, { root: 'report' })).rejects.toMatchObject({
        code: 'print_template_missing',
      });
      // What they are given in its place (`config.resolved`, TUI10S06a review): the page with
      // nothing on it, so no block of it, and no export button, leads to the file that is not
      // there. The stored page of the print path still holds the table.
      const seen = blind.access.config.pages.find((p) => p.id === pageId);
      expect(seen?.root.children).toEqual([]);
      expect(JSON.stringify(seen)).not.toContain(ENTITY);
      const stored = pagesAsStored(blind.access.config).find((p) => p.id === pageId);
      expect(stored?.root.children).toHaveLength(1);
    }
    // In a layout of the product's own the emptied page itself is not there (TUI10S06b): the same
    // answer for its file, while the print path still holds the page, and whoever sees the field
    // gets the file.
    await expect(htmlOf(blind, EMPTIED, { root: 'report' })).rejects.toMatchObject({
      code: 'print_template_missing',
    });
    expect(JSON.stringify(blind.access.config)).not.toContain(EMPTIED);
    const emptied = pagesAsStored(blind.access.config).find((p) => p.id === EMPTIED);
    expect(emptied?.root.children).toHaveLength(1);
    // No name was asked for on the way to any of the three refusals; only then the admin's file,
    // which asks for them, and a new count for the page below.
    expect(askedIds()).toEqual([]);
    expect(await htmlOf(admin, EMPTIED, { root: 'report' })).toContain('Acme Holding');
    vi.mocked(entityNames).mockClear();
    // The list beside the table stays, with the deals' names and without the company's column.
    const html = await htmlOf(blind, BOTH, { root: 'report' });
    expect(html).toContain('Grouped acme one');
    for (const absent of ['Acme Holding', 'Globex Trading', 'Unknown company', acme, globex]) {
      expect(html).not.toContain(absent);
    }
    expect(askedIds()).toEqual([]);
  }, 60_000);

  // TUI10S06d: the label of the tab names the company, the list in its slot does not.
  it('leaves out the list of a tab whose label names the hidden field', async () => {
    const theirs = await htmlOf(blind, TABBED, { root: 'report' });
    expect(theirs).toContain('All tab');
    expect(theirs).toContain('Grouped acme one');
    expect(theirs).not.toContain('By tab');
    expect(theirs).not.toContain('Grouped globex one');
    const sheets = await build(blind, { pageId: TABBED, root: 'report', format: 'xlsx' });
    expect(JSON.stringify(sheets.sheets)).toContain('Grouped acme one');
    expect(JSON.stringify(sheets.sheets)).not.toContain('Grouped globex one');
    const whole = await htmlOf(admin, TABBED, { root: 'report' });
    for (const word of ['By tab', 'Grouped globex one', 'All tab', 'Grouped acme one']) {
      expect(whole).toContain(word);
    }
  }, 60_000);
});
