// The rights a made file is given under (step TUI10S02, DU10.7; permissions.md §5.2 and §7.5): the
// number a file is made and judged by counts the person's units, the units below them, their
// groups, their colleagues and their first unit, beside their roles and the configuration version.
// Through the API of a CRM workspace whose configuration has a role with role variables, for a
// PDF of a print template, a PDF of a report and a spreadsheet of a report:
// - each of the five values changed alone (and a move to another unit) is `print_stale` for the
//   download and the attach; put back, and with nothing changed, the file is given;
// - the request and the job write the number `me.get` answers; a person moved between the two gets
//   the file, and the number, of the rights it was built with;
// - without a role variable in the configuration the number is the one from before attributes
//   existed, and a move leaves the file given.
// The role reads every deal of stage `lead` besides those of its units, so the printed record
// stays readable throughout: only the number can refuse the file, never the record check.
import { createHash } from 'node:crypto';
import type { ConfigObject } from '@erp/config';
import { resetLoaderCaches } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import {
  createAttributeCache,
  createRoleCache,
  getUserAttributes,
  saveGroup,
  saveOrgUnit,
  setGroupMembers,
  setMembership,
  setUserRoles,
} from '@erp/permissions/server';
import type { RecordRow } from '@erp/records';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { objectStore } from '../../src/adapters/object-store.ts';
import { registerServerJobs } from '../../src/index.ts';
import { readOutput } from '../../src/print/outputs.ts';
import { testApp } from '../../src/testing.ts';
import { DEAL, type Member, NAME, ROLE_IDS, STAGE } from '../procedures/support.ts';
import { block, REPORT_FEATURES, readXlsx, reportEnv, reportPage } from '../reports/support.ts';
import {
  accessOf,
  dealField,
  grantFeatures,
  IMAGE_FIELD,
  type PrintWorkspace,
  pageWithRoot,
  printBlock,
  printWorkspace,
} from './support.ts';

const BRANCH = newId();
const SCOPED = newId();
const SHEET = newId();
const REPORT = newId();

const seed = { userId: null, staffId: null, requestId: 'rights-of-now' };

/** Reads the deals of the member's units and below, and every deal of stage `lead`. */
const scopedRole = {
  id: SCOPED,
  kind: 'role',
  key: 'x_scoped',
  rev: 1,
  body: {
    name: { en: 'Scoped' },
    grants: {},
    rules: {
      [DEAL]: {
        read: {
          allow: true,
          when: {
            v: 1,
            root: {
              op: 'or',
              args: [
                { op: 'in', left: { field: BRANCH }, right: [{ var: 'user.orgUnitsBelow' }] },
                { op: 'eq', left: { field: STAGE }, right: { value: 'lead' } },
              ],
            },
          },
        },
        update: { allow: true },
      },
    },
  },
} as ConfigObject;

/** A print template of deals and a report page that lists the deals by name. */
const pages = (): ConfigObject[] => [
  dealField(BRANCH, 'x_branch', { type: 'orgUnit' }),
  pageWithRoot(
    SHEET,
    'x_rights_sheet',
    printBlock(
      'print.document',
      { typeId: DEAL },
      { header: [], body: [printBlock('print.field', { fieldId: NAME })], footer: [] },
    ),
    'Rights sheet',
  ),
  reportPage(REPORT, 'x_rights_report', 'Rights report', [
    block('report.list', {
      typeId: DEAL,
      title: { en: 'Deals' },
      sort: [{ field: NAME, dir: 'asc' }],
      columns: [NAME],
    }),
    block('report.export', { formats: ['pdf', 'xlsx'] }),
  ]),
];

/** `permissionsVersion` as it was before attributes existed: role ids and version only. */
const numberWithoutAttributes = (roleIds: readonly string[], configVersion: number): number =>
  createHash('sha256')
    .update(JSON.stringify([[...roleIds].sort(), configVersion]))
    .digest()
    .readUInt32BE(0) & 0x7fffffff;

const stubEnv = reportEnv();

interface Answer<T = unknown> {
  status: number;
  data: T;
}
interface Issues {
  data?: { issues?: { path: string; code: string }[] };
}
type Kind = 'print pdf' | 'report pdf' | 'report xlsx';
const KINDS: readonly Kind[] = ['print pdf', 'report pdf', 'report xlsx'];

/** A workspace with its app, and what the cases do in it. */
async function world(objects: ConfigObject[]) {
  const ws: PrintWorkspace = await printWorkspace([...pages(), ...objects]);
  await grantFeatures(ws.tenantId, REPORT_FEATURES);
  // Roles and attributes read on every request: a change is seen at once, not after 30 seconds.
  const app = testApp({
    roles: createRoleCache({ ttlMs: 0 }),
    attributes: createAttributeCache({ ttlMs: 0 }),
  });
  const admin = await accessOf(ws, ws.members.admin.userId);
  const deal: RecordRow = await admin.store.create(DEAL, {
    values: { [NAME]: 'Open lead', [STAGE]: 'lead' },
  });

  const call = async <T>(m: Member, path: string, input?: unknown): Promise<Answer<T>> =>
    (await app.as(m.session, ws.host).call(path, input)) as Answer<T>;
  /** Asks for a file of `kind` as `m`; the output id. */
  const ask = async (m: Member, kind: Kind): Promise<string> => {
    const res =
      kind === 'print pdf'
        ? await call<{ outputId: string }>(m, 'print.render', { pageId: SHEET, recordId: deal.id })
        : await call<{ outputId: string }>(m, 'reports.export', {
            pageId: REPORT,
            vars: {},
            format: kind === 'report pdf' ? 'pdf' : 'xlsx',
          });
    expect(res.status, `${kind}: ${JSON.stringify(res.data)}`).toBe(200);
    return res.data.outputId;
  };
  /** Runs the jobs as a worker that reads the rights each person holds now. */
  const run = async () => {
    resetLoaderCaches();
    await runJobsUntilIdle({ tenantIds: [ws.tenantId] });
  };
  /** One `done` file of each kind for `m`. */
  const madeFor = async (m: Member): Promise<Record<Kind, string>> => {
    const made = {} as Record<Kind, string>;
    for (const kind of KINDS) made[kind] = await ask(m, kind);
    await run();
    for (const kind of KINDS) {
      const row = await readOutput(ws.db, made[kind]);
      expect(row?.state, `${kind}: ${row?.error ?? ''}`).toBe('done');
    }
    return made;
  };
  const download = (m: Member, outputId: string) =>
    call<{ url: string }>(m, 'print.outputDownload', { outputId });
  const attach = async (m: Member, outputId: string) => {
    const now = await admin.store.get(DEAL, deal.id);
    return call<{ row: RecordRow }>(m, 'print.outputAttach', {
      outputId,
      typeId: DEAL,
      recordId: deal.id,
      fieldId: IMAGE_FIELD,
      expectedVersion: now?.version,
    });
  };
  const numberOf = async (outputId: string) => (await readOutput(ws.db, outputId))?.permVersion;
  /** The number `me.get` answers `m` now. */
  const numberNow = async (m: Member) =>
    (await call<{ permissionsVersion: number }>(m, 'me.get')).data.permissionsVersion;
  /** The deal names in the spreadsheet of `outputId`. */
  const namesIn = async (outputId: string): Promise<string[]> => {
    const row = await readOutput(ws.db, outputId);
    const bytes = await objectStore()?.read({
      tenantId: ws.tenantId,
      fileId: row?.fileId as string,
    });
    const [sheet] = readXlsx(bytes as Uint8Array).sheets;
    return [...(sheet?.rows.entries() ?? [])]
      .filter(([r]) => r > 1)
      .flatMap(([, cells]) => [...cells.values()].map((c) => c.v));
  };
  return {
    ws,
    admin,
    deal,
    call,
    ask,
    run,
    madeFor,
    download,
    attach,
    numberOf,
    numberNow,
    namesIn,
  };
}
type World = Awaited<ReturnType<typeof world>>;

const issuesOf = (a: Answer) => {
  expect(a.status, JSON.stringify(a.data)).toBe(422);
  return (a.data as Issues).data?.issues;
};
const STALE = [{ path: 'outputId', code: 'print_stale' }];

const unit = async (w: World, label: string, parentId: string | null = null) =>
  saveOrgUnit(w.ws.db, seed, { parentId, kind: 'department', name: { en: label } });

const tenants: string[] = [];
beforeAll(() => {
  stubEnv();
  resetJobs();
  registerServerJobs();
});
beforeEach(() => stubEnv());
afterEach(() => {
  vi.unstubAllEnvs();
});
afterAll(async () => {
  await closeJobsHarness();
  await withConn('dispatch', 'tenant', async (c) => {
    for (const id of tenants) {
      await c.query('delete from jobs.failures where tenant_id = $1::uuid', [id]);
      await c.query('delete from jobs.due where tenant_id = $1::uuid', [id]);
    }
  });
  resetJobs();
}, 60_000);

describe('a configuration with a role that reads role variables', () => {
  let w: World;
  let person: Member;
  let files: Record<Kind, string>;
  /** The units: `north` below `head`; `team` below `north`; `side` beside them. */
  let head: string;
  let north: string;
  let team: Awaited<ReturnType<typeof saveOrgUnit>>;
  let side: string;
  /** A group of the person alone, and one shared with `sales`. */
  let own: string;
  let shared: string;

  /** The person's units as the files were made: below `north`, and `head` and `side` alone. */
  const units = () => [
    { orgUnitId: north, includeBelow: true, isPrimary: true },
    { orgUnitId: head, includeBelow: false },
    { orgUnitId: side, includeBelow: false },
  ];
  const place = (list: Parameters<typeof setMembership>[3]) =>
    setMembership(w.ws.db, seed, person.userId, list);
  const attributes = () => getUserAttributes(w.ws.db, person.userId);

  beforeAll(async () => {
    w = await world([scopedRole]);
    tenants.push(w.ws.tenantId);
    person = w.ws.mover;
    await setUserRoles(w.ws.db, seed, person.userId, [SCOPED]);
    head = (await unit(w, 'Head')).id;
    north = (await unit(w, 'North', head)).id;
    team = await unit(w, 'Team', north);
    side = (await unit(w, 'Side')).id;
    own = (await saveGroup(w.ws.db, seed, { key: 'own', name: { en: 'Own' } })).id;
    shared = (await saveGroup(w.ws.db, seed, { key: 'shared', name: { en: 'Shared' } })).id;
    await place(units());
    await setGroupMembers(w.ws.db, seed, own, [person.userId]);
    await setGroupMembers(w.ws.db, seed, shared, [person.userId, w.ws.members.sales.userId]);
    await w.admin.store.create(DEAL, {
      values: { [NAME]: 'Won by North', [STAGE]: 'won', [BRANCH]: north },
    });
    files = await w.madeFor(person);
  }, 240_000);

  const expectGiven = async () => {
    for (const kind of KINDS) {
      const res = await w.download(person, files[kind]);
      expect(res.status, `${kind}: ${JSON.stringify(res.data)}`).toBe(200);
    }
  };

  it('writes the number me.get answers, at the request and by the job', async () => {
    const now = await w.numberNow(person);
    expect(now).not.toBe(numberWithoutAttributes([SCOPED], w.ws.version));
    for (const kind of KINDS) {
      expect(await w.numberOf(files[kind]), kind).toBe(now);
      const queued = await w.ask(person, kind);
      expect((await readOutput(w.ws.db, queued))?.state).toBe('queued');
      expect(await w.numberOf(queued), `${kind}, queued`).toBe(now);
    }
    await w.run();
  });

  // Each case changes what its name says and nothing else (`changed`: the attributes that moved).
  const cases: {
    name: string;
    changed: string[];
    change: () => Promise<unknown>;
    back: () => Promise<unknown>;
  }[] = [
    {
      name: 'moved to another unit',
      changed: ['orgUnits', 'orgUnitsBelow', 'primaryOrgUnit'],
      change: () => place([{ orgUnitId: side, isPrimary: true }]),
      back: () => place(units()),
    },
    {
      name: 'a unit above taken away',
      changed: ['orgUnits', 'orgUnitsBelow'],
      change: () => place(units().filter((u) => u.orgUnitId !== head)),
      back: () => place(units()),
    },
    {
      name: 'a unit below no longer below',
      changed: ['orgUnitsBelow'],
      change: async () => {
        team = await saveOrgUnit(w.ws.db, seed, { ...team, parentId: null });
      },
      back: async () => {
        team = await saveOrgUnit(w.ws.db, seed, { ...team, parentId: north });
      },
    },
    {
      name: 'a group left',
      changed: ['groups'],
      change: () => setGroupMembers(w.ws.db, seed, own, []),
      back: () => setGroupMembers(w.ws.db, seed, own, [person.userId]),
    },
    {
      name: 'the colleague list changed',
      changed: ['colleagues'],
      change: () =>
        setGroupMembers(w.ws.db, seed, shared, [
          person.userId,
          w.ws.members.sales.userId,
          w.ws.members.viewer.userId,
        ]),
      back: () =>
        setGroupMembers(w.ws.db, seed, shared, [person.userId, w.ws.members.sales.userId]),
    },
    {
      name: 'the first unit changed',
      changed: ['primaryOrgUnit'],
      change: () => place(units().map((u) => ({ ...u, isPrimary: u.orgUnitId === side }))),
      back: () => place(units()),
    },
  ];

  it.each(cases)('$name: print_stale for download and attach; put back: given', async (c) => {
    await expectGiven();
    const before = await attributes();
    await c.change();
    try {
      const after = await attributes();
      const moved = (Object.keys(before) as (keyof typeof before)[]).filter(
        (key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]),
      );
      expect(moved.sort()).toEqual([...c.changed].sort());
      // The printed record is still theirs to read: the number refuses the file.
      const read = await w.call(person, 'records.get', { typeId: DEAL, id: w.deal.id });
      expect(read.status, JSON.stringify(read.data)).toBe(200);
      for (const kind of KINDS) {
        expect(issuesOf(await w.download(person, files[kind])), `${kind}: download`).toEqual(STALE);
        expect(issuesOf(await w.attach(person, files[kind])), `${kind}: attach`).toEqual(STALE);
      }
    } finally {
      await c.back();
    }
    await expectGiven();
  });

  it('moved between the request and the job: the file and its number are those of the build', async () => {
    const asked = await w.ask(person, 'report xlsx');
    const askedPrint = await w.ask(person, 'print pdf');
    const before = await w.numberNow(person);
    expect(await w.namesIn(files['report xlsx'])).toEqual(['Open lead', 'Won by North']);
    await place([{ orgUnitId: side, isPrimary: true }]);
    try {
      await w.run();
      const now = await w.numberNow(person);
      expect(now).not.toBe(before);
      for (const id of [asked, askedPrint]) {
        expect(await w.numberOf(id)).toBe(now);
        expect((await w.download(person, id)).status).toBe(200);
      }
      // Built under the new unit: nothing of the unit they left.
      expect(await w.namesIn(asked)).toEqual(['Open lead']);
    } finally {
      await place(units());
    }
    for (const id of [asked, askedPrint]) {
      expect(issuesOf(await w.download(person, id))).toEqual(STALE);
    }
  });

  it('nothing changed: a print is attached, a report passes the copy rule', async () => {
    await expectGiven();
    const attached = await w.attach(person, files['print pdf']);
    expect(attached.status, JSON.stringify(attached.data)).toBe(200);
    for (const kind of ['report pdf', 'report xlsx'] as const) {
      expect(issuesOf(await w.attach(person, files[kind])), kind).toEqual([
        { path: 'outputId', code: 'report_not_attachable' },
      ]);
    }
  });
});

describe('a configuration in which no role reads role variables', () => {
  it('keeps the number of before attributes existed, and a move leaves the file given', async () => {
    const w = await world([]);
    tenants.push(w.ws.tenantId);
    const person = w.ws.members.sales;
    const [first, second] = [(await unit(w, 'First')).id, (await unit(w, 'Second')).id];
    await setMembership(w.ws.db, seed, person.userId, [{ orgUnitId: first, isPrimary: true }]);
    const files = await w.madeFor(person);
    const number = numberWithoutAttributes([ROLE_IDS.sales], w.ws.version);
    expect(await w.numberNow(person)).toBe(number);
    await setMembership(w.ws.db, seed, person.userId, [{ orgUnitId: second, isPrimary: true }]);
    for (const kind of KINDS) {
      expect(await w.numberOf(files[kind]), kind).toBe(number);
      expect((await w.download(person, files[kind])).status, kind).toBe(200);
    }
  }, 240_000);
});
