// `loadLinkAccess` and `linkChoices` (T20DS02b; permissions.md §5.9; design part 20, 2.19, 2.20):
// each fault and their order, by the roles the creator holds now; what of other types a link reads;
// that nothing of a link's access names a member; what its configuration holds (T20DS04d); what is
// worked out once and never shared between tenants.
import { newId } from '@erp/db/id';
import { covers, type RoleDef } from '@erp/permissions';
import { createRecordStore } from '@erp/records';
import { EXPR_MAX_DEPTH } from '@erp/records/expr';
import { effectivePolicy } from '@erp/records/model';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  creatorCoversLinkRole,
  type LinkAccess,
  type LinkAccessInput,
  type LinkChoicesInput,
  linkChoices,
  loadAccess,
  loaderStats,
  loadLinkAccess,
  loadPortalAccess,
  type PortalAccess,
  resetLoaderCaches,
} from '../../src/server/index.ts';
import { id, publishVersion, purgeTenants, type Tenant, tenantWith } from '../contract/helpers.ts';
import {
  adds,
  type Body,
  docOf,
  en,
  entry,
  everything,
  field,
  LINKED_RECORD,
  page,
  portalRole,
  publishOps,
  recordType,
  ruleAllowsIn,
  updates,
} from './portal-support.ts';

vi.mock('@erp/permissions', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/permissions')>();
  return { ...real, covers: vi.fn(real.covers) };
});

const FEATURES = ['core', 'portal', 'portal.links'];
const [PROJECT, QUOTE, LINE, PRICE, TASK] = [newId(), newId(), newId(), newId(), newId()];
const [PROJECT_NAME, PROJECT_SIZE, QUOTE_TITLE, QUOTE_PROJECT, LINE_TEXT, LINE_QUOTE, PRICE_NAME] =
  [newId(), newId(), newId(), newId(), newId(), newId(), newId()];
const [TASK_TITLE, TASK_PROJECT] = [newId(), newId()];
const reference = (targetTypeId: string) => ({ type: 'reference', targetTypeId, indexed: true });
const schemaObjects = [
  recordType(PROJECT, 'x_project', PROJECT_NAME),
  field(PROJECT_NAME, PROJECT, 'x_name'),
  field(PROJECT_SIZE, PROJECT, 'x_size'),
  recordType(QUOTE, 'x_quote', QUOTE_TITLE),
  field(QUOTE_TITLE, QUOTE, 'x_title'),
  field(QUOTE_PROJECT, QUOTE, 'x_of', reference(PROJECT)),
  recordType(LINE, 'x_line', LINE_TEXT),
  field(LINE_TEXT, LINE, 'x_text'),
  field(LINE_QUOTE, LINE, 'x_quote', reference(QUOTE)),
  recordType(PRICE, 'x_price', PRICE_NAME),
  field(PRICE_NAME, PRICE, 'x_name'),
  recordType(TASK, 'x_task', TASK_TITLE),
  field(TASK_TITLE, TASK, 'x_title'),
  field(TASK_PROJECT, TASK, 'x_project', reference(PROJECT)),
];

const allow = (more: Body = {}) => ({ read: { allow: true, ...more } });
const via = (fieldId: string) => allow({ via: [{ field: fieldId }] });
const when = (root: unknown) => ({ when: { v: 1, root } });
const linked = { read: { allow: true, when: LINKED_RECORD } };
/** The role of design 2.19: the quote itself and its lines. */
const shared: Body = { [QUOTE]: linked, [LINE]: via(LINE_QUOTE) };
const idParam = (name: string, required = false) => ({ name, type: 'id', required });

const [CLERK, MANAGER] = [newId(), newId()];
const all = Object.fromEntries([PROJECT, QUOTE, LINE, PRICE, TASK].map((t) => [t, everything]));
const memberRole = (id: string, key: string, rules: Body, more: Body = {}) =>
  entry(id, 'role', key, { name: en(key), grants: {}, rules, ...more });
const clerk = memberRole(CLERK, 'x_clerk', all);
const noExport = { actions: { export: { allow: false } } };
/** Reads everything and exports no quote. */
const manager = memberRole(MANAGER, 'x_manager', {
  ...all,
  [QUOTE]: { ...everything, ...noExport },
});

const SHARED = newId();
const PAGE = newId();
const sharedRole = portalRole(SHARED, 'x_shared', shared, { homePageId: PAGE });
const pageOf = (id: string, key: string, roles: string[], params: unknown[]) =>
  page(id, key, { roles, params });
const sharedPage = pageOf(PAGE, 'x_shared_page', [SHARED], [idParam('quote', true)]);

const RECORD = newId();
const LINK = newId();
let t: Tenant;

type Given = Partial<Omit<LinkAccessInput, 'link'>> & { link?: Partial<LinkAccessInput['link']> };
const load = ({ link, ...more }: Given = {}): Promise<LinkAccess> =>
  loadLinkAccess({
    tenantId: t.tenantId,
    features: FEATURES,
    creatorRoleIds: [CLERK],
    ruleAllows: ruleAllowsIn(more.tenantId ?? t.tenantId),
    ...more,
    link: { id: LINK, typeId: QUOTE, recordId: RECORD, roleId: SHARED, ...link },
  });
const opened = async (given?: Given) => {
  const answer = await load(given);
  if (!answer.ok) throw new Error(`the link does not open: ${answer.fault}`);
  return answer;
};
/** The fault, or `open`. */
const faultOf = async (given?: Given) => {
  const answer = await load(given);
  return answer.ok ? 'open' : answer.fault;
};
const choices = (more: Partial<LinkChoicesInput> = {}) =>
  linkChoices({
    tenantId: t.tenantId,
    features: FEATURES,
    typeId: QUOTE,
    recordId: RECORD,
    creatorRoleIds: [CLERK],
    ruleAllows: ruleAllowsIn(more.tenantId ?? t.tenantId),
    reads: async () => true,
    ...more,
  });
const tenantOf = (...objects: unknown[]) => tenantWith(docOf(...objects), []);
const fieldsOf = (config: PortalAccess['config'], typeId: string) =>
  (config.recordTypes.find((x) => x.id === typeId)?.fields ?? []).map((f) => f.id);

beforeAll(async () => {
  resetLoaderCaches();
  t = await tenantOf(...schemaObjects, clerk, manager, sharedRole, sharedPage);
});
beforeEach(() => {
  resetLoaderCaches();
  vi.mocked(covers).mockClear();
});
afterAll(async () => {
  resetLoaderCaches();
  await purgeTenants();
});

describe('a link that opens', () => {
  it('has the read-only policy of its record and what is tied to it, its page and its parameter', async () => {
    const answer = await opened();
    expect(answer).toMatchObject({ pageId: PAGE, paramName: 'quote', shownTypeIds: [LINE] });
    expect(answer.leftOutTypeIds).toEqual([]);
    const { policy, config, version } = answer.access;
    expect(version).toBe(1);
    expect(Object.keys(policy.types).sort()).toEqual([QUOTE, LINE].sort());
    for (const type of Object.values(policy.types)) {
      expect([type.create, type.update, type.delete]).toEqual(Array(3).fill({ allow: false }));
    }
    expect(JSON.stringify(policy.types[QUOTE]?.read)).toContain(RECORD);
    expect(config.recordTypes.map((x) => x.id).sort()).toEqual([QUOTE, LINE].sort());
    expect(config.pages.map((p) => p.id)).toEqual([PAGE]);
    for (const id of [LINK, RECORD]) expect(JSON.stringify(config)).not.toContain(id);
  });

  it('shows through a store its record and its lines, no other', async () => {
    const access = await loadAccess({
      tenantId: t.tenantId,
      user: { id: newId() },
      features: FEATURES,
      roles: { get: async () => [CLERK], clear: () => undefined },
    });
    const store = (policy: PortalAccess['policy'], userId: string) =>
      createRecordStore({
        db: t.db,
        schema: access.schema,
        policy,
        actor: { userId, staffId: null, requestId: 'portal-link-test' },
        actorOrgUnitId: null,
      });
    const office = store(access.policy, newId());
    const quotes: string[] = [];
    for (const title of ['One', 'Two']) {
      const { id } = await office.create(QUOTE, { values: { [QUOTE_TITLE]: title } });
      await office.create(LINE, { values: { [LINE_TEXT]: `${title} line`, [LINE_QUOTE]: id } });
      quotes.push(id);
    }
    const [one, two] = quotes as [string, string];
    const link = store((await opened({ link: { recordId: one } })).access.policy, LINK);
    const seen = async (typeId: string, label: string) =>
      (await link.list({ typeId })).rows.map((r) => r.values[label]);
    expect(await seen(QUOTE, QUOTE_TITLE)).toEqual(['One']);
    expect(await seen(LINE, LINE_TEXT)).toEqual(['One line']);
    expect(await link.get(QUOTE, two)).toBeNull();
  });
});

describe('the faults', () => {
  it('not_portal_role: unknown, of a member, of no tenant with a version; no attempt at the rest', async () => {
    expect(await faultOf({ link: { roleId: newId() } })).toBe('not_portal_role');
    expect(await faultOf({ link: { roleId: CLERK } })).toBe('not_portal_role');
    const bare = await tenantWith(null);
    expect(await faultOf({ tenantId: bare.tenantId })).toBe('not_portal_role');
    expect(await choices({ tenantId: bare.tenantId })).toEqual({ roles: [], unusable: [] });
  });

  it('role_cannot_read: a type without a rule, one not published, a record id that is none', async () => {
    expect(await faultOf({ link: { typeId: PROJECT } })).toBe('role_cannot_read');
    expect(await faultOf({ link: { typeId: newId() } })).toBe('role_cannot_read');
    expect(await faultOf({ link: { typeId: '__proto__' } })).toBe('role_cannot_read');
    expect(await faultOf({ link: { recordId: 'x' } })).toBe('role_cannot_read');
  });

  it('role_cannot_read: a condition that is too deep once the record is joined to it', async () => {
    // As deep as a condition may be: it stands for a portal user and not for a link.
    let root: unknown = { op: 'empty', arg: { field: QUOTE_TITLE } };
    for (let depth = 1; depth < EXPR_MAX_DEPTH; depth += 1) root = { op: 'and', args: [root] };
    const deep = portalRole(SHARED, 'x_shared', { ...shared, [QUOTE]: allow(when(root)) });
    const { tenantId } = await tenantOf(...schemaObjects, clerk, deep, sharedPage);
    const portalUser = { id: LINK, recordId: RECORD, roleIds: [SHARED] };
    const person = await loadPortalAccess({ tenantId, portalUser, features: FEATURES });
    expect(person.policy.types[QUOTE]?.read.allow).toBe(true);
    expect(await faultOf({ tenantId, link: { pageId: PAGE } })).toBe('role_cannot_read');
  });

  it('exceeds_own_rights: a creator demoted, without roles, or with ids that are no member role', async () => {
    expect(await faultOf()).toBe('open');
    for (const creatorRoleIds of [[], [newId()], [SHARED], [MANAGER]]) {
      expect(await faultOf({ creatorRoleIds })).toBe('exceeds_own_rights');
    }
    expect(await faultOf({ creatorRoleIds: [MANAGER, CLERK] })).toBe('open');
  });

  it('exceeds_own_rights: no role covers nothing, not even a role that allows nothing', async () => {
    const answer = await choices({ creatorRoleIds: [] });
    expect(answer.unusable.map((r) => r.fault)).toEqual(['exceeds_own_rights']);
    const nothing = { id: SHARED, grants: {}, rules: { [QUOTE]: {} } } as unknown as RoleDef;
    expect(covers([], nothing, { linked: true }).ok).toBe(true);
    expect(creatorCoversLinkRole([], nothing, QUOTE, () => ({ types: [] }))).toBe(false);
  });

  it('a creator without export covers no link role, also one that refuses export itself', async () => {
    const SILENT = newId();
    const refusing = { ...shared, [QUOTE]: { ...linked, ...noExport } };
    const silent = portalRole(SILENT, 'x_silent', refusing, { homePageId: PAGE });
    const { tenantId } = await tenantOf(
      ...schemaObjects,
      clerk,
      manager,
      sharedRole,
      silent,
      pageOf(PAGE, 'x_shared_page', [SHARED, SILENT], [idParam('quote', true)]),
    );
    for (const roleId of [SHARED, SILENT]) {
      const given = { tenantId, link: { roleId } };
      expect(await faultOf(given)).toBe('open');
      expect(await faultOf({ ...given, creatorRoleIds: [MANAGER] })).toBe('exceeds_own_rights');
    }
    // The premise: `covers` alone lets the role that refuses `export` pass.
    const role = { id: SILENT, grants: {}, rules: refusing } as never;
    expect(covers([manager.body as never], role, { linked: true }).ok).toBe(true);
  });

  it('exceeds_own_rights: a condition on a field hidden from the creator, by their role or with it', async () => {
    // Whether a link opens would tell them what the field holds. The second field starts as a copy of
    // the first, so the store hides it with the first (permissions.md §3.10).
    const COPY = newId();
    const BLIND = newId();
    const hiding = { fields: { [QUOTE_TITLE]: 'hidden' } };
    const conditionOn = (fieldId: string) =>
      when({ op: 'eq', left: { field: fieldId }, right: { value: fieldId } });
    for (const fieldId of [QUOTE_TITLE, COPY, QUOTE_PROJECT]) {
      const rules = { [QUOTE]: { ...allow(conditionOn(fieldId)), fields: { ...hiding.fields } } };
      const { tenantId } = await tenantOf(
        ...schemaObjects,
        field(COPY, QUOTE, 'x_copy', { defaultValue: { formula: 'x_title' } }),
        clerk,
        memberRole(BLIND, 'x_blind', { ...all, [QUOTE]: { ...everything, ...hiding } }),
        portalRole(SHARED, 'x_shared', rules, { homePageId: PAGE }),
        sharedPage,
      );
      expect(await faultOf({ tenantId })).toBe('open');
      expect(await faultOf({ tenantId, creatorRoleIds: [BLIND] })).toBe(
        fieldId === QUOTE_PROJECT ? 'open' : 'exceeds_own_rights',
      );
    }
  });

  it('a rule the creator holds only in the same words is exceeds_own_rights', async () => {
    const OWNER = newId();
    const words = {
      [QUOTE]: allow(when({ op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } })),
    };
    const { tenantId } = await tenantOf(
      ...schemaObjects,
      clerk,
      memberRole(OWNER, 'x_owner', words),
      portalRole(SHARED, 'x_shared', words, { homePageId: PAGE }),
      sharedPage,
    );
    expect(await faultOf({ tenantId, creatorRoleIds: [OWNER] })).toBe('exceeds_own_rights');
    expect(await faultOf({ tenantId })).toBe('open');
  });

  it('unknown_page and page_has_no_record_param; the parameter is the one named, else the first required', async () => {
    const [PLAIN, TWO, OTHERS] = [newId(), newId(), newId()];
    const two = [{ name: 'note', type: 'text' }, idParam('first'), idParam('second', true)];
    const { tenantId } = await tenantOf(
      ...schemaObjects,
      clerk,
      portalRole(SHARED, 'x_shared', shared),
      pageOf(PAGE, 'x_shared_page', [SHARED], [idParam('one'), idParam('other')]),
      pageOf(PLAIN, 'x_plain', [SHARED], [{ name: 'note', type: 'text', required: true }]),
      pageOf(TWO, 'x_two', [SHARED], two),
      pageOf(OTHERS, 'x_others', [CLERK], two),
    );
    const at = (pageId?: string, paramName?: string) =>
      load({ tenantId, link: { pageId, paramName } });
    const fault = (answer: LinkAccess) => (answer.ok ? answer.paramName : answer.fault);
    // No home page, a page of another role, one that is none.
    for (const pageId of [undefined, OTHERS, newId()]) {
      expect(fault(await at(pageId))).toBe('unknown_page');
    }
    expect(fault(await at(PLAIN))).toBe('page_has_no_record_param');
    expect(fault(await at(PAGE))).toBe('one');
    expect(fault(await at(PAGE, 'other'))).toBe('other');
    expect(fault(await at(TWO))).toBe('second');
    expect(fault(await at(TWO, 'first'))).toBe('first');
    // A parameter that is gone, or of another type, is never replaced by another one.
    for (const name of ['gone', 'note']) {
      expect(fault(await at(TWO, name))).toBe('page_has_no_record_param');
    }
  });

  it('come in their order', async () => {
    const pageId = newId();
    const link = { roleId: newId(), typeId: PROJECT, pageId };
    const creatorRoleIds: string[] = [];
    expect(await faultOf({ creatorRoleIds, link })).toBe('not_portal_role');
    expect(await faultOf({ creatorRoleIds, link: { ...link, roleId: SHARED } })).toBe(
      'role_cannot_read',
    );
    expect(await faultOf({ creatorRoleIds, link: { pageId } })).toBe('exceeds_own_rights');
    expect(await faultOf({ link: { pageId, paramName: 'gone' } })).toBe('unknown_page');
    expect(await faultOf({ link: { paramName: 'gone' } })).toBe('page_has_no_record_param');
  });
});

describe('a publish', () => {
  const own = () => tenantOf(...schemaObjects, clerk, manager, sharedRole, sharedPage);
  const remove = (id: string) => ({ op: 'remove', id }) as never;

  it('that takes the page, its role or its parameter closes the link, and one that gives it back opens it', async () => {
    const { ...tenant } = await own();
    const { tenantId } = tenant;
    const stored = { tenantId, link: { pageId: PAGE, paramName: 'quote' } };
    expect(await faultOf(stored)).toBe('open');
    const body = (roles: string[], params: unknown[]) => ({ ...sharedPage.body, roles, params });
    await publishOps(tenant, updates(PAGE, body([CLERK], [idParam('quote', true)])));
    expect(await faultOf(stored)).toBe('unknown_page');
    await publishOps(tenant, updates(PAGE, body([SHARED], [idParam('other', true)])));
    expect(await faultOf(stored)).toBe('page_has_no_record_param');
    await publishOps(tenant, updates(PAGE, body([SHARED], [idParam('quote')])));
    expect(await faultOf(stored)).toBe('open');
    const { homePageId: _home, ...homeless } = sharedRole.body;
    await publishOps(tenant, updates(SHARED, homeless), remove(PAGE));
    expect(await faultOf(stored)).toBe('unknown_page');
  });

  it('that takes the role, or makes it one of members, closes the link', async () => {
    const tenant = await own();
    const { tenantId } = tenant;
    await publishOps(tenant, updates(PAGE, { ...sharedPage.body, roles: [CLERK] }));
    await publishOps(tenant, remove(SHARED));
    expect(await faultOf({ tenantId })).toBe('not_portal_role');
    // The audience of a published role never changes, so the id comes back as a new object.
    await publishOps(tenant, adds(memberRole(SHARED, 'x_shared_again', all)));
    expect(await faultOf({ tenantId })).toBe('not_portal_role');
  });

  it('that widens the role widens no link', async () => {
    const tenant = await own();
    const { tenantId } = tenant;
    const before = await opened({ tenantId });
    const wide = { ...sharedRole.body, rules: { ...all, [QUOTE]: allow(), [LINE]: allow() } };
    await publishOps(tenant, updates(SHARED, wide));
    const after = await opened({ tenantId });
    expect(after.access.version).toBe(before.access.version + 1);
    expect(after.shownTypeIds).toEqual([]);
    expect(after.leftOutTypeIds).toEqual([PROJECT, LINE, PRICE, TASK].sort());
    expect(after.access.config.recordTypes.map((x) => x.id)).toEqual([QUOTE]);
    const read = after.access.policy.types[QUOTE]?.read;
    expect(read).toEqual({
      allow: true,
      when: { v: 1, root: { op: 'eq', left: { field: 'id' }, right: { value: RECORD } } },
    });
  });
});

describe('a rule the store refuses for the role stays refused for a link', () => {
  // The store refuses a rule over 20,000 parameters whole (records.md; `ACCESS_PARAMS_MAX`). A link
  // leaves out the branch to a type that is not tied, which makes the rule smaller: without a look at
  // the rule as it was, the rest of it would allow. The third way (C) is in portal-restrict.test.ts of
  // `@erp/permissions`: one role gives every branch the same condition, so no configuration has it.
  const [TASK_QUOTE, QUOTE_PRICE, PRICE_FOR] = [newId(), newId(), newId()];
  /** One of so many sizes, each a parameter. */
  const sizes = (count: number) => ({
    op: 'or',
    args: Array.from({ length: count / 200 }, (_, n) => ({
      op: 'in',
      left: { field: PROJECT_SIZE },
      right: Array.from({ length: 200 }, (_, i) => ({ value: `size ${n * 200 + i}` })),
    })),
  });
  const branches = (...fields: string[]) => ({
    allow: true,
    via: fields.map((fieldId) => ({ field: fieldId })),
  });
  const ofRecord = (fieldId: string) =>
    allow(when({ op: 'eq', left: { field: fieldId }, right: { var: 'user.portalRecord' } }));
  const objects = [
    ...schemaObjects,
    field(TASK_QUOTE, TASK, 'x_quote', reference(QUOTE)),
    field(QUOTE_PRICE, QUOTE, 'x_price', reference(PRICE)),
    field(PRICE_FOR, PRICE, 'x_for'),
    clerk,
    sharedPage,
  ];
  /** The access of a portal user and of a link through one role, and whether the store takes a rule. */
  const through = async (rules: Body) => {
    const role = portalRole(SHARED, 'x_shared', rules, { homePageId: PAGE });
    const { tenantId, db } = await tenantOf(...objects, role);
    const portalUser = { id: LINK, recordId: RECORD, roleIds: [SHARED] };
    const person = await loadPortalAccess({ tenantId, portalUser, features: FEATURES });
    const actor = { userId: LINK, staffId: null, requestId: 'portal-link-test' };
    const { schema } = person;
    // Without a record the store says whether the compiled condition allows, and asks no row.
    const takes = (policy: PortalAccess['policy'], typeId: string, action: string) =>
      createRecordStore({ db, schema, policy, actor, actorOrgUnitId: null }).allows(typeId, action);
    return { person, link: await load({ tenantId }), takes };
  };

  it.each([
    [
      'A: another type, beside a branch to an untied type',
      TASK,
      (count: number) => ({
        [QUOTE]: linked,
        [PROJECT]: allow(when(sizes(count))),
        [TASK]: { read: branches(TASK_QUOTE, TASK_PROJECT) },
      }),
    ],
    [
      'B: the linked type, beside a branch to an untied type',
      QUOTE,
      (count: number) => ({
        [PRICE]: ofRecord(PRICE_FOR),
        [PROJECT]: allow(when(sizes(count))),
        [QUOTE]: { read: branches(QUOTE_PRICE, QUOTE_PROJECT) },
      }),
    ],
  ])('%s', async (_, typeId, rules) => {
    const seen = async (count: number) => {
      const { person, link, takes } = await through(rules(count));
      // The policy allows it either way: only the compiled condition tells.
      expect(person.policy.types[typeId]?.read.allow).toBe(true);
      return {
        person: await takes(person.policy, typeId, 'read'),
        link: link.ok && (await takes(link.access.policy, typeId, 'read')),
        told: link.ok && link.access.config.recordTypes.some((x) => x.id === typeId),
      };
    };
    expect(await seen(20_000)).toEqual({ person: false, link: false, told: false });
    // The control: the same rule within the bound.
    expect(await seen(200)).toEqual({ person: true, link: true, told: true });
  });

  it('a rule at the very bound is over it once the record is joined, and then opens nothing', async () => {
    // The other way round (review of T20DS05): 20,000 parameters are within the store's bound, and
    // the record joined to the rule is one more. The store then refuses the link's rule whole, so
    // the link reads nothing where the role's portal users read; it never reads more than they do.
    const titles = (count: number) => ({
      op: 'or',
      args: Array.from({ length: Math.ceil(count / 200) }, (_, n) => ({
        op: 'in',
        left: { field: QUOTE_TITLE },
        right: Array.from({ length: Math.min(200, count - n * 200) }, (_, i) => ({
          value: `title ${n * 200 + i}`,
        })),
      })),
    });
    const seen = async (count: number) => {
      const { person, link, takes } = await through({ [QUOTE]: allow(when(titles(count))) });
      if (!link.ok) throw new Error(link.fault);
      return [
        await takes(person.policy, QUOTE, 'read'),
        await takes(link.access.policy, QUOTE, 'read'),
      ];
    };
    expect(await seen(20_000)).toEqual([true, false]);
    // The control: one parameter fewer, and both are within the bound.
    expect(await seen(19_999)).toEqual([true, true]);
  });

  it('a named action is judged by its own rule, and read stays', async () => {
    const seen = async (count: number) => {
      const { link, takes } = await through({
        [PRICE]: ofRecord(PRICE_FOR),
        [PROJECT]: allow(when(sizes(count))),
        [QUOTE]: { ...linked, actions: { export: branches(QUOTE_PRICE, QUOTE_PROJECT) } },
      });
      if (!link.ok) throw new Error(link.fault);
      const { policy } = link.access;
      return [await takes(policy, QUOTE, 'read'), await takes(policy, QUOTE, 'export')];
    };
    expect(await seen(20_000)).toEqual([true, false]);
    expect(await seen(200)).toEqual([true, true]);
  });
});

describe('what cannot be reached', () => {
  const inProject = { op: 'eq', left: { field: PROJECT_SIZE }, right: { value: 'large' } };
  const never = { op: 'or', args: [] };

  it('a type reached only through an untied type is closed, and as the linked type is role_cannot_read', async () => {
    const pages = [sharedPage];
    const roleWith = (rules: Body) =>
      portalRole(SHARED, 'x_shared', { ...shared, ...rules }, { homePageId: PAGE });
    const inTenant = async (rules: Body) =>
      (await tenantOf(...schemaObjects, clerk, roleWith(rules), ...pages)).tenantId;

    // A task is read through a project, which is read by a condition of its own.
    const task = await inTenant({ [PROJECT]: allow(when(inProject)), [TASK]: via(TASK_PROJECT) });
    const answer = await opened({ tenantId: task });
    expect(answer.shownTypeIds).toEqual([LINE]);
    expect(answer.leftOutTypeIds).toEqual([PROJECT, TASK].sort());
    expect(answer.access.policy.types[TASK]?.read).toEqual({ allow: false });
    expect(answer.access.config.recordTypes.map((x) => x.id).sort()).toEqual([QUOTE, LINE].sort());
    for (const id of [PROJECT_NAME, TASK, TASK_TITLE]) {
      expect(JSON.stringify(answer.access.config)).not.toContain(id);
    }

    // The quote itself through such a project.
    const throughProject = { via: [{ field: QUOTE_PROJECT }] };
    const untied = await inTenant({
      [PROJECT]: allow(when(inProject)),
      [QUOTE]: allow(throughProject),
    });
    expect(await faultOf({ tenantId: untied })).toBe('role_cannot_read');

    // Through a type that is tied, by a branch whose own condition is false as written.
    const tied = allow(
      when({ op: 'eq', left: { field: PROJECT_SIZE }, right: { var: 'user.portalRecord' } }),
    );
    for (const [own, fault] of [
      [{}, 'open'],
      [when(never), 'role_cannot_read'],
    ] as const) {
      const tenantId = await inTenant({
        [PROJECT]: tied,
        [QUOTE]: allow({ ...throughProject, ...own }),
        [TASK]: allow({ via: [{ field: TASK_PROJECT }], ...own }),
      });
      expect(await faultOf({ tenantId })).toBe(fault);
      if (fault === 'open') {
        // The quote admits no row by itself, so nothing is read through it.
        expect((await opened({ tenantId })).shownTypeIds).toEqual([PROJECT, TASK].sort());
      } else {
        const through = await opened({ tenantId, link: { typeId: PROJECT } });
        expect(through.shownTypeIds).toEqual([]);
        expect(through.leftOutTypeIds).toEqual([QUOTE, LINE, TASK].sort());
      }
    }
  });

  it('a branch that asks to update the record it leads to opens nothing: a link updates nothing', async () => {
    const lines = (action?: string) => ({
      read: {
        allow: true,
        via: [{ field: LINE_QUOTE, ...(action === undefined ? {} : { action }) }],
      },
    });
    const answers = async (action?: string) => {
      const role = portalRole(
        SHARED,
        'x_shared',
        { [QUOTE]: { ...linked, update: linked.read }, [LINE]: lines(action) },
        { homePageId: PAGE },
      );
      const { tenantId } = await tenantOf(...schemaObjects, clerk, role, sharedPage);
      // The premise: a portal user of the role reads such lines, for they may update the quote.
      const portalUser = { id: LINK, recordId: RECORD, roleIds: [SHARED] };
      const person = await loadPortalAccess({ tenantId, portalUser, features: FEATURES });
      expect(person.policy.types[LINE]?.read).toMatchObject({ allow: true });
      const { shownTypeIds, leftOutTypeIds, access } = await opened({ tenantId });
      return { shownTypeIds, leftOutTypeIds, told: access.config.recordTypes.map((x) => x.id) };
    };
    expect(await answers('update')).toEqual({
      shownTypeIds: [],
      leftOutTypeIds: [LINE],
      told: [QUOTE],
    });
    for (const action of [undefined, 'read']) {
      expect(await answers(action)).toMatchObject({ shownTypeIds: [LINE], leftOutTypeIds: [] });
    }
  });

  it('a read that is false as written opens nothing, nor what is read through it', async () => {
    const nested = { op: 'and', args: [inProject, { op: 'or', args: [never, never] }] };
    const { tenantId } = await tenantOf(
      ...schemaObjects,
      clerk,
      portalRole(
        SHARED,
        'x_shared',
        { ...shared, [PROJECT]: allow(when(nested)), [TASK]: via(TASK_PROJECT) },
        { homePageId: PAGE },
      ),
      sharedPage,
    );
    expect(await opened({ tenantId })).toMatchObject({
      shownTypeIds: [LINE],
      leftOutTypeIds: [PROJECT, TASK].sort(),
    });
    expect(await faultOf({ tenantId, link: { typeId: PROJECT } })).toBe('role_cannot_read');
    // Two steps from the quote: the store follows one, so a type read through the lines is closed.
    const [NOTE, NOTE_TEXT, NOTE_LINE] = [newId(), newId(), newId()];
    const second = await tenantOf(
      ...schemaObjects,
      recordType(NOTE, 'x_note', NOTE_TEXT),
      field(NOTE_TEXT, NOTE, 'x_text'),
      field(NOTE_LINE, NOTE, 'x_line', reference(LINE)),
      memberRole(CLERK, 'x_clerk', { ...all, [NOTE]: everything }),
      portalRole(SHARED, 'x_shared', { ...shared, [NOTE]: via(NOTE_LINE) }, { homePageId: PAGE }),
      sharedPage,
    );
    expect(await opened({ tenantId: second.tenantId })).toMatchObject({
      shownTypeIds: [LINE],
      leftOutTypeIds: [NOTE],
    });
  });
});

describe('what names a member', () => {
  const extra = (typeId: string, key: string, more: Body = {}) =>
    field(newId(), typeId, key, { order: 5, ...more });
  const computed = (typeId: string, key: string, formula: string, more: Body = {}) =>
    extra(typeId, key, { computed: { formula, ...more } });
  const preset = (typeId: string, key: string, formula: string, more: Body = {}) =>
    extra(typeId, key, { defaultValue: { formula }, ...more });
  const ids = (list: { id: string }[]) => list.map((f) => f.id);

  /** The link hides `hidden` and shows `stay`, in its policy as the store has it and drawn. */
  async function hides(hidden: ReturnType<typeof extra>[], stay: ReturnType<typeof extra>[]) {
    const { tenantId } = await tenantOf(
      ...schemaObjects,
      ...hidden,
      ...stay,
      clerk,
      sharedRole,
      sharedPage,
    );
    const { access } = await opened({ tenantId });
    const effective = effectivePolicy(access.policy, access.schema);
    const drawn = [...fieldsOf(access.config, QUOTE), ...fieldsOf(access.config, LINE)];
    const gone = Object.values(effective.types).flatMap((type) => type.hidden);
    for (const { id, key } of hidden) {
      expect(gone, key).toContain(id);
      expect(JSON.stringify(access.config), key).not.toContain(id);
    }
    for (const { id, key } of stay) {
      expect(gone, key).not.toContain(id);
      expect(drawn, key).toContain(id);
    }
    return { tenantId, access };
  }

  it("fields that name members are in no link's configuration, nor computed fields that read them", async () => {
    const seller = extra(QUOTE, 'x_seller', { type: 'user' });
    const unit = extra(QUOTE, 'x_unit', { type: 'orgUnit' });
    const hidden = [
      seller,
      unit,
      computed(QUOTE, 'x_seller_text', 'TEXT(x_seller)'),
      computed(QUOTE, 'x_seller_long', '"by " & x_seller_text'),
      computed(LINE, 'x_line_seller', 'TEXT(x_quote.x_seller)'),
    ];
    const { tenantId } = await hides(hidden, [computed(QUOTE, 'x_big', 'UPPER(x_title)')]);
    // A portal user with the same role is told of all of them, as before.
    const portalUser = { id: newId(), recordId: RECORD, roleIds: [SHARED] };
    const person = await loadPortalAccess({ tenantId, portalUser, features: FEATURES });
    const told = [...fieldsOf(person.config, QUOTE), ...fieldsOf(person.config, LINE)];
    expect(told).toEqual(expect.arrayContaining(ids(hidden)));
  });

  it('a computed field that names owner, created_by or updated_by is hidden from a link', async () => {
    const own = computed(QUOTE, 'x_owner_text', 'TEXT(owner)');
    const stay = [
      computed(QUOTE, 'x_title_text', 'x_title & "owner created_by CURRENT_USER()"'),
      computed(QUOTE, 'x_made', 'TEXT(created_at)'),
      computed(LINE, 'x_of_quote', 'x_quote.x_title'),
      computed(QUOTE, 'x_lines', 'COUNT(x_line)', {}),
    ].map((f) => (f.key === 'x_lines' ? { ...f, body: { ...f.body, type: 'number' } } : f));
    const count = computed(QUOTE, 'x_owned', 'COUNT(x_line WHERE owner = CURRENT_USER())');
    const hidden = [
      own,
      computed(QUOTE, 'x_by', '"by " & created_by'),
      computed(QUOTE, 'x_changed', 'TEXT(updated_by)'),
      computed(QUOTE, 'x_me', 'TEXT(CURRENT_USER())'),
      computed(LINE, 'x_quote_owner', 'TEXT(x_quote.owner)'),
      computed(LINE, 'x_kept_owner', 'TEXT(x_quote.owner)', { stored: true }),
      { ...count, body: { ...count.body, type: 'number' } },
      computed(QUOTE, 'x_reads_it', 'UPPER(x_owner_text)'),
      computed(LINE, 'x_reads_it_far', 'x_quote.x_owner_text'),
    ];
    await hides(hidden, stay);
  });

  it("a field whose default gives a member's id is hidden from a link", async () => {
    const seller = extra(QUOTE, 'x_seller', { type: 'user' });
    const maker = preset(QUOTE, 'x_maker', 'TEXT(created_by)');
    await hides(
      [
        seller,
        maker,
        preset(QUOTE, 'x_me', 'TEXT(CURRENT_USER())'),
        preset(QUOTE, 'x_sold_by', 'TEXT(x_seller)'),
        computed(QUOTE, 'x_maker_text', '"by " & x_maker'),
        // What a person's form sends for the first is copied by the second.
        preset(QUOTE, 'x_copy', 'x_maker'),
      ],
      [
        preset(QUOTE, 'x_words', '"CURRENT_USER()"'),
        preset(QUOTE, 'x_today', 'TODAY()', { type: 'date' }),
        preset(QUOTE, 'x_named', 'x_title'),
      ],
    );
  });

  it('a member field with the key of a system name does not pass for that name', async () => {
    // Only a template can give a field such a key. Its rows are the same in every run.
    const [TEMPLATE, VISIT, VISIT_NAME, VISIT_BY] = [
      id('a0f1'),
      id('f101'),
      id('f102'),
      id('f103'),
    ];
    await publishVersion(
      TEMPLATE,
      1,
      docOf(
        recordType(VISIT, 'visit', VISIT_NAME),
        field(VISIT_NAME, VISIT, 'name'),
        field(VISIT_BY, VISIT, 'created_at', { type: 'user' }),
      ),
    );
    // Without that field the name is the time the record was made, which names nobody.
    const shadowed = preset(VISIT, 'x_shadowed', 'TEXT(created_at)');
    const { tenantId } = await tenantWith(
      docOf(
        shadowed,
        memberRole(CLERK, 'x_clerk', { [VISIT]: everything }),
        portalRole(SHARED, 'x_shared', { [VISIT]: linked }, { homePageId: PAGE }),
        sharedPage,
      ),
      [{ templateId: TEMPLATE, version: 1 }],
    );
    const { access } = await opened({ tenantId, link: { typeId: VISIT } });
    expect(fieldsOf(access.config, VISIT)).toEqual([VISIT_NAME]);
  });

  it('the fields hidden for members are the same whichever role is asked first', async () => {
    const NARROW = newId();
    const seller = extra(QUOTE, 'x_seller', { type: 'user' });
    const title = computed(QUOTE, 'x_title_text', 'UPPER(x_title)');
    const maker = preset(QUOTE, 'x_maker', 'TEXT(created_by)');
    // Hides the title itself: what reads the title is then hidden for it, and for nobody else.
    const narrow = {
      ...shared,
      [QUOTE]: { ...linked, fields: { [QUOTE_TITLE]: 'hidden' } },
    };
    const { tenantId } = await tenantOf(
      ...schemaObjects,
      seller,
      title,
      maker,
      clerk,
      sharedRole,
      portalRole(NARROW, 'x_narrow', narrow, { homePageId: PAGE }),
      pageOf(PAGE, 'x_shared_page', [SHARED, NARROW], [idParam('quote', true)]),
    );
    const hiddenBy = async (roleId: string) => {
      const { access } = await opened({ tenantId, link: { roleId } });
      return [...(access.policy.types[QUOTE]?.hidden ?? [])].sort();
    };
    for (const order of [
      [SHARED, NARROW],
      [NARROW, SHARED],
    ]) {
      resetLoaderCaches();
      const seen = new Map<string, string[]>();
      for (const roleId of order) seen.set(roleId, await hiddenBy(roleId));
      expect(seen.get(SHARED)).toEqual(ids([seller, maker]).sort());
      expect(seen.get(NARROW)).toEqual([QUOTE_TITLE, seller.id, maker.id].sort());
    }
  });
});

describe("a link's configuration", () => {
  interface Node {
    id: string;
    type: string;
    v: number;
    settings: Body;
    on?: Body;
    children?: Node[];
    slots?: Record<string, Node[]>;
  }
  const node = (type: string, settings: Body, more: Partial<Node> & Body = {}): Node => ({
    id: newId(),
    type,
    v: 1,
    settings,
    ...more,
  });
  const say = (text: string, more: Partial<Node> & Body = {}) =>
    node('text', { text: en(text) }, more);
  const under = (...children: Node[]) => say('Root', { children });
  const is = (left: unknown, value: unknown) => ({
    v: 1,
    root: { op: 'eq', left, right: { value } },
  });
  const list = (typeId: string, fieldIds: string[], more: Body = {}, over = {}) =>
    node('list', { typeId, columns: fieldIds.map((f) => ({ field: f })), ...more }, over);
  const setTab = (value: unknown) => ({ do: 'setVariable', name: 'tab', value: { value } });
  const without = ({ on: _on, ...rest }: Node) => rest;

  interface Page {
    root: Node;
    more?: Body;
    objects?: unknown[];
    features?: string[];
  }
  /** A tenant whose link role has this page, as a link and as a portal user of the role are told it. */
  async function telling({ root, more = {}, objects = [], features = FEATURES }: Page) {
    const { tenantId } = await tenantOf(
      ...schemaObjects,
      clerk,
      sharedRole,
      page(PAGE, 'x_shared_page', { roles: [SHARED], params: [idParam('quote')], root, ...more }),
      ...objects,
    );
    const portalUser = { id: newId(), recordId: RECORD, roleIds: [SHARED] };
    const { config: person } = await loadPortalAccess({ tenantId, portalUser, features });
    return { tenantId, features, person };
  }
  const told = async (given: Page) => {
    const { tenantId, features, person } = await telling(given);
    const { access } = await opened({ tenantId, features });
    const [shown] = access.config.pages;
    if (!shown) throw new Error('no page');
    return { config: access.config, page: shown, person, text: JSON.stringify(access.config) };
  };
  /**
   * The link does not open and no link can be made on the page, which the portal user has; or has not
   * either (`theirs` empty), where nothing is left of it for them (configuration.md §5.6).
   */
  async function expectNoPage(given: Page, theirs: string[] = [PAGE]) {
    const { tenantId, person } = await telling(given);
    expect(person.pages.map((p) => p.id)).toEqual(theirs);
    expect(await faultOf({ tenantId })).toBe('unknown_page');
    expect(await choices({ tenantId })).toEqual({
      roles: [],
      unusable: [{ id: SHARED, name: en('x_shared'), fault: 'unknown_page' }],
    });
  }
  const MEMBER = newId();
  const byOwner = is({ field: 'ownerId' }, MEMBER);
  const byUser = is({ var: 'user.id' }, MEMBER);

  it("a link's configuration names no member", async () => {
    const shownIf = (key: string, formula: string) =>
      field(newId(), QUOTE, key, { order: 5, showWhen: { formula } });
    const conditions = [
      shownIf('x_if_owner', `TEXT(owner) = "${MEMBER}"`),
      shownIf('x_if_me', `TEXT(CURRENT_USER()) = "${MEMBER}"`),
      // Without any id, so that only what the formula reads tells.
      shownIf('x_of_owner', 'TEXT(owner) = x_title'),
      shownIf('x_of_me', 'TEXT(CURRENT_USER()) = x_title'),
      shownIf('x_if_title', 'x_title = "owner"'),
    ];
    const some = list(LINE, [LINE_TEXT, 'createdBy', 'createdAt'], {
      sort: [
        { field: 'createdBy', dir: 'asc' },
        { field: LINE_TEXT, dir: 'desc' },
      ],
    });
    const events = list(LINE, [LINE_TEXT], {}, { on: { one: setTab(MEMBER), two: setTab('b') } });
    const sections = [{ fields: [QUOTE_TITLE] }];
    const form = node('form', {
      typeId: QUOTE,
      recordId: { var: 'page.quote' },
      sections,
      defaults: [{ field: QUOTE_TITLE, from: { value: MEMBER } }],
    });
    const root = under(
      some,
      list(LINE, [LINE_TEXT], { filter: byOwner }),
      list(LINE, [LINE_TEXT], { filter: byUser }),
      say('Owned', { visibleWhen: byOwner }),
      say('Mine', { visibleWhen: byUser }),
      say('By {= owner }'),
      say('For {= TEXT(CURRENT_USER()) }'),
      node('button', { label: en('Theirs') }, { on: { click: setTab(MEMBER) } }),
      node(
        'button',
        { label: en('Me') },
        { on: { click: { ...setTab(1), value: { var: 'user.id' } } } },
      ),
      events,
      form,
      say('The owner was created_by nobody'),
    );
    const vars = [
      { name: 'tab', type: 'text', initial: 'a' },
      { name: 'seller', type: 'text', initial: MEMBER },
      { name: 'who', type: 'id', initial: MEMBER },
      { name: 'count', type: 'number', initial: 0 },
    ];
    const {
      config,
      page: shown,
      person,
      text,
    } = await told({
      root,
      more: { vars },
      objects: conditions,
    });
    // The premise: the portal user of the same role is told of the member in every one of them.
    expect(JSON.stringify(person).split(MEMBER).length).toBeGreaterThan(9);
    for (const name of [MEMBER, 'ownerId', 'createdBy', 'updatedBy', 'user.id', 'CURRENT_USER']) {
      expect(text).not.toContain(name);
    }
    expect(shown.vars).toEqual([
      { name: 'tab', type: 'text', initial: 'a' },
      { name: 'seller', type: 'text' },
      { name: 'who', type: 'id' },
      { name: 'count', type: 'number', initial: 0 },
    ]);
    const { defaults: _defaults, ...formSettings } = form.settings;
    expect(shown.root).toStrictEqual({
      ...root,
      children: [
        {
          ...some,
          settings: {
            typeId: LINE,
            columns: [{ field: LINE_TEXT }, { field: 'createdAt' }],
            sort: [{ field: LINE_TEXT, dir: 'desc' }],
          },
        },
        { ...events, on: { two: setTab('b') } },
        { ...form, settings: formSettings },
        root.children?.at(-1),
      ],
    });
    const showWhen = new Map(
      config.recordTypes.flatMap((x) => x.fields.map((f) => [f.key, f.showWhen] as const)),
    );
    for (const key of ['x_if_owner', 'x_if_me', 'x_of_owner', 'x_of_me']) {
      expect(showWhen.get(key), key).toBeUndefined();
    }
    expect(showWhen.get('x_if_title')).toEqual({ formula: 'x_title = "owner"' });
    expect([...showWhen.keys()]).toEqual(expect.arrayContaining(conditions.map((f) => f.key)));
  });

  it('a page that names a member at its root is unknown_page, in linkChoices too', async () => {
    await expectNoPage({ root: say('Root', { visibleWhen: byOwner, children: [say('Under')] }) });
    await expectNoPage({ root: list(LINE, [LINE_TEXT], { filter: byUser }) });
    await expectNoPage({ root: say('Root'), more: { title: en('Of {= owner }') } });
  });

  it('an action to another page, a record, a workflow or an operation goes and its block stays', async () => {
    const [OTHER, WORKFLOW, STEP] = [newId(), newId(), newId()];
    const then = setTab('b');
    const actions = [
      { do: 'openPage', pageId: OTHER, params: { id: { field: 'id' } } },
      { do: 'openDrawer', pageId: OTHER },
      { do: 'openModal', pageId: OTHER },
      { do: 'openPage', pageId: PAGE },
      { do: 'createRecord', typeId: LINE, values: {} },
      { do: 'updateRecord', typeId: QUOTE, id: { var: 'page.quote' }, values: {} },
      { do: 'runWorkflow', workflowId: WORKFLOW },
      { do: 'runOperation', operation: 'members.invite', ask: ['email'] },
      // Also when what follows would be allowed by itself.
      { do: 'runOperation', operation: 'members.remove', then },
    ];
    const blocks = actions.map((rowClick) => list(LINE, [LINE_TEXT], {}, { on: { rowClick } }));
    const both = list(LINE, [LINE_TEXT], {}, { on: { rowClick: actions[0], choose: setTab('b') } });
    const works = node('button', { label: en('Show') }, { on: { click: setTab('b') } });
    const buttons = actions.map((click) => node('button', { label: en('Go') }, { on: { click } }));
    const { page: shown, text } = await told({
      root: under(...blocks, both, ...buttons, works),
      more: { vars: [{ name: 'tab', type: 'text' }] },
      objects: [
        page(OTHER, 'x_other', { roles: [SHARED] }),
        entry(WORKFLOW, 'workflow', 'x_flow', {
          name: en('A workflow'),
          enabled: true,
          trigger: { kind: 'record', typeId: QUOTE, on: ['created'] },
          runAs: { kind: 'trigger' },
          start: STEP,
          steps: [{ id: STEP, type: 'notify', to: { roles: [CLERK] }, title: en('New') }],
        }),
      ],
    });
    expect(shown.root.children).toStrictEqual([
      ...blocks.map(without),
      { ...both, on: { choose: setTab('b') } },
      works,
    ]);
    for (const id of [OTHER, WORKFLOW, 'members.']) expect(text).not.toContain(id);
  });

  it('an id of something the configuration does not hold takes its part with it', async () => {
    const [OTHER, OPTION, STATE] = [newId(), newId(), newId()];
    const hidden = field(newId(), QUOTE, 'x_seller', { type: 'user' });
    const foreign = [PRICE, PROJECT, PRICE_NAME, OTHER, RECORD, newId(), hidden.id, SHARED, LINK];
    const state = field(STATE, LINE, 'x_state', {
      type: 'choice',
      options: [{ id: OPTION, label: en('Open') }],
    });
    const conditions = [PRICE, OPTION].map((id, n) =>
      field(newId(), QUOTE, `x_if_${n}`, { showWhen: { formula: `x_title = "${id}"` } }),
    );
    const ways = (id: string): Node[] => [
      say(`See ${id}`),
      say('If', { visibleWhen: is({ field: LINE_TEXT }, id) }),
      list(LINE, [LINE_TEXT], { filter: is({ field: LINE_QUOTE }, id) }),
      list(id, [LINE_TEXT]),
      node('detail', {
        typeId: QUOTE,
        recordId: { value: id },
        sections: [{ fields: [QUOTE_TITLE] }],
      }),
    ];
    const gone = say('Hidden', { visibleWhen: byOwner });
    const chain = say(`After ${gone.id}`);
    const own = say('Own');
    const stay = [
      own,
      list(LINE, [LINE_TEXT], { filter: is({ field: STATE }, OPTION) }),
      say(`${PAGE.toUpperCase()} ${own.id} ${QUOTE} ${LINE_TEXT} ${OPTION}`),
    ];
    const root = under(
      ...foreign.flatMap((id) => [...ways(id), ...ways(id.toUpperCase())]),
      gone,
      chain,
      // Names a block that goes only because of what it names itself.
      say(`Then ${chain.id}`),
      ...stay,
    );
    const {
      config,
      page: shown,
      text,
    } = await told({
      root,
      more: { vars: foreign.map((id, n) => ({ name: `v${n}`, type: 'text', initial: `x${id}` })) },
      objects: [state, hidden, ...conditions, page(OTHER, 'x_other', { roles: [SHARED] })],
    });
    expect(shown.root.children).toStrictEqual(stay);
    // One that names a hidden field is in no resolution of the portal; the others lose their value.
    const variables = foreign.map((_, n) => ({ name: `v${n}`, type: 'text' }));
    const ofFields = [PRICE_NAME, hidden.id];
    expect(shown.vars).toEqual(variables.filter((_, n) => !ofFields.includes(foreign[n] ?? '')));
    const fields = config.recordTypes.flatMap((x) => x.fields);
    expect(conditions.map((c) => fields.find((f) => f.id === c.id)?.showWhen)).toEqual([
      undefined,
      conditions[1]?.body.showWhen,
    ]);
    // The one exception, outside the page: where a shown link field leads.
    expect(fields.find((f) => f.id === QUOTE_PROJECT)?.targetTypeId).toBe(PROJECT);
    expect(text.toLowerCase().split(PROJECT)).toHaveLength(2);
    for (const id of foreign.filter((x) => x !== PROJECT)) {
      expect(text.toLowerCase()).not.toContain(id);
    }
  });

  it('what reads a variable goes when its first value names a field a link is not shown', async () => {
    // Such a variable is in no resolution within the link's policy (`pageHead`), so nothing else
    // tells that a block reads it: empty, it would show what its author kept out.
    const seller = field(newId(), QUOTE, 'x_seller', { type: 'user' });
    const empty = (name: string) => ({ v: 1, root: { op: 'empty', arg: { var: `vars.${name}` } } });
    const [chosen, free] = [
      say('While nothing is chosen', { visibleWhen: empty('chosen') }),
      say('While free', { visibleWhen: empty('free') }),
    ];
    const {
      page: shown,
      person,
      text,
    } = await told({
      root: under(chosen, free),
      more: {
        vars: [
          { name: 'chosen', type: 'text', initial: seller.id },
          { name: 'free', type: 'text' },
        ],
      },
      objects: [seller],
    });
    // The premise: the role is shown the field, so a portal user has the variable with its value.
    expect(person.pages[0]?.vars).toStrictEqual([
      { name: 'chosen', type: 'text', initial: seller.id },
      { name: 'free', type: 'text' },
    ]);
    expect(person.pages[0]?.root.children).toStrictEqual([chosen, free]);
    expect(shown.vars).toStrictEqual([{ name: 'free', type: 'text' }]);
    expect(shown.root.children).toStrictEqual([free]);
    expect(text).not.toContain('chosen');
  });

  it('tabs with one id twice go when the resolution of a link took the one with a feature out', async () => {
    // The label names a field no link is shown, so that tab is in no resolution within the link's
    // policy; the other one, of the same id, would show the blocks under it without the feature.
    const seller = field(newId(), QUOTE, 'x_seller', { type: 'user' });
    const tabs = node(
      'tabs',
      {
        tabs: [
          { id: 'two', label: en(`By ${seller.id}`), feature: 'x.off' },
          { id: 'two', label: en('Open') },
        ],
        variable: 'tab',
      },
      { slots: { two: [say('Of a feature that is off')] } },
    );
    const stays = say('Stays');
    const {
      page: shown,
      person,
      text,
    } = await told({
      root: under(tabs, stays),
      more: { vars: [{ name: 'tab', type: 'text' }] },
      objects: [seller],
    });
    // The premise: a portal user of the role is given the block as stored, which no browser draws.
    expect(person.pages[0]?.root.children).toStrictEqual([tabs, stays]);
    expect(shown.root.children).toStrictEqual([stays]);
    expect(text).not.toContain('Of a feature that is off');
  });

  it('a link is given no rule, view or data source', async () => {
    const [RULED, RULED_NO] = [newId(), newId()];
    const ruled = recordType(RULED, 'x_ruled', RULED_NO);
    const rules = [
      { id: newId(), check: 'x_no <> ""', message: en('Fill the number'), fieldId: RULED_NO },
    ];
    const objects = [
      { ...ruled, body: { ...ruled.body, rules } },
      field(RULED_NO, RULED, 'x_no', { autoNumber: { prefix: 'R-', digits: 4 } }),
      field(newId(), RULED, 'x_quote', reference(QUOTE)),
      entry(newId(), 'view', 'x_view', {
        name: en('A view'),
        typeId: QUOTE,
        columns: [QUOTE_TITLE],
        roles: [SHARED],
      }),
      entry(newId(), 'data_source', 'x_rates', {
        name: en('Rates'),
        kind: 'connector',
        connectionKey: 'bank',
        operation: 'rates',
        input: {},
        params: [],
        rows: { format: 'json', pointer: '' },
        columns: [{ key: 'rate', name: en('Rate'), type: 'number', from: '/rate' }],
        roles: [SHARED],
      }),
      entry(newId(), 'nav_item', 'x_nav', {
        label: en('Go'),
        order: 1,
        pageId: PAGE,
        roles: [SHARED],
      }),
    ];
    const viaQuote = objects[2]?.id as string;
    const reads = { ...shared, [RULED]: via(viaQuote) };
    const { tenantId } = await tenantOf(
      ...schemaObjects,
      ...objects,
      memberRole(CLERK, 'x_clerk', { ...all, [RULED]: everything }),
      portalRole(SHARED, 'x_shared', reads, { homePageId: PAGE }),
      sharedPage,
    );
    const features = [...FEATURES, 'views.core', 'datasources.core'];
    const portalUser = { id: newId(), recordId: RECORD, roleIds: [SHARED] };
    const { config: person } = await loadPortalAccess({ tenantId, portalUser, features });
    expect(person).toMatchObject({ homePageId: PAGE, heldRoleIds: [SHARED] });
    expect([person.views, person.navigation, person.roles].map((x) => x?.length)).toEqual([
      1, 1, 1,
    ]);
    const typeOf = (config: PortalAccess['config']) =>
      config.recordTypes.find((x) => x.id === RULED);
    expect(typeOf(person)?.rules).toHaveLength(1);

    const { config } = (await opened({ tenantId, features })).access;
    expect(Object.keys(config).sort()).toEqual(
      ['grants', 'heldRoleIds', 'navigation', 'pages', 'recordTypes', 'roles'].sort(),
    );
    expect([config.navigation, config.roles, config.heldRoleIds]).toEqual([[], [], []]);
    expect(Object.keys(config.grants)).toEqual(Object.keys(person.grants));
    expect(new Set(Object.values(config.grants))).toEqual(new Set([false]));
    // Everything else of the type as the portal user has it.
    const { rules: _rules, ...rest } = typeOf(person) as NonNullable<ReturnType<typeof typeOf>>;
    const no = { allow: false };
    expect(typeOf(config)).toEqual({
      ...rest,
      fields: rest.fields.map(({ autoNumber: _number, ...f }) => f),
      access: { ...rest.access, create: no, update: no, delete: no },
    });
    expect(rest.fields.some((f) => f.autoNumber !== undefined)).toBe(true);
  });

  it('a block whose required list became empty goes', async () => {
    const seller = field(newId(), QUOTE, 'x_seller', { type: 'user' });
    const detail = (...sections: string[][]) =>
      node('detail', {
        typeId: QUOTE,
        recordId: { var: 'page.quote' },
        sections: sections.map((fields) => ({ fields })),
      });
    const stays = detail([QUOTE_TITLE], ['ownerId'], ['updatedBy', 'createdAt']);
    const { page: shown } = await told({
      root: under(
        list(LINE, ['createdBy']),
        // Emptied by the portal resolution, whose policy hides the field.
        list(QUOTE, [seller.id]),
        detail([seller.id]),
        detail(['ownerId'], ['createdBy', 'updatedBy']),
        // As an author may have stored them.
        list(LINE, []),
        detail(),
        detail([QUOTE_TITLE], []),
        stays,
      ),
      objects: [seller],
    });
    expect(shown.root.children).toStrictEqual([
      {
        ...stays,
        settings: {
          ...stays.settings,
          sections: [{ fields: [QUOTE_TITLE] }, { fields: ['createdAt'] }],
        },
      },
    ]);
  });

  it('a page left without blocks is unknown_page, in linkChoices too', async () => {
    const calendar = node('calendar', { sources: [] }, { children: [say('Under a calendar')] });
    await expectNoPage({ root: under(calendar) });
    await expectNoPage({ root: calendar });
    await expectNoPage({ root: under(say('Of the office', { roles: [CLERK] })) });
    const create = node('form', {
      typeId: QUOTE,
      mode: 'create',
      sections: [{ fields: [QUOTE_TITLE] }],
    });
    await expectNoPage({ root: create });
    // An author's empty list is no loss.
    const empty = under();
    expect((await told({ root: empty })).page.root).toStrictEqual(empty);
  });

  it('an ordinary page of a quote with its lines comes out as stored but for its actions', async () => {
    const detail = node('detail', {
      typeId: QUOTE,
      recordId: { var: 'page.quote' },
      sections: [{ title: en('Quote'), fields: [QUOTE_TITLE, QUOTE_PROJECT, 'createdAt'] }],
      showPdf: false,
    });
    const ofQuote = {
      v: 1,
      root: { op: 'eq', left: { field: LINE_QUOTE }, right: { var: 'page.quote' } },
    };
    const lines = list(
      LINE,
      [LINE_TEXT],
      {
        filter: ofQuote,
        sort: [{ field: LINE_TEXT, dir: 'asc' }],
        pageSize: 50,
        userFilter: false,
      },
      { on: { rowClick: { do: 'openPage', pageId: PAGE } } },
    );
    const count = node('figure', {
      typeId: LINE,
      filter: ofQuote,
      measure: { fn: 'count' },
      label: en('Lines'),
      format: 'standard',
    });
    const thanks = say('**Thank you**', {
      visibleWhen: is({ var: 'vars.tab' }, 'quote'),
    });
    const tabs = (rows: Node) =>
      node(
        'tabs',
        {
          tabs: [
            { id: 'quote', label: en('Quote') },
            { id: 'lines', label: en('Lines') },
          ],
          variable: 'tab',
        },
        { id: MEMBER, slots: { quote: [detail, thanks], lines: [rows, count] } },
      );
    const more = {
      title: { en: 'Your quote', nl: 'Uw offerte' },
      vars: [{ name: 'tab', type: 'text', initial: 'quote' }],
    };
    const { page: shown } = await told({ root: tabs(lines), more });
    expect(shown).toStrictEqual({
      id: PAGE,
      key: 'x_shared_page',
      params: [idParam('quote')],
      ...more,
      root: tabs(without(lines) as Node),
    });
  });

  it('a tab with nothing left in it goes', async () => {
    const tab = (id: string) => ({ id, label: en(`The ${id}`) });
    const four = node(
      'tabs',
      { tabs: ['costs', 'lines', 'margin', 'bare'].map(tab), variable: 'tab' },
      {
        slots: {
          costs: [list(PRICE, [PRICE_NAME])],
          lines: [list(LINE, [LINE_TEXT])],
          margin: [node('calendar', {}), node('button', { label: en('Go') })],
        },
      },
    );
    const one = {
      ...four,
      settings: { tabs: [tab('lines')], variable: 'tab' },
      slots: { lines: four.slots?.lines },
    };
    for (const [root, wanted] of [
      [four, one],
      [under(four), [one]],
    ] as const) {
      const { page: shown, text, person } = await told({ root });
      expect(root === four ? shown.root : shown.root.children).toStrictEqual(wanted);
      for (const label of ['The costs', 'The margin', 'The bare']) {
        expect(JSON.stringify(person)).toContain(label);
        expect(text).not.toContain(label);
      }
    }
    // Tabs of which none is left go too.
    const none = { ...four, slots: { costs: four.slots?.costs ?? [] } };
    const { page: shown } = await told({ root: under(none, say('Rest')) });
    expect(shown.root.children?.map((x) => x.type)).toEqual(['text']);
    await expectNoPage({ root: none }, []);
  });

  it('blocks that nothing draws go', async () => {
    const unseen = () => [say('Never drawn')];
    const slots = () => ({ one: unseen() });
    const tabs = node(
      'tabs',
      { tabs: [{ id: 'one', label: en('One') }], variable: 'tab' },
      { slots: { one: [say('Drawn')], two: unseen() } },
    );
    const rows = list(LINE, [LINE_TEXT], {}, { children: unseen() });
    const others = [
      list(LINE, [LINE_TEXT], {}, { slots: slots() }),
      say('Words', { slots: slots() }),
      node('figure', { typeId: LINE, measure: { fn: 'count' } }, { slots: slots() }),
    ];
    const drawn = [
      say('Words', { children: [say('Drawn too')] }),
      node('figure', { typeId: LINE, measure: { fn: 'count' } }, { children: [say('Below')] }),
    ];
    const {
      page: shown,
      text,
      person,
    } = await told({
      root: under(tabs, rows, ...others, ...drawn),
      more: { vars: [{ name: 'tab', type: 'text' }] },
    });
    expect(JSON.stringify(person).split('Never drawn')).toHaveLength(6);
    expect(text).not.toContain('Never drawn');
    const { children: _rows, ...shownRows } = rows;
    expect(shown.root.children).toStrictEqual([
      { ...tabs, slots: { one: tabs.slots?.one } },
      shownRows,
      ...others.map(({ slots: _slots, ...rest }) => rest),
      ...drawn,
    ]);
  });

  it('a page is told of itself only, and made once for every link with these rights', async () => {
    const SECOND = newId();
    const second = pageOf(SECOND, 'x_second', [SHARED], [idParam('quote', true)]);
    const tenant = await tenantOf(...schemaObjects, clerk, sharedRole, sharedPage, second);
    const { tenantId } = tenant;
    const on = async (pageId: string, link = {}) =>
      (await opened({ tenantId, link: { pageId, ...link } })).access.config;
    const [one, two] = [await on(PAGE), await on(SECOND)];
    expect([one, two].map((c) => c.pages.map((p) => p.id))).toEqual([[PAGE], [SECOND]]);
    expect(JSON.stringify(one)).not.toContain('x_second');
    expect(JSON.stringify(two)).not.toContain('x_shared');
    expect(await on(PAGE, { id: newId(), recordId: newId() })).toBe(one);
    expect(await on(SECOND)).toBe(two);
    // Nobody who holds it can change what the next request gets.
    expect(Object.isFrozen(one.pages[0]?.root.settings)).toBe(true);
    // A role with both pages offers both, and asks with the first of them that can be used.
    const reads = vi.fn(async (_access: PortalAccess) => true);
    const { roles } = await choices({ tenantId, reads });
    expect(roles[0]?.pages.map((p) => [p.id, p.home])).toEqual([
      [SECOND, false],
      [PAGE, true],
    ]);
    expect(reads.mock.calls[0]?.[0].config).toBe(two);
    // The next version is judged anew.
    await publishOps(tenant, updates(PAGE, { ...sharedPage.body, title: en('Renamed') }));
    expect((await on(PAGE)).pages[0]?.title).toEqual(en('Renamed'));
  });

  it('the portal user of the same role still gets all of it', async () => {
    const root = under(
      node('calendar', { sources: [] }),
      list(
        LINE,
        [LINE_TEXT, 'createdBy'],
        { filter: byOwner },
        { on: { rowClick: setTab(MEMBER) } },
      ),
      say('By {= owner }', { visibleWhen: byUser }),
      node('button', { label: en('Go') }),
    );
    const { person } = await told({
      root: { ...root, children: [...(root.children ?? []), say('Rest')] },
      more: { vars: [{ name: 'tab', type: 'text' }] },
    });
    expect(person.pages[0]?.root.children?.slice(0, 4)).toStrictEqual(root.children);
    expect(person.heldRoleIds).toEqual([SHARED]);
  });
});

describe('linkChoices', () => {
  it('names what a link shows besides its record and why a role cannot be used, in the order of the roles', async () => {
    const [LAST, UNTIED, PAGELESS, PLAIN, SILENT] = [newId(), newId(), newId(), newId(), newId()];
    const plainPage = pageOf(newId(), 'x_plain', [PLAIN], [{ name: 'note', type: 'text' }]);
    const { tenantId } = await tenantOf(
      ...schemaObjects,
      clerk,
      portalRole(LAST, 'x_last', { ...shared, [PRICE]: allow() }, { order: 9 }),
      portalRole(SHARED, 'x_shared', shared, { order: 1, homePageId: PAGE }),
      portalRole(UNTIED, 'x_untied', { [QUOTE]: via(QUOTE_PROJECT), [PROJECT]: allow() }),
      portalRole(PAGELESS, 'x_pageless', shared, { order: 2 }),
      portalRole(PLAIN, 'x_plain_role', shared, { order: 3, homePageId: plainPage.id }),
      // Reads no quote as written: in neither list.
      portalRole(SILENT, 'x_silent', { [LINE]: allow() }),
      pageOf(PAGE, 'x_shared_page', [SHARED, LAST], [idParam('quote', true), idParam('other')]),
      plainPage,
    );
    const reads = vi.fn(async (_access: PortalAccess) => true);
    const answer = await choices({ tenantId, reads });
    const pages = [{ id: PAGE, title: en('x_shared_page'), paramNames: ['quote', 'other'] }];
    const named = (key: string) => ({ name: en(key), shownTypeIds: [LINE] });
    expect(answer.roles).toEqual([
      {
        id: SHARED,
        ...named('x_shared'),
        leftOutTypeIds: [],
        pages: pages.map((p) => ({ ...p, home: true })),
      },
      {
        id: LAST,
        ...named('x_last'),
        leftOutTypeIds: [PRICE],
        pages: pages.map((p) => ({ ...p, home: false })),
      },
    ]);
    expect(answer.unusable).toEqual([
      { id: UNTIED, name: en('x_untied'), fault: 'role_cannot_read' },
      { id: PAGELESS, name: en('x_pageless'), fault: 'unknown_page' },
      { id: PLAIN, name: en('x_plain_role'), fault: 'page_has_no_record_param' },
    ]);
    // Asked once per role without another fault, with the access a link would have.
    expect(reads).toHaveBeenCalledTimes(2);
    const given = await opened({ tenantId, link: { pageId: PAGE } });
    expect(reads.mock.calls[0]?.[0]).toEqual(given.access);
    // Without the right, that is the fault of a role, before those of its pages.
    const without = await choices({ tenantId, creatorRoleIds: [], reads });
    expect(without.roles).toEqual([]);
    expect(without.unusable.map((r) => r.fault)).toEqual([
      'role_cannot_read',
      ...Array(4).fill('exceeds_own_rights'),
    ]);
    expect(reads).toHaveBeenCalledTimes(2);
  });

  it('a role that reads the type and not this record is unusable', async () => {
    const answer = await choices({ reads: async () => false });
    expect(answer).toEqual({
      roles: [],
      unusable: [{ id: SHARED, name: en('x_shared'), fault: 'role_cannot_read' }],
    });
  });

  it('a role whose home page has no parameter is usable with another page', async () => {
    const PLAIN = newId();
    const { tenantId } = await tenantOf(
      ...schemaObjects,
      clerk,
      portalRole(SHARED, 'x_shared', shared, { homePageId: PLAIN }),
      pageOf(PLAIN, 'x_plain', [SHARED], []),
      sharedPage,
    );
    expect(await faultOf({ tenantId })).toBe('page_has_no_record_param');
    const { roles, unusable } = await choices({ tenantId });
    expect(unusable).toEqual([]);
    expect(roles[0]?.pages).toEqual([
      { id: PAGE, title: en('x_shared_page'), paramNames: ['quote'], home: false },
    ]);
    expect(await faultOf({ tenantId, link: { pageId: PAGE } })).toBe('open');
  });
});

describe('what is kept', () => {
  it('a second call computes no resolution and no covers, for another link of the same rights too', async () => {
    const first = await opened();
    expect(covers).toHaveBeenCalled();
    expect(loaderStats()).toEqual({ resolved: 1, hits: 0 });
    vi.mocked(covers).mockClear();
    const other = { id: newId(), recordId: newId() };
    const second = await opened({ creatorRoleIds: [CLERK, CLERK, newId()], link: other });
    expect(covers).not.toHaveBeenCalled();
    expect(loaderStats()).toEqual({ resolved: 1, hits: 1 });
    expect(second.access.config).toBe(first.access.config);
    for (const id of Object.values(other)) {
      expect(JSON.stringify(second.access.config)).not.toContain(id);
      expect(JSON.stringify(first.access)).not.toContain(id);
    }
    // Another set of roles, or another linked type, is judged on its own.
    expect(await faultOf({ creatorRoleIds: [MANAGER] })).toBe('exceeds_own_rights');
    expect(covers).toHaveBeenCalled();
    vi.mocked(covers).mockClear();
    expect(await faultOf({ link: { typeId: LINE } })).toBe('open');
    expect(covers).toHaveBeenCalled();
  });

  it('two tenants with the same role and type ids never share a judgement', async () => {
    // The same ids and the same version; there the clerk may not export a quote.
    const weak = { ...clerk, body: { ...clerk.body, rules: manager.body.rules } };
    const { tenantId } = await tenantOf(...schemaObjects, weak, sharedRole, sharedPage);
    for (const order of [
      [t.tenantId, tenantId],
      [tenantId, t.tenantId],
    ]) {
      resetLoaderCaches();
      for (const id of [...order, ...order]) {
        const want = id === tenantId ? 'exceeds_own_rights' : 'open';
        expect(await faultOf({ tenantId: id })).toBe(want);
      }
    }
  });

  it('T20D attack 5: past 500 kept judgements the oldest is made again, and no answer changes', async () => {
    // Nine member roles in 511 sets, of which one role alone covers the role of the link.
    const weak = Array.from({ length: 8 }, (_, n) =>
      memberRole(newId(), `x_weak_${n}`, { [PRICE]: everything }),
    );
    const { tenantId } = await tenantOf(...schemaObjects, clerk, ...weak, sharedRole, sharedPage);
    const ids = [CLERK, ...weak.map((r) => r.id as string)];
    const sets = Array.from({ length: 2 ** ids.length - 1 }, (_, n) =>
      ids.filter((_id, bit) => ((n + 1) >> bit) & 1),
    );
    const right = async (set: string[]) => {
      const want = set.includes(CLERK) ? 'open' : 'exceeds_own_rights';
      expect(await faultOf({ tenantId, creatorRoleIds: set })).toBe(want);
    };
    /** Whether the answer was worked out and not kept. */
    const judged = async (set: string[]) => {
      vi.mocked(covers).mockClear();
      await right(set);
      return vi.mocked(covers).mock.calls.length > 0;
    };
    for (const set of sets) await right(set);
    const [first, second] = sets as [string[], string[]];
    // The newest is kept, the first eleven are gone; those that are asked again are right again.
    expect(await judged(sets.at(-1) as string[])).toBe(false);
    expect(await judged(first)).toBe(true);
    expect(await judged(second)).toBe(true);
    expect(await judged(first)).toBe(false);
  });
});
