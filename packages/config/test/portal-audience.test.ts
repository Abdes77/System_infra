// T20BS01 (design part 20, 2.9, 2.10; Q20.19, Q20.20; configuration.md §2.8, §3.6, §4.2, §4.4): a
// role may name its `audience`. A live portal role with a grant is `portal_role_grant`, an audience
// that differs from the published role or from the layer below is `audience_changed`; a stored
// document with either stays readable and gives no grant. `rolesOf` leaves the roles of the other
// audience out, a patch and an upgrade carry the member as one unit, and the delegation rule judges a
// portal role as any other.
import { GRANT_KEYS, grantsOf } from '@erp/permissions';
import { describe, expect, it } from 'vitest';
import {
  applyPatch,
  type ConfigDoc,
  ConfigFormatError,
  type ConfigIssue,
  type ConfigLayer,
  type ConfigStack,
  changeIssues,
  diffBody,
  effectiveConfig,
  expandedRoleDef,
  isMemberRole,
  isObjectPatch,
  isPortalRole,
  liveRoleDef,
  type ObjectPatch,
  PORTAL_BLOCK_FEATURES,
  parseConfigDoc,
  planUpgrade,
  type RoleBody,
  roleDefChanged,
  roleDelegationIssues,
  rolesOf,
  stackIssues,
  toSchemaView,
} from '../src/index.ts';

const id = (n: number): string => `0190f20b-0001-7000-8000-${String(n).padStart(12, '0')}`;
const TEMPLATE = id(1);
const INVOICE = id(10);
const NAME = id(11);
const SECRET = id(12);
const TICKET = id(13);
const PORTAL = id(21);
const MEMBER = id(22);
const PLAIN = id(23);

type Body = Record<string, unknown>;
const en = (text: string) => ({ en: text });
const roleBody = (extra: Body = {}): RoleBody =>
  ({ name: en('role'), grants: {}, rules: {}, ...extra }) as unknown as RoleBody;
const role = (roleId: string, key: string, extra: Body = {}) => ({
  id: roleId,
  kind: 'role',
  key,
  rev: 1,
  body: roleBody(extra),
});
const type = (typeId: string, key: string) => ({
  id: typeId,
  kind: 'record_type',
  key,
  rev: 1,
  body: { name: en(key), pluralName: en(key), storage: 'json' },
});
const field = (fieldId: string, key: string, extra: Body = {}) => ({
  id: fieldId,
  kind: 'field',
  key,
  rev: 1,
  body: { typeId: INVOICE, type: 'text', name: en(key), order: 1, ...extra },
});
const docOf = (...objects: unknown[]): ConfigDoc =>
  ({ schemaVersion: 2, objects }) as unknown as ConfigDoc;
const layerOf = (version: number, ...objects: unknown[]): ConfigLayer => ({
  templateId: TEMPLATE,
  version,
  doc: docOf(...objects),
});
const own = (...objects: unknown[]): ConfigStack => ({ layers: [], doc: docOf(...objects) });
const pairs = (issues: ConfigIssue[]) => issues.map((i) => [i.path, i.code]);

/** An override of a template role with a whole new body, and one with a patch. */
const override = (roleId: string, key: string, extra: Body) => ({
  ...role(roleId, key, extra),
  base: { layer: TEMPLATE, rev: 1 },
});
const patched = (roleId: string, key: string, patch: ObjectPatch) => ({
  id: roleId,
  kind: 'role',
  key,
  rev: 2,
  base: { layer: TEMPLATE, rev: 1 },
  patch,
});

const READ = { read: { allow: true } };

describe('the body', () => {
  it('`audience` is `members`, `portal` or absent; any other value is `invalid_shape`', () => {
    for (const extra of [{}, { audience: 'members' }, { audience: 'portal' }]) {
      const doc = docOf(role(PORTAL, 'x_p', extra));
      expect(parseConfigDoc(doc)).toEqual(doc);
    }
    for (const audience of ['everyone', '', 'Portal', null, true, ['portal'], {}]) {
      let thrown: unknown;
      try {
        parseConfigDoc(docOf(role(PORTAL, 'x_p', { audience })));
      } catch (error) {
        thrown = error;
      }
      expect(thrown, JSON.stringify(audience)).toBeInstanceOf(ConfigFormatError);
      expect(pairs((thrown as ConfigFormatError).issues)).toEqual([
        [`objects.${PORTAL}`, 'invalid_shape'],
      ]);
    }
  });

  it('`isPortalRole` and `isMemberRole` fail closed on every other value', () => {
    const table: [unknown, boolean, boolean][] = [
      [undefined, false, true],
      ['members', false, true],
      ['portal', true, false],
      ['Portal', false, false],
      ['', false, false],
      [null, false, false],
      [false, false, false],
    ];
    for (const [audience, portal, member] of table) {
      expect(isPortalRole({ audience }), String(audience)).toBe(portal);
      expect(isMemberRole({ audience }), String(audience)).toBe(member);
    }
    expect(isMemberRole({})).toBe(true);
    expect(isPortalRole({})).toBe(false);
    expect(PORTAL_BLOCK_FEATURES).toEqual(['core']);
  });
});

describe('portal_role_grant', () => {
  const at = [[`objects.${PORTAL}`, 'portal_role_grant']];

  it.each(GRANT_KEYS)('a live portal role with the grant %s is refused at the role', (grant) => {
    const with_ = (extra: Body) =>
      own(role(PORTAL, 'x_p', { grants: { [grant]: true }, ...extra }));
    expect(pairs(stackIssues(with_({ audience: 'portal' })))).toEqual(at);
    expect(stackIssues(with_({ audience: 'members' }))).toEqual([]);
    expect(stackIssues(with_({}))).toEqual([]);
  });

  it('a grant that is `false`, or none, is no issue; several true ones are one issue', () => {
    const grants = { customize: false, manageMembers: false };
    expect(stackIssues(own(role(PORTAL, 'x_p', { audience: 'portal', grants })))).toEqual([]);
    expect(stackIssues(own(role(PORTAL, 'x_p', { audience: 'portal' })))).toEqual([]);
    const both = { customize: true, manageMembers: true };
    expect(
      pairs(stackIssues(own(role(PORTAL, 'x_p', { audience: 'portal', grants: both })))),
    ).toEqual(at);
  });

  it('is judged on what is live: a template role, an override and a patch over one, a removed one', () => {
    const template = layerOf(1, role(PORTAL, 'p', { audience: 'portal' }));
    const on = (...objects: unknown[]) => ({ layers: [template], doc: docOf(...objects) });
    expect(stackIssues(on())).toEqual([]);
    const grants = { manageMembers: true };
    expect(pairs(stackIssues(on(override(PORTAL, 'p', { audience: 'portal', grants }))))).toEqual(
      at,
    );
    expect(
      pairs(stackIssues(on(patched(PORTAL, 'p', { set: { '/grants/manageMembers': true } })))),
    ).toEqual(at);
    const granted = layerOf(1, role(PORTAL, 'p', { audience: 'portal', grants }));
    expect(pairs(stackIssues({ layers: [granted], doc: docOf() }))).toEqual(at);
    const { body: _body, ...head } = override(PORTAL, 'p', {});
    expect(stackIssues({ layers: [granted], doc: docOf({ ...head, removed: true }) })).toEqual([]);
  });

  it('a stored portal role with a grant still parses, resolves to no grant and is no other role', () => {
    const grants = Object.fromEntries(GRANT_KEYS.map((k) => [k, true]));
    const stack = own(
      type(INVOICE, 'x_invoice'),
      role(PORTAL, 'x_p', { audience: 'portal', grants, rules: { [INVOICE]: READ } }),
    );
    expect(parseConfigDoc(stack.doc)).toEqual(stack.doc);
    const effective = effectiveConfig(stack);
    const wanted = { id: PORTAL, grants: {}, rules: { [INVOICE]: READ } };
    expect(rolesOf(effective, [PORTAL], undefined, 'portal')).toEqual([wanted]);
    expect(rolesOf(effective, [PORTAL], undefined, 'any')).toEqual([wanted]);
    expect(expandedRoleDef(effective, PORTAL)).toEqual(wanted);
    const live = effective.objects.find((o) => o.id === PORTAL);
    if (live?.kind !== 'role') throw new Error('no live role');
    const given = liveRoleDef(live, () => toSchemaView(effective));
    expect(given).toEqual(wanted);
    expect(Object.values(grantsOf([given]))).toEqual(GRANT_KEYS.map(() => false));
  });
});

describe('audience_changed', () => {
  const at = [[`objects.${PORTAL}`, 'audience_changed']];
  const bodies = { absent: {}, members: { audience: 'members' }, portal: { audience: 'portal' } };
  const NAMES = Object.keys(bodies) as (keyof typeof bodies)[];
  const pairsOf = NAMES.flatMap((a) => NAMES.map((b): [typeof a, typeof b] => [a, b]));

  it.each(pairsOf)('published as %s, now %s: refused only when the meaning differs', (was, is) => {
    const differs = (was === 'portal') !== (is === 'portal');
    const before = own(role(PORTAL, 'x_p', bodies[was]));
    const after = own(role(PORTAL, 'x_p', bodies[is]));
    expect(pairs(changeIssues(before, after))).toEqual(differs ? at : []);
    // The same against the layer below, for an override with a whole body.
    const layers = [layerOf(1, role(PORTAL, 'p', bodies[was]))];
    const over = { layers, doc: docOf(override(PORTAL, 'p', bodies[is])) };
    expect(pairs(stackIssues(over))).toEqual(differs ? at : []);
  });

  it('a patch over a template role: set, unset and one that says nothing new', () => {
    const over = (below: Body, patch: ObjectPatch) =>
      pairs(
        stackIssues({
          layers: [layerOf(1, role(PORTAL, 'p', below))],
          doc: docOf(patched(PORTAL, 'p', patch)),
        }),
      );
    expect(over({}, { set: { '/audience': 'portal' } })).toEqual(at);
    expect(over({ audience: 'portal' }, { set: { '/audience': 'members' } })).toEqual(at);
    expect(over({ audience: 'portal' }, { unset: ['/audience'] })).toEqual(at);
    expect(over({}, { set: { '/audience': 'members' } })).toEqual([]);
    expect(over({ audience: 'members' }, { unset: ['/audience'] })).toEqual([]);
    expect(over({ audience: 'portal' }, { set: { '/name/en': 'Customer' } })).toEqual([]);
  });

  it('a role only the draft has may still change, in both directions', () => {
    const published = own(role(MEMBER, 'x_m'));
    for (const extra of [{}, { audience: 'members' }, { audience: 'portal' }]) {
      const draft = own(role(MEMBER, 'x_m'), role(PORTAL, 'x_p', extra));
      expect(changeIssues(published, draft)).toEqual([]);
      expect(stackIssues(draft)).toEqual([]);
    }
  });

  it('a removed role, another kind and another key keep the codes they had', () => {
    const before = own(role(PORTAL, 'x_p', { audience: 'portal' }));
    expect(changeIssues(before, own())).toEqual([]);
    const page = {
      id: PORTAL,
      kind: 'record_type',
      key: 'x_p',
      rev: 1,
      body: type(PORTAL, 'p').body,
    };
    expect(pairs(changeIssues(before, own(page)))).toEqual([[`objects.${PORTAL}`, 'kind_changed']]);
    expect(pairs(changeIssues(before, own(role(PORTAL, 'x_q'))))).toEqual([
      [`objects.${PORTAL}`, 'audience_changed'],
      [`objects.${PORTAL}`, 'key_changed'],
    ]);
  });
});

describe('patches and upgrades carry the audience as one unit', () => {
  it('diffBody and applyPatch: there and back', () => {
    const plain = roleBody();
    const portal = roleBody({ audience: 'portal' });
    const there = diffBody('role', plain, portal);
    const back = diffBody('role', portal, plain);
    expect(there).toEqual({ set: { '/audience': 'portal' } });
    expect(back).toEqual({ unset: ['/audience'] });
    expect(applyPatch('role', plain, there)).toEqual({ body: portal, skipped: [] });
    expect(applyPatch('role', portal, back)).toEqual({ body: plain, skipped: [] });
    expect(diffBody('role', portal, structuredClone(portal))).toBeNull();
    expect(isObjectPatch('role', { set: { '/audience/portal': true } })).toBe(false);
  });

  const v1 = layerOf(1, role(PORTAL, 'p', { audience: 'portal' }), role(PLAIN, 'q'));

  it('an upgrade carries the member of a template role, under a patch of the tenant too', () => {
    const v2 = layerOf(
      2,
      { ...role(PORTAL, 'p', { audience: 'portal', order: 3 }), rev: 2 },
      role(PLAIN, 'q'),
      role(MEMBER, 'r', { audience: 'portal' }),
    );
    for (const doc of [docOf(), docOf(patched(PORTAL, 'p', { set: { '/name/en': 'Client' } }))]) {
      const plan = planUpgrade({ layers: [v1], doc }, v2);
      expect(plan.issues).toEqual([]);
      const { objects } = effectiveConfig({ layers: [v2], doc: plan.doc });
      const audienceOf = (roleId: string) =>
        (objects.find((o) => o.id === roleId)?.body as RoleBody | undefined)?.audience;
      expect([PORTAL, MEMBER, PLAIN].map(audienceOf)).toEqual(['portal', 'portal', undefined]);
    }
  });

  it('an upgrade to a version that changes the audience, or grants a portal role, is refused', () => {
    const plan = (...objects: unknown[]) =>
      pairs(planUpgrade({ layers: [v1], doc: docOf() }, layerOf(2, ...objects)).issues);
    expect(plan({ ...role(PORTAL, 'p'), rev: 2 }, role(PLAIN, 'q'))).toEqual([
      [`objects.${PORTAL}`, 'audience_changed'],
    ]);
    const granted = role(PORTAL, 'p', { audience: 'portal', grants: { customize: true } });
    expect(plan({ ...granted, rev: 2 }, role(PLAIN, 'q'))).toEqual([
      [`objects.${PORTAL}`, 'portal_role_grant'],
    ]);
  });
});

describe('rolesOf', () => {
  const stack = own(
    type(INVOICE, 'x_invoice'),
    field(NAME, 'x_name'),
    field(SECRET, 'x_secret', { order: 2, tags: ['secret'] }),
    role(PORTAL, 'x_p', {
      audience: 'portal',
      rules: { [INVOICE]: READ },
      tagRules: { secret: 'hidden' },
    }),
    role(MEMBER, 'x_m', { audience: 'members' }),
    role(PLAIN, 'x_q'),
  );
  const effective = effectiveConfig(stack);
  const all = [PLAIN, PORTAL, MEMBER, id(99)];
  const given = (...args: [] | ['members' | 'portal' | 'any']) =>
    rolesOf(effective, all, undefined, ...args).map((r) => r.id);

  it('gives members, unless asked otherwise, no portal role; the portal only those; `any` all', () => {
    expect(given()).toEqual([MEMBER, PLAIN]);
    expect(given('members')).toEqual([MEMBER, PLAIN]);
    expect(given('portal')).toEqual([PORTAL]);
    expect(given('any')).toEqual([PORTAL, MEMBER, PLAIN]);
    expect(rolesOf(effective, [PORTAL])).toEqual([]);
    expect(rolesOf(effective, [MEMBER, PLAIN], undefined, 'portal')).toEqual([]);
  });

  it('expands the tag rules of a portal role as those of any other', () => {
    const expanded = {
      id: PORTAL,
      grants: {},
      rules: { [INVOICE]: { ...READ, fields: { [SECRET]: 'hidden' } } },
    };
    expect(rolesOf(effective, [PORTAL], undefined, 'portal')).toEqual([expanded]);
    expect(expandedRoleDef(effective, PORTAL)).toEqual(expanded);
  });

  it('a role whose audience is none of the two (no document can store one) is held by nobody', () => {
    const odd = role(PORTAL, 'x_p', { audience: 'staff', grants: { customize: true } });
    const objects = [odd] as unknown as ReturnType<typeof effectiveConfig>['objects'];
    expect(rolesOf({ objects }, [PORTAL])).toEqual([]);
    expect(rolesOf({ objects }, [PORTAL], undefined, 'portal')).toEqual([]);
    expect(rolesOf({ objects }, [PORTAL], undefined, 'any')).toEqual([
      { id: PORTAL, grants: {}, rules: {} },
    ]);
  });
});

describe('the delegation rule judges a portal role as any other', () => {
  const PUBLISHER = id(30);
  const base = [
    type(INVOICE, 'x_invoice'),
    field(NAME, 'x_name'),
    type(TICKET, 'x_ticket'),
    role(PUBLISHER, 'x_publisher', { rules: { [INVOICE]: READ } }),
  ];
  const portal = (rules: Body) => role(PORTAL, 'x_p', { audience: 'portal', rules });
  const refused = (before: unknown[], after: unknown[], held: string[] | null = [PUBLISHER]) =>
    roleDelegationIssues({
      before: own(...base, ...before),
      after: own(...base, ...after),
      heldRoleIds: held,
    }).map((i) => [i.path, i.code]);
  const at = [[`objects.${PORTAL}`, 'exceeds_own_rights']];
  const wide = portal({ [INVOICE]: READ, [TICKET]: READ });
  const narrow = portal({ [INVOICE]: READ });

  it('new, widened, stripped or removed: refused beyond the rights of the publisher', () => {
    expect(refused([], [narrow])).toEqual([]);
    expect(refused([], [wide])).toEqual(at);
    expect(refused([narrow], [wide])).toEqual(at);
    expect(refused([wide], [narrow])).toEqual(at);
    expect(refused([wide], [])).toEqual(at);
    expect(refused([narrow], [])).toEqual([]);
    expect(refused([wide], [wide])).toEqual([]);
    expect(refused([], [narrow], null)).toEqual(at);
  });

  // T20BS03: `covers` with `linked` (permissions.md §2.14), for a new and for a changed portal role.
  it('a link rule of a portal role is held only by an unconditional rule, of a member role by an equal one', () => {
    const when = { v: 1, root: { op: 'eq', left: { field: NAME }, right: { value: 'a' } } };
    const linkRule = { [INVOICE]: { read: { allow: true, when, via: [{ field: NAME }] } } };
    const LINKER = id(31);
    const linker = role(LINKER, 'x_linker', { rules: linkRule });
    const asMember = role(PLAIN, 'x_q', { rules: linkRule });
    const renamed = (r: ReturnType<typeof role>) => ({
      ...r,
      body: { ...r.body, rules: { [INVOICE]: {} } } as unknown as RoleBody,
    });
    // The publisher holds the very same rule and nothing wider.
    expect(refused([linker], [linker, asMember], [LINKER])).toEqual([]);
    expect(refused([linker], [linker, portal(linkRule)], [LINKER])).toEqual(at);
    expect(refused([linker, portal({})], [linker, portal(linkRule)], [LINKER])).toEqual(at);
    // Taking it away is judged the same way.
    expect(refused([linker, portal(linkRule)], [linker], [LINKER])).toEqual(at);
    expect(refused([linker, asMember], [linker, renamed(asMember)], [LINKER])).toEqual([]);
    expect(
      refused([linker, portal(linkRule)], [linker, renamed(portal(linkRule))], [LINKER]),
    ).toEqual(at);
    // The unconditional rule holds it.
    expect(refused([linker], [linker, portal(linkRule)], [PUBLISHER])).toEqual([]);
  });

  it('a change of a portal role is a change (`roleDefChanged`)', () => {
    expect(roleDefChanged(own(...base, narrow), own(...base, wide), PORTAL)).toBe(true);
    expect(roleDefChanged(own(...base), own(...base, narrow), PORTAL)).toBe(true);
    expect(roleDefChanged(own(...base, narrow), own(...base, narrow), PORTAL)).toBe(false);
  });

  // Repairs 17 of chain E: a rollback can turn the one into the other (`audience_changed` is asked
  // of drafts only).
  it('the same rules for other people are a change, also of the role the publisher holds', () => {
    const when = { v: 1, root: { op: 'eq', left: { field: NAME }, right: { value: 'a' } } };
    const linkRule = { [INVOICE]: { read: { allow: true, when, via: [{ field: NAME }] } } };
    const [asMember, asPortal] = [role(PORTAL, 'x_p', { rules: linkRule }), portal(linkRule)];
    expect(roleDefChanged(own(...base, asMember), own(...base, asPortal), PORTAL)).toBe(true);
    const LINKER = id(31);
    const linker = role(LINKER, 'x_linker', { rules: linkRule });
    expect(refused([linker, asMember], [linker, asPortal], [LINKER])).toEqual(at);
    expect(refused([asMember], [asPortal], [PORTAL])).toEqual(at);
    expect(refused([asPortal], [asMember], [PORTAL])).toEqual(at);
    expect(refused([asMember], [asPortal], [PUBLISHER])).toEqual([]);
    // Naming `members` says what saying nothing says.
    const named = role(PORTAL, 'x_p', { audience: 'members', rules: linkRule });
    expect(refused([asMember], [named], [LINKER])).toEqual([]);
  });

  it('the id of a portal role among those of the publisher gives them no right', () => {
    const other = role(PLAIN, 'x_q', { rules: { [TICKET]: READ } });
    expect(refused([wide], [wide, other], [PUBLISHER, PORTAL])).toEqual([
      [`objects.${PLAIN}`, 'exceeds_own_rights'],
    ]);
    const member = role(MEMBER, 'x_m', { rules: { [TICKET]: READ } });
    expect(refused([member], [member, other], [PUBLISHER, MEMBER])).toEqual([]);
  });
});
