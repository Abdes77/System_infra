// The hardening pass of track T12D through the API (step T12DS09; design part 12, 5.4), as an
// attacker inside the workspace would make it: a lesser admin who wants to strip a greater one, a
// builder who wants a wider role live by any way a configuration changes, somebody who exports or
// prints what they only read, or may not even read, and an admin who asks `access.explain` for what is
// hidden from them. One tenant, in storage 2 (each override of a template object is a patch).
//
// `access.explain` is attacked with generated roles: random conditions (a role variable, a field
// hidden from the asker and one computed from it among them), link rules, tag rules, hidden fields and
// unions the engine refuses, held in random sets, asked by admins who see less than everything. Its
// answers must be the same in two worlds that differ only in what the asker may not see, and every
// yes or no in them must be what the member's own store answers.

import type { RoleBody } from '@erp/config';
import { type ConfigObject, type DraftOp, effectiveConfig } from '@erp/config';
import {
  applyDraftOps,
  discardDraft,
  getDraft,
  listVersions,
  loadConfigInput,
  publish,
  resetLoaderCaches,
} from '@erp/config/server';
import { newId } from '@erp/db/id';
import {
  createRoleCache,
  getUserRoleIds,
  saveGroup,
  setGroupMembers,
  setUserRoles,
} from '@erp/permissions/server';
import { createRecordStore, type RecordStore } from '@erp/records';
import { EXPR_MAX_DEPTH } from '@erp/records/expr';
import { systemPolicy } from '@erp/records/system';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { storageOf, toRows } from '../../../config/src/server/convert.ts';
import { Rng } from '../../../config/test/gen.ts';
import { type AccessExplanation, explainAccess } from '../../src/access-explain.ts';
import { accessFor, type MemberAccess } from '../../src/context.ts';
import { renderDocumentPdf } from '../../src/print/index.ts';
import { parseCsv } from '../../src/procedures/csv.ts';
import { exportReport } from '../../src/reports/export.ts';
import { testApp } from '../../src/testing.ts';
import { inTenant, type PrintWorkspace, pageWithRoot, printBlock } from '../print/support.ts';
import { COMPANY, DEAL, type Member, NAME, ROLE_IDS, STAGE } from '../procedures/support.ts';
import {
  block,
  COMPANY_NAME,
  DEAL_COMPANY,
  exportWorkspace,
  readXlsx,
  reportEnv,
  reportPage,
  requestReport,
  rowTexts,
} from '../reports/support.ts';
import { unique } from '../request-path/support.ts';
import { overrideFeatures } from './support.ts';

const seed = { userId: null, staffId: null, requestId: 'harden-t12d' };
const en = (text: string) => ({ en: text });
const yes = { allow: true };
const no = { allow: false };
type Node = Record<string, unknown>;
interface Rule {
  allow: boolean;
  when?: unknown;
  via?: { field: string }[];
}
const when = (root: Node): Rule => ({ allow: true, when: { v: 1, root } });
const via = (rule: Rule, ...fields: string[]): Rule => ({
  ...rule,
  via: fields.map((field) => ({ field })),
});
const cmp = (op: string, field: string, value: unknown): Node => ({
  op,
  left: { field },
  right: { value },
});
const object = (id: string, kind: string, key: string, body: Record<string, unknown>) =>
  ({ id, kind, key, rev: 1, body }) as unknown as ConfigObject;
const roleObject = (id: string, key: string, body: Record<string, unknown>) =>
  object(id, 'role', key, { name: en(key), grants: {}, rules: {}, ...body });

// ---------- the deals: delegation, publishing, exporting ----------

const SECRET = newId();
const PAY = newId();
/** Computed from the secret: it carries its tag. */
const DOUBLE = newId();
const LESSER = newId();
const READER = newId();
const BUILDER = newId();
const SHEET = newId();
const REPORT = newId();
const MARK = `Hrd${newId().slice(-6)}`;
const dealField = (id: string, key: string, body: Record<string, unknown>) =>
  object(id, 'field', key, { typeId: DEAL, name: en(key), order: 500, ...body });
const secretBody = { typeId: DEAL, name: en('x_secret'), order: 500, type: 'number' };
const wonOnly = when(cmp('eq', STAGE, 'won'));
const builderBody = {
  name: en('x_builder'),
  grants: { 'config.edit.roles': true, 'config.edit.data': true, 'config.publish': true },
  rules: {
    [DEAL]: {
      read: yes,
      update: yes,
      tags: { financial: 'readonly' },
      actions: { export: wonOnly },
    },
  },
  tagRules: { secret: 'hidden' },
};
const dealRules = builderBody.rules[DEAL] as Record<string, unknown>;

/** Roles about exporting deals, with what each reads and exports of a deal, as a plain function. */
interface Deal {
  stage: string;
  linked: boolean;
}
const exporters: Record<
  string,
  {
    id: string;
    deal: Record<string, unknown>;
    read: (d: Deal) => boolean;
    out: (d: Deal) => boolean;
  }
> = {
  'reads won, exports all': {
    id: newId(),
    deal: { read: wonOnly, actions: { export: yes } },
    read: (d) => d.stage === 'won',
    out: () => true,
  },
  'reads lead, exports nothing': {
    id: newId(),
    deal: { read: when(cmp('eq', STAGE, 'lead')), actions: { export: no } },
    read: (d) => d.stage === 'lead',
    out: () => false,
  },
  'reads nothing, exports all': {
    id: newId(),
    deal: { read: no, actions: { export: yes } },
    read: () => false,
    out: () => true,
  },
  'reads lead, by the absent rule exports it': {
    id: newId(),
    deal: { read: when(cmp('eq', STAGE, 'lead')) },
    read: (d) => d.stage === 'lead',
    out: (d) => d.stage === 'lead',
  },
  'reads by the company, exports all': {
    id: newId(),
    deal: { read: via(yes, DEAL_COMPANY), actions: { export: yes } },
    read: (d) => d.linked,
    out: () => true,
  },
  'reads by the company, exports won': {
    id: newId(),
    deal: { read: via(yes, DEAL_COMPANY), actions: { export: wonOnly } },
    read: (d) => d.linked,
    out: (d) => d.stage === 'won',
  },
  'reads all, exports by the company': {
    id: newId(),
    deal: { read: yes, actions: { export: via(yes, DEAL_COMPANY) } },
    read: () => true,
    out: (d) => d.linked,
  },
};

const dealObjects = [
  dealField(SECRET, 'x_secret', { ...secretBody, tags: ['secret'] }),
  dealField(PAY, 'x_pay', { type: 'number', tags: ['financial'] }),
  dealField(DOUBLE, 'x_double', { type: 'number', computed: { formula: 'x_secret * 2' } }),
  roleObject(LESSER, 'x_lesser', {
    grants: { manageMembers: true, 'config.edit.roles': true, 'config.publish': true },
    rules: { [DEAL]: { read: yes, tags: { secret: 'hidden' } } },
  }),
  roleObject(READER, 'x_reader', {
    rules: { [DEAL]: { read: yes, tags: { secret: 'hidden' } } },
  }),
  object(BUILDER, 'role', 'x_builder', builderBody),
  ...Object.values(exporters).map((e, i) =>
    roleObject(e.id, `x_exporter_${i}`, { rules: { [DEAL]: e.deal, [COMPANY]: { read: yes } } }),
  ),
  pageWithRoot(
    SHEET,
    'x_harden_sheet',
    printBlock(
      'print.document',
      { typeId: DEAL },
      {
        header: [],
        body: [printBlock('print.field', { fieldId: NAME })],
        footer: [],
      },
    ),
  ),
  reportPage(REPORT, 'x_harden_report', 'Harden', [
    block('report.list', {
      typeId: DEAL,
      title: en('Deals'),
      filter: { v: 1, root: cmp('startsWith', NAME, MARK) },
      sort: [{ field: NAME, dir: 'asc' }],
      columns: [NAME],
    }),
    block('report.export', { formats: ['pdf', 'xlsx'] }),
  ]),
];

// ---------- the jobs: generated roles for `access.explain` ----------

const JOB = newId();
const CLIENT = newId();
const SITE = newId();
const F = {
  jobName: newId(),
  state: newId(),
  price: newId(),
  priceDouble: newId(),
  note: newId(),
  secret: newId(),
  secretDouble: newId(),
  client: newId(),
  clients: newId(),
  site: newId(),
  hiddenSite: newId(),
  parent: newId(),
  clientName: newId(),
  clientState: newId(),
  rating: newId(),
  siteName: newId(),
  score: newId(),
  jobGone: newId(),
  clientGone: newId(),
};
const recordType = (id: string, key: string, labelFieldId: string) =>
  object(id, 'record_type', key, {
    name: en(key),
    pluralName: en(key),
    storage: 'json',
    labelFieldId,
  });
let order = 0;
const field = (id: string, typeId: string, key: string, body: Record<string, unknown>) => {
  order += 10;
  return object(id, 'field', key, { typeId, name: en(key), order, ...body });
};
const refTo = (targetTypeId: string, type = 'reference') => ({ type, targetTypeId });
const jobObjects = [
  recordType(CLIENT, 'x_client', F.clientName),
  field(F.clientName, CLIENT, 'x_cname', { type: 'text' }),
  field(F.clientState, CLIENT, 'x_cstate', { type: 'text' }),
  field(F.clientGone, CLIENT, 'x_cgone', { type: 'text' }),
  field(F.rating, CLIENT, 'x_rating', { type: 'number', tags: ['secret'] }),
  recordType(SITE, 'x_site', F.siteName),
  field(F.siteName, SITE, 'x_sname', { type: 'text' }),
  field(F.score, SITE, 'x_score', { type: 'number', tags: ['secret'] }),
  recordType(JOB, 'x_job', F.jobName),
  field(F.jobName, JOB, 'x_jname', { type: 'text' }),
  field(F.jobGone, JOB, 'x_jgone', { type: 'text' }),
  field(F.state, JOB, 'x_state', { type: 'text' }),
  field(F.price, JOB, 'x_price', { type: 'number', tags: ['financial'] }),
  field(F.priceDouble, JOB, 'x_pdouble', {
    type: 'number',
    computed: { formula: 'x_price * 2' },
  }),
  field(F.note, JOB, 'x_note', { type: 'text', tags: ['personal'] }),
  field(F.secret, JOB, 'x_jsecret', { type: 'number', tags: ['secret'] }),
  field(F.secretDouble, JOB, 'x_sdouble', {
    type: 'number',
    computed: { formula: 'x_jsecret * 2' },
  }),
  field(F.client, JOB, 'x_client_ref', refTo(CLIENT)),
  field(F.clients, JOB, 'x_client_refs', refTo(CLIENT, 'multiReference')),
  field(F.site, JOB, 'x_site_ref', refTo(SITE)),
  field(F.hiddenSite, JOB, 'x_hidden_site', { ...refTo(SITE), tags: ['secret'] }),
  field(F.parent, JOB, 'x_parent', refTo(JOB)),
];

/** What nobody may find in an answer: the numbers the conditions on hidden fields compare with. */
const SECRET_LIMIT = 41.625;
const RATING_LIMIT = 3.375;
const ids = {
  acme: newId(),
  beta: newId(),
  unseen: newId(),
  unseen2: newId(),
  main: newId(),
  side: newId(),
};

/** Three admins: what each reads; the last one sees everything. */
const ASKERS = {
  conditions: {
    [JOB]: {
      read: when(cmp('ne', F.state, 'sealed')),
      tags: { secret: 'hidden' },
    },
    [CLIENT]: { read: when(cmp('ne', F.clientState, 'sealed')), tags: { secret: 'hidden' } },
    [SITE]: { read: yes, tags: { secret: 'hidden' } },
  },
  noClients: {
    [JOB]: {
      read: when(cmp('ne', F.state, 'sealed')),
      fields: {
        [F.secret]: 'hidden',
        [F.note]: 'hidden',
        [F.hiddenSite]: 'hidden',
        [F.price]: 'hidden',
      },
    },
    [SITE]: { read: when(cmp('eq', F.siteName, 'Main')), fields: { [F.score]: 'hidden' } },
  },
  everything: { [JOB]: { read: yes }, [CLIENT]: { read: yes }, [SITE]: { read: yes } },
} as const;
type AskerName = keyof typeof ASKERS;
const askerRoles = Object.fromEntries(Object.keys(ASKERS).map((name) => [name, newId()])) as Record<
  AskerName,
  string
>;

const JOB_ROLES = 12;
const LINK_ROLES = 8;
const HOLDERS = 12;
const rng = new Rng(6);

/** As deep as a condition may be: joined with that of another role it is one the engine refuses. */
function deep(node: Node): Node {
  let root = node;
  for (let depth = 1; depth < EXPR_MAX_DEPTH; depth += 1) root = { op: 'and', args: [root] };
  return root;
}
/**
 * A condition whose field no type has any more once the workspace is made: the store refuses a
 * read rule that holds it as a whole, whatever the other roles allow.
 */
const broken = (fieldId: string): Node => cmp('eq', fieldId, 'broken');
function jobLeaf(): Node {
  return rng.pick<() => Node>([
    () => cmp('eq', F.state, rng.pick(['open', 'waiting'])),
    () => cmp('ne', F.state, 'open'),
    () => cmp('gt', F.price, 60),
    () => cmp('gt', F.priceDouble, 120),
    () => cmp('gt', F.secret, SECRET_LIMIT),
    () => cmp('lt', F.secretDouble, SECRET_LIMIT * 2),
    () => cmp('eq', F.note, 'hush'),
    () => ({ op: 'empty', arg: { field: F.secret } }),
    () => cmp('eq', F.hiddenSite, ids.main),
    () => ({
      op: 'in',
      left: { field: F.client },
      right: [{ value: ids.acme }, { value: ids.unseen }],
    }),
    () => ({ op: 'in', left: { field: 'ownerId' }, right: [{ var: 'user.colleagues' }] }),
    () => ({ op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } }),
  ])();
}
function jobCondition(depth = 0): Node {
  if (depth < 2 && rng.chance(0.3)) {
    const op = rng.pick(['and', 'or', 'not']);
    if (op === 'not') return { op, arg: jobCondition(depth + 1) };
    return { op, args: [jobCondition(depth + 1), jobCondition(depth + 1)] };
  }
  return jobLeaf();
}
const JOB_LINKS = [
  F.client,
  F.site,
  F.client,
  F.site,
  F.clients,
  F.hiddenSite,
  F.hiddenSite,
  F.parent,
];
function jobRule(): Rule {
  if (rng.chance(0.1)) return yes;
  if (rng.chance(0.4)) return when(jobCondition());
  const fields = [...new Set([rng.pick(JOB_LINKS), rng.pick(JOB_LINKS)])];
  return via(rng.chance(0.7) ? yes : when(jobCondition()), ...fields);
}
const some = (chance: number, part: () => Record<string, unknown>) =>
  rng.chance(chance) ? part() : {};
/** A role about jobs: how it reads them, and what else it does with them. */
function jobRole(i: number): Record<string, unknown> {
  const access = () => rng.pick(['hidden', 'readonly'] as const);
  const fields = [F.price, F.note, F.secret, F.state, F.client].filter(() => rng.chance(0.1));
  // One role of each kind the attack needs, whatever the numbers say.
  const fixed = [
    no,
    when(broken(F.jobGone)),
    when(deep(cmp('eq', F.state, 'open'))),
    via(yes, F.hiddenSite),
    via(yes, F.client),
  ][i];
  return {
    rules: {
      [JOB]: {
        read: fixed ?? jobRule(),
        ...some(0.6, () => ({ update: rng.chance(0.4) ? yes : jobRule() })),
        ...some(0.2, () => ({ delete: jobRule() })),
        ...some(0.4, () => ({
          actions: {
            ...some(0.7, () => ({ export: rng.chance(0.2) ? no : jobRule() })),
            ...some(0.5, () => ({ approve: jobRule() })),
          },
        })),
        ...some(fields.length, () => ({
          fields: Object.fromEntries(fields.map((f) => [f, access()])),
        })),
        ...some(0.2, () => ({ tags: { personal: access() } })),
      },
    },
    ...some(0.25, () => ({ tagRules: { [rng.pick(['financial', 'secret'])]: access() } })),
  };
}
const byRating = cmp('gt', F.rating, RATING_LIMIT);
const CLIENT_RULES: Rule[] = [
  yes,
  when(cmp('ne', F.clientName, 'Beta')),
  when(cmp('eq', F.clientState, 'live')),
  when(byRating),
  when({ op: 'or', args: [cmp('eq', F.clientName, 'Acme'), byRating] }),
  when(broken(F.clientGone)),
];
const SITE_RULES: Rule[] = [
  yes,
  when(cmp('eq', F.siteName, 'Main')),
  when(cmp('gt', F.score, RATING_LIMIT)),
];
/** A role about what the jobs link to: every rule above once at least. */
const linkRole = (i: number): Record<string, unknown> => ({
  rules: {
    ...(i % 4 === 3 ? {} : { [CLIENT]: { read: CLIENT_RULES[i] ?? rng.pick(CLIENT_RULES) } }),
    ...(i % 4 === 0 ? {} : { [SITE]: { read: SITE_RULES[i % 3] as Rule } }),
  },
});
const generatedRoles = (count: number, key: string, body: (i: number) => Record<string, unknown>) =>
  Array.from({ length: count }, (_, i) => ({ id: newId(), key: `x_${key}_${i}`, body: body(i) }));
const jobRoles = generatedRoles(JOB_ROLES, 'jobs', jobRole);
const linkRoles = generatedRoles(LINK_ROLES, 'links', linkRole);
const generated = [...jobRoles, ...linkRoles];
/**
 * The members asked about: two for whom one link alone decides, through a field the askers do not
 * see and to a record they do not see; the others hold one to three of the first roles and up to
 * three of the second.
 */
const holders = [
  [jobRoles[3], linkRoles[1]],
  [jobRoles[4], linkRoles[1]],
  ...Array.from({ length: HOLDERS - 2 }, () => [
    ...Array.from({ length: 1 + rng.int(3) }, () => rng.pick(jobRoles)),
    ...Array.from({ length: rng.int(4) }, () => rng.pick(linkRoles)),
  ]),
].map((roles) => ({
  userId: newId(),
  roleIds: [...new Set(roles.flatMap((r) => (r ? [r.id] : [])))].sort(),
}));

// ---------- the workspace ----------

const stubEnv = reportEnv();
let ws: PrintWorkspace;
const app = testApp({ roles: createRoleCache({ ttlMs: 0 }), now: () => 0 });
const owner = () => ws.members.admin;
/** Holds `x_lesser`: manages members, reads the deals without what is secret. */
const lesser = () => ws.members.limited;
/** Holds `x_builder`. */
const builder = () => ws.members.sales;
/** A greater admin beside the owner. */
const greater = () => ws.members.viewer;
/** Whose roles the export cases change. */
const mover = () => ws.mover;

type Headers = Record<string, string>;
interface Answer<T = unknown> {
  status: number;
  data: T & { code?: string; data?: { issues?: unknown } };
}
async function call<T = unknown>(
  m: Member,
  path: string,
  input?: unknown,
  headers: Headers = {},
): Promise<Answer<T>> {
  const res = await app.fetch(
    new Request(`https://${ws.host}/api/rpc/${path.split('.').join('/')}`, {
      method: 'POST',
      headers: {
        origin: `https://${ws.host}`,
        cookie: m.session.cookie,
        'content-type': 'application/json',
        ...headers,
      },
      body: JSON.stringify({ json: input }),
    }),
  );
  const text = await res.text();
  const data = text ? (JSON.parse(text) as { json?: unknown }).json : {};
  return { status: res.status, data: (data ?? {}) as Answer<T>['data'] };
}
const held = (m: Member) => getUserRoleIds(ws.db, m.userId);
const give = (m: Member, roleIds: string[]) => setUserRoles(ws.db, seed, m.userId, roleIds);

/** Applies `ops` to the draft as the workspace's setup; gives the input that publishes it. */
async function drafted(ops: unknown[]): Promise<{ baseVersion: number; expectedRev: number }> {
  const before = await getDraft(ws.db);
  const view = await applyDraftOps(ws.db, seed, {
    expectedRev: before?.rev ?? 0,
    ops: ops as DraftOp[],
  });
  return { baseVersion: view.baseVersion, expectedRev: view.rev };
}
const addOp = ({ id, kind, key, body }: ConfigObject) => ({
  op: 'add',
  object: { id, kind, key, body },
});
async function discard(): Promise<void> {
  const draft = await getDraft(ws.db);
  if (draft?.open) await discardDraft(ws.db, seed, { expectedRev: draft.rev });
}
const systemStore = (userId: string | null = null): RecordStore =>
  createRecordStore({
    db: ws.db,
    schema,
    policy: systemPolicy(),
    actor: { ...seed, userId },
  });
let schema: MemberAccess['schema'];
const memberAccess = (userId: string) =>
  accessFor({
    tenantId: ws.tenantId,
    user: { id: userId },
    features: [],
    db: ws.db,
    actor: { userId, staffId: null, requestId: seed.requestId },
  });

beforeAll(async () => {
  stubEnv();
  ws = await exportWorkspace([...dealObjects]);
  await overrideFeatures(ws.tenantId, {
    builder: true,
    'builder.role_preview': true,
    'access.explain': true,
    'access.tags': true,
    'records.csv': true,
  });
  await toRows(ws.db);
  expect(await storageOf(ws.db)).toBe(2);
  await give(lesser(), [LESSER]);
  await give(builder(), [BUILDER]);
  await give(greater(), [ROLE_IDS.admin]);
  resetLoaderCaches();
  schema = (await memberAccess(owner().userId)).schema;
}, 120_000);
beforeEach(() => stubEnv());
afterEach(async () => {
  vi.unstubAllEnvs();
  if (ws) await discard();
});

const READ_ONLY: Headers = { 'x-config-preview': '1' };
const LIVE: Headers = { 'x-config-preview': 'live' };
const exceeds = (...roleIds: string[]) =>
  roleIds.sort().map((id) => ({ path: `roleIds.${id}`, code: 'exceeds_own_rights' }));

describe('a lesser admin against a greater one', () => {
  // One case per way of asking: the published version, and each preview of a draft that would allow it.
  it.each<[string, Headers]>([
    ['published', {}],
    ['a read-only preview', READ_ONLY],
    ['a live preview', LIVE],
    ['a live preview as the owner', { ...LIVE, 'x-config-preview-roles': ROLE_IDS.admin }],
  ])(
    'cannot strip or raise anybody, in no preview of a draft that would allow it either: %s',
    async (_way, headers) => {
      const WIDE = newId();
      const everything = { read: yes, create: yes, update: yes, delete: yes };
      // The draft gives the lesser admin everything, and there is a role only the draft has.
      await drafted([
        {
          op: 'update',
          id: LESSER,
          body: {
            name: en('x_lesser'),
            grants: { customize: true, manageMembers: true },
            rules: { [DEAL]: everything, [COMPANY]: everything },
          },
        },
        addOp(roleObject(WIDE, 'x_wide', {})),
      ]);
      const before = await Promise.all([greater(), lesser(), mover()].map(held));
      const label = JSON.stringify(headers);
      const refused = async (path: string, input: unknown, issues: unknown) => {
        const res = await call(lesser(), path, input, headers);
        expect([res.status, res.data.data?.issues], `${path} ${label}`).toEqual([422, issues]);
      };
      const admin = exceeds(ROLE_IDS.admin);
      for (const roleIds of [[], [READER]]) {
        await refused('members.setRoles', { userId: greater().userId, roleIds }, admin);
      }
      await refused('members.remove', { userId: greater().userId }, admin);
      // Their own role and another's.
      for (const m of [lesser(), mover()]) {
        const roleIds = [...(await held(m)), ROLE_IDS.admin];
        await refused('members.setRoles', { userId: m.userId, roleIds }, admin);
      }
      await refused(
        'members.invite',
        { email: `${unique('harden')}@example.test`, roleIds: [READER, ROLE_IDS.admin] },
        admin,
      );
      // The role only the draft has is unknown, or, where the preview knows it, not theirs to give.
      const wide = await call(
        lesser(),
        'members.setRoles',
        { userId: lesser().userId, roleIds: [LESSER, WIDE] },
        headers,
      );
      expect(wide.status, label).toBe(422);
      expect(await Promise.all([greater(), lesser(), mover()].map(held))).toEqual(before);
    },
  );

  it('inviting the address of a greater admin again, or of an open invitation, replaces no role', async () => {
    const again = await call(lesser(), 'members.invite', {
      email: greater().email,
      roleIds: [READER],
    });
    expect(again.status, JSON.stringify(again.data)).toBe(422);
    const none = await call(lesser(), 'members.invite', { email: greater().email, roleIds: [] });
    expect(none.status).toBe(422);
    expect(await held(greater())).toEqual([ROLE_IDS.admin]);

    const email = `${unique('invited')}@example.test`;
    const first = await call(owner(), 'members.invite', { email, roleIds: [ROLE_IDS.admin] });
    expect(first.status, JSON.stringify(first.data)).toBe(200);
    const second = await call(lesser(), 'members.invite', { email, roleIds: [READER] });
    expect(second.status, JSON.stringify(second.data)).toBe(422);
    const { data } = await call<{ invitations: { email: string; roleIds: string[] }[] }>(
      owner(),
      'members.list',
    );
    expect(data.invitations.filter((i) => i.email === email).map((i) => i.roleIds)).toEqual([
      [ROLE_IDS.admin],
    ]);
  });
});

describe('a publish cannot widen a role', () => {
  it('by its own body, a tag, a formula, a patch over the template, a restore or a rollback', async () => {
    const own = (more: Record<string, unknown>) => ({
      op: 'update',
      id: BUILDER,
      body: { ...builderBody, ...more },
    });
    const onDeals = (rule: Record<string, unknown>) => own({ rules: { [DEAL]: rule } });
    const without = (key: string) => {
      const { [key]: _gone, ...rest } = dealRules;
      return rest;
    };
    const { tagRules: _tagRules, ...untagged } = builderBody;
    const template = structuredClone(
      effectiveConfig(await loadConfigInput(ws.tenantId)).objects.find(
        (o) => o.id === ROLE_IDS.viewer,
      )?.body as RoleBody,
    );
    const patched = (change: (body: RoleBody & Record<string, unknown>) => void) => {
      const body = structuredClone(template) as RoleBody & Record<string, unknown>;
      change(body);
      return { op: 'update', id: ROLE_IDS.viewer, body };
    };
    const attempts: [string, unknown[], string[]][] = [
      ['the role-level tag rule goes', [{ op: 'update', id: BUILDER, body: untagged }], [BUILDER]],
      ['hidden by tag becomes readonly', [own({ tagRules: { secret: 'readonly' } })], [BUILDER]],
      ['the tag rule of the type goes', [onDeals(without('tags'))], [BUILDER]],
      ['the export rule goes, so it is the read rule', [onDeals(without('actions'))], [BUILDER]],
      ['export for all', [onDeals({ ...dealRules, actions: { export: yes } })], [BUILDER]],
      [
        'export through links',
        [onDeals({ ...dealRules, actions: { export: via(yes, DEAL_COMPANY) } })],
        [BUILDER],
      ],
      [
        'a new named action',
        [onDeals({ ...dealRules, actions: { export: wonOnly, approve: wonOnly } })],
        [BUILDER],
      ],
      ['the secret field loses its tag', [{ op: 'update', id: SECRET, body: secretBody }], []],
      [
        'the secret field gets another tag',
        [{ op: 'update', id: SECRET, body: { ...secretBody, tags: ['public'] } }],
        [],
      ],
      [
        'a role below widened by a patch',
        [
          patched((b) => {
            b.rules = {
              ...b.rules,
              [DEAL]: { ...b.rules[DEAL], delete: yes },
            } as RoleBody['rules'];
          }),
        ],
        [ROLE_IDS.viewer],
      ],
      [
        'a named action added by a patch',
        [
          patched((b) => {
            b.rules = {
              ...b.rules,
              [DEAL]: { ...b.rules[DEAL], actions: { approve: yes } },
            } as RoleBody['rules'];
          }),
        ],
        [ROLE_IDS.viewer],
      ],
      [
        'a grant added by a patch',
        [
          patched((b) => {
            b.grants = { ...b.grants, manageMembers: true };
          }),
        ],
        [ROLE_IDS.viewer],
      ],
    ];
    const versions = async () => (await listVersions(ws.db)).length;
    const before = await versions();
    const publishAs = async (ops: unknown[]) =>
      call(builder(), 'builder.publish', await drafted(ops));
    for (const [name, ops, roleIds] of attempts) {
      const res = await publishAs(ops);
      const issues = (res.data.data?.issues ?? []) as { path: string; code: string }[];
      expect(res.status, `${name} ${JSON.stringify(res.data)}`).toBe(422);
      expect(new Set(issues.map((i) => i.code)), name).toEqual(new Set(['exceeds_own_rights']));
      const paths = issues.map((i) => i.path);
      for (const id of roleIds.length > 0 ? roleIds : [BUILDER, LESSER, READER]) {
        expect(paths, name).toContain(`objects.${id}`);
      }
      if (roleIds.length > 0) expect(paths, name).toEqual([`objects.${roleIds[0]}`]);
      await discard();
    }
    expect(await versions()).toBe(before);

    // The owner narrows the template's role; the builder may neither restore it nor roll back.
    const narrow = patched((b) => {
      b.rules = {} as RoleBody['rules'];
    });
    const ownersPublish = await call(owner(), 'builder.publish', await drafted([narrow]));
    expect(ownersPublish.status, JSON.stringify(ownersPublish.data)).toBe(200);
    const issue = [{ path: `objects.${ROLE_IDS.viewer}`, code: 'exceeds_own_rights' }];
    const restored = await publishAs([{ op: 'restore', id: ROLE_IDS.viewer }]);
    expect([restored.status, restored.data.data?.issues]).toEqual([422, issue]);
    await discard();
    const back = await call(builder(), 'builder.rollback', { toVersion: before });
    expect([back.status, back.data.data?.issues]).toEqual([422, issue]);
    // The control: the same builder publishes a change that opens nothing.
    const fine = await publishAs([onDeals({ ...dealRules, actions: { export: no } })]);
    expect(fine.status, JSON.stringify(fine.data)).toBe(200);
    expect(await versions()).toBe(before + 2);
  }, 60_000);
});

describe('export never gives a record that read refuses', () => {
  const deals: (Deal & { id: string; name: string })[] = [];

  beforeAll(async () => {
    const store = systemStore();
    const company = await store.create(COMPANY, { values: { [COMPANY_NAME]: 'Linked' } });
    for (const [stage, linked] of [
      ['won', true],
      ['won', false],
      ['lead', true],
      ['lead', false],
    ] as const) {
      const name = `${MARK} ${stage} ${linked ? 'linked' : 'alone'}`;
      const made = await store.create(DEAL, {
        values: { [NAME]: name, [STAGE]: stage, ...(linked ? { [DEAL_COMPANY]: company.id } : {}) },
      });
      deals.push({ id: made.id, name, stage, linked });
    }
  });

  // The one that reads nothing stands in a pair below.
  const names = Object.keys(exporters).filter((n) => n !== 'reads nothing, exports all');
  const pairs = [
    ['reads lead, exports nothing', 'reads nothing, exports all'],
    ['reads lead, by the absent rule exports it', 'reads by the company, exports won'],
  ];
  it.each(
    [...names.map((n) => [n]), ...pairs].map((roles) => ({ roles, name: roles.join(' + ') })),
  )(
    '$name: the store, the CSV file, the PDF and the report file agree',
    async ({ roles }) => {
      const parts = roles.map((r) => exporters[r] as (typeof exporters)[string]);
      await give(
        mover(),
        parts.map((p) => p.id),
      );
      resetLoaderCaches();
      const reads = deals.filter((d) => parts.some((p) => p.read(d)));
      const exportable = reads.filter((d) => parts.some((p) => p.out(d)));
      const sorted = (of: { name: string }[]) => of.map((d) => d.name).sort();
      const filter = { v: 1, root: cmp('startsWith', NAME, MARK) };

      const { store } = await memberAccess(mover().userId);
      const listed = async (action?: string) => {
        try {
          const page = await store.list({
            typeId: DEAL,
            filter: filter as never,
            limit: 50,
            ...(action ? { action } : {}),
          });
          return page.rows.map((r) => String(r.values[NAME])).sort();
        } catch (error) {
          expect((error as Error).name).toBe('ForbiddenError');
          return [];
        }
      };
      expect(await listed()).toEqual(sorted(reads));
      expect(await listed('export')).toEqual(sorted(exportable));

      const csv = await call<{ csv: string }>(mover(), 'records.exportCsv', {
        typeId: DEAL,
        filter,
      });
      const rows = csv.status === 200 ? parseCsv(csv.data.csv) : [];
      if (csv.status !== 200) expect([csv.status, exportable]).toEqual([403, []]);
      const text = JSON.stringify(rows);
      expect(
        deals
          .filter((d) => text.includes(d.name))
          .map((d) => d.name)
          .sort(),
      ).toEqual(sorted(exportable));

      // What `print.render` accepts, the job builds; anything else is refused before a file.
      const print = async (deal: (typeof deals)[number]): Promise<string[]> => {
        expect(await store.allows(DEAL, 'export', deal.id).catch(() => false)).toBe(
          exportable.includes(deal),
        );
        const asked = await call(mover(), 'print.render', { pageId: SHEET, recordId: deal.id });
        const build = renderDocumentPdf(ws.db, {
          tenantId: ws.tenantId,
          userId: mover().userId,
          pageId: SHEET,
          recordId: deal.id,
        }).then(
          (made) => made.html.includes(deal.name),
          () => false,
        );
        expect(await build, `${deal.name} ${JSON.stringify(asked.data)}`).toBe(
          asked.status === 200,
        );
        if (asked.status === 200) return [deal.name];
        expect(asked.status, deal.name).toBe(reads.includes(deal) ? 403 : 404);
        return [];
      };
      const printed = (await Promise.all(deals.map(print))).flat();
      await inTenant(ws.tenantId, 'delete from tenant.print_outputs where user_id = $1::uuid', [
        mover().userId,
      ]);
      const report = await requestReport(ws, mover().userId, { pageId: REPORT, format: 'xlsx' });
      const { sheets } = readXlsx((await exportReport(ws.db, { outputId: report.id })).bytes);
      const inReport = sheets
        .flatMap((s) => [...s.rows.keys()].flatMap((r) => rowTexts(s, r)))
        .filter((t) => t.startsWith(MARK))
        .sort();
      expect(inReport).toEqual([...printed].sort());
      // A file is built under the joined rule: links beside another condition give none (§2.13).
      expect(sorted(exportable)).toEqual(expect.arrayContaining(printed));
      if (!parts.some((p) => JSON.stringify(p.deal).includes('"via"'))) {
        expect(inReport).toEqual(sorted(exportable));
      }
    },
    20_000,
  );
});

/** Every string in a JSON value, the names of members included. */
function stringsOf(x: unknown): string[] {
  if (typeof x === 'string') return [x];
  if (typeof x !== 'object' || x === null) return typeof x === 'number' ? [String(x)] : [];
  return Object.entries(x).flatMap(([key, value]) => [key, ...stringsOf(value)]);
}

describe('access.explain and what the asker may not see', () => {
  it('names no hidden field in any member of the answer, whoever is asked about, in no preview', async () => {
    const live = effectiveConfig(await loadConfigInput(ws.tenantId)).objects;
    const allFields = live.filter((o) => o.kind === 'field').map((o) => o.id);
    const { data } = await call<{
      config: { recordTypes: { id: string; fields: { id: string }[] }[] };
    }>(lesser(), 'config.resolved');
    const seen = new Set(data.config.recordTypes.flatMap((t) => t.fields.map((f) => f.id)));
    const hidden = new Set(allFields.filter((id) => !seen.has(id)));
    expect([SECRET, DOUBLE].every((id) => hidden.has(id))).toBe(true);
    // Every role of the member names the hidden fields in another way.
    const LOUD = newId();
    const loud = roleObject(LOUD, 'x_loud', {
      rules: {
        [DEAL]: {
          read: when(cmp('gt', SECRET, SECRET_LIMIT)),
          update: when({ op: 'not', arg: cmp('lt', DOUBLE, SECRET_LIMIT) }),
          fields: { [SECRET]: 'hidden' },
          actions: { export: when(cmp('ne', SECRET, SECRET_LIMIT)), approve: yes },
        },
      },
    });
    await publish(ws.db, seed, await drafted([addOp(loud)]));
    await give(mover(), [LOUD, READER]);
    resetLoaderCaches();
    const deal = await systemStore().create(DEAL, {
      values: { [NAME]: 'Loud', [STAGE]: 'lead', [SECRET]: 42 },
    });
    // The draft takes away what hides the field from the asker, as published it stays hidden.
    await drafted([
      { op: 'update', id: SECRET, body: secretBody },
      {
        op: 'update',
        id: LESSER,
        body: {
          name: en('x_lesser'),
          grants: { manageMembers: true, 'config.edit.roles': true, 'config.publish': true },
          rules: { [DEAL]: { read: yes } },
        },
      },
    ]);
    const asOwner = { ...LIVE, 'x-config-preview-roles': ROLE_IDS.admin };
    let answers = 0;
    for (const headers of [{}, READ_ONLY, LIVE, asOwner]) {
      const recordId = deal.id;
      const ask = (m: Member, more: Record<string, unknown>) =>
        call(lesser(), 'access.explain', { userId: m.userId, typeId: DEAL, ...more }, headers);
      const given = await Promise.all(
        [mover(), owner()].flatMap((m) => [
          ask(m, {}),
          ask(m, { recordId }),
          ask(m, { recordId, fieldId: NAME }),
        ]),
      );
      for (const res of given) {
        expect(res.status, JSON.stringify(res.data)).toBe(200);
        answers += 1;
        const strings = stringsOf(res.data);
        expect(strings.filter((s) => hidden.has(s) || s === String(SECRET_LIMIT))).toEqual([]);
      }
      const named = await Promise.all(
        [SECRET, DOUBLE].map((fieldId) => ask(mover(), { recordId, fieldId })),
      );
      expect(named.map((res) => res.status)).toEqual([404, 404]);
    }
    expect(answers).toBe(24);
    // The control: the owner is told all of it.
    const full = await call(owner(), 'access.explain', { userId: mover().userId, typeId: DEAL });
    expect(stringsOf(full.data)).toEqual(expect.arrayContaining([SECRET, String(SECRET_LIMIT)]));
  }, 30_000);

  it('generated: equal in two worlds that differ only in what the asker may not see, and never wrong', async () => {
    // Published only now: with these roles in it every publish above would take longer.
    await publish(
      ws.db,
      seed,
      await drafted(
        [
          ...jobObjects,
          ...(Object.keys(ASKERS) as AskerName[]).map((name, i) =>
            roleObject(askerRoles[name], `x_asker_${i}`, {
              grants: { manageMembers: true },
              rules: ASKERS[name],
            }),
          ),
          ...generated.map((g) => roleObject(g.id, g.key, g.body)),
        ].map(addOp),
      ),
    );
    // What the publish check never lets through, but an older stored version may hold.
    for (const gone of [F.jobGone, F.clientGone]) {
      await inTenant(
        ws.tenantId,
        `update tenant.config_object_revs set entry = replace(entry::text, $1, $2)::jsonb
         where object_id = any($3::text[]::uuid[])`,
        [gone, newId(), generated.map((g) => g.id)],
      );
    }
    resetLoaderCaches();
    schema = (await memberAccess(owner().userId)).schema;
    const versions = new Map<string, number>();
    const store = systemStore();
    const create = async (
      typeId: string,
      values: Record<string, unknown>,
      id = newId(),
      by: string | null = null,
    ) => {
      const row = await systemStore(by).create(typeId, { id, values } as never);
      versions.set(id, row.version);
      return id;
    };
    const change = async (typeId: string, id: string, values: Record<string, unknown>) => {
      const expectedVersion = versions.get(id) as number;
      const row = await store.update(typeId, id, { expectedVersion, values } as never);
      versions.set(id, row.version);
    };
    const client = (id: string, name: string, state: string) =>
      create(CLIENT, { [F.clientName]: name, [F.clientState]: state, [F.rating]: 1 }, id);
    await client(ids.acme, 'Acme', 'live');
    await client(ids.beta, 'Beta', 'gone');
    await client(ids.unseen, 'Unseen one', 'sealed');
    await client(ids.unseen2, 'Unseen two', 'sealed');
    await create(SITE, { [F.siteName]: 'Main', [F.score]: 1 }, ids.main);
    await create(SITE, { [F.siteName]: 'Side', [F.score]: 1 }, ids.side);

    const group = await saveGroup(ws.db, seed, { key: 'harden', name: en('Harden') });
    const mates = holders.slice(0, HOLDERS / 2).map((h) => h.userId);
    await setGroupMembers(ws.db, seed, group.id, mates);
    for (const h of holders) await setUserRoles(ws.db, seed, h.userId, h.roleIds);
    const askerIds = {} as Record<AskerName, string>;
    for (const name of Object.keys(ASKERS) as AskerName[]) {
      askerIds[name] = newId();
      await setUserRoles(ws.db, seed, askerIds[name], [askerRoles[name]]);
    }
    resetLoaderCaches();

    const job = (state: string, by: string | null, more: Record<string, unknown>) =>
      create(
        JOB,
        { [F.jobName]: state, [F.state]: state, [F.price]: 50, [F.note]: 'loud', ...more },
        newId(),
        by,
      );
    // Two above the others: one the askers see, one they do not.
    const top = await job('open', mates[0] as string, { [F.secret]: 1 });
    const sealed = await job('sealed', null, { [F.secret]: 1 });
    const jobs = [
      await job('open', mates[1] as string, { [F.client]: ids.acme, [F.parent]: sealed }),
      await job('waiting', null, { [F.client]: ids.beta, [F.site]: ids.main, [F.price]: 100 }),
      await job('waiting', mates[2] as string, {
        [F.client]: ids.unseen,
        [F.clients]: [ids.beta, ids.unseen2],
        [F.site]: ids.side,
        [F.parent]: top,
      }),
    ];

    /**
     * Two worlds of `asker`: everything they may not see has another value in the one than in the
     * other, and everything they may see the same. Gives the function that makes one of them.
     */
    const worldsOf = (asker: AskerName) => {
      const either = <V>(a: V, b: V): [V, V] => (rng.chance(0.5) ? [a, b] : [b, a]);
      const number = () => either<number | null>(rng.pick([1, null, 3]), 42);
      const all = asker === 'noClients';
      const word = () => either('hush', 'loud');
      const price = () => either(50, 100);
      const plan: [string, string, Record<string, [unknown, unknown]>][] = [];
      for (const id of [top, ...jobs]) {
        plan.push([JOB, id, { [F.secret]: number(), [F.hiddenSite]: either(ids.main, ids.side) }]);
        if (all) plan.push([JOB, id, { [F.note]: word(), [F.price]: price() }]);
      }
      const above = { [F.secret]: number(), [F.note]: word(), [F.price]: price() };
      plan.push([JOB, sealed, { ...above, [F.client]: either(ids.acme, ids.beta) }]);
      for (const id of [ids.acme, ids.beta, ids.unseen, ids.unseen2]) {
        plan.push([CLIENT, id, { [F.rating]: number() }]);
        if (all) plan.push([CLIENT, id, { [F.clientState]: either('live', 'gone') }]);
        if (all || id === ids.unseen || id === ids.unseen2) {
          plan.push([CLIENT, id, { [F.clientName]: either('Beta', rng.pick(['Acme', 'Other'])) }]);
        }
      }
      for (const id of [ids.main, ids.side]) plan.push([SITE, id, { [F.score]: number() }]);
      return async (world: 0 | 1) => {
        for (const [typeId, id, pairs] of plan) {
          const values = Object.entries(pairs).map(([f, pair]) => [f, pair[world]]);
          await change(typeId, id, Object.fromEntries(values));
        }
      };
    };

    const roleName = new Map(generated.map((g) => [g.id, g.body]));
    const describeRoles = (roleIds: string[]) =>
      JSON.stringify(roleIds.map((id) => [id, roleName.get(id)]));
    const count = { known: 0, unknown: 0, differs: 0, visible: 0 };
    /** All answers of one asker in the world as it is, each checked against the member's store. */
    const answersOf = async (asker: AskerName) => {
      const access = await memberAccess(askerIds[asker]);
      const answers = new Map<string, { text: string; truth: string }>();
      const one = async (h: (typeof holders)[number]) => {
        const member = await memberAccess(h.userId);
        const canRead = await member.store.allows(JOB, 'read');
        for (const recordId of jobs) {
          const e = (await explainAccess({
            tenantId: ws.tenantId,
            db: ws.db,
            features: [],
            requestId: seed.requestId,
            asker: access,
            userId: h.userId,
            typeId: JOB,
            recordId,
          })) as AccessExplanation;
          const where = () => `${asker} ${describeRoles(h.roleIds)} ${JSON.stringify(e.total)}`;
          expect(e, `${asker} reads every job asked about`).not.toBeNull();
          const visible = canRead && (await member.store.get(JOB, recordId)) !== null;
          const truth: boolean[] = [visible];
          const verdicts: (boolean | null)[] = [e.record?.visible as boolean | null];
          for (const a of e.total.actions) {
            truth.push(await member.store.allows(JOB, a.action, recordId));
            verdicts.push(a.holds);
          }
          const known = truth.map((t, i) => (verdicts[i] === null ? null : t));
          expect(verdicts, where()).toEqual(known);
          count.known += verdicts.filter((v) => v !== null).length;
          count.unknown += verdicts.filter((v) => v === null).length;
          if (visible) count.visible += 1;
          // Who sees everything is told everything, but for what a condition on a field no type has
          // breaks: nobody sees that field.
          if (asker === 'everything' && !describeRoles(h.roleIds).includes(F.clientGone)) {
            expect(verdicts, where()).not.toContain(null);
          }
          answers.set(`${h.userId} ${recordId}`, {
            text: JSON.stringify(e),
            truth: JSON.stringify(truth),
          });
        }
      };
      const queue = asker === 'everything' ? holders.slice(0, 5) : [...holders];
      const worker = async () => {
        for (let h = queue.shift(); h; h = queue.shift()) await one(h);
      };
      await Promise.all(Array.from({ length: 6 }, worker));
      return answers;
    };

    const unseenOf: Record<AskerName, string[]> = {
      conditions: [
        ids.unseen,
        ids.unseen2,
        F.rating,
        F.score,
        F.secret,
        F.secretDouble,
        F.hiddenSite,
      ],
      noClients: [
        ids.acme,
        ids.beta,
        ids.unseen,
        ids.unseen2,
        F.score,
        F.rating,
        F.secret,
        F.secretDouble,
        F.hiddenSite,
        F.note,
        F.price,
        F.priceDouble,
      ],
      everything: [],
    };
    for (const asker of ['conditions', 'noClients'] as const) {
      const make = worldsOf(asker);
      await make(0);
      const first = await answersOf(asker);
      await make(1);
      const second = await answersOf(asker);
      for (const h of holders) {
        for (const recordId of jobs) {
          const key = `${h.userId} ${recordId}`;
          const [a, b] = [first.get(key), second.get(key)];
          if (a?.text !== b?.text) {
            expect(JSON.parse(b?.text ?? ''), `${asker} ${describeRoles(h.roleIds)}`).toEqual(
              JSON.parse(a?.text ?? ''),
            );
          }
          if (a?.truth !== b?.truth) count.differs += 1;
          for (const word of [...unseenOf[asker], String(SECRET_LIMIT), String(RATING_LIMIT)]) {
            expect(a?.text.includes(word), `${asker} ${word}`).toBe(false);
          }
        }
      }
    }
    await answersOf('everything');
    // Worth something only when yes, no and "cannot say" came up, and the worlds differ for members.
    expect(count.known).toBeGreaterThan(150);
    expect(count.unknown).toBeGreaterThan(40);
    expect(count.differs).toBeGreaterThan(3);
    expect(count.visible).toBeGreaterThan(15);
  }, 60_000);
});
