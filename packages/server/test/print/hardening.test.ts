// Who tries for a made file gets nothing (step TUI10S18, QU10.16; permissions.md §5.2, design part
// 10, 2.19 and 2.21), through the API of a CRM workspace, for a PDF of a print template and a PDF
// and a spreadsheet of a report:
// - each attempt is asked of all four doors at once, `print.outputGet`, `outputList`,
//   `outputDownload` and `outputAttach`: another person's file, another company's, ids that are
//   none, after a role change, a publish, a record that is no longer readable or exportable, past
//   its time, attached already, under the preview header and with the features switched off;
// - the link of a download works 60 seconds, for that file alone, and its name holds no label that
//   is hidden from the person;
// - a strict render refused for a hidden field says so only to who may edit the pages;
// - a report over a reference whose target's name is hidden holds no name, on the page and in the
//   file; made up `vars` are refused by the names the caller sent, and never read as anything else.
// Units, groups and colleagues: `rights-of-now.test.ts`. Hidden measures, groupings, ranges, sorts,
// columns, parameters and calculated columns: `../reports/page-and-file.test.ts`.
import type { ConfigObject, ResolvedConfig } from '@erp/config';
import { resetLoaderCaches } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import type { RecordRow } from '@erp/records';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  LOCAL_DOWNLOAD_PATH,
  objectStore,
  readLocalToken,
} from '../../src/adapters/object-store.ts';
import { readFakePdfs } from '../../src/adapters/pdf.ts';
import { registerServerJobs } from '../../src/index.ts';
import { failOutput, readOutput } from '../../src/print/outputs.ts';
import { testApp } from '../../src/testing.ts';
import { AMOUNT, COMPANY, type Member, ROLE_IDS } from '../procedures/support.ts';
import {
  block,
  COMPANY_NAME,
  DEAL,
  DEAL_COMPANY,
  inChange,
  NAME,
  REPORT_FEATURES,
  readXlsx,
  reportEnv,
  reportPage,
  rowTexts,
  STAGE,
  setFeatures,
} from '../reports/support.ts';
import {
  accessOf,
  grantFeatures,
  IMAGE_FIELD,
  inTenant,
  type PrintWorkspace,
  pageWithRoot,
  printBlock,
  printWorkspace,
  republish,
} from './support.ts';

// ---------- the workspace ----------

const SHEET = newId();
const REPORT = newId();
/** Reads the deals not lost, exports those not won, updates all it reads. */
const PERSON = newId();
/** Reads deals and companies and the name of neither. */
const NAMELESS = newId();
/** Do not see the amount; the first edits the pages. */
const EDITOR = newId();
const CLERK = newId();

const stageIsNot = (stage: string) => ({
  v: 1,
  root: { op: 'ne', left: { field: STAGE }, right: { value: stage } },
});
const allow = { allow: true };
const role = (id: string, key: string, rules: object, grants: object = {}): ConfigObject =>
  ({ id, kind: 'role', key, rev: 1, body: { name: { en: key }, grants, rules } }) as ConfigObject;

const noAmount = { [DEAL]: { read: allow, fields: { [AMOUNT]: 'hidden' } } };
const extras = (): ConfigObject[] => [
  role(PERSON, 'x_hard_person', {
    [DEAL]: {
      read: { allow: true, when: stageIsNot('lost') },
      update: allow,
      actions: { export: { allow: true, when: stageIsNot('won') } },
    },
  }),
  role(NAMELESS, 'x_hard_nameless', {
    [DEAL]: { read: allow, fields: { [NAME]: 'hidden' } },
    [COMPANY]: { read: allow, fields: { [COMPANY_NAME]: 'hidden' } },
  }),
  role(EDITOR, 'x_hard_editor', noAmount, { 'config.edit.pages': true }),
  role(CLERK, 'x_hard_clerk', noAmount),
  pageWithRoot(
    SHEET,
    'x_hard_sheet',
    printBlock(
      'print.document',
      { typeId: DEAL },
      { header: [], body: [printBlock('print.field', { fieldId: STAGE })], footer: [] },
    ),
    'Hard sheet',
  ),
  reportPage(
    REPORT,
    'x_hard_report',
    'Hard report',
    [
      block('report.table', {
        typeId: DEAL,
        title: { en: 'Per firm' },
        groupBy: { field: DEAL_COMPANY },
        measures: [{ key: 'n', fn: 'count' }],
      }),
      block('report.list', {
        typeId: DEAL,
        title: { en: 'Each' },
        columns: [DEAL_COMPANY, STAGE],
      }),
      block('report.export', { formats: ['pdf', 'xlsx'] }),
    ],
    [
      { name: 'word', type: 'text' },
      { name: 'firm', type: 'id' },
    ],
  ),
];

const seed = { userId: null, staffId: null, requestId: 'print-hardening' };
const PREVIEW = { 'x-config-preview': '1' };
/** Words that stand in records alone. */
const DEAL_NAME = `Quiet deal ${newId().slice(-8)}`;
const FIRM = `Quiet firm ${newId().slice(-8)}`;

const stubEnv = reportEnv();
let ws: PrintWorkspace;
let other: PrintWorkspace;
let app: ReturnType<typeof testApp>;
let deal: RecordRow;
let firm: RecordRow;

beforeAll(async () => {
  stubEnv();
  resetJobs();
  registerServerJobs();
  ws = await printWorkspace(extras());
  other = await printWorkspace(extras());
  for (const w of [ws, other]) await grantFeatures(w.tenantId, REPORT_FEATURES);
  app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
  const admin = await accessOf(ws, ws.members.admin.userId);
  firm = await admin.store.create(COMPANY, { values: { [COMPANY_NAME]: FIRM } });
  deal = await admin.store.create(DEAL, {
    values: { [NAME]: DEAL_NAME, [STAGE]: 'lead', [DEAL_COMPANY]: firm.id },
  });
}, 240_000);

beforeEach(async () => {
  stubEnv();
  await hold(ws.mover, PERSON);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
afterAll(async () => {
  await closeJobsHarness();
  await withConn('dispatch', 'tenant', async (c) => {
    for (const { tenantId } of [ws, other]) {
      await c.query('delete from jobs.failures where tenant_id = $1::uuid', [tenantId]);
      await c.query('delete from jobs.due where tenant_id = $1::uuid', [tenantId]);
    }
  });
  resetJobs();
}, 60_000);

// ---------- what a person does ----------

interface Answer<T = unknown> {
  status: number;
  data: T;
}
interface Output {
  id: string;
  state: string;
  title: string;
  error: string | null;
}
type Refusal = { code?: string; data?: { issues?: { path: string; code: string }[] } };
type Headers = Record<string, string>;

const call = async <T>(
  m: Member,
  path: string,
  input: unknown,
  headers: Headers = {},
  w: PrintWorkspace = ws,
): Promise<Answer<T>> => {
  const res = await app.fetch(
    new Request(`https://${w.host}/api/rpc/${path.replace('.', '/')}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: `https://${w.host}`,
        cookie: m.session.cookie,
        ...headers,
      },
      body: JSON.stringify({ json: input }),
    }),
  );
  const text = await res.text();
  return { status: res.status, data: (text ? JSON.parse(text) : {}).json as T };
};
const hold = (m: Member, ...roles: string[]) => setUserRoles(ws.db, seed, m.userId, roles);
const run = async () => {
  resetLoaderCaches();
  await runJobsUntilIdle({ tenantIds: [ws.tenantId] });
};

const KINDS = ['print pdf', 'report pdf', 'report xlsx'] as const;
type Kind = (typeof KINDS)[number];
type Files = Record<Kind, string>;

/** One finished file of each kind for `m`. */
async function made(m: Member): Promise<Files> {
  const files = {} as Files;
  for (const kind of KINDS) {
    const asked =
      kind === 'print pdf'
        ? await call<{ outputId: string }>(m, 'print.render', { pageId: SHEET, recordId: deal.id })
        : await call<{ outputId: string }>(m, 'reports.export', {
            pageId: REPORT,
            vars: {},
            format: kind === 'report pdf' ? 'pdf' : 'xlsx',
          });
    expect(asked.status, `${kind}: ${JSON.stringify(asked.data)}`).toBe(200);
    files[kind] = asked.data.outputId;
  }
  await run();
  for (const kind of KINDS) {
    const row = await readOutput(ws.db, files[kind]);
    expect(row?.state, `${kind}: ${row?.error ?? ''}`).toBe('done');
  }
  return files;
}

async function stageTo(stage: string) {
  const admin = await accessOf(ws, ws.members.admin.userId);
  const now = await admin.store.get(DEAL, deal.id);
  await admin.store.update(DEAL, deal.id, {
    expectedVersion: now?.version as number,
    values: { [STAGE]: stage },
  });
}
const setRow = (id: string, set: string) =>
  inTenant(
    ws.tenantId,
    `update tenant.print_outputs set ${set} where tenant_id = $1::uuid and id = $2::uuid`,
    [ws.tenantId, id],
  );

/** An answer in one word: `given`, or the code it was refused with. */
const said = ({ status, data }: Answer): string => {
  if (status === 200) return 'given';
  const { code, data: more } = data as Refusal;
  return more?.issues?.[0]?.code ?? code ?? String(status);
};

const DOORS = ['get', 'list', 'download', 'attach'] as const;
type Doors = Record<(typeof DOORS)[number], string>;

/** What each door says to `m` about the file `outputId`; the last only where it is `tried`. */
async function doors(
  m: Member,
  outputId: string,
  {
    headers = {},
    w = ws,
    tried = true,
  }: { headers?: Headers; w?: PrintWorkspace; tried?: boolean } = {},
): Promise<Doors> {
  const admin = await accessOf(ws, ws.members.admin.userId);
  const now = await admin.store.get(DEAL, deal.id);
  const get = await call<Output>(m, 'print.outputGet', { outputId }, headers, w);
  const list = await call<{ items: Output[] }>(m, 'print.outputList', { limit: 50 }, headers, w);
  const download = await call<{ url: string }>(m, 'print.outputDownload', { outputId }, headers, w);
  const attach = await call(
    m,
    'print.outputAttach',
    {
      // An attached file is another case: where it would be given, nothing is attached.
      outputId: tried ? outputId : '',
      typeId: DEAL,
      recordId: deal.id,
      fieldId: IMAGE_FIELD,
      expectedVersion: now?.version,
    },
    headers,
    w,
  );
  const listed = list.status === 200 ? list.data.items.find((f) => f.id === outputId) : undefined;
  for (const refused of [get, download, attach]) {
    // No answer to a refused attempt holds a link, a name of the record or the words of its page.
    if (refused.status === 200) continue;
    const text = JSON.stringify(refused.data);
    for (const word of [LOCAL_DOWNLOAD_PATH, DEAL_NAME, FIRM, 'Hard sheet', 'Hard report']) {
      expect(text).not.toContain(word);
    }
  }
  return {
    get: get.status === 200 ? get.data.state : said(get),
    list: list.status === 200 ? (listed?.state ?? 'absent') : said(list),
    download: said(download),
    attach: tried ? said(attach) : 'not tried',
  };
}
const NOBODYS: Doors = {
  get: 'NOT_FOUND',
  list: 'absent',
  download: 'NOT_FOUND',
  attach: 'NOT_FOUND',
};
/** The file is there, and is not given. */
const refusedWith = (code: string, attach = code): Doors => ({
  get: 'done',
  list: 'done',
  download: code,
  attach,
});
const GIVEN: Doors = { get: 'done', list: 'done', download: 'given', attach: 'not tried' };

// ---------- the attempts ----------

describe('somebody else', () => {
  it('of the company: no file, whatever they may do themselves', async () => {
    const files = await made(ws.mover);
    for (const m of [ws.members.admin, ws.members.sales, ws.members.viewer]) {
      for (const kind of KINDS) {
        expect(await doors(m, files[kind]), `${m.role}: ${kind}`).toEqual(NOBODYS);
      }
    }
    // The same roles do not make them the same person.
    await hold(ws.members.viewer, PERSON);
    try {
      for (const kind of KINDS) {
        expect(await doors(ws.members.viewer, files[kind]), kind).toEqual(NOBODYS);
      }
    } finally {
      await hold(ws.members.viewer, ROLE_IDS.viewer);
    }
  });

  it('of another company: no file, by their own address and by this one', async () => {
    const files = await made(ws.mover);
    const theirs = other.members.admin;
    for (const kind of KINDS) {
      expect(await doors(theirs, files[kind], { w: other }), kind).toEqual(NOBODYS);
      // A session of the other company at the address of this one is no session here.
      const here = await doors(theirs, files[kind]);
      for (const door of DOORS) {
        expect(['UNAUTHENTICATED', 'FORBIDDEN', 'NOT_FOUND', 'NOT_A_MEMBER']).toContain(here[door]);
      }
    }
  });

  it('is what an id that is none is too', async () => {
    const [file] = Object.values(await made(ws.mover));
    const ids = ['', ' ', '*', '%', "' or 1=1 --", '../o', newId(), `${file} `, `{${file}}`];
    for (const id of ids) expect(await doors(ws.mover, id), JSON.stringify(id)).toEqual(NOBODYS);
  });

  it('gets no file by the command of the person who asked for it', async () => {
    for (const [path, input] of [
      ['print.render', { pageId: SHEET, recordId: deal.id }],
      ['reports.export', { pageId: REPORT, vars: {}, format: 'pdf' }],
    ] as const) {
      const again = { ...input, commandId: newId() };
      const first = await call<{ outputId: string }>(ws.mover, path, again);
      expect(first.status, path).toBe(200);
      const theirs = await call(ws.members.admin, path, again);
      expect(said(theirs), path).toBe('key_reused');
      expect(JSON.stringify(theirs.data), path).not.toContain(first.data.outputId);
      // Control: for the person themself the same command is the same file.
      expect((await call(ws.mover, path, again)).data, path).toEqual(first.data);
    }
    await run();
  });

  it('gets nothing of a list by the cursor of the person whose list it is', async () => {
    await made(ws.mover);
    const theirs = await call<{ nextCursor: string }>(ws.mover, 'print.outputList', { limit: 1 });
    expect(theirs.data.nextCursor).toEqual(expect.any(String));
    const list = await call<{ items: Output[] }>(ws.members.viewer, 'print.outputList', {
      cursor: theirs.data.nextCursor,
      limit: 50,
    });
    expect(list.status).toBe(200);
    for (const { id } of list.data.items) {
      expect((await readOutput(ws.db, id))?.userId).toBe(ws.members.viewer.userId);
    }
  });
});

describe('the person themself, once something changed', () => {
  let files: Files;
  beforeAll(async () => {
    stubEnv();
    await hold(ws.mover, PERSON);
    files = await made(ws.mover);
  });
  const each = async (want: Doors, headers: Headers = {}) => {
    const tried = want !== GIVEN;
    for (const kind of KINDS) {
      expect(await doors(ws.mover, files[kind], { headers, tried }), kind).toEqual(want);
    }
  };

  it('nothing changed: given; a report is never attached', async () => {
    await each(GIVEN);
    for (const kind of ['report pdf', 'report xlsx'] as const) {
      expect((await doors(ws.mover, files[kind])).attach, kind).toBe('report_not_attachable');
    }
  });

  it('their roles: one more, one less, another', async () => {
    for (const roles of [[PERSON, ROLE_IDS.viewer], [], [ROLE_IDS.sales]]) {
      await hold(ws.mover, ...roles);
      // Without a role they see no deal to attach to, which is told before anything of the file.
      const attach = roles.length === 0 ? 'NOT_FOUND' : 'print_stale';
      await each(refusedWith('print_stale', attach));
    }
    await hold(ws.mover, PERSON);
    await each(GIVEN);
  });

  it('the record is no longer theirs to read: the print is gone, the report holds no record', async () => {
    await stageTo('lost');
    try {
      expect(await doors(ws.mover, files['print pdf'])).toEqual(
        refusedWith('print_stale', 'NOT_FOUND'),
      );
      // Another record to attach to does not help.
      const admin = await accessOf(ws, ws.members.admin.userId);
      const free = await admin.store.create(DEAL, { values: { [NAME]: 'Free', [STAGE]: 'lead' } });
      const attach = await call(ws.mover, 'print.outputAttach', {
        outputId: files['print pdf'],
        typeId: DEAL,
        recordId: free.id,
        fieldId: IMAGE_FIELD,
        expectedVersion: free.version,
      });
      expect(said(attach)).toBe('print_stale');
    } finally {
      await stageTo('lead');
    }
  });

  it('the record is no longer theirs to export', async () => {
    await stageTo('won');
    try {
      expect(await doors(ws.mover, files['print pdf'])).toEqual(refusedWith('FORBIDDEN'));
    } finally {
      await stageTo('lead');
    }
  });

  it('its time is over: "expired" from that moment, before any cleanup', async () => {
    const mine = await made(ws.mover);
    for (const kind of KINDS) {
      await setRow(mine[kind], "expires_at = now() - interval '1 second'");
      expect(await doors(ws.mover, mine[kind]), kind).toEqual({
        get: 'expired',
        list: 'expired',
        download: 'print_not_ready',
        attach: 'print_not_ready',
      });
      expect((await readOutput(ws.db, mine[kind]))?.state).toBe('done');
    }
  });

  it('it is not finished, or failed', async () => {
    const mine = await made(ws.mover);
    for (const state of ['queued', 'running', 'failed']) {
      for (const kind of KINDS) {
        await setRow(mine[kind], `state = '${state}'`);
        expect(await doors(ws.mover, mine[kind]), `${kind} ${state}`).toEqual({
          get: state,
          list: state,
          download: 'print_not_ready',
          attach: 'print_not_ready',
        });
      }
    }
  });

  it('it was attached: not a second time, and downloaded only while it is theirs', async () => {
    const mine = (await made(ws.mover))['print pdf'];
    expect((await doors(ws.mover, mine)).attach).toBe('given');
    expect(await doors(ws.mover, mine)).toEqual({ ...GIVEN, attach: 'print_not_ready' });
    await hold(ws.mover, ROLE_IDS.sales);
    expect((await doors(ws.mover, mine)).download).toBe('print_stale');
  });

  it('it is attached to several records at once: one of them gets it', async () => {
    const mine = (await made(ws.mover))['print pdf'];
    const admin = await accessOf(ws, ws.members.admin.userId);
    const targets: RecordRow[] = [];
    for (const n of [1, 2, 3, 4]) {
      const values = { [NAME]: `Target ${n}`, [STAGE]: 'lead' };
      targets.push(await admin.store.create(DEAL, { values }));
    }
    const answers = await Promise.all(
      targets.map(({ id, version }) =>
        call(ws.mover, 'print.outputAttach', {
          outputId: mine,
          typeId: DEAL,
          recordId: id,
          fieldId: IMAGE_FIELD,
          expectedVersion: version,
        }),
      ),
    );
    expect(answers.map(said).sort()).toEqual([
      'given',
      'print_not_ready',
      'print_not_ready',
      'print_not_ready',
    ]);
    const { fileId } = (await readOutput(ws.db, mine)) ?? {};
    const held = await Promise.all(targets.map(({ id }) => admin.store.get(DEAL, id)));
    expect(held.map((row) => row?.values[IMAGE_FIELD] ?? [])).toEqual(
      answers.map((answer) => (answer.status === 200 ? [fileId] : [])),
    );
  });

  it('they look as somebody else: no file under a preview the server honours', async () => {
    const admin = ws.members.admin;
    const mine = await made(admin);
    for (const headers of [PREVIEW, { ...PREVIEW, 'x-config-preview-roles': PERSON }]) {
      for (const kind of KINDS) {
        const seen = await doors(admin, mine[kind], { headers });
        expect(seen.download, kind).toBe('print_preview');
        // `PERSON` may read the deal, so both previews come as far as the file.
        expect(seen.attach, kind).toBe('print_preview');
      }
    }
    // A header the server does not honour changes nothing for who sends it.
    await each(GIVEN, PREVIEW);
  });

  it('the features are switched off: nothing new is made, nothing is attached', async () => {
    const off = { 'print.templates': false, 'reports.export': false, 'files.attachments': false };
    await setFeatures(ws.tenantId, off);
    resetLoaderCaches();
    try {
      const fresh = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
      const as = fresh.as(ws.mover.session, ws.host);
      for (const [path, input] of [
        ['print.render', { pageId: SHEET, recordId: deal.id }],
        ['print.preview', { pageId: SHEET, recordId: deal.id }],
        ['reports.export', { pageId: REPORT, vars: {}, format: 'pdf' }],
        [
          'print.outputAttach',
          {
            outputId: files['print pdf'],
            typeId: DEAL,
            recordId: deal.id,
            fieldId: IMAGE_FIELD,
            expectedVersion: 1,
          },
        ],
      ] as const) {
        expect(said((await as.call(path, input)) as Answer), path).toBe('NOT_FOUND');
      }
      // Design part 10, 4: a file made while the feature was on stays its person's for its days.
      const mine = { outputId: files['print pdf'] };
      expect(said((await as.call('print.outputDownload', mine)) as Answer)).toBe('given');
      const page = (await as.call('print.outputGet', mine)) as Answer<Output>;
      expect(page.data.title).toBe('');
    } finally {
      await setFeatures(ws.tenantId, {
        'print.templates': true,
        'reports.export': true,
        'files.attachments': true,
      });
      resetLoaderCaches();
      app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
    }
  });

  // Last: the configuration does not go back.
  it('a publish: every file of before is stale, for good', async () => {
    await each(GIVEN);
    await republish(ws, extras());
    resetLoaderCaches();
    await each(refusedWith('print_stale'));
  });
});

describe('the link of a download', () => {
  const linkOf = async (m: Member, outputId: string) => {
    const res = await call<{ url: string }>(m, 'print.outputDownload', { outputId });
    expect(said(res)).toBe('given');
    return res.data.url;
  };

  it('works 60 seconds, for that file alone', async () => {
    const files = await made(ws.mover);
    const url = await linkOf(ws.mover, files['print pdf']);
    const get = (path: string) => app.as(ws.mover.session, ws.host).get(path);
    const open = await get(url);
    expect(open.status).toBe(200);
    expect(open.headers.get('content-disposition')).toMatch(/^attachment;/);
    // One character of the token changed: another file, or another time, cannot be written into it.
    const token = url.slice(LOCAL_DOWNLOAD_PATH.length);
    for (const at of [3, Math.floor(token.length / 2), token.length - 2]) {
      const forged = `${token.slice(0, at)}${token[at] === 'A' ? 'B' : 'A'}${token.slice(at + 1)}`;
      expect((await get(`${LOCAL_DOWNLOAD_PATH}${forged}`)).status, String(at)).not.toBe(200);
    }
    const now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now + 61_000);
    expect(readLocalToken(token, 'download')).toBeNull();
    clock.mockRestore();
    expect(readLocalToken(token, 'download')).not.toBeNull();
  });

  it('is named without a label the person may not see', async () => {
    await hold(ws.mover, NAMELESS);
    const files = await made(ws.mover);
    const names: string[] = [];
    for (const kind of KINDS) {
      const url = await linkOf(ws.mover, files[kind]);
      const facts = readLocalToken(url.slice(LOCAL_DOWNLOAD_PATH.length), 'download');
      const name = decodeURIComponent(facts?.disposition ?? '');
      for (const word of [DEAL_NAME, FIRM, deal.id, firm.id]) expect(name).not.toContain(word);
      names.push(/filename="([^"]*)"/.exec(name)?.[1] ?? name);
    }
    expect(names).toEqual(['Hard sheet.pdf', 'Hard report.pdf', 'Hard report.xlsx']);
    // Control: the name stands there for who may see it.
    const [seen] = Object.values(await made(ws.members.admin));
    const url = await linkOf(ws.members.admin, seen as string);
    const facts = readLocalToken(url.slice(LOCAL_DOWNLOAD_PATH.length), 'download');
    expect(decodeURIComponent(facts?.disposition ?? '')).toContain(`Hard sheet - ${DEAL_NAME}.pdf`);
  });
});

describe('a strict render refused for a hidden field', () => {
  it('says that a field is hidden only to who may edit the pages; the row keeps the code', async () => {
    const people = [
      [ws.members.viewer, 'print_not_for_person'],
      [ws.mover, 'print_hidden_field'],
      [ws.members.admin, 'print_hidden_field'],
    ] as const;
    await hold(ws.mover, EDITOR);
    await hold(ws.members.viewer, CLERK);
    for (const [m, told] of people) {
      const asked = await call<{ outputId: string }>(m, 'print.render', {
        pageId: SHEET,
        recordId: deal.id,
      });
      const { outputId } = asked.data;
      // As the job of a legal document writes it (part 15).
      await inChange(ws, (tx) =>
        failOutput(tx, { outputId, userId: m.userId, code: 'print_hidden_field' }),
      );
      for (const headers of [{}, PREVIEW]) {
        const got = await call<Output>(m, 'print.outputGet', { outputId }, headers);
        expect(got.data, m.role).toMatchObject({ state: 'failed', error: told });
        const list = await call<{ items: Output[] }>(m, 'print.outputList', {}, headers);
        expect(list.data.items.find((f) => f.id === outputId)?.error).toBe(told);
        if (told === 'print_not_for_person') {
          expect(JSON.stringify([got.data, list.data])).not.toContain('hidden');
        }
      }
      expect((await readOutput(ws.db, outputId))?.error).toBe('print_hidden_field');
    }
  });

  it('leaves every other code as it is', async () => {
    const m = ws.mover;
    const asked = await call<{ outputId: string }>(m, 'print.render', {
      pageId: SHEET,
      recordId: deal.id,
    });
    const { outputId } = asked.data;
    await inChange(ws, (tx) =>
      failOutput(tx, { outputId, userId: m.userId, code: 'renderer_failed' }),
    );
    const got = await call<Output>(m, 'print.outputGet', { outputId });
    expect(got.data.error).toBe('renderer_failed');
  });
});

describe('a report', () => {
  it('over a reference whose name is hidden holds no name: the answers of the page and both files', async () => {
    const seenBy = async (m: Member) => {
      const { config } = (await call<{ config: ResolvedConfig }>(m, 'config.resolved', undefined))
        .data;
      const labels = await call(m, 'records.labels', { typeId: COMPANY, ids: [firm.id] });
      const totals = await call(m, 'records.totals', {
        typeId: DEAL,
        measures: [{ fn: 'count' }],
        groupBy: { field: DEAL_COMPANY },
      });
      const list = await call(m, 'records.list', { typeId: DEAL, limit: 50 });
      const byName = await call(m, 'records.list', {
        typeId: COMPANY,
        limit: 50,
        sort: [{ field: COMPANY_NAME, dir: 'asc' }],
      });
      const before = readFakePdfs().length;
      const files = await made(m);
      const row = await readOutput(ws.db, files['report xlsx']);
      const bytes = (await objectStore()?.read({
        tenantId: ws.tenantId,
        fileId: row?.fileId as string,
      })) as Uint8Array;
      const sheets = readXlsx(bytes).sheets.flatMap((sheet) =>
        [...sheet.rows.keys()].map((r) => rowTexts(sheet, r).join(' | ')),
      );
      const pdfs = readFakePdfs().slice(before);
      expect(pdfs.length).toBeGreaterThan(1);
      return JSON.stringify([
        config.pages.find((p) => p.id === REPORT),
        labels.data,
        totals.data,
        list.data,
        byName.data,
        pdfs.map((p) => p.html),
        sheets,
      ]);
    };
    // Control: the name stands in all of it for the admin.
    expect((await seenBy(ws.members.admin)).split(FIRM).length).toBeGreaterThan(4);
    await hold(ws.mover, NAMELESS);
    const nameless = await seenBy(ws.mover);
    for (const word of [FIRM, DEAL_NAME, COMPANY_NAME]) expect(nameless).not.toContain(word);
    // The group itself is there, under the neutral words.
    expect(nameless).toContain('Not available');
  });

  it('refuses made up `vars`, and says no more of them than was sent', async () => {
    const crafted: [name: string, vars: unknown][] = [
      ['a name the page does not have', { since: '2026-01-01' }],
      ['a name of every object', { constructor: 'x' }],
      ['a method', { toString: 'x' }],
      ['an object', { word: { field: AMOUNT } }],
      ['a list', { word: ['a', 'b'] }],
      ['a condition', { firm: `${firm.id}' or 'x'='x` }],
      ['a number for a text', { word: 7 }],
      ['a NUL', { word: 'a\u0000b' }],
      ['half a character', { word: 'a\ud800' }],
      ['too much', { word: 'x'.repeat(3_000) }],
      ['a list of variables', [1, 2]],
      ['a text', 'word'],
    ];
    const count = async () =>
      (
        await inTenant<{ n: number }>(
          ws.tenantId,
          'select count(*)::int as n from tenant.print_outputs where tenant_id = $1::uuid',
          [ws.tenantId],
        )
      )[0]?.n;
    const before = await count();
    for (const [name, vars] of crafted) {
      const res = await call(ws.mover, 'reports.export', { pageId: REPORT, vars, format: 'xlsx' });
      expect(res.status, `${name}: ${JSON.stringify(res.data)}`).toBeGreaterThanOrEqual(400);
      expect(res.status, name).toBeLessThan(500);
      const text = JSON.stringify(res.data);
      // No other variable, field or word of the page is named to who guesses.
      for (const word of ['"firm"', 'Per firm', COMPANY_NAME, DEAL_COMPANY]) {
        if (name !== 'a condition') expect(text, name).not.toContain(word);
      }
    }
    expect(await count()).toBe(before);
    // The prototype of an object is no name: it is left out on the way, and nothing is stored.
    const proto = await call<{ outputId: string }>(ws.mover, 'reports.export', {
      pageId: REPORT,
      vars: JSON.parse('{"__proto__": {"word": "x"}}'),
      format: 'xlsx',
    });
    expect(proto.status, JSON.stringify(proto.data)).toBe(200);
    expect((await readOutput(ws.db, proto.data.outputId))?.vars).toEqual({});
    // A word that looks like more is a word.
    const { data } = await call<{ outputId: string }>(ws.mover, 'reports.export', {
      pageId: REPORT,
      vars: { word: `{"field":"${AMOUNT}"} {= amount } __proto__` },
      format: 'xlsx',
    });
    await run();
    expect((await readOutput(ws.db, data.outputId))?.state).toBe('done');
  });
});
