// `loadLinkAccess` and `linkChoices` (T20DS02b; permissions.md §5.7; design part 20, 2.19, 2.20):
// each fault and their order, by the roles the creator holds now; what of other types a link reads;
// that nothing of a link's access names a member; what is worked out once and never shared between
// tenants.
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
    expect(creatorCoversLinkRole([], nothing, QUOTE)).toBe(false);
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
});
