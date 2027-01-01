// T12D end to end through the API (step T12DS10; design part 12, 2.12 to 2.15): an owner publishes
// a tagged field and a role "Sales" with a tag rule and an export rule narrower than its read; a
// lesser admin can neither publish, hand out nor take away more than they hold; the member reads,
// exports and prints what the role allows; `access.explain` says why, and names no field to an
// admin who cannot see it. Everything goes through `testApp` and the procedures, the way a browser
// would; the only thing run beside them is the job worker that makes the PDF.
// One tenant, its members made once; the tests are one story and run in order.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ConfigObject } from '@erp/config';
import { resetLoaderCaches } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { createRoleCache } from '@erp/permissions/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AccessExplanation, RoleExplain } from '../../src/access-explain.ts';
import { registerServerJobs } from '../../src/index.ts';
import { parseCsv } from '../../src/procedures/csv.ts';
import { testApp } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { pageWithRoot, printBlock } from '../print/support.ts';
import { unique } from '../request-path/support.ts';
import {
  answer,
  crmWorkspace,
  DEAL,
  type Member,
  NAME,
  objectOf,
  ROLE_IDS,
  STAGE,
  type Workspace,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

interface Row {
  id: string;
  version: number;
  values: Record<string, unknown>;
}
interface Failure {
  code?: string;
  data?: { issues?: unknown };
}
interface DraftView {
  baseVersion: number;
  rev: number;
  doc: { objects: ConfigObject[] };
}
interface Resolved {
  config: {
    recordTypes: { id: string; fields: { id: string }[]; access: Record<string, unknown> }[];
  };
}

const MARGIN = newId();
/** Computed from the margin: it carries the margin's tag without having one of its own. */
const DOUBLE = newId();
/** Tagged too, added later (part 6). */
const COMMISSION = newId();
const SALES = newId();
/** What makes the lesser admin an admin: three grants, no right on any record. */
const TEAM_LEAD = newId();
const SHEET = newId();

const en = (text: string) => ({ en: text });
const yes = { allow: true };
const wonOnly = {
  allow: true,
  when: { v: 1, root: { op: 'eq', left: { field: STAGE }, right: { value: 'won' } } },
};
const dealField = (id: string, key: string, order: number, body: Record<string, unknown>) => ({
  id,
  kind: 'field',
  key,
  body: { typeId: DEAL, type: 'number', name: en(key), order, ...body },
});
const role = (id: string, key: string, body: Record<string, unknown>) => ({
  id,
  kind: 'role',
  key,
  body: { name: en(key), grants: {}, rules: {}, ...body },
});
const onDeals = { read: yes, create: yes, update: yes, actions: { export: wonOnly } };
const hideFinancial = { tagRules: { financial: 'hidden' } };
const add = (object: unknown) => ({ op: 'add', object });

const features = {
  builder: true,
  'access.explain': true,
  'access.tags': true,
  'records.formulas': true,
  'records.history': true,
  'records.csv': true,
  'print.templates': true,
};

let ws: Workspace;
let app: ReturnType<typeof testApp>;
let dirs: { objects: string; pdf: string };

/** Holds the template's `admin` role: every right on deals, `customize` and `manageMembers`. */
const owner = () => ws.members.admin;
/** Holds "Sales" and the three grants. */
const lesser = () => ws.members.limited;
/** Holds nothing until the lesser admin gives them "Sales". */
const member = () => ws.mover;

const send = <T = Failure>(m: Member, path: string, input?: unknown) =>
  answer<T>(app.as(m.session, ws.host).call(path, input));
async function ok<T>(m: Member, path: string, input?: unknown): Promise<T> {
  const res = await send<T>(m, path, input);
  expect(res.status, `${path} ${JSON.stringify(res.data)}`).toBe(200);
  return res.data;
}
async function refused(m: Member, path: string, input: unknown, issues: unknown): Promise<void> {
  const res = await send(m, path, input);
  expect([res.status, res.data.data?.issues], `${path} ${JSON.stringify(res.data)}`).toEqual([
    422,
    issues,
  ]);
}
const exceeds = (path: string) => [{ path, code: 'exceeds_own_rights' }];

const draftOf = async (m: Member) => (await ok<{ draft: DraftView }>(m, 'builder.draftGet')).draft;
/** Applies `ops` to the draft as `m`, and gives the input that publishes it. */
async function drafted(m: Member, ops: unknown[]) {
  const applied = await ok<DraftView>(m, 'builder.draftApply', {
    expectedRev: (await draftOf(m)).rev,
    ops,
  });
  return { baseVersion: applied.baseVersion, expectedRev: applied.rev };
}
const publish = async (m: Member, ops: unknown[]) =>
  ok<{ version: number }>(m, 'builder.publish', await drafted(m, ops));
const discard = async (m: Member) =>
  ok(m, 'builder.draftDiscard', { expectedRev: (await draftOf(m)).rev });

/** The role ids of a person, as `members.list` shows them to the owner. */
const rolesOf = async (m: Member) =>
  (
    await ok<{ members: { userId: string; roleIds: string[] }[] }>(owner(), 'members.list')
  ).members.find((x) => x.userId === m.userId)?.roleIds;
const readDeal = (m: Member, id: string) => ok<Row | null>(m, 'records.get', { typeId: DEAL, id });
const dealTypeOf = async (m: Member) => {
  const { config } = await ok<Resolved>(m, 'config.resolved');
  const type = config.recordTypes.find((t) => t.id === DEAL);
  if (!type) throw new Error('the member does not see deals');
  return type;
};
const explain = (m: Member, recordId: string) =>
  ok<AccessExplanation>(m, 'access.explain', { userId: member().userId, typeId: DEAL, recordId });
const actionOf = (r: RoleExplain | undefined, action: string) =>
  r?.actions.find((a) => a.action === action);

let won: Row;
let lead: Row;

const stubEnv = () => {
  for (const [key, value] of Object.entries({
    FILES_S3_BUCKET: '',
    FILES_SCAN: 'eicar',
    NODE_ENV: 'test',
    APP_ENV: 'test',
    FILES_DIR: dirs.objects,
    FAKE_PDF_DIR: dirs.pdf,
    PDF_RENDERER_URL: '',
  }))
    vi.stubEnv(key, value);
};

beforeAll(async () => {
  dirs = {
    objects: mkdtempSync(join(tmpdir(), 'erp-t12d-objects-')),
    pdf: mkdtempSync(join(tmpdir(), 'erp-t12d-pdf-')),
  };
  resetJobs();
  registerServerJobs();
  ws = await crmWorkspace();
  await overrideFeatures(ws.tenantId, features);
  // Roles are read again on every request, the tenant's features once.
  app = testApp({ roles: createRoleCache({ ttlMs: 0 }), now: () => 0 });
}, 120_000);
beforeEach(() => stubEnv());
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

describe('tags, named actions, delegation and explain, through the API', () => {
  it('1. the owner publishes a tagged field, and "Sales" with a tag rule and a narrower export', async () => {
    const before = (await draftOf(owner())).baseVersion;
    const { version } = await publish(owner(), [
      add(dealField(MARGIN, 'x_margin', 900, { tags: ['financial'] })),
      add(dealField(DOUBLE, 'x_double', 910, { computed: { formula: 'x_margin * 2' } })),
      add(role(SALES, 'x_sales', { ...hideFinancial, rules: { [DEAL]: onDeals } })),
      add(
        role(TEAM_LEAD, 'x_team_lead', {
          grants: { manageMembers: true, 'config.edit.roles': true, 'config.publish': true },
        }),
      ),
      add(
        pageWithRoot(
          SHEET,
          'x_deal_sheet',
          printBlock(
            'print.document',
            { typeId: DEAL },
            {
              header: [],
              body: [
                printBlock('print.field', { fieldId: NAME }),
                printBlock('print.field', { fieldId: MARGIN }),
              ],
              footer: [],
            },
          ),
        ),
      ),
    ]);
    expect(version).toBe(before + 1);

    await ok(owner(), 'members.setRoles', {
      userId: lesser().userId,
      roleIds: [SALES, TEAM_LEAD],
    });
    await ok(owner(), 'members.setRoles', { userId: member().userId, roleIds: [] });

    const create = (name: string, stage: string, margin: number) =>
      ok<Row>(owner(), 'records.create', {
        typeId: DEAL,
        values: { [NAME]: name, [STAGE]: stage, [MARGIN]: margin },
      });
    won = await create('Won deal', 'won', 4321);
    lead = await create('Lead deal', 'lead', 8765);
    // Control for everything hidden below: the owner sees both fields.
    expect((await readDeal(owner(), won.id))?.values).toMatchObject({
      [MARGIN]: 4321,
      [DOUBLE]: 8642,
    });
  });

  it('2. the lesser admin cannot publish a role that shows financial fields', async () => {
    const plus = newId();
    const wider = await drafted(lesser(), [
      add(role(plus, 'x_sales_plus', { rules: { [DEAL]: onDeals } })),
    ]);
    await refused(lesser(), 'builder.publish', wider, exceeds(`objects.${plus}`));
    expect((await draftOf(owner())).baseVersion).toBe(wider.baseVersion);
    await discard(lesser());
    // Nor one that exports more than they do.
    const exporter = newId();
    await refused(
      lesser(),
      'builder.publish',
      await drafted(lesser(), [
        add(role(exporter, 'x_exporter', { ...hideFinancial, rules: { [DEAL]: { read: yes } } })),
      ]),
      exceeds(`objects.${exporter}`),
    );
    await discard(lesser());
    // Control: the same role with the tag rule and the export rule is theirs to publish.
    await publish(lesser(), [
      add(role(plus, 'x_sales_plus', { ...hideFinancial, rules: { [DEAL]: onDeals } })),
    ]);
  });

  it('3. the lesser admin hands out "Sales", and neither gives nor takes the owner’s role', async () => {
    const setRoles = (m: Member, roleIds: string[]) => ({ userId: m.userId, roleIds });
    const ownersRole = exceeds(`roleIds.${ROLE_IDS.admin}`);
    await ok(lesser(), 'members.setRoles', setRoles(member(), [SALES]));
    expect(await rolesOf(member())).toEqual([SALES]);

    for (const [m, roleIds] of [
      [member(), [SALES, ROLE_IDS.admin]],
      [lesser(), [SALES, TEAM_LEAD, ROLE_IDS.admin]],
      [owner(), []],
      [owner(), [SALES]],
    ] as const)
      await refused(lesser(), 'members.setRoles', setRoles(m, [...roleIds]), ownersRole);
    await refused(lesser(), 'members.remove', { userId: owner().userId }, ownersRole);
    await refused(
      lesser(),
      'members.invite',
      { email: `${unique('invited')}@example.test`, roleIds: [ROLE_IDS.admin] },
      ownersRole,
    );
    expect(await rolesOf(member())).toEqual([SALES]);
    expect(await rolesOf(lesser())).toEqual([SALES, TEAM_LEAD].sort());
    expect(await rolesOf(owner())).toEqual([ROLE_IDS.admin]);
  });

  it('4. the member reads without the tagged field, and exports only what the export rule allows', async () => {
    // Read: both deals, without the tagged field or the field computed from it, on every path.
    for (const deal of [won, lead]) {
      const row = await readDeal(member(), deal.id);
      expect(row?.values[NAME]).toBe(deal.values[NAME]);
      expect(Object.keys(row?.values ?? {})).not.toContain(MARGIN);
      expect(Object.keys(row?.values ?? {})).not.toContain(DOUBLE);
    }
    const byMargin = await send(member(), 'records.list', {
      typeId: DEAL,
      filter: { v: 1, root: { op: 'eq', left: { field: MARGIN }, right: { value: 4321 } } },
    });
    const byUnknown = await send(member(), 'records.list', {
      typeId: DEAL,
      filter: { v: 1, root: { op: 'eq', left: { field: newId() }, right: { value: 4321 } } },
    });
    expect(byMargin.status).toBe(422);
    expect(byMargin.data.data?.issues).toEqual(byUnknown.data.data?.issues);
    const total = (m: Member) =>
      send<Failure & { groups?: unknown }>(m, 'records.totals', {
        typeId: DEAL,
        measures: [{ fn: 'sum', field: MARGIN }],
      });
    expect((await total(member())).status).toBe(422);
    expect((await total(owner())).status).toBe(200);
    // A write of the hidden field is dropped, not stored.
    lead = await ok<Row>(member(), 'records.update', {
      typeId: DEAL,
      id: lead.id,
      expectedVersion: lead.version,
      values: { [NAME]: 'Lead deal two', [MARGIN]: 1 },
    });
    expect((await readDeal(owner(), lead.id))?.values).toMatchObject({
      [NAME]: 'Lead deal two',
      [MARGIN]: 8765,
    });

    // CSV: the won deal only, without the column.
    const csv = await ok<{ csv: string; rows: number }>(member(), 'records.exportCsv', {
      typeId: DEAL,
    });
    const [header, ...rows] = parseCsv(csv.csv);
    expect([csv.rows, rows.map((r) => r[0])]).toEqual([1, [won.id]]);
    expect(header).toContain('name');
    for (const key of ['x_margin', 'x_double', 'margin', 'double'])
      expect(header).not.toContain(key);
    const all = await ok<{ csv: string; rows: number }>(owner(), 'records.exportCsv', {
      typeId: DEAL,
    });
    expect(all.rows).toBe(2);
    expect(all.csv).toContain('8765');

    // The server PDF: refused for the lead deal the member reads, made for the won one.
    const render = (recordId: string) =>
      send<Failure & { outputId: string }>(member(), 'print.render', { pageId: SHEET, recordId });
    const outside = await render(lead.id);
    expect([outside.status, outside.data.code]).toEqual([403, 'FORBIDDEN']);
    const inside = await render(won.id);
    expect(inside.status, JSON.stringify(inside.data)).toBe(200);
    resetLoaderCaches();
    await runJobsUntilIdle({ tenantIds: [ws.tenantId] });
    const { outputId } = inside.data;
    expect(await ok(member(), 'print.outputGet', { outputId })).toMatchObject({ state: 'done' });
    await ok(member(), 'print.outputDownload', { outputId });
    // What stands on it, as the preview of the same template shows it: no margin.
    const htmlFor = async (m: Member) =>
      (await ok<{ html: string }>(m, 'print.preview', { pageId: SHEET, recordId: won.id })).html;
    const shown = await htmlFor(member());
    expect(shown).toContain('Won deal');
    expect(shown).not.toMatch(/4[.,\s]?321/);
    expect(await htmlFor(owner())).toMatch(/4[.,\s]?321/);

    // What the browser PDF needs (configuration.md §5.8): the export condition, beside the read.
    const mine = await dealTypeOf(member());
    expect(mine.access).toMatchObject({ read: yes, export: wonOnly });
    expect(mine.fields.map((f) => f.id)).toContain(NAME);
    expect(JSON.stringify(mine)).not.toContain(MARGIN);
    expect(JSON.stringify(mine)).not.toContain(DOUBLE);
    // The owner's role has no named action, so there is nothing to say beside `read`.
    expect((await dealTypeOf(owner())).access).not.toHaveProperty('export');
  });

  it('5. access.explain gives the owner the reasons, and the lesser admin no hidden name', async () => {
    const onlyWon = [{ path: '', field: STAGE, op: 'eq', values: [{ value: 'won' }] }];
    const hidden = [
      { field: MARGIN, reason: 'tag', tag: 'financial' },
      { field: DOUBLE, reason: 'formula' },
    ];
    for (const [deal, holds] of [
      [lead, false],
      [won, true],
    ] as const) {
      const full = await explain(owner(), deal.id);
      expect(full.roles.map((r) => [r.roleId, r.key])).toEqual([[SALES, 'x_sales']]);
      expect(full.record?.visible).toBe(true);
      for (const r of [full.roles[0], full.total]) {
        expect(actionOf(r, 'read')).toMatchObject({ allow: true, conditions: [], holds: true });
        expect(actionOf(r, 'export')).toMatchObject({ allow: true, conditions: onlyWon, holds });
        expect(actionOf(r, 'delete')).toMatchObject({ allow: false, holds: false });
        expect(r?.hidden).toEqual(hidden);
      }
      expect(full.record?.fields).toEqual(
        expect.arrayContaining([
          { field: NAME, visible: true },
          { field: MARGIN, visible: false },
          { field: DOUBLE, visible: false },
        ]),
      );

      // The lesser admin sees the same verdicts, and `null` for what they cannot see.
      const partial = await explain(lesser(), deal.id);
      expect(actionOf(partial.total, 'export')).toEqual(actionOf(full.total, 'export'));
      expect(partial.record?.visible).toBe(true);
      for (const r of [partial.roles[0], partial.total])
        expect(r?.hidden).toEqual([{ field: null }]);
      expect(partial.record?.fields).toContainEqual({ field: null, visible: false });
      expect(JSON.stringify(partial)).not.toContain(MARGIN);
      expect(JSON.stringify(partial)).not.toContain(DOUBLE);
      expect(JSON.stringify(partial)).not.toContain('financial');
    }
    // Asked by name, the hidden field is as unknown to the lesser admin as any other id.
    const about = (m: Member, fieldId: string) =>
      send(m, 'access.explain', { userId: member().userId, typeId: DEAL, fieldId });
    const named = await about(lesser(), MARGIN);
    expect([named.status, named.data.code]).toEqual([404, 'NOT_FOUND']);
    expect(await about(lesser(), newId())).toEqual(named);
    expect((await about(owner(), MARGIN)).status).toBe(200);
    // The member themselves manages nobody.
    const own = await send(member(), 'access.explain', { userId: member().userId, typeId: DEAL });
    expect([own.status, own.data.code]).toEqual([403, 'FORBIDDEN']);
  });

  it('6. a field added later with the tag is hidden for "Sales" as soon as it is published', async () => {
    // With a decimal point: digits alone turn up in the random ids of the history now and then.
    const LATER = 5678.25;
    const seen = async (m: Member) => (await dealTypeOf(m)).fields.map((f) => f.id);
    await publish(owner(), [
      add(dealField(COMMISSION, 'x_commission', 920, { tags: ['financial'] })),
    ]);
    expect(await seen(owner())).toContain(COMMISSION);
    won = await ok<Row>(owner(), 'records.update', {
      typeId: DEAL,
      id: won.id,
      expectedVersion: won.version,
      values: { [COMMISSION]: LATER },
    });
    expect(won.values[COMMISSION]).toBe(LATER);

    const historyOf = (m: Member) => ok(m, 'records.history', { typeId: DEAL, id: won.id });
    for (const m of [member(), lesser()]) {
      expect(await seen(m)).not.toContain(COMMISSION);
      const row = await readDeal(m, won.id);
      expect(row?.values[NAME]).toBe('Won deal');
      expect(Object.keys(row?.values ?? {})).not.toContain(COMMISSION);
      const { csv } = await ok<{ csv: string }>(m, 'records.exportCsv', { typeId: DEAL });
      expect(csv).toContain('Won deal');
      expect(csv).not.toContain(String(LATER));
      // The history of the record holds the change; it is not shown to them.
      const history = JSON.stringify(await historyOf(m));
      expect(history).not.toContain(COMMISSION);
      expect(history).not.toContain(String(LATER));
    }
    expect(JSON.stringify(await historyOf(owner()))).toContain(String(LATER));
    const full = await explain(owner(), won.id);
    expect(full.roles[0]?.hidden).toContainEqual({
      field: COMMISSION,
      reason: 'tag',
      tag: 'financial',
    });
    expect(JSON.stringify(await explain(lesser(), won.id))).not.toContain(COMMISSION);
    // The role is the same for the lesser admin to hand out: they do not see the field either.
    await ok(lesser(), 'members.setRoles', { userId: member().userId, roleIds: [] });
    await ok(lesser(), 'members.setRoles', { userId: member().userId, roleIds: [SALES] });
  });

  it('7. the owner cannot give up the last role that manages members', async () => {
    // Taking the grants from the lesser admin leaves the owner as the only one who manages members.
    await ok(owner(), 'members.setRoles', { userId: lesser().userId, roleIds: [SALES] });
    const lastAdmin = (path: string) => [{ path, code: 'last_admin' }];
    for (const roleIds of [[], [SALES]])
      await refused(
        owner(),
        'members.setRoles',
        { userId: owner().userId, roleIds },
        lastAdmin('roleIds'),
      );
    // Nor by publishing the role without the grant.
    const body = { ...objectOf('role', 'admin').body, grants: { customize: true } };
    await refused(
      owner(),
      'builder.publish',
      await drafted(owner(), [{ op: 'update', id: ROLE_IDS.admin, body }]),
      lastAdmin(`objects.${ROLE_IDS.admin}`),
    );
    await discard(owner());
    expect(await rolesOf(owner())).toEqual([ROLE_IDS.admin]);
    // Once somebody else manages members, stepping down is allowed.
    await ok(owner(), 'members.setRoles', { userId: lesser().userId, roleIds: [SALES, TEAM_LEAD] });
    await ok(owner(), 'members.setRoles', { userId: owner().userId, roleIds: [SALES] });
    const gone = await send(owner(), 'members.list');
    expect([gone.status, gone.data.code]).toEqual([403, 'FORBIDDEN']);
  });
});
