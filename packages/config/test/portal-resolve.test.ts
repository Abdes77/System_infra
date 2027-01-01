// T20BS01 (design part 20, 2.12; Q20.21; configuration.md §5.13): `resolveConfig` for the customer
// portal. What each person sees is written out by hand, never computed by the code under test:
// nothing shows unless it names a held portal role, and no role of a member is held or listed. The
// default audience is `members`, and for every fixture and every case of `resolve-cases.json` the
// portal, which has no portal role there, shows nothing.
import { readdirSync, readFileSync } from 'node:fs';
import { GRANT_KEYS } from '@erp/permissions';
import { describe, expect, it } from 'vitest';
import {
  type BlockNode,
  type ConfigDoc,
  type ConfigInput,
  type ConfigLayer,
  effectiveConfig,
  FEATURE_KEYS,
  type ResolvedConfig,
  type ResolvedNavItem,
  resolveConfig,
  rolesOf,
  stackIssues,
} from '../src/index.ts';
import { resolvePreview } from '../src/resolve.ts';
import table from './contract/resolve-cases.json';

const id = (n: number): string => `0190f20b-0002-7000-8000-${String(n).padStart(12, '0')}`;
const USER = id(1);
const PORTAL = { audience: 'portal' } as const;

const INVOICE = id(10);
const NUMBER = id(11);
const MARGIN = id(12);
const TICKET = id(13);
const TITLE = id(14);
/** Portal roles: a customer (invoices without the margin), a partner (tickets too), an unused one. */
const CUSTOMER = id(20);
const PARTNER = id(21);
const UNUSED = id(22);
/** Roles of members: a clerk who may do everything, and one who holds nothing of note. */
const CLERK = id(23);
const GUEST = id(24);

type Body = Record<string, unknown>;
const en = (text: string) => ({ en: text });
const named = (n: number, roles?: string[]) => ({
  id: id(n),
  ...(roles === undefined ? {} : { roles }),
});
const text = (n: number, roles?: string[], settings: Body = {}): BlockNode =>
  ({ ...named(n, roles), type: 'text', v: 1, settings }) as BlockNode;
const box = (n: number, children: BlockNode[], roles?: string[]): BlockNode =>
  ({ ...named(n, roles), type: 'container', v: 1, settings: {}, children }) as BlockNode;

const object = (kind: string, n: string, key: string, body: Body) => ({
  id: n,
  kind,
  key: `x_${key}`,
  rev: 1,
  body,
});
const withRoles = (roles?: string[]) => (roles === undefined ? {} : { roles });
const page = (n: number, key: string, root: BlockNode, roles?: string[], extra: Body = {}) =>
  object('page', id(n), key, {
    title: en(key),
    params: [],
    vars: [],
    root,
    ...withRoles(roles),
    ...extra,
  });
const nav = (n: number, key: string, order: number, roles?: string[], extra: Body = {}) =>
  object('nav_item', id(n), key, { label: en(key), order, ...withRoles(roles), ...extra });
const view = (n: number, key: string, roles?: string[], extra: Body = {}) =>
  object('view', id(n), key, { name: en(key), typeId: INVOICE, ...withRoles(roles), ...extra });
const ALL = {
  read: { allow: true },
  create: { allow: true },
  update: { allow: true },
  delete: { allow: true },
};
const READ = { read: { allow: true } };

const OPEN = id(100);
const FOR_CUSTOMER = id(101);
const FOR_PARTNER = id(102);
const VIEW_FREE = id(300);

const OBJECTS = [
  object('record_type', INVOICE, 'invoice', {
    name: en('Invoice'),
    pluralName: en('Invoices'),
    storage: 'json',
  }),
  object('field', NUMBER, 'number', { typeId: INVOICE, type: 'text', name: en('No'), order: 1 }),
  object('field', MARGIN, 'margin', { typeId: INVOICE, type: 'number', name: en('M'), order: 2 }),
  object('record_type', TICKET, 'ticket', {
    name: en('Ticket'),
    pluralName: en('Tickets'),
    storage: 'json',
  }),
  object('field', TITLE, 'title', { typeId: TICKET, type: 'text', name: en('Title'), order: 1 }),

  object('role', CUSTOMER, 'customer', {
    name: en('Customer'),
    audience: 'portal',
    grants: {},
    rules: { [INVOICE]: { ...READ, fields: { [MARGIN]: 'hidden' } } },
    homePageId: FOR_CUSTOMER,
    order: 2,
  }),
  object('role', PARTNER, 'partner', {
    name: en('Partner'),
    audience: 'portal',
    grants: {},
    rules: { [TICKET]: { ...READ, create: { allow: true } } },
    homePageId: FOR_PARTNER,
    order: 1,
  }),
  object('role', UNUSED, 'unused', {
    name: en('Unused'),
    audience: 'portal',
    grants: {},
    rules: { [INVOICE]: ALL, [TICKET]: ALL },
    homePageId: OPEN,
    order: 0,
  }),
  object('role', CLERK, 'clerk', {
    name: en('Clerk'),
    grants: { customize: true, manageMembers: true },
    rules: { [INVOICE]: ALL, [TICKET]: ALL },
    homePageId: OPEN,
  }),
  object('role', GUEST, 'guest', { name: en('Guest'), audience: 'members', grants: {}, rules: {} }),

  page(100, 'open', text(1000)),
  page(
    101,
    'for_customer',
    box(1010, [
      text(1011),
      text(1012, [CUSTOMER]),
      text(1013, [CLERK]),
      text(1014, [PARTNER]),
      box(1015, [text(1016, [CUSTOMER])], [PARTNER]),
      text(1017, undefined, { viewId: VIEW_FREE }),
    ]),
    [CUSTOMER],
  ),
  page(102, 'for_partner', text(1020), [PARTNER, CLERK]),
  page(103, 'for_clerk', text(1030), [CLERK]),
  page(104, 'root_limited', box(1040, [], [PARTNER]), [CUSTOMER]),
  page(105, 'with_feature', text(1050), [CUSTOMER], { feature: 'builder' }),

  nav(200, 'customer', 1, [CUSTOMER], { pageId: FOR_CUSTOMER }),
  nav(201, 'customer_free', 2, undefined, { pageId: FOR_CUSTOMER }),
  nav(202, 'to_open', 3, [CUSTOMER], { pageId: OPEN }),
  nav(203, 'clerk', 4, [CLERK], { pageId: OPEN }),
  nav(210, 'group', 5, [CUSTOMER, PARTNER]),
  nav(211, 'nested', 2, [CUSTOMER], { parentId: id(210), pageId: FOR_CUSTOMER }),
  nav(212, 'nested_free', 1, undefined, { parentId: id(210), pageId: FOR_CUSTOMER }),
  nav(213, 'nested_partner', 3, [PARTNER], { parentId: id(210), pageId: FOR_PARTNER }),
  nav(220, 'group_free', 6),
  nav(221, 'under_free', 1, [CUSTOMER], { parentId: id(220), pageId: FOR_CUSTOMER }),
  nav(230, 'group_empty', 7, [CUSTOMER]),
  nav(231, 'only_free', 1, undefined, { parentId: id(230), pageId: FOR_CUSTOMER }),

  view(300, 'view_free'),
  view(301, 'view_customer', [CUSTOMER], { columns: [NUMBER] }),
  view(302, 'view_clerk', [CLERK]),
  view(303, 'view_margin', [CUSTOMER], { columns: [NUMBER, MARGIN] }),
  view(304, 'view_both', [CUSTOMER, CLERK]),
];
const FEATURES = ['core', 'builder', 'views.core'];
const inputOf = (objects: unknown[], features: readonly string[] = FEATURES): ConfigInput => ({
  layers: [],
  doc: { schemaVersion: 2, objects },
  features,
});
const INPUT = inputOf(OBJECTS);

const ask = (roles: string[], input = INPUT, user: string | null = USER) =>
  resolveConfig(input, roles, { id: user }, PORTAL);
const tree = (items: ResolvedNavItem[]): string =>
  items.map((i) => `${i.key}${i.children.length > 0 ? `[${tree(i.children)}]` : ''}`).join(' ');
const nodesOf = (node: BlockNode): string[] => [
  node.id,
  ...(node.children ?? []).flatMap((c) => nodesOf(c)),
];
const seen = (r: ResolvedConfig) => ({
  pages: r.pages.map((p) => p.key).join(' '),
  nav: tree(r.navigation),
  views: (r.views ?? []).map((v) => v.key).join(' '),
  types: r.recordTypes.map((t) => `${t.key}: ${t.fields.map((f) => f.key).join(' ')}`),
  held: r.heldRoleIds,
  roles: r.roles.map((x) => x.key).join(' '),
  home: r.homePageId,
});
const NO_GRANT = Object.fromEntries(GRANT_KEYS.map((k) => [k, false]));
/** What a person of the portal gets who holds no portal role. */
const NOTHING: ResolvedConfig = {
  recordTypes: [],
  navigation: [],
  pages: [],
  roles: [],
  heldRoleIds: [],
  grants: NO_GRANT as ResolvedConfig['grants'],
};

describe('the portal audience, rule by rule', () => {
  it('the stack is sound', () => {
    expect(stackIssues({ layers: [], doc: INPUT.doc })).toEqual([]);
  });

  it('a customer: what names the role, and nothing else', () => {
    expect(seen(ask([CUSTOMER]))).toEqual({
      pages: 'x_for_customer x_with_feature',
      nav: 'x_customer x_group[x_nested]',
      views: 'x_view_both x_view_customer',
      types: ['x_invoice: x_number'],
      held: [CUSTOMER],
      roles: 'x_customer',
      home: FOR_CUSTOMER,
    });
  });

  it('a partner: another page, another item of the same group, no view', () => {
    const result = ask([PARTNER]);
    expect(seen(result)).toEqual({
      pages: 'x_for_partner',
      nav: 'x_group[x_nested_partner]',
      views: '',
      types: ['x_ticket: x_title'],
      held: [PARTNER],
      roles: 'x_partner',
      home: FOR_PARTNER,
    });
    expect('views' in result).toBe(false);
    expect(result.recordTypes[0]?.access).toEqual({
      read: { allow: true },
      create: { allow: true },
      update: { allow: false },
      delete: { allow: false },
    });
  });

  it('both roles: the union, a page whose root names the other role, the home page by order', () => {
    expect(seen(ask([CUSTOMER, PARTNER]))).toEqual({
      pages: 'x_for_customer x_for_partner x_root_limited x_with_feature',
      nav: 'x_customer x_group[x_nested x_nested_partner]',
      views: 'x_view_both x_view_customer',
      types: ['x_invoice: x_number', 'x_ticket: x_title'],
      held: [CUSTOMER, PARTNER],
      roles: 'x_customer x_partner',
      home: FOR_PARTNER,
    });
  });

  it('a page without its feature is dropped as for a member', () => {
    const r = ask([CUSTOMER], inputOf(OBJECTS, ['views.core']));
    expect(r.pages.map((p) => p.key)).toEqual(['x_for_customer']);
    expect(ask([CUSTOMER], inputOf(OBJECTS, ['core'])).views).toBeUndefined();
  });

  it('a block node without `roles` shows to whoever sees the page; one of another role goes', () => {
    const blocks = (roles: string[]) =>
      nodesOf(ask(roles).pages.find((p) => p.id === FOR_CUSTOMER)?.root as BlockNode);
    expect(blocks([CUSTOMER])).toEqual([1010, 1011, 1012, 1017].map(id));
    expect(blocks([CUSTOMER, PARTNER])).toEqual([1010, 1011, 1012, 1014, 1015, 1016, 1017].map(id));
    // The role of a member among the ids shows no block of theirs.
    expect(blocks([CUSTOMER, CLERK])).toEqual([1010, 1011, 1012, 1017].map(id));
    expect(JSON.stringify(ask([CUSTOMER]).pages)).not.toContain('"roles"');
  });

  it('a hidden field is in no list, no view, and its id nowhere in the result', () => {
    expect(JSON.stringify(ask([CUSTOMER]))).not.toContain(MARGIN);
  });

  it('a page of the portal names no field hidden from the portal roles held (§5.9)', () => {
    const names = page(
      106,
      'names_margin',
      box(1060, [
        text(1061, undefined, { columns: [NUMBER, MARGIN] }),
        text(1062, undefined, { fieldId: MARGIN }),
      ]),
      [CUSTOMER, CLERK],
    );
    const input = inputOf([...OBJECTS, names]);
    const rootFor = (r: ResolvedConfig) => r.pages.find((p) => p.id === id(106))?.root as BlockNode;
    const customer = ask([CUSTOMER], input);
    expect(JSON.stringify(customer)).not.toContain(MARGIN);
    expect(nodesOf(rootFor(customer))).toEqual([1060, 1061].map(id));
    expect(rootFor(customer).children?.[0]?.settings).toEqual({ columns: [NUMBER] });
    // Whether a role that is not of the portal reads the field changes nothing there.
    expect(ask([CUSTOMER, CLERK], input)).toStrictEqual(customer);
    // A member who sees the field has the page as stored.
    const clerk = resolveConfig(input, [CLERK], { id: USER });
    expect(nodesOf(rootFor(clerk))).toEqual([1060, 1061, 1062].map(id));
  });

  it('a button to a page of members only is not there, nor a page that was only that way (§5.6)', () => {
    const press = (n: number, pageId: string): BlockNode =>
      ({
        ...named(n),
        type: 'button',
        v: 1,
        settings: { label: en(`Press ${n}`) },
        on: { click: { do: 'openPage', pageId } },
      }) as BlockNode;
    const blank = (n: number, children: BlockNode[]): BlockNode =>
      ({ ...text(n, undefined, { text: en(' ') }), children }) as BlockNode;
    const both = [CUSTOMER, CLERK];
    const input = inputOf([
      ...OBJECTS.map((o) =>
        o.id === CUSTOMER ? { ...o, body: { ...o.body, homePageId: id(107) } } : o,
      ),
      // `OPEN` names no role and page 103 that of a member: neither shows in the portal.
      page(106, 'ways', box(1060, [press(1061, OPEN), press(1062, FOR_CUSTOMER)]), both),
      page(107, 'only_way', blank(1070, [press(1071, id(103))]), both),
      page(108, 'emptied', blank(1080, [text(1081, [CLERK], { text: en('Office') })]), both),
      nav(240, 'only_way', 8, both, { pageId: id(107) }),
      nav(241, 'emptied', 9, both, { pageId: id(108) }),
    ]);
    const customer = ask([CUSTOMER], input);
    expect(seen(customer)).toMatchObject({
      pages: 'x_for_customer x_ways x_with_feature',
      nav: 'x_customer x_group[x_nested]',
      home: undefined,
    });
    expect(nodesOf(customer.pages.find((p) => p.id === id(106))?.root as BlockNode)).toEqual(
      [1060, 1062].map(id),
    );
    const answer = JSON.stringify(customer);
    for (const gone of [OPEN, id(103), id(107), id(108), 'only_way', 'emptied', 'Press 1061']) {
      expect(answer).not.toContain(gone);
    }
    // The clerk, a member, gets the three pages with every block.
    const clerk = resolveConfig(input, [CLERK], { id: USER });
    for (const [n, nodes] of [
      [106, [1060, 1061]],
      [107, [1070, 1071]],
      [108, [1080, 1081]],
    ] as const) {
      const given = clerk.pages.find((p) => p.id === id(n))?.root as BlockNode;
      expect(nodesOf(given)).toEqual(nodes.map(id));
    }
  });

  it('nor a print button to a template of members only, nor the slot of a tab that went (§5.6, §5.9)', () => {
    const print = (n: number, templatePageId?: string): BlockNode =>
      ({
        ...named(n),
        type: 'print.button',
        v: 1,
        settings: { typeId: INVOICE, templatePageId, label: en(`Print ${n}`) },
      }) as BlockNode;
    const both = [CUSTOMER, CLERK];
    const tabs = {
      ...named(1160),
      type: 'tabs',
      v: 1,
      settings: {
        tabs: [
          { id: 'one', label: en('One') },
          { id: 'two', label: en(`Of ${MARGIN}`) },
        ],
      },
      slots: { one: [text(1161)], two: [text(1162, undefined, { text: en('Office words') })] },
    } as unknown as BlockNode;
    const input = inputOf([
      ...OBJECTS,
      // `OPEN` names no role and page 103 that of a member: neither shows in the portal.
      page(116, 'prints', box(1163, [print(1164, OPEN), print(1165, FOR_CUSTOMER), tabs]), both),
      page(117, 'only_print', print(1171, id(103)), both),
    ]);
    const customer = ask([CUSTOMER], input);
    const rootOf = (r: ResolvedConfig, n: number) => r.pages.find((p) => p.id === id(n))?.root;
    const given = rootOf(customer, 116) as BlockNode;
    expect(given.children?.map((n) => n.id)).toEqual([1165, 1160].map(id));
    expect(Object.keys(given.children?.[1]?.slots ?? {})).toEqual(['one']);
    const answer = JSON.stringify(customer);
    for (const gone of [OPEN, id(103), id(117), id(1162), 'Office words', 'Print 1164']) {
      expect(answer).not.toContain(gone);
    }
    const clerk = resolveConfig(input, [CLERK], { id: USER });
    expect(rootOf(clerk, 116)?.children?.[1]).toEqual(tabs);
    expect(rootOf(clerk, 117)).toBeDefined();
  });

  it('no data source is given, whatever its roles name and whatever is on (§5.13)', () => {
    const source = (n: number, key: string, roles?: string[]) =>
      object('data_source', id(n), key, {
        name: en(key),
        kind: 'connector',
        connectionKey: 'books',
        operation: 'get',
        input: {},
        params: [],
        rows: { format: 'csv' },
        columns: [{ key: 'number', name: en('Number'), type: 'text', from: 'number' }],
        ...withRoles(roles),
      });
    const objects = [
      ...OBJECTS,
      source(400, 'free'),
      source(401, 'for_customer', [CUSTOMER]),
      source(402, 'for_both', [CUSTOMER, CLERK]),
    ];
    const input = inputOf(objects, [...FEATURES, 'datasources.core']);
    expect(stackIssues({ layers: [], doc: input.doc })).toEqual([]);
    for (const roles of [[], [CUSTOMER], [CUSTOMER, CLERK]]) {
      expect('dataSources' in ask(roles, input)).toBe(false);
      expect(ask(roles, input)).toStrictEqual(ask(roles));
    }
    // A member has those that name no role or one of theirs, a portal role assigned to them or not.
    const keys = (roles: string[]) =>
      (resolveConfig(input, roles, { id: USER }).dataSources ?? []).map((s) => s.key);
    expect(keys([CLERK, CUSTOMER])).toEqual(['x_for_both', 'x_free']);
    expect(keys([CUSTOMER])).toEqual(['x_free']);

    // A preview as portal roles is drawn as the portal draws (§8.3): none, also for a clerk who is
    // given two of them and whose grants would give them those of the draft.
    const publisher = object('role', CLERK, 'clerk', {
      name: en('Clerk'),
      grants: { 'config.edit.workflows': true, 'config.publish': true },
      rules: { [INVOICE]: ALL, [TICKET]: ALL },
    });
    const stack = inputOf([...objects.filter((o) => o.id !== CLERK), publisher], input.features);
    const effective = effectiveConfig(stack);
    const held = rolesOf(effective, [CLERK]);
    const drawnAs = (role: string, audience: 'members' | 'portal') => {
      const viewed = rolesOf(effective, [role], undefined, audience);
      const live = { effective, held, viewed };
      const { config, drawn } = resolvePreview(stack, [role], { id: USER }, live, { audience });
      return [config, drawn].map((r) => r.dataSources?.map((s) => s.key));
    };
    expect(drawnAs(CUSTOMER, 'portal')).toEqual([undefined, undefined]);
    // Control: the same preview as the clerk's own role has those that name no role or theirs.
    const both = ['x_for_both', 'x_free'];
    expect(drawnAs(CLERK, 'members')).toEqual([both, both]);
  });

  it('the home page: a role whose page the person does not see is passed over', () => {
    expect(ask([UNUSED]).homePageId).toBeUndefined();
    expect('homePageId' in ask([UNUSED])).toBe(false);
    expect(ask([UNUSED, CUSTOMER]).homePageId).toBe(FOR_CUSTOMER);
  });

  it('`roles` lists the held roles only, each marked; no other name leaves the server', () => {
    const result = ask([CUSTOMER, CLERK, GUEST]);
    expect(result.roles).toEqual([
      { id: CUSTOMER, key: 'x_customer', name: en('Customer'), audience: 'portal' },
    ]);
    expect(JSON.stringify(result)).not.toMatch(/Clerk|Partner|Unused|Guest/);
  });

  it('roles of members, unknown ids, no role and nobody signed in: nothing at all', () => {
    expect(ask([CLERK, GUEST])).toStrictEqual(NOTHING);
    expect(ask([id(999)])).toStrictEqual(NOTHING);
    expect(ask([])).toStrictEqual(NOTHING);
    expect(ask([CUSTOMER, PARTNER, CLERK], INPUT, null)).toStrictEqual(NOTHING);
    // A role of a member beside a portal role adds nothing.
    expect(ask([CUSTOMER, CLERK])).toStrictEqual(ask([CUSTOMER]));
  });

  it('every grant is false, whatever a stored portal role says', () => {
    const grants = Object.fromEntries(GRANT_KEYS.map((k) => [k, true]));
    const objects = OBJECTS.map((o) =>
      o.id === CUSTOMER ? { ...o, body: { ...o.body, grants } } : o,
    );
    expect(ask([CUSTOMER], inputOf(objects)).grants).toEqual(NO_GRANT);
    expect(ask([CUSTOMER], inputOf(objects))).toStrictEqual(ask([CUSTOMER]));
    expect(resolveConfig(inputOf(objects), [CUSTOMER], { id: USER }).grants).toEqual(NO_GRANT);
  });
});

describe('what the office wrote for itself, and what the store calculates as the system', () => {
  // An order of an account; its lines are read through it, its claims through no link at all.
  const [ACCOUNT, ORDER, LINE, CLAIM] = [id(500), id(501), id(502), id(503)];
  const [NAME, NO, OF, SECOND, PRICE, KIND] = [510, 511, 512, 513, 514, 515].map(id) as string[];
  const [TAKEN, AGAIN, TOTAL, CLAIMED, NOW, OPAQUE] = [520, 521, 522, 523, 524, 525].map(id);
  const [ROLE, WHOLE, OFFICE] = [id(530), id(531), id(532)];
  const recordType = (n: string, key: string, more: Body = {}) =>
    object('record_type', n, key, { name: en(key), pluralName: en(key), storage: 'json', ...more });
  const field = (n: string | undefined, typeId: string, key: string, more: Body = {}) =>
    object('field', n as string, key, { typeId, name: en(key), order: 1, type: 'text', ...more });
  const reference = (targetTypeId: string) => ({ type: 'reference', targetTypeId, indexed: true });
  const stored = (formula: string, type = 'text') => ({
    type,
    computed: { formula, stored: true },
  });
  const mine = (left: string) => ({
    allow: true,
    when: { v: 1, root: { op: 'eq', left: { field: left }, right: { var: 'user.portalRecord' } } },
  });
  const notSecret = {
    allow: true,
    when: { v: 1, root: { op: 'ne', left: { field: 'id' }, right: { value: id(599) } } },
  };
  const rules = {
    [ACCOUNT]: { read: mine('id') },
    [ORDER]: { read: mine(OF as string), delete: notSecret, actions: { export: notSecret } },
    [LINE]: { read: { allow: true, via: [{ field: id(540) }] } },
    [CLAIM]: { read: mine(id(543)) },
  };
  const portalRole = (n: string, key: string, of: Body) =>
    object('role', n, key, { name: en(key), audience: 'portal', grants: {}, rules: of });
  const objects = [
    recordType(ACCOUNT, 'account'),
    field(NAME, ACCOUNT, 'name'),
    recordType(ORDER, 'order', {
      rules: [{ id: id(550), check: 'x_no <> "RULE LITERAL"', message: en('Shown'), fieldId: NO }],
    }),
    field(NO, ORDER, 'no', { tags: ['officetag'], showWhen: { formula: 'x_kind <> "SHOWN"' } }),
    field(KIND, ORDER, 'kind', { defaultValue: { formula: '"DEFAULT LITERAL"' } }),
    field(OF, ORDER, 'of', reference(ACCOUNT)),
    field(SECOND, ORDER, 'second', reference(ACCOUNT)),
    field(PRICE, ORDER, 'price', { type: 'number', computed: { formula: 'LEN("MARKUP") * 2' } }),
    field(TAKEN, ORDER, 'taken', stored('x_second.x_name')),
    field(AGAIN, ORDER, 'again', { computed: { formula: 'UPPER(x_taken)' } }),
    field(TOTAL, ORDER, 'total', stored('SUM(x_line.x_amount)', 'number')),
    field(CLAIMED, ORDER, 'claimed', stored('SUM(x_claim.x_claim_amount)', 'number')),
    field(NOW, ORDER, 'now', { computed: { formula: 'x_second.x_name' } }),
    recordType(LINE, 'line'),
    field(id(540), LINE, 'line_order', reference(ORDER)),
    field(id(541), LINE, 'amount', { type: 'number' }),
    recordType(CLAIM, 'claim'),
    field(id(542), CLAIM, 'claim_order', reference(ORDER)),
    field(id(543), CLAIM, 'claim_of', reference(ACCOUNT)),
    field(id(544), CLAIM, 'claim_amount', { type: 'number' }),
    portalRole(ROLE, 'narrow', rules),
    portalRole(WHOLE, 'whole', { ...rules, [ACCOUNT]: READ, [CLAIM]: READ }),
    object('role', OFFICE, 'office', {
      name: en('Office'),
      grants: {},
      rules: { [ORDER]: { ...ALL, delete: notSecret }, [ACCOUNT]: { read: mine('id') } },
    }),
    page(560, 'orders', text(5600, undefined, { columns: [NO, TAKEN] }), [ROLE, WHOLE]),
    view(561, 'taken', [ROLE, WHOLE], { typeId: ORDER, columns: [NO, TAKEN] }),
  ];
  const input = inputOf(objects);
  const orderOf = (r: ResolvedConfig) => r.recordTypes.find((x) => x.id === ORDER);
  const fieldsOf = (r: ResolvedConfig) => orderOf(r)?.fields.map((f) => f.id);
  const member = resolveConfig(input, [OFFICE], { id: USER });

  it('the stack is sound', () => {
    expect(stackIssues({ layers: [], doc: input.doc })).toEqual([]);
  });

  it('a stored field over records the role is not known to read is hidden, with what reads it', () => {
    const shown = fieldsOf(ask([ROLE], input));
    for (const gone of [TAKEN, AGAIN, CLAIMED]) expect(shown).not.toContain(gone);
    // Calculated when read, by the reader's own rules; and a total over the order's own lines.
    expect(shown).toEqual(expect.arrayContaining([NOW, TOTAL, PRICE]));
    const drawn = ask([ROLE], input);
    expect(drawn.views).toBeUndefined();
    expect(JSON.stringify(drawn)).not.toContain(TAKEN);
    // Who reads every account and every claim is shown all of it, and so is a member.
    expect(fieldsOf(ask([WHOLE], input))).toEqual(
      expect.arrayContaining([TAKEN, AGAIN, TOTAL, CLAIMED]),
    );
    expect(ask([WHOLE], input).views).toHaveLength(1);
    expect(fieldsOf(member)).toEqual(expect.arrayContaining([TAKEN, AGAIN]));
  });

  it('a total over lines is hidden once the order is itself read through a link', () => {
    // A link rule follows one step, so the lines of such an order are not read through it.
    const through = { ...rules, [ORDER]: { read: { allow: true, via: [{ field: OF }] } } };
    const other = objects.map((o) => (o.id === ROLE ? portalRole(ROLE, 'narrow', through) : o));
    const shown = fieldsOf(ask([ROLE], inputOf(other)));
    expect(shown).toContain(NO);
    expect(shown).not.toContain(TOTAL);
  });

  it('a total over lines is hidden when the role reads only some lines of the order', () => {
    const some = { ...rules, [LINE]: { read: { ...notSecret, via: [{ field: id(540) }] } } };
    const other = objects.map((o) => (o.id === ROLE ? portalRole(ROLE, 'narrow', some) : o));
    const shown = fieldsOf(ask([ROLE], inputOf(other)));
    expect(shown).toContain(NO);
    expect(shown).not.toContain(TOTAL);
  });

  it('a stored field whose formula cannot be read is hidden', () => {
    const broken = field(OPAQUE, ORDER, 'broken', stored('x_gone.x_name +'));
    const shown = fieldsOf(ask([WHOLE], inputOf([...objects, broken])));
    expect(shown).toContain(TAKEN);
    expect(shown).not.toContain(OPAQUE);
  });

  it('no formula, check, default, condition or tag leaves the server; what draws a form does', () => {
    const drawn = ask([WHOLE], input);
    const type = orderOf(drawn);
    const of = (n: string | undefined) => type?.fields.find((f) => f.id === n);
    const written = /RULE LITERAL|DEFAULT LITERAL|MARKUP|officetag|x_second\.|SUM\(|UPPER/;
    expect(JSON.stringify(drawn)).not.toMatch(written);
    expect(JSON.stringify(drawn)).not.toContain(id(599));
    expect(of(PRICE)).toMatchObject({ readonly: true, computed: { formula: '' } });
    expect(of(TAKEN)?.computed).toEqual({ formula: '', stored: true });
    expect(of(KIND)).not.toHaveProperty('defaultValue');
    expect(of(NO)).not.toHaveProperty('tags');
    expect(of(NO)?.showWhen).toEqual({ formula: 'x_kind <> "SHOWN"' });
    expect(type?.rules).toEqual([{ id: id(550), check: '', message: en('Shown'), fieldId: NO }]);
    expect(type?.access.delete).toEqual({ allow: true, opaque: true });
    expect(type?.access.export).toEqual({ allow: true, opaque: true });
    // A member is given them as before.
    const office = JSON.stringify(member);
    for (const word of ['RULE LITERAL', 'DEFAULT LITERAL', 'MARKUP', 'officetag', id(599)]) {
      expect(office).toContain(word);
    }
  });

  it('a preview as portal roles leaves out the same, whatever the previewer reads', () => {
    const all = Object.fromEntries([ACCOUNT, ORDER, LINE, CLAIM].map((n) => [n, ALL]));
    const boss = object('role', id(533), 'boss', { name: en('Boss'), grants: {}, rules: all });
    const stack = inputOf([...objects, boss]);
    const effective = effectiveConfig(stack);
    const drawnAs = (role: string) => {
      const live = {
        effective,
        held: rolesOf(effective, [boss.id]),
        viewed: rolesOf(effective, [role], undefined, 'portal'),
      };
      return resolvePreview(stack, [role], { id: USER }, live, PORTAL);
    };
    for (const drawn of Object.values(drawnAs(ROLE))) {
      expect(fieldsOf(drawn)).toContain(TOTAL);
      expect(JSON.stringify(drawn)).not.toContain(TAKEN);
      expect(JSON.stringify(drawn)).not.toMatch(/RULE LITERAL|DEFAULT LITERAL|MARKUP|officetag/);
    }
    expect(fieldsOf(drawnAs(WHOLE).config)).toContain(TAKEN);
  });
});

describe('a member', () => {
  const member = (roles: string[], input = INPUT) => resolveConfig(input, roles, { id: USER });

  it('with a portal role assigned holds nothing through it', () => {
    expect(member([CUSTOMER, PARTNER, UNUSED])).toStrictEqual(member([]));
    expect(member([CLERK, CUSTOMER, UNUSED])).toStrictEqual(member([CLERK]));
    expect(seen(member([CUSTOMER]))).toEqual({
      pages: 'x_open',
      nav: '',
      views: '',
      types: [],
      held: [],
      roles: 'x_clerk x_customer x_guest x_partner x_unused',
      home: undefined,
    });
  });

  it('is told which listed roles are portal roles, and nothing on any other', () => {
    expect(member([]).roles).toStrictEqual([
      { id: CLERK, key: 'x_clerk', name: en('Clerk') },
      { id: CUSTOMER, key: 'x_customer', name: en('Customer'), audience: 'portal' },
      { id: GUEST, key: 'x_guest', name: en('Guest') },
      { id: PARTNER, key: 'x_partner', name: en('Partner'), audience: 'portal' },
      { id: UNUSED, key: 'x_unused', name: en('Unused'), audience: 'portal' },
    ]);
  });
});

describe('the two effects of leaving views out (§5.13)', () => {
  const viewKeys = (r: ResolvedConfig) => (r.views ?? []).map((v) => v.key);

  it('a block of a portal page that names a view without a portal role finds no view', () => {
    const result = ask([CUSTOMER]);
    const root = result.pages.find((p) => p.id === FOR_CUSTOMER)?.root;
    const block = root?.children?.find((c) => c.id === id(1017));
    expect(block?.settings).toEqual({ viewId: VIEW_FREE });
    expect((result.views ?? []).some((v) => v.id === VIEW_FREE)).toBe(false);
    // A member who reads the type has it.
    const clerk = resolveConfig(INPUT, [CLERK], { id: USER });
    expect((clerk.views ?? []).some((v) => v.id === VIEW_FREE)).toBe(true);
  });

  it('a view, a page or an item given to a portal role shows to a member only when their role is named too', () => {
    const PAGE = id(110);
    const stack = (roles?: string[]) =>
      inputOf([
        ...OBJECTS.filter((o) => o.kind === 'role' || o.kind === 'record_type'),
        ...OBJECTS.filter((o) => o.kind === 'field'),
        page(100, 'open', text(1000)),
        page(101, 'for_customer', text(1010), [CUSTOMER]),
        page(102, 'for_partner', text(1020), [PARTNER]),
        page(110, 'shared', text(1100), roles),
        nav(240, 'shared', 1, roles, { pageId: PAGE }),
        view(310, 'shared', roles),
      ]);
    const shows = (r: ResolvedConfig) => [
      r.pages.some((p) => p.id === PAGE),
      tree(r.navigation) === 'x_shared',
      viewKeys(r).includes('x_shared'),
    ];
    const clerk = (roles?: string[]) => shows(resolveConfig(stack(roles), [CLERK], { id: USER }));
    const customer = (roles?: string[]) => shows(ask([CUSTOMER], stack(roles)));
    const yes = [true, true, true];
    const no = [false, false, false];
    expect([clerk(), customer()]).toEqual([yes, no]);
    expect([clerk([CUSTOMER]), customer([CUSTOMER])]).toEqual([no, yes]);
    expect([clerk([CUSTOMER, CLERK]), customer([CUSTOMER, CLERK])]).toEqual([yes, yes]);
    expect([clerk([CUSTOMER, GUEST]), customer([CUSTOMER, GUEST])]).toEqual([no, yes]);
  });
});

describe('equal inputs give equal results', () => {
  it('the order of roles, features and objects, and an id given twice, change nothing', () => {
    const flipped = inputOf([...OBJECTS].reverse(), [...FEATURES].reverse());
    for (const roles of [[CUSTOMER], [PARTNER], [CUSTOMER, PARTNER, CLERK, UNUSED]]) {
      const result = ask(roles);
      expect(ask([...roles].reverse(), flipped)).toStrictEqual(result);
      expect(ask([...roles, ...roles])).toStrictEqual(result);
      expect(JSON.parse(JSON.stringify(result))).toStrictEqual(result);
    }
  });

  it('changes no argument', () => {
    const before = structuredClone(INPUT);
    ask([CUSTOMER, PARTNER]);
    expect(INPUT).toStrictEqual(before);
  });
});

// ---------- every stored case ----------

interface Fixture {
  templateId?: string;
  version?: number;
  on?: string[];
  doc: ConfigDoc;
}
const FIXTURES = new URL('../fixtures/', import.meta.url);
const read = (folder: string, file: string): Fixture =>
  JSON.parse(readFileSync(new URL(`${folder}/${file}`, FIXTURES), 'utf8')) as Fixture;
const layerOf = (f: Fixture) =>
  ({ templateId: f.templateId, version: f.version, doc: f.doc }) as ConfigLayer;

const FIXTURE_INPUTS: [string, ConfigInput][] = ['v1', 'v2'].flatMap((folder) =>
  readdirSync(new URL(folder, FIXTURES))
    .filter((file) => file.endsWith('.json'))
    .sort()
    .map((file): [string, ConfigInput] => {
      const f = read(folder, file);
      const layers =
        f.templateId === undefined
          ? (f.on ?? []).map((on) => layerOf(read(folder, on)))
          : [layerOf(f)];
      const doc = f.templateId === undefined ? f.doc : { schemaVersion: 2, objects: [] };
      return [`${folder}/${file}`, { layers, doc, features: FEATURE_KEYS }];
    }),
);
const roleIdsOf = (input: ConfigInput): string[] => [
  ...new Set(
    [...input.layers.map((l) => l.doc), input.doc].flatMap((d) =>
      ((d as ConfigDoc).objects ?? []).filter((o) => o.kind === 'role').map((o) => o.id),
    ),
  ),
];

/** The default is `members`; and where no role is a portal role the portal shows nothing. */
function sameAsBefore(input: ConfigInput, roles: readonly string[], user: string | null): void {
  const plain = resolveConfig(input, roles, { id: user });
  expect(resolveConfig(input, roles, { id: user }, { audience: 'members' })).toStrictEqual(plain);
  expect(resolveConfig(input, roles, { id: user }, {})).toStrictEqual(plain);
  expect(resolveConfig(input, roles, { id: user }, PORTAL)).toStrictEqual(NOTHING);
}

describe('without a portal role: the default is as before, the portal shows nothing', () => {
  it.each(FIXTURE_INPUTS)('fixture %s', (_name, input) => {
    const all = roleIdsOf(input);
    for (const roles of [[], ...all.map((r) => [r]), all]) sameAsBefore(input, roles, USER);
    sameAsBefore(input, all, null);
  });

  interface Case {
    name: string;
    layers: string[];
    doc: string;
    features: string[];
    roles: string[];
    user: string | null;
    expected: { error?: unknown };
  }
  const layers = table.layers as unknown as Record<string, ConfigLayer>;
  const docs = table.docs as unknown as Record<string, unknown>;
  it.each(table.cases as unknown as Case[])('case: $name', (c) => {
    const input: ConfigInput = {
      layers: c.layers.map((name) => layers[name] as ConfigLayer),
      doc: docs[c.doc],
      features: c.features,
    };
    if (c.expected.error !== undefined) {
      for (const audience of ['members', 'portal'] as const) {
        const call = () => resolveConfig(input, c.roles, { id: c.user }, { audience });
        expect(call).toThrow(expect.objectContaining({ code: 'CONFIG_FORMAT' }));
      }
      return;
    }
    sameAsBefore(input, c.roles, c.user);
    sameAsBefore(input, roleIdsOf(input), c.user);
  });
});
