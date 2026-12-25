// What a print holds for a person from whom a field is hidden (step TUI10S06d; design part 10, 2.15;
// permissions.md §3.10). The clerk reads deals and companies, never a deal's amount nor its two secret
// references. Every template here has a title that names the amount, so it is in no page of their
// configuration, yet `print.templates` offers it and printing reads it as stored. Each way a
// template can tell of the amount is a page of its own: the value, a formula made of it or decided
// by it, a total, a path, a computed field, a condition, a sort. Two deals differ in what is hidden
// alone, and the clerk's documents of the two are the same to the letter, while the admin's differ.
// Then all ways at once through the API: the preview, the file of `print.render` with the fake
// renderer, its name and notices, and the e-mail. Last, a print button is in the person's
// configuration exactly when its template is one of the pages printing reads.
import { Buffer } from 'node:buffer';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BlockNode, ConfigObject } from '@erp/config';
import { pagesAsStored, resetLoaderCaches } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import type { RecordRow } from '@erp/records';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { pdfText } from '../../../blocks/test/print/pdfText.ts';
import { LOCAL_DOWNLOAD_PATH, readLocalToken } from '../../src/adapters/object-store.ts';
import { readFakePdfs } from '../../src/adapters/pdf.ts';
import { registerServerJobs } from '../../src/index.ts';
import {
  buildPrint,
  type emailOf,
  listTemplates,
  renderDocumentPdf,
  renderEmailTemplate,
} from '../../src/print/index.ts';
import { testApp } from '../../src/testing.ts';
import { callAs } from '../isolation/api.ts';
import {
  AMOUNT,
  COMPANY,
  DEAL,
  type Member,
  NAME,
  objectOf,
  ROLE_IDS,
  STAGE,
} from '../procedures/support.ts';
import {
  accessOf,
  dealField,
  type PrintWorkspace,
  pageWithRoot,
  printBlock,
  printWorkspace,
  TEMPLATES,
} from './support.ts';

const COMPANY_NAME = objectOf('field', 'name', COMPANY).id;
/** The clerk's role: no field but these two is hidden by a rule. */
const CLERK_ROLE = newId();
const [PARENT, SECRET_PARENT, SECRET_PARTNER] = [newId(), newId(), newId()];
/** Computed fields no rule names: over the amount, over the parent's (stored), over the lines'. */
const [DOUBLE, STORED, LINES_SUM, LINES_STORED] = [newId(), newId(), newId(), newId()];
const COMPUTED = [DOUBLE, STORED, LINES_SUM, LINES_STORED];

const allow = { allow: true };
const clerkRole = {
  id: CLERK_ROLE,
  kind: 'role',
  key: 'x_print_clerk',
  rev: 1,
  body: {
    name: { en: 'Clerk' },
    grants: {},
    rules: {
      [DEAL]: {
        read: allow,
        fields: { [AMOUNT]: 'hidden', [SECRET_PARTNER]: 'hidden', [SECRET_PARENT]: 'hidden' },
      },
      [COMPANY]: { read: allow },
    },
  },
} as ConfigObject;

const eur = (minor: number) => ({ amount: minor, currency: 'EUR' });
/** The two deals: the amount, the amounts of their two lines (in the other order), the partner. */
const DEALS = {
  a: { amount: 8731946, lines: [4121307, 1574893], partner: 'Partner Quixote' },
  b: { amount: 6295817, lines: [1392761, 5236418], partner: 'Partner Rosinante' },
} as const;
type Which = keyof typeof DEALS;
const DEAL_NAME = `Hidden value deal ${newId().slice(-6)}`;
const sumOf = (which: Which) => DEALS[which].lines[0] + DEALS[which].lines[1];

/** `8,731,946` of 8731946. */
const digits = (n: number) => String(n).replace(/\B(?=(\d{3})+$)/g, ',');
/** `87319.46`, `87,319.46` and `87.319,46` of 8731946, and the digits themselves. */
function forms(minor: number): string[] {
  const [whole, cents] = [String(Math.trunc(minor / 100)), String(minor % 100).padStart(2, '0')];
  const grouped = (by: string) => whole.replace(/\B(?=(\d{3})+$)/g, by);
  return [
    String(minor),
    `${whole}.${cents}`,
    `${grouped(',')}.${cents}`,
    `${grouped('.')},${cents}`,
  ].concat([digits(minor), grouped(','), grouped('.')]);
}
/** What no print of the clerk may hold: every amount and value made of one, in each form. */
const SECRETS = (['a', 'b'] as const).flatMap((w) => [
  ...[DEALS[w].amount, ...DEALS[w].lines, sumOf(w)].flatMap((n) =>
    [n, n * 2, n * 3, n * 5, n * 6].flatMap(forms),
  ),
  DEALS[w].partner,
]);

const value = (formula: string) => printBlock('print.value', { formula, label: { en: 'Value' } });
const lines = (more: Record<string, unknown>) =>
  printBlock('print.lines', {
    typeId: DEAL,
    refFieldId: PARENT,
    columns: [{ key: 'name', fieldId: NAME }],
    ...more,
  });
const amountColumns = {
  columns: [
    { key: 'name', fieldId: NAME },
    { key: 'amount', fieldId: AMOUNT },
    { key: 'twice', formula: 'amount * 2', label: { en: 'Twice' } },
  ],
};
const over = (op: 'gt' | 'lt') => ({
  op,
  left: { field: AMOUNT },
  right: { value: eur(7000000) },
});
const when = (root: object, text: string) => ({
  ...printBlock('print.text', { text: { en: text } }),
  visibleWhen: { v: 1, root },
});
const LARGE = 'amount > MONEY(70000, "EUR")';

/** A way: its blocks, and what the admin's document of a deal holds; `same`: of both deals. */
interface Way {
  blocks: BlockNode[];
  admin(which: Which): string[];
  same?: true;
  /** Printed for the first line, which leads to its deal by a reference. */
  ofLine?: true;
}
const money = (minor: number) => forms(minor)[2] as string;
const ofAmount = (times: number) => (w: Which) => [money(DEALS[w].amount * times)];
const WAYS: Record<string, Way> = {
  'the field, and a list of fields': {
    blocks: [
      printBlock('print.field', { fieldId: AMOUNT }),
      printBlock('print.fields', { columns: 1, fields: [{ fieldId: NAME }, { fieldId: AMOUNT }] }),
    ],
    admin: ofAmount(1),
  },
  'a formula, a segment of a text, a row of totals': {
    blocks: [
      value('amount * 5'),
      printBlock('print.text', { text: { en: 'Triple [{= amount * 3 }]' } }),
      printBlock('print.totals', {
        rows: [
          { fieldId: AMOUNT },
          { formula: 'amount * 2', label: { en: 'Twice' }, strong: true },
        ],
      }),
    ],
    admin: (w) => [5, 3, 2, 1].map((times) => money(DEALS[w].amount * times)),
  },
  'a formula the amount only decides': {
    blocks: [
      value(`IF(${LARGE}, "large deal", "small deal")`),
      printBlock('print.text', { text: { en: `Is it [{= ${LARGE} }]` } }),
      value('IF(ISBLANK(amount), "no amount", "some amount")'),
    ],
    admin: (w) => (w === 'a' ? ['large deal', '[Yes]'] : ['small deal', '[No]']),
  },
  'a rounding, a quotient, a text made of it': {
    blocks: [
      value('ROUND(amount / MONEY(10000, "EUR"), 0)'),
      value('"Digits: " & LEN(TEXT(ROUND(amount / MONEY(1, "EUR"), 0)))'),
      // Fails for one of the two alone: an error is a value too.
      value(`1 / IF(${LARGE}, 0, 1)`),
    ],
    admin: (w) => [w === 'a' ? '>9<' : '>6<'],
  },
  'a code of the field, and of a formula': {
    blocks: [
      printBlock('print.barcode', {
        source: { formula: 'ROUND(amount / MONEY(0.01, "EUR"), 0)' },
        format: 'code128',
        showText: true,
      }),
      printBlock('print.barcode', { source: { fieldId: AMOUNT }, format: 'qr', showText: true }),
    ],
    admin: (w) => [money(DEALS[w].amount), digits(DEALS[w].amount)],
  },
  'lines: a column, a formula column, a total of each': {
    blocks: [
      lines({
        ...amountColumns,
        totals: [
          { columnKey: 'amount', label: { en: 'In all' } },
          { columnKey: 'twice', label: { en: 'Twice in all' } },
        ],
      }),
    ],
    admin: (w) => [...DEALS[w].lines, sumOf(w), sumOf(w) * 2].map(money),
  },
  'lines in the order of the amount': {
    blocks: [lines({ sort: [{ field: AMOUNT, dir: 'asc' }] })],
    admin: () => ['First line', 'Second line'],
  },
  'lines with a condition over the amount': {
    // The block has no such setting: whoever stores one gets every line, the admin too.
    blocks: [lines({ filter: { v: 1, root: over('gt') } })],
    admin: () => ['First line', 'Second line'],
    same: true,
  },
  'lines found by a hidden reference': {
    blocks: [lines({ refFieldId: SECRET_PARENT })],
    admin: (w) => [w === 'a' ? 'First line' : 'Second line'],
  },
  'a path through a reference to the amount': {
    blocks: [
      printBlock('print.field', { fieldId: AMOUNT, via: [PARENT] }),
      printBlock('print.fields', { columns: 1, fields: [{ fieldId: AMOUNT, via: [PARENT] }] }),
      value('x_parent.amount * 3'),
    ],
    admin: (w) => [money(DEALS[w].amount), money(DEALS[w].amount * 3)],
    ofLine: true,
  },
  'a path through a hidden reference to a visible field': {
    blocks: [
      printBlock('print.field', { fieldId: COMPANY_NAME, via: [SECRET_PARTNER] }),
      printBlock('print.field', { fieldId: SECRET_PARTNER }),
      value('x_secret_partner.name'),
    ],
    admin: (w) => [DEALS[w].partner],
  },
  'a computed field over the amount, stored and not': {
    blocks: [
      ...[DOUBLE, STORED].map((fieldId) => printBlock('print.field', { fieldId })),
      value('x_hv_stored * 2'),
      printBlock('print.field', { fieldId: DOUBLE, via: [PARENT] }),
    ],
    admin: (w) => [
      money(DEALS[w].lines[0] * 2),
      ...[3, 6, 2].map((times) => money(DEALS[w].amount * times)),
    ],
    ofLine: true,
  },
  'a rollup over the amounts of the lines, stored and not': {
    blocks: [
      ...[LINES_SUM, LINES_STORED].map((fieldId) => printBlock('print.field', { fieldId })),
      value('x_hv_lines_stored * 2'),
    ],
    // A formula of a template cannot total the lines itself (docs/FORMULAS.md, "Purposes").
    admin: (w) => [money(sumOf(w)), money(sumOf(w) * 2)],
  },
  'a block shown by the amount': {
    // Print asks a condition without a record, so it tells of no value, to the admin neither.
    blocks: [
      when(over('gt'), 'Shown when large'),
      when(over('lt'), 'Shown when small'),
      when({ op: 'not', arg: over('gt') }, 'Shown when not large'),
      when({ op: 'empty', arg: { field: AMOUNT } }, 'Shown when empty'),
    ],
    admin: () => [],
    same: true,
  },
};
const TITLE = 'Way of {= amount }';
const sheetOf = (blocks: BlockNode[]) =>
  printBlock(
    'print.document',
    { typeId: DEAL },
    {
      header: [printBlock('print.text', { text: { en: 'Head [{= amount * 2 }]' } })],
      body: [printBlock('print.field', { fieldId: NAME }), ...blocks],
      footer: [value('amount * 3')],
    },
  );
const PAGES = Object.fromEntries(Object.keys(WAYS).map((way) => [way, newId()]));
const [ALL, MAIL] = [newId(), newId()];
/** Every block of every way, with ids of its own. */
const everyBlock = (): BlockNode[] =>
  Object.values(WAYS).flatMap(({ blocks }) => blocks.map((b) => ({ ...b, id: newId() })));
const mail = printBlock(
  'email.document',
  {
    typeId: DEAL,
    subject: { en: `{= name } [{= amount }] {= IF(${LARGE}, "large deal", "small deal") }` },
    preheader: { en: 'Before [{= amount * 3 }] {= x_hv_lines_stored }' },
  },
  { body: everyBlock() },
);

// The print buttons of the last part: one per template, on one page everybody has.
const [BUTTONS, CLOSED_ROOT, LACKING, HIDDEN_ROOT] = [newId(), newId(), newId(), newId()];
const bare = () =>
  printBlock('print.document', { typeId: DEAL }, { header: [], body: [], footer: [] });
const TARGETS = [
  ...Object.values(TEMPLATES),
  ...[ALL, MAIL, CLOSED_ROOT, LACKING, HIDDEN_ROOT],
  // No page has this id.
  newId(),
];
const buttonsPage = {
  ...pageWithRoot(BUTTONS, 'x_hv_buttons', {
    ...printBlock('text', { text: { en: 'Prints' } }),
    children: TARGETS.map((templatePageId) =>
      printBlock('print.button', {
        typeId: DEAL,
        recordId: { value: null },
        templatePageId,
        label: { en: `Button ${templatePageId}` },
      }),
    ),
  }),
};

let ws: PrintWorkspace;
let app: ReturnType<typeof testApp>;
let clerk: Member;
let pdfDir: string;
let objects: string;
const deals = {} as Record<Which, { deal: RecordRow; line: RecordRow }>;
type As = Awaited<ReturnType<typeof accessOf>>;
let asAdmin: As;
let asClerk: As;

const stubEnv = () => {
  vi.stubEnv('FILES_S3_BUCKET', '');
  vi.stubEnv('FILES_SCAN', '');
  vi.stubEnv('NODE_ENV', 'test');
  vi.stubEnv('APP_ENV', 'test');
  vi.stubEnv('FILES_DIR', objects);
  vi.stubEnv('FAKE_PDF_DIR', pdfDir);
  vi.stubEnv('PDF_RENDERER_URL', '');
};
const run = () => {
  resetLoaderCaches();
  return runJobsUntilIdle({ tenantIds: [ws.tenantId] });
};
const call = async <T>(m: Member, procedure: string, input?: unknown): Promise<T> => {
  const answer = await callAs(app, { host: ws.host, cookie: m.session.cookie }, procedure, input);
  expect(answer.status, JSON.stringify(answer.data)).toBe(200);
  return answer.data as T;
};

beforeAll(async () => {
  objects = mkdtempSync(join(tmpdir(), 'erp-hidden-value-objects-'));
  pdfDir = mkdtempSync(join(tmpdir(), 'erp-hidden-value-pdf-'));
  stubEnv();
  resetJobs();
  registerServerJobs();
  const computed = (id: string, key: string, formula: string, stored: boolean) =>
    dealField(id, key, { type: 'money', computed: { formula, ...(stored ? { stored } : {}) } });
  const closedRoot = { ...bare(), roles: [ROLE_IDS.admin] };
  const hiddenRoot = { ...bare(), visibleWhen: { v: 1 as const, root: over('gt') } } as BlockNode;
  const lacking = pageWithRoot(LACKING, 'x_hv_lacking', bare());
  ws = await printWorkspace([
    dealField(PARENT, 'x_parent', { type: 'reference', targetTypeId: DEAL, indexed: true }),
    dealField(SECRET_PARENT, 'x_secret_parent', {
      type: 'reference',
      targetTypeId: DEAL,
      indexed: true,
    }),
    dealField(SECRET_PARTNER, 'x_secret_partner', { type: 'reference', targetTypeId: COMPANY }),
    computed(DOUBLE, 'x_hv_double', 'ROUND(amount * 2, 2)', false),
    computed(STORED, 'x_hv_stored', 'ROUND(x_parent.amount * 3, 2)', true),
    computed(LINES_SUM, 'x_hv_lines', 'SUM(deal_by_x_parent.amount)', false),
    computed(LINES_STORED, 'x_hv_lines_stored', 'SUM(deal_by_x_parent.amount)', true),
    clerkRole,
    ...Object.entries(WAYS).map(([way, { blocks }], i) =>
      pageWithRoot(PAGES[way] as string, `x_hv_way_${i}`, sheetOf(blocks), TITLE),
    ),
    pageWithRoot(ALL, 'x_hv_all', sheetOf(everyBlock()), TITLE),
    pageWithRoot(MAIL, 'x_hv_mail', mail, TITLE),
    pageWithRoot(CLOSED_ROOT, 'x_hv_closed_root', closedRoot),
    pageWithRoot(HIDDEN_ROOT, 'x_hv_hidden_root', hiddenRoot),
    { ...lacking, body: { ...lacking.body, feature: 'reports.pages' } } as ConfigObject,
    buttonsPage,
  ]);
  await setUserRoles(
    ws.db,
    { userId: null, staffId: null, requestId: 'print-hidden-value-seed' },
    ws.mover.userId,
    [CLERK_ROLE],
  );
  clerk = ws.mover;
  asAdmin = await accessOf(ws, ws.members.admin.userId);
  for (const which of ['a', 'b'] as const) {
    const { amount, lines: amounts, partner } = DEALS[which];
    const company = await asAdmin.store.create(COMPANY, { values: { [COMPANY_NAME]: partner } });
    const deal = await asAdmin.store.create(DEAL, {
      values: {
        [NAME]: DEAL_NAME,
        [STAGE]: 'lead',
        [AMOUNT]: eur(amount),
        [SECRET_PARTNER]: company.id,
      },
    });
    const made: RecordRow[] = [];
    for (const [i, name] of ['First line', 'Second line'].entries()) {
      made.push(
        await asAdmin.store.create(DEAL, {
          values: {
            [NAME]: name,
            [STAGE]: 'lead',
            [AMOUNT]: eur(amounts[i] as number),
            [PARENT]: deal.id,
            // One line of each deal, not the same, points at it by the hidden reference too.
            ...(i === (which === 'a' ? 0 : 1) ? { [SECRET_PARENT]: deal.id } : {}),
          },
        }),
      );
    }
    deals[which] = { deal, line: made[0] as RecordRow };
  }
  // The stored totals are worked out by a job.
  await run();
  asAdmin = await accessOf(ws, ws.members.admin.userId);
  asClerk = await accessOf(ws, clerk.userId);
  app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
}, 240_000);

beforeEach(stubEnv);
afterEach(() => {
  vi.unstubAllEnvs();
});
afterAll(async () => {
  await closeJobsHarness();
  await withConn('dispatch', 'tenant', async (c) => {
    await c.query('delete from jobs.failures where tenant_id = $1::uuid', [ws.tenantId]);
    await c.query('delete from jobs.due where tenant_id = $1::uuid', [ws.tenantId]);
  });
  resetJobs();
}, 60_000);

const holdsNoSecret = (text: string) => {
  for (const secret of SECRETS) expect(text, secret).not.toContain(secret);
};

/** All that leaves the server of a document built for `as`: its parts, title and notices. */
async function built(
  as: As,
  pageId: string,
  recordId: string,
  lang = 'en',
): Promise<{ body: string; notices: unknown[]; whole: string }> {
  const { document, title, notices } = await buildPrint({
    access: as.access,
    store: as.store,
    db: ws.db,
    tenantId: ws.tenantId,
    pageId,
    recordId,
    lang,
    timeZone: 'UTC',
    root: 'print.document',
    now: new Date('2026-12-25T09:00:00.000Z'),
  });
  const parts = [document?.headerHtml, document?.html, document?.footerHtml, title];
  return {
    body: document?.html ?? '',
    notices,
    whole: [...parts, JSON.stringify(notices)].map(String).join('\n'),
  };
}

describe('what is hidden from the clerk', () => {
  it('is neither in their pages nor in the record they read, and the template is still offered', async () => {
    const { config } = asClerk.access;
    const offered = listTemplates(config, DEAL, 'en').map((t) => t.pageId);
    for (const pageId of [...Object.values(PAGES), ALL]) {
      expect(config.pages.some((p) => p.id === pageId)).toBe(false);
      expect(offered).toContain(pageId);
    }
    for (const which of ['a', 'b'] as const) {
      const { deal } = deals[which];
      const seen = await asClerk.store.get(DEAL, deal.id);
      // The measure (permissions.md §3.10): what the record page shows them is no fault of print.
      expect(Object.keys(seen?.values ?? {})).toContain(NAME);
      for (const field of [AMOUNT, SECRET_PARTNER, SECRET_PARENT, ...COMPUTED]) {
        expect(seen?.values).not.toHaveProperty([field]);
      }
      const whole = await asAdmin.store.get(DEAL, deal.id);
      expect(whole?.values).toMatchObject({
        [DOUBLE]: eur(DEALS[which].amount * 2),
        [LINES_STORED]: eur(sumOf(which)),
      });
      const line = await asAdmin.store.get(DEAL, deals[which].line.id);
      expect(line?.values).toMatchObject({ [STORED]: eur(DEALS[which].amount * 3) });
    }
  });
});

describe('a template that names it, printed for the clerk', () => {
  const recordOf = (which: Which, way: string) => deals[which][WAYS[way]?.ofLine ? 'line' : 'deal'];

  it.each(Object.keys(WAYS))('by %s: the same for two deals, and no value', async (way) => {
    const { admin, same } = WAYS[way] as Way;
    const pageId = PAGES[way] as string;
    const theirs: string[] = [];
    for (const which of ['a', 'b'] as const) {
      const { body, notices } = await built(asAdmin, pageId, recordOf(which, way).id);
      for (const word of admin(which)) expect(body).toContain(word);
      // Every block of the way printed: none was dropped for its settings.
      expect(notices).toEqual([]);
      theirs.push(body);
    }
    if (same) expect(theirs[0]).toBe(theirs[1]);
    else expect(theirs[0]).not.toBe(theirs[1]);
    const ours: string[] = [];
    for (const which of ['a', 'b'] as const) {
      ours.push((await built(asClerk, pageId, recordOf(which, way).id)).whole);
    }
    expect(ours[0]).toBe(ours[1]);
    holdsNoSecret(ours[0] as string);
    for (const word of ['large deal', 'small deal', 'some amount', 'Digits', '[Yes]', '[No]']) {
      expect(ours[0]).not.toContain(word);
    }
    expect(ours[0]).toContain('Head []');
  });

  it('in another way of writing numbers', async () => {
    const admin = await built(asAdmin, ALL, deals.a.deal.id, 'de');
    expect(admin.body).toContain('87.319,46');
    const ours = [
      (await built(asClerk, ALL, deals.a.deal.id, 'de')).whole,
      (await built(asClerk, ALL, deals.b.deal.id, 'de')).whole,
    ];
    expect(ours[0]).toBe(ours[1]);
    holdsNoSecret(ours[0] as string);
  });
});

describe('every way at once, through the API', () => {
  it('print.preview: the same for two deals, without a value, a title or a hint in the notices', async () => {
    const preview = (m: Member, which: Which) =>
      call<{ title: string; notices: unknown[]; strictProblems: unknown[] }>(m, 'print.preview', {
        pageId: ALL,
        recordId: deals[which].deal.id,
        lang: 'en',
      });
    const [a, b] = [await preview(clerk, 'a'), await preview(clerk, 'b')];
    expect(a).toEqual(b);
    expect(a.title).toBe('');
    expect(a.strictProblems).toEqual([]);
    holdsNoSecret(JSON.stringify(a));
    const admin = [await preview(ws.members.admin, 'a'), await preview(ws.members.admin, 'b')];
    expect(admin[0]).not.toEqual(admin[1]);
    expect(JSON.stringify(admin[0])).toContain('87,319.46');
    expect(admin[0]?.title).toBe(TITLE);
  });

  it('print.render: the file, its HTML, its name, its row and its notices', async () => {
    interface Made {
      output: { state: string; title: string; notices: unknown[] };
      name: string;
      html: string;
    }
    const make = async (m: Member, which: Which): Promise<Made> => {
      const before = readFakePdfs().length;
      const { outputId } = await call<{ outputId: string }>(m, 'print.render', {
        pageId: ALL,
        recordId: deals[which].deal.id,
        lang: 'en',
      });
      await run();
      const output = await call<Made['output']>(m, 'print.outputGet', { outputId });
      expect(output.state).toBe('done');
      const { url } = await call<{ url: string }>(m, 'print.outputDownload', { outputId });
      const token = readLocalToken(url.slice(LOCAL_DOWNLOAD_PATH.length), 'download');
      const kept = readFakePdfs();
      expect(kept).toHaveLength(before + 1);
      const listed = await call<{ items: { id: string }[] }>(m, 'print.outputList', {});
      const { state, title, notices } = output;
      holdsNoSecretUnlessAdmin(m, JSON.stringify([output, listed, token]));
      return {
        output: { state, title, notices },
        name: decodeURIComponent(token?.disposition ?? ''),
        html: JSON.stringify(
          kept
            .filter((k) => k.html.includes(DEAL_NAME))
            .map((k) => k.html)
            .at(-1),
        ),
      };
    };
    const holdsNoSecretUnlessAdmin = (m: Member, text: string) => {
      if (m === clerk) holdsNoSecret(text);
    };
    const [a, b] = [await make(clerk, 'a'), await make(clerk, 'b')];
    expect(a).toEqual(b);
    expect(a.output.title).toBe('');
    expect(a.name).toContain(`${DEAL_NAME}.pdf`);
    expect(a.name).not.toContain('Way of');
    expect(a.html).toContain(DEAL_NAME);
    holdsNoSecret(JSON.stringify(a));
    const admin = await make(ws.members.admin, 'a');
    expect(admin.html).toContain('87,319.46');
    expect(admin.name).toContain('Way of');
  }, 120_000);

  it('the text of the PDF', async () => {
    const textOf = async (userId: string, which: Which) => {
      const recordId = deals[which].deal.id;
      const made = await renderDocumentPdf(ws.db, {
        tenantId: ws.tenantId,
        userId,
        pageId: ALL,
        recordId,
      });
      return pdfText(Buffer.from(made.pdf));
    };
    const [a, b] = [await textOf(clerk.userId, 'a'), await textOf(clerk.userId, 'b')];
    expect(a).toContain(DEAL_NAME);
    expect(a).toBe(b);
    holdsNoSecret(a);
    expect(await textOf(ws.members.admin.userId, 'a')).toContain('87,319.46');
  });

  it('the e-mail: subject, preheader, HTML and text, sent and as a preview', async () => {
    const render = (userId: string, which: Which) =>
      renderEmailTemplate(ws.db, {
        tenantId: ws.tenantId,
        userId,
        pageId: MAIL,
        recordId: deals[which].deal.id,
        lang: 'en',
      });
    const preview = (m: Member, which: Which) =>
      call<ReturnType<typeof emailOf>>(m, 'print.emailPreview', {
        pageId: MAIL,
        recordId: deals[which].deal.id,
        lang: 'en',
      });
    for (const [a, b] of [
      [await render(clerk.userId, 'a'), await render(clerk.userId, 'b')],
      [await preview(clerk, 'a'), await preview(clerk, 'b')],
    ] as const) {
      expect(a).toEqual(b);
      expect(a.subject).toBe(`${DEAL_NAME} []`);
      expect(a.html).toContain('Before []');
      expect(a.text).toContain('First line');
      holdsNoSecret(JSON.stringify(a));
      for (const word of ['large deal', 'small deal', 'Digits', 'Way of']) {
        expect(JSON.stringify(a)).not.toContain(word);
      }
    }
    const admin = [
      await render(ws.members.admin.userId, 'a'),
      await preview(ws.members.admin, 'b'),
    ];
    expect(admin[0]?.subject).toBe(`${DEAL_NAME} [€87,319.46] large deal`);
    expect(admin[1]?.subject).toBe(`${DEAL_NAME} [€62,958.17] small deal`);
    expect(admin[0]?.html).toContain('Before [€261,958.38] €56,962.00');
    expect(admin[0]?.text).toContain('87,319.46');
  });
});

describe('a print button and its template', () => {
  it('the button is there exactly when the template is one of the pages printing reads', async () => {
    const answers = new Set<string>();
    for (const m of [...Object.values(ws.members), clerk]) {
      const { config } = (await accessOf(ws, m.userId)).access;
      const stored = new Set(pagesAsStored(config).map((p) => p.id));
      const buttons = (config.pages.find((p) => p.id === BUTTONS)?.root.children ?? []).map(
        (n) => n.settings.templatePageId as string,
      );
      expect(buttons, m.role).toEqual(TARGETS.filter((id) => stored.has(id)));
      const offered = [DEAL, COMPANY].flatMap((t) =>
        listTemplates(config, t, 'en').map((item) => item.pageId),
      );
      // Of the templates of a record type, it is there exactly for those the person is offered.
      const templates = [
        ...[TEMPLATES.deal, TEMPLATES.adminOnly, TEMPLATES.company],
        ...[ALL, CLOSED_ROOT, LACKING, HIDDEN_ROOT],
      ];
      for (const id of templates) expect(buttons.includes(id), id).toBe(offered.includes(id));
      // In the answer of the API nothing of the others is left.
      const answer = JSON.stringify(await call(m, 'config.resolved'));
      for (const id of TARGETS) expect(answer.includes(`Button ${id}`)).toBe(stored.has(id));
      answers.add(buttons.join());
    }
    expect(answers.size).toBe(2);
    // The clerk has the button to the two templates that are in no page of theirs.
    const pages = asClerk.access.config.pages;
    expect(pages.some((p) => p.id === ALL || p.id === HIDDEN_ROOT)).toBe(false);
    const root = pages.find((p) => p.id === BUTTONS)?.root;
    const named = root?.children?.map((n) => n.settings.templatePageId);
    expect(named).toEqual(expect.arrayContaining([ALL, HIDDEN_ROOT]));
  });
});
