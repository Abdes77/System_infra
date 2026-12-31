// `loadPortalAccess` (T20BS04a; design part 20, 2.11 to 2.13; configuration.md §5.13): the access of a
// person of the customer portal, always from the published version. The "customer" role of design
// 2.11 for people of two companies and one of none; ids that are no portal role of the tenant give
// nothing; the caches keep members and the portal apart and hold nothing personal; the features.
import { newId } from '@erp/db/id';
import { createRoleCache, type RoleCache, setUserRoles } from '@erp/permissions/server';
import { createRecordStore, type RecordStore } from '@erp/records';
import type { TypePolicy } from '@erp/records/model';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { resolveConfig } from '../../src/index.ts';
import {
  discardDraft,
  type LoadPortalAccessInput,
  loadAccess,
  loadConfigInput,
  loaderStats,
  loadLinkAccess,
  loadPortalAccess,
  type PortalAccess,
  portalConfigFeatures,
  portalFeaturesOf,
  resetLoaderCaches,
  roleExpansionStats,
} from '../../src/server/index.ts';
import { heldRolesOf, resolvedFor } from '../../src/server/loader.ts';
import { purgeTenants, type Tenant, tenantWith, userActor } from '../contract/helpers.ts';
import {
  ACCOUNT,
  ACCOUNT_NAME,
  adds,
  baseObjects,
  CLERK,
  CUSTOMER,
  customerRules,
  docOf,
  draftOps,
  en,
  entry,
  everything,
  INVOICE,
  INVOICE_CUSTOMER,
  INVOICE_MARGIN,
  INVOICE_NO,
  OPEN_PAGE,
  PORTAL_PAGE,
  page,
  portalRole,
  publishOps,
  ruleAllowsIn,
  TICKET,
  TICKET_FOR,
  TICKET_TITLE,
  updates,
} from './portal-support.ts';

const FEATURES = ['core', 'portal'];
/** A portal role only the other tenant has. */
const FOREIGN = newId();
const INBOX_PAGE = newId();
const VIEW = newId();
/** A type with many links to a company, read by two roles through each: more than a rule may hold. */
const WIDE = newId();
const [WIDE_NAME, WIDE_SHOWN] = [newId(), newId()];
const LINKS = Array.from({ length: 11 }, () => newId());
const [UNIT_ROLE, RECORD_ROLE] = [newId(), newId()];
const reference = { type: 'reference', targetTypeId: ACCOUNT };
/** Reads through every link while this variable is empty. */
const throughAll = (name: string) => ({
  read: {
    allow: true,
    via: LINKS.map((link) => ({ field: link })),
    when: { v: 1, root: { op: 'empty', arg: { var: name } } },
  },
});
const accountRule = { read: { allow: true } };
const extra = [
  entry(WIDE, 'record_type', 'x_wide', {
    name: en('Wide'),
    pluralName: en('Wide'),
    storage: 'json',
    labelFieldId: WIDE_NAME,
  }),
  ...[
    [WIDE_NAME, 'x_wide_name', {}] as const,
    ...LINKS.map((link, i) => [link, `x_link_${i}`, reference] as const),
  ].map(([fieldId, key, more]) =>
    entry(fieldId, 'field', key, {
      typeId: WIDE,
      name: en(key),
      order: 1,
      type: 'text',
      ...more,
    }),
  ),
  portalRole(UNIT_ROLE, 'x_unit_role', {
    [ACCOUNT]: accountRule,
    [WIDE]: throughAll('user.primaryOrgUnit'),
  }),
  portalRole(RECORD_ROLE, 'x_record_role', {
    [ACCOUNT]: accountRule,
    [WIDE]: throughAll('user.portalRecord'),
  }),
  entry(WIDE_SHOWN, 'view', 'x_wide_view', {
    name: en('Wide'),
    typeId: WIDE,
    roles: [UNIT_ROLE, RECORD_ROLE],
  }),
  page(INBOX_PAGE, 'x_inbox', { roles: [CUSTOMER], feature: 'inbox.core' }),
  entry(VIEW, 'view', 'x_view', { name: en('Mine'), typeId: TICKET, roles: [CUSTOMER] }),
];

let t: Tenant;
let other: Tenant;
/** Two companies with a record of each type, and a portal user of each; NOBODY stands for none. */
let one: string;
let two: string;
const [ANN, BEN, NOBODY] = [newId(), newId(), newId()] as const;
const clerkId = newId();
let clerk: RecordStore;

const load = (
  id: string,
  recordId: string | null,
  roleIds: readonly string[] = [CUSTOMER],
  more: Partial<LoadPortalAccessInput> = {},
) =>
  loadPortalAccess({
    tenantId: t.tenantId,
    portalUser: { id, recordId, roleIds },
    features: FEATURES,
    ...more,
  });
const storeOf = (access: PortalAccess, userId: string) =>
  createRecordStore({
    db: t.db,
    schema: access.schema,
    policy: access.policy,
    actor: { userId, staffId: null, requestId: 'portal-access-test' },
    actorOrgUnitId: null,
  });
const heldBy = (table: Record<string, string[]>): RoleCache => ({
  get: async (_db, userId) => [...(table[userId] ?? [])],
  clear: () => undefined,
});
const member = (id: string, roleIds: string[] = []) =>
  loadAccess({
    tenantId: t.tenantId,
    user: { id },
    features: FEATURES,
    roles: heldBy({ [id]: roleIds }),
  });
const pagesOf = (access: { config: PortalAccess['config'] }) =>
  access.config.pages.map((p) => p.id).sort();
const refused = (fn: () => Promise<unknown>) =>
  fn().then(
    () => 'accepted',
    (e: { code?: string }) => e.code,
  );

beforeAll(async () => {
  resetLoaderCaches();
  [t, other] = await Promise.all([
    tenantWith(docOf(...baseObjects, ...extra), []),
    tenantWith(docOf(...baseObjects, portalRole(FOREIGN, 'x_foreign', customerRules)), []),
  ]);
  const access = await member(clerkId, [CLERK]);
  clerk = createRecordStore({
    db: t.db,
    schema: access.schema,
    policy: access.policy,
    actor: { userId: clerkId, staffId: null, requestId: 'portal-access-seed' },
  });
  const company = async (name: string) => {
    const { id } = await clerk.create(ACCOUNT, { values: { [ACCOUNT_NAME]: name } });
    await clerk.create(INVOICE, {
      values: { [INVOICE_NO]: `${name} 1`, [INVOICE_CUSTOMER]: id, [INVOICE_MARGIN]: 7 },
    });
    await clerk.create(TICKET, {
      values: { [TICKET_TITLE]: `${name} ticket`, [TICKET_FOR]: id },
    });
    return id;
  };
  one = await company('One');
  two = await company('Two');
});
beforeEach(() => resetLoaderCaches());
afterAll(async () => {
  resetLoaderCaches();
  await purgeTenants();
});

describe('the customer role of design 2.11', () => {
  const seen = async (store: RecordStore) => {
    const names: string[] = [];
    for (const [typeId, label] of [
      [ACCOUNT, ACCOUNT_NAME],
      [INVOICE, INVOICE_NO],
      [TICKET, TICKET_TITLE],
    ] as const) {
      const { rows } = await store.list({ typeId });
      names.push(...rows.map((r) => String(r.values[label])));
    }
    return names.sort();
  };

  it('shows each company its own records, and somebody without a record none', async () => {
    const ann = storeOf(await load(ANN, one), ANN);
    const ben = storeOf(await load(BEN, two), BEN);
    const nobody = storeOf(await load(NOBODY, null), NOBODY);
    expect(await seen(ann)).toEqual(['One', 'One 1', 'One ticket']);
    expect(await seen(ben)).toEqual(['Two', 'Two 1', 'Two ticket']);
    expect(await seen(nobody)).toEqual([]);
    expect(await seen(clerk)).toHaveLength(6);
    expect(await ann.get(ACCOUNT, two)).toBeNull();
  });

  it('lets them create a ticket for their company only, and change only their own', async () => {
    const ann = storeOf(await load(ANN, one), ANN);
    const mine = await ann.create(TICKET, {
      values: { [TICKET_TITLE]: 'Mine', [TICKET_FOR]: one },
    });
    expect([mine.ownerId, mine.createdBy]).toEqual([ANN, ANN]);
    const renamed = await ann.update(TICKET, mine.id, {
      expectedVersion: mine.version,
      values: { [TICKET_TITLE]: 'Mine again' },
    });
    expect(renamed.values[TICKET_TITLE]).toBe('Mine again');
    const forTwo = { values: { [TICKET_TITLE]: 'Theirs', [TICKET_FOR]: two } };
    expect(await refused(() => ann.create(TICKET, forTwo))).not.toBe('accepted');
    const { rows } = await ann.list({ typeId: TICKET });
    const clerks = rows.find((r) => r.ownerId === clerkId);
    if (!clerks) throw new Error('the ticket of the clerk is readable');
    const change = {
      expectedVersion: clerks.version,
      values: { [TICKET_TITLE]: 'Taken' },
    };
    expect(await refused(() => ann.update(TICKET, clerks.id, change))).toBe('FORBIDDEN');
    const invoice = { values: { [INVOICE_NO]: 'Free' } };
    expect(await refused(() => ann.create(INVOICE, invoice))).toBe('FORBIDDEN');
    await clerk.remove(TICKET, mine.id, { expectedVersion: renamed.version });
  });

  it('expands its tag rules: the margin is hidden, in the configuration and on the record', async () => {
    const access = await load(ANN, one);
    expect(access.policy.types[INVOICE]?.hidden).toEqual([INVOICE_MARGIN]);
    const drawn = access.config.recordTypes.find((x) => x.id === INVOICE);
    expect(drawn?.fields.map((f) => f.id).sort()).toEqual([INVOICE_NO, INVOICE_CUSTOMER].sort());
    const { rows } = await storeOf(access, ANN).list({ typeId: INVOICE });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.values).not.toHaveProperty(INVOICE_MARGIN);
    // The store's schema knows every field: hiding is the policy's.
    expect(JSON.stringify(access.schema)).toContain(INVOICE_MARGIN);
  });

  it('gives its page, its home page, its name and no grant', async () => {
    const { config, version } = await load(ANN, one);
    expect(version).toBe(1);
    expect(config.pages.map((p) => p.id)).toEqual([PORTAL_PAGE]);
    expect(config.homePageId).toBe(PORTAL_PAGE);
    expect(config.roles).toEqual([
      { id: CUSTOMER, key: 'x_customer', name: en('x_customer'), audience: 'portal' },
    ]);
    expect(Object.values(config.grants).some(Boolean)).toBe(false);
  });
});

describe('a stored computed field over records the role reads by a condition', () => {
  it('is hidden in the policy and the configuration alike, and in a preview as that role', async () => {
    const [NOW, KEPT] = [newId(), newId()];
    const over = (id: string, key: string, more: Record<string, unknown>) =>
      entry(id, 'field', key, {
        typeId: TICKET,
        name: en(key),
        order: 3,
        type: 'text',
        computed: { formula: 'x_for.x_name', ...more },
      });
    const objects = [
      ...baseObjects.map((o) =>
        o.id === TICKET_FOR ? { ...o, body: { ...o.body, indexed: true } } : o,
      ),
      over(NOW, 'x_now', {}),
      over(KEPT, 'x_kept', { stored: true }),
    ];
    const { tenantId } = await tenantWith(docOf(...objects), []);
    const shown = (config: PortalAccess['config']) =>
      config.recordTypes.find((x) => x.id === TICKET)?.fields.map((f) => f.id);
    // Twice: what is kept of the version gives the same.
    for (let i = 0; i < 2; i += 1) {
      const { config, policy } = await load(ANN, one, [CUSTOMER], { tenantId });
      expect(policy.types[TICKET]?.hidden).toEqual([KEPT]);
      expect(shown(config)).toContain(NOW);
      expect(shown(config)).not.toContain(KEPT);
    }
    const asClerk = { tenantId, user: { id: clerkId }, features: FEATURES };
    const roles = heldBy({ [clerkId]: [CLERK] });
    const own = await loadAccess({ ...asClerk, roles });
    expect(own.policy.types[TICKET]?.hidden).toEqual([]);
    expect(shown(own.config)).toContain(KEPT);
    const preview = { stack: 'full' as const, readOnly: false, asRoles: [CUSTOMER] };
    const drawn = await loadAccess({ ...asClerk, roles, preview });
    expect(drawn.policy.types[TICKET]?.hidden).toEqual([KEPT]);
    expect(shown(drawn.config)).not.toContain(KEPT);
  });
});

describe('a public link beside a portal user of the same role', () => {
  const asLink = async (tenantId: string, typeId: string, recordId: string, roleId = CUSTOMER) => {
    const link = { id: newId(), typeId, recordId, roleId };
    const answer = await loadLinkAccess({
      tenantId,
      features: FEATURES,
      creatorRoleIds: [CLERK],
      ruleAllows: ruleAllowsIn(tenantId),
      link,
    });
    if (!answer.ok) throw new Error(answer.fault);
    return answer.access;
  };
  /** The base objects with a page that takes a record, and a role that reads every invoice. */
  const [READER, READER_PAGE, TOTAL, NUMBERS] = [newId(), newId(), newId(), newId()];
  const recordPage = page(READER_PAGE, 'x_record', {
    roles: [CUSTOMER, READER],
    params: [{ name: 'record', type: 'id', required: true }],
  });
  /** A company is read by a field that holds the linked record: tied to it, whatever its type. */
  const byInvoice = {
    v: 1,
    root: { op: 'eq', left: { field: ACCOUNT_NAME }, right: { var: 'user.portalRecord' } },
  };
  const objects = [
    ...baseObjects
      .filter((o) => o.id !== CUSTOMER)
      .map((o) => (o.id === INVOICE_CUSTOMER ? { ...o, body: { ...o.body, indexed: true } } : o)),
    portalRole(CUSTOMER, 'x_customer', customerRules, { homePageId: READER_PAGE }),
    portalRole(
      READER,
      'x_reader',
      {
        [ACCOUNT]: { read: { allow: true, when: byInvoice } },
        [INVOICE]: { read: { allow: true } },
      },
      { homePageId: READER_PAGE },
    ),
    ...[
      [TOTAL, 'x_total', 'SUM(x_invoice.x_margin)'] as const,
      [NUMBERS, 'x_twice', 'x_total * 2'] as const,
    ].map(([id, key, formula]) =>
      entry(id, 'field', key, {
        typeId: ACCOUNT,
        name: en(key),
        order: 4,
        type: 'number',
        computed: id === TOTAL ? { formula, stored: true } : { formula },
      }),
    ),
    recordPage,
  ];
  const fieldsOf = (config: PortalAccess['config'], typeId: string) =>
    config.recordTypes.find((x) => x.id === typeId)?.fields.map((f) => f.id) ?? [];

  it('a stored total over records of the linked type is hidden once the type is restricted', async () => {
    const { tenantId } = await tenantWith(docOf(...objects), []);
    // The portal user reads every invoice, so the total tells them nothing new.
    const person = await load(ANN, one, [READER], { tenantId });
    expect(person.policy.types[ACCOUNT]?.hidden).toEqual([]);
    expect(fieldsOf(person.config, ACCOUNT)).toEqual(expect.arrayContaining([TOTAL, NUMBERS]));
    // The link reads one invoice, and the total is of all of them; so is what reads the total.
    const link = await asLink(tenantId, INVOICE, newId(), READER);
    expect(link.policy.types[ACCOUNT]?.read.allow).toBe(true);
    expect(link.policy.types[ACCOUNT]?.hidden).toEqual([TOTAL]);
    expect(fieldsOf(link.config, ACCOUNT)).toEqual([ACCOUNT_NAME]);
  });

  it('a link and a portal user with the same role do not share a configuration', async () => {
    const { tenantId } = await tenantWith(docOf(...objects), []);
    const asPerson = () => load(ANN, one, [CUSTOMER], { tenantId });
    const link = () => asLink(tenantId, ACCOUNT, one);
    for (const linkFirst of [true, false]) {
      resetLoaderCaches();
      const [first, second] = linkFirst ? [link, asPerson] : [asPerson, link];
      const [x, y] = [await first(), await second()];
      expect(loaderStats()).toEqual({ resolved: 2, hits: 0 });
      expect(x.config).not.toBe(y.config);
      const [ofLink, ofPerson] = linkFirst ? [x, y] : [y, x];
      const ticket = (config: PortalAccess['config']) =>
        config.recordTypes.find((r) => r.id === TICKET)?.access.create.allow;
      expect([ticket(ofLink.config), ticket(ofPerson.config)]).toEqual([false, true]);
      // Each keeps its own from now on.
      expect((await link()).config).toBe(ofLink.config);
      expect((await asPerson()).config).toBe(ofPerson.config);
      expect(loaderStats()).toEqual({ resolved: 2, hits: 2 });
    }
    // Also where the role lets nobody write, so that both open the very same things.
    resetLoaderCaches();
    const readOnly = {
      [ACCOUNT]: customerRules[ACCOUNT],
      [INVOICE]: customerRules[INVOICE],
    } as typeof customerRules;
    const same = objects.map((o) =>
      o.id === CUSTOMER
        ? portalRole(CUSTOMER, 'x_customer', readOnly, { homePageId: READER_PAGE })
        : o,
    );
    const alike = await tenantWith(
      docOf(...same.filter((o) => ![TOTAL, NUMBERS].includes(o.id))),
      [],
    );
    const person = await load(ANN, one, [CUSTOMER], { tenantId: alike.tenantId });
    const shared = await asLink(alike.tenantId, ACCOUNT, one);
    // The very same types and page; the rest is told to the person only (T20DS04d).
    expect(shared.config.recordTypes).toEqual(person.config.recordTypes);
    expect(shared.config.pages).toEqual(person.config.pages.filter((p) => p.id === READER_PAGE));
    expect(shared.config.pages).toHaveLength(1);
    expect(shared.config).not.toBe(person.config);
    expect(loaderStats()).toEqual({ resolved: 2, hits: 0 });
    // And where a portal user is resolved within the very policy of the link: the mark in the key.
    const live = await loadConfigInput(alike.tenantId);
    const held = heldRolesOf(live, [CUSTOMER], 'portal');
    const narrow = { types: { [ACCOUNT]: shared.policy.types[ACCOUNT] as TypePolicy } };
    const given = [alike.tenantId, live, held, { id: ANN }, FEATURES] as const;
    const within = resolvedFor(...given, 'link', narrow);
    expect(resolvedFor(...given, 'portal', narrow)).not.toBe(within);
    expect(resolvedFor(...given, 'link', narrow)).toBe(within);
  });
});

describe('ids that are no portal role of the tenant', () => {
  it("a member role's id, an unknown id and a role of another tenant give nothing", async () => {
    const none = await load(ANN, one, []);
    expect(none.policy.types).toEqual({});
    expect(none.config).toMatchObject({ heldRoleIds: [], recordTypes: [], pages: [], roles: [] });
    for (const roleId of [CLERK, newId(), FOREIGN]) {
      const alone = await load(ANN, one, [roleId]);
      expect(alone.policy).toEqual(none.policy);
      expect(alone.config).toEqual(none.config);
      const beside = await load(ANN, one, [roleId, CUSTOMER]);
      const plain = await load(ANN, one);
      expect(beside.policy).toEqual(plain.policy);
      expect(beside.config).toBe(plain.config);
    }
    // Control: in its own tenant the foreign role gives what it says.
    const there = await load(ANN, one, [FOREIGN], { tenantId: other.tenantId });
    expect(there.config.heldRoleIds).toEqual([FOREIGN]);
  });

  it('a row of tenant.user_roles, a preview and attributes given with the input give nothing', async () => {
    await setUserRoles(t.db, userActor, NOBODY, [CUSTOMER, CLERK]);
    const plain = await load(NOBODY, null, []);
    expect(plain.policy.types).toEqual({});
    const given = await loadPortalAccess({
      tenantId: t.tenantId,
      portalUser: { id: NOBODY, recordId: null, roleIds: [], portalRecord: one, orgUnits: [one] },
      features: FEATURES,
      preview: { stack: 'full', readOnly: false, asRoles: [CUSTOMER] },
      roles: createRoleCache(),
    } as unknown as LoadPortalAccessInput);
    expect(given).toEqual(plain);
  });
});

describe('the published version only', () => {
  it('an open draft changes nothing; its publish is seen at once', async () => {
    const draftPage = page(newId(), 'x_draft', { roles: [CUSTOMER] });
    const before = await load(ANN, one);
    const body = {
      name: en('x_customer'),
      audience: 'portal',
      grants: {},
      rules: { ...customerRules, [ACCOUNT]: { read: { allow: true } } },
      tagRules: { financial: 'hidden' },
    };
    const { rev, baseVersion } = await draftOps(t, adds(draftPage), updates(CUSTOMER, body));
    expect(baseVersion).toBe(before.version);
    resetLoaderCaches();
    expect(await load(ANN, one)).toEqual(before);
    await discardDraft(t.db, userActor, { expectedRev: rev });

    // Another role of its own, so the customer role stays what the other cases read.
    const added = portalRole(newId(), 'x_reader', { [ACCOUNT]: everything });
    expect((await load(ANN, one, [added.id])).policy.types).toEqual({});
    const version = await publishOps(t, adds(added), adds({ ...draftPage, id: newId() }));
    const after = await load(ANN, one, [added.id]);
    expect(after.version).toBe(version);
    expect(version).toBe(before.version + 1);
    expect(Object.keys(after.policy.types)).toEqual([ACCOUNT]);
    expect((await load(ANN, one)).config.pages).toHaveLength(2);
  });
});

describe('the caches', () => {
  it('a member and a portal user without roles never share a resolved configuration', async () => {
    for (const portalFirst of [true, false]) {
      resetLoaderCaches();
      // The same tenant, version, features and (no) roles: only the audience differs.
      const asPortal = () => load(NOBODY, null, []);
      const asMember = () => member(newId());
      const [first, second] = portalFirst ? [asPortal, asMember] : [asMember, asPortal];
      const [x, y] = [await first(), await second()];
      const [portal, ofMember] = portalFirst ? [x, y] : [y, x];
      expect(pagesOf(portal)).toEqual([]);
      expect(pagesOf(ofMember)).toContain(OPEN_PAGE);
      expect(portal.config.roles).toEqual([]);
      expect(ofMember.config.roles.length).toBeGreaterThan(1);
      expect(loaderStats()).toEqual({ resolved: 2, hits: 0 });
    }
  });

  it('two portal users with equal roles share one that names neither of them', async () => {
    const ann = await load(ANN, one);
    const ben = await load(BEN, two, [CUSTOMER, CUSTOMER]);
    expect(loaderStats()).toEqual({ resolved: 1, hits: 1 });
    expect(ben.config).toBe(ann.config);
    expect(Object.isFrozen(ann.config)).toBe(true);
    const text = JSON.stringify([ann.config, ann.schema]);
    for (const personal of [ANN, BEN, one, two]) expect(text).not.toContain(personal);
    // The record is in the policy, which is never kept.
    expect(JSON.stringify(ann.policy)).toContain(one);
    expect(JSON.stringify(ann.policy)).not.toContain(two);
    expect(JSON.stringify(ben.policy)).toContain(two);
    expect(JSON.stringify(ben.policy)).not.toContain(one);
  });

  it('names nothing the own policy of the portal user refuses, and shares that with their like only', async () => {
    const both = [UNIT_ROLE, RECORD_ROLE];
    const nobody = await load(NOBODY, null, both);
    const ann = await load(ANN, one, both);
    // Without a record the branches of the two roles are alike; with one there are more than a rule
    // may hold, so the policy refuses the type (the premise).
    expect(nobody.policy.types[WIDE]?.read.allow).toBe(true);
    expect(ann.policy.types[WIDE]?.read).toEqual({ allow: false });
    expect(JSON.stringify(nobody.config)).toContain(WIDE);
    for (const named of [WIDE, WIDE_NAME, WIDE_SHOWN, ...LINKS]) {
      expect(JSON.stringify(ann.config)).not.toContain(named);
    }
    expect(ann.config.recordTypes.map((x) => x.id)).toEqual([ACCOUNT]);
    expect((await load(BEN, two, both)).config).toBe(ann.config);
    expect(JSON.stringify(ann.config)).not.toContain(one);
    expect(loaderStats()).toEqual({ resolved: 2, hits: 1 });
  });

  it('the kept roles of the same ids are not those of the other audience', async () => {
    const ids = [CLERK, CUSTOMER];
    for (const portalFirst of [true, false]) {
      resetLoaderCaches();
      if (portalFirst) await load(ANN, one, ids);
      const asMember = await member(clerkId, ids);
      const asPortal = await load(ANN, one, ids);
      expect(asMember.config.heldRoleIds).toEqual([CLERK]);
      expect(asMember.policy.types[ACCOUNT]?.delete.allow).toBe(true);
      expect(asPortal.config.heldRoleIds).toEqual([CUSTOMER]);
      expect(asPortal.policy.types[ACCOUNT]?.delete.allow).toBe(false);
      expect(roleExpansionStats()).toEqual({ expanded: 2, hits: portalFirst ? 1 : 0 });
    }
  });
});

describe('the features', () => {
  it('are core, the portal keys and views.core, of those the tenant has', () => {
    const all = ['inbox.core', 'portal.domains', 'views.core', 'core', 'portal', 'builder'];
    expect(portalFeaturesOf(all)).toEqual(['portal.domains', 'core', 'portal']);
    expect(portalConfigFeatures(all)).toEqual(['portal.domains', 'core', 'portal', 'views.core']);
    expect(portalConfigFeatures(['core', 'inbox.core'])).toEqual(['core']);
    expect(portalConfigFeatures([])).toEqual([]);
  });

  it('a page of a member feature is no page of the portal, also with the feature on', async () => {
    const features = [...FEATURES, 'inbox.core'];
    expect(pagesOf(await load(ANN, one, [CUSTOMER], { features }))).not.toContain(INBOX_PAGE);
    // Control: it is the feature that leaves it out, not its roles.
    const { layers, doc } = await loadConfigInput(t.tenantId);
    const user = { id: ANN };
    const drawn = (given: string[]) =>
      resolveConfig({ layers, doc, features: given }, [CUSTOMER], user, { audience: 'portal' });
    expect(pagesOf({ config: drawn(features) })).toContain(INBOX_PAGE);
    expect(pagesOf({ config: drawn(portalConfigFeatures(features)) })).not.toContain(INBOX_PAGE);
  });

  it('a member feature turned on or off changes neither the result nor the key', async () => {
    const plain = await load(ANN, one);
    const more = await load(ANN, one, [CUSTOMER], {
      features: ['inbox.core', 'changes.feed', ...FEATURES, 'builder'],
    });
    expect(more.config).toBe(plain.config);
    expect(loaderStats()).toEqual({ resolved: 1, hits: 1 });
  });

  it('a view needs views.core', async () => {
    expect((await load(ANN, one)).config.views).toBeUndefined();
    const withViews = await load(ANN, one, [CUSTOMER], { features: [...FEATURES, 'views.core'] });
    expect(withViews.config.views?.map((v) => v.id)).toEqual([VIEW]);
  });
});
