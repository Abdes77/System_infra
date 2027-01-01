// Which records a role reaches, in words (TUI02S07b): every choice written and read back, the unit
// field and the links, a rule the choices do not stand for, the missing key and portal roles.
import { createRegistry, registerStandardBlocks } from '@erp/blocks';
import type { DraftOp, RoleBody } from '@erp/config';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Builder, type BuilderApi } from '../../src/index.tsx';
import {
  BRANCH,
  COMPANY,
  LEAD,
  LINK_FIELDS,
  PERSON_A,
  STATUS,
  TITLE,
  TYPE_ID,
  UNIT_A,
} from '../condition/cases.ts';
import { choose, rules } from '../condition/kit.tsx';
import { click, type Mounted, mount, setValue } from '../forms/helpers.tsx';
import { live, memorySource, type Source, settle } from '../schema-editor/helpers.tsx';
import {
  actionOf,
  chooseReach,
  expand,
  mayPublish,
  openRuleRole,
  RULE_ROLE,
  roleButton,
  ruleRoleIn,
  ruleSource,
  SALES,
  COMPANY as SHOP,
} from './helpers.tsx';

let view: Mounted | undefined;
afterEach(() => {
  view?.unmount();
  view = undefined;
});

const KEYS = ['core', 'builder', 'access.rules', 'org.units'];
const SECOND_UNIT = '0190f302-0000-7000-8000-00000000d0e1';

const registry = createRegistry();
registerStandardBlocks(registry);

const UNITS = [
  {
    id: UNIT_A,
    parentId: null,
    kind: 'branch',
    code: null,
    name: { en: 'North' },
    archived: false,
    version: 1,
  },
];

async function open(
  source: Source,
  features: string[] = KEYS,
  failing = { units: false },
  units: readonly object[] = UNITS,
) {
  view = mount();
  const unitsList = vi.fn(async () => {
    if (failing.units) throw new Error('offline');
    return { units };
  });
  const list = vi.fn(async () => ({ people: [{ id: PERSON_A, name: 'Anna' }] }));
  const api = {
    me: { get: vi.fn(async () => ({ features })) },
    builder: {},
    org: { unitsList },
    people: { list },
  };
  await view.render(
    <Builder api={api as unknown as BuilderApi} registry={registry} source={source} />,
  );
  await settle();
  const tab = [...view.host.querySelectorAll('nav button')].find((b) => b.textContent === 'Roles');
  await act(async () => (tab as HTMLElement).click());
  await settle();
  return { host: view.host, unitsList };
}

async function opened(typeRule: unknown, features = KEYS, ops: DraftOp[] = []) {
  const source = await ruleSource(typeRule);
  if (ops.length > 0) {
    await source.apply(source.state(), ops);
    source.calls.length = 0;
  }
  const { host, unitsList } = await open(source, features);
  await openRuleRole(host);
  await settle();
  return { host, source, unitsList };
}

/** The role made a portal role, with the given rules on the deals. */
const portal = (typeRule: unknown): DraftOp => ({
  op: 'update',
  id: RULE_ROLE,
  body: {
    name: { en: 'Rules' },
    grants: {},
    audience: 'portal',
    rules: { [TYPE_ID]: typeRule },
  } as unknown as RoleBody,
});

const modeOf = (host: ParentNode, action = 'update') =>
  actionOf(host, action).querySelector('select') as HTMLSelectElement;
const offered = (host: ParentNode, action = 'update') =>
  [...modeOf(host, action).options].map((o) => o.textContent);
const textOf = (host: ParentNode, action = 'update') => actionOf(host, action).textContent ?? '';
const stored = (source: Source, action = 'update') =>
  (ruleRoleIn(source).rules[TYPE_ID] as Record<string, unknown> | undefined)?.[action];
const named = (host: ParentNode, name: string) =>
  [...host.querySelectorAll('button')].find((b) => b.textContent === name);
const boxes = (host: ParentNode) => [
  ...actionOf(host, 'update').querySelectorAll<HTMLInputElement>('input[type="checkbox"]'),
];
const unitSelect = (host: ParentNode) =>
  host.querySelector<HTMLSelectElement>('select[aria-label="Unit field for Update: Deals"]');

const unitIn = (field: string, name: string) => ({
  v: 1,
  root: { op: 'in', left: { field }, right: [{ var: name }] },
});
const own = { v: 1, root: { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } } };
const portalEq = {
  v: 1,
  root: { op: 'eq', left: { field: 'id' }, right: { var: 'user.portalRecord' } },
};
const not = (when: { v: number; root: unknown }) => ({ v: 1, root: { op: 'not', arg: when.root } });
const notColleagues = not(unitIn('ownerId', 'user.colleagues'));
const branchCreator: DraftOp = {
  op: 'update',
  id: BRANCH,
  body: {
    typeId: TYPE_ID,
    type: 'orgUnit',
    name: { en: 'Branch' },
    order: 30,
    orgUnitDefault: 'creator',
  },
} as unknown as DraftOp;
const secondUnit: DraftOp = {
  op: 'add',
  object: {
    id: SECOND_UNIT,
    kind: 'field',
    key: 'x_depot',
    body: { typeId: TYPE_ID, type: 'orgUnit', name: { en: 'Depot' }, order: 99 },
  },
} as unknown as DraftOp;

describe('the choices', () => {
  it('stand in this order, in words, in a group named by action and type', async () => {
    const { host } = await opened({});
    expect(offered(host)).toEqual([
      'Not allowed',
      'Every record',
      'Own records',
      'Records of my units',
      'Records of my units and the units below',
      // As `user.colleagues` is filled (`ATTRIBUTES_SQL` of `@erp/permissions/server`): the units
      // below count where the person's own membership includes them.
      'Records owned by colleagues (people in my units and groups, and in the units below where my membership includes them)',
      'Records linked through a field',
      'Records that match a condition',
    ]);
    expect(actionOf(host, 'update').tagName).toBe('FIELDSET');
    expect(actionOf(host, 'update').querySelector('legend')?.textContent).toBe('Update: Deals');
  });

  const WRITTEN: [string, unknown][] = [
    ['all', { allow: true }],
    ['own', { allow: true, when: own }],
    ['units', { allow: true, when: unitIn(BRANCH, 'user.orgUnits') }],
    ['unitsBelow', { allow: true, when: unitIn(BRANCH, 'user.orgUnitsBelow') }],
    ['colleagues', { allow: true, when: unitIn('ownerId', 'user.colleagues') }],
    ['none', undefined],
  ];
  for (const [choice, rule] of WRITTEN) {
    it(`writes "${choice}" and reads it back`, async () => {
      const { host, source } = await opened({ update: { allow: true } });
      if (choice === 'all') await chooseReach(host, 'update', 'own');
      await chooseReach(host, 'update', choice);
      await settle();
      expect(stored(source)).toStrictEqual(rule);
      expect(mayPublish(host)).toBe(true);
      await click(roleButton(host, 'sales'));
      await openRuleRole(host);
      await settle();
      expect(modeOf(host).value).toBe(choice);
    });
  }

  it('reads a condition back as lines', async () => {
    const when = { v: 1, root: { op: 'eq', left: { field: TITLE }, right: { value: 'Roof' } } };
    const { host } = await opened({ update: { allow: true, when } });
    expect(modeOf(host).value).toBe('condition');
    expect(rules(actionOf(host, 'update'))).toHaveLength(1);
  });
});

describe('the unit field', () => {
  it('is chosen at once where there is one, and says what a new record needs', async () => {
    const { host, source } = await opened({});
    await chooseReach(host, 'update', 'units');
    await settle();
    expect(stored(source)).toStrictEqual({ allow: true, when: unitIn(BRANCH, 'user.orgUnits') });
    expect(unitSelect(host)).toBeNull();
    expect(textOf(host)).toContain('A new record needs a unit to be seen.');
    expect(textOf(host)).toContain('Somebody without a unit sees none of these records.');
  });

  it('says that new records start with the creator’s unit where the field does', async () => {
    const { host } = await opened({}, KEYS, [branchCreator]);
    await chooseReach(host, 'update', 'unitsBelow');
    await settle();
    expect(textOf(host)).toContain("New records start with the creator's unit.");
  });

  it('is asked for where there are several, and nothing is stored until it is', async () => {
    const { host, source } = await opened({ update: { allow: true } }, KEYS, [secondUnit]);
    await chooseReach(host, 'update', 'unitsBelow');
    await settle();
    expect(source.calls).toEqual([]);
    expect(mayPublish(host)).toBe(false);
    expect(textOf(host)).toContain('Not stored yet: choose the unit field.');
    expect([...(unitSelect(host)?.options ?? [])].map((o) => o.textContent)).toEqual([
      'Choose a unit field',
      'Branch',
      'Depot',
    ]);
    await setValue(unitSelect(host), SECOND_UNIT);
    await settle();
    expect(stored(source)).toStrictEqual({
      allow: true,
      when: unitIn(SECOND_UNIT, 'user.orgUnitsBelow'),
    });
    expect(mayPublish(host)).toBe(true);
    // The other choice of units keeps the field.
    await chooseReach(host, 'update', 'units');
    await settle();
    expect(stored(source)).toStrictEqual({
      allow: true,
      when: unitIn(SECOND_UNIT, 'user.orgUnits'),
    });
  });

  it('is missing: the choice is off and says where to add one', async () => {
    const source = memorySource();
    const { host } = await open(source);
    await click(roleButton(host, 'sales'));
    const units = [...host.querySelectorAll('option')].filter((o) =>
      o.textContent?.startsWith('Records of my units'),
    );
    expect(units.length).toBeGreaterThan(0);
    expect(units.every((o) => o.disabled)).toBe(true);
    expect(host.querySelector('[data-slot="role-no-unit-field"]')?.textContent).toBe(
      'Companies has no unit field. Add one under Data.',
    );
    expect(live(source).some((o) => o.id === SHOP && o.kind === 'record_type')).toBe(true);
    expect(live(source).some((o) => o.id === SALES)).toBe(true);
  });
});

describe('the names', () => {
  const inNorth = {
    v: 1,
    root: { op: 'in', left: { field: BRANCH }, right: [{ value: UNIT_A }] },
  };
  const eqNorth = { left: { field: BRANCH }, right: { value: UNIT_A } };
  const keptRule = { allow: true, when: inNorth, via: [{ field: COMPANY }] };

  it('of a unit are said in words', async () => {
    const { host, unitsList } = await opened({ update: keptRule, read: keptRule });
    await settle();
    expect(textOf(host)).toContain('North');
    expect(textOf(host)).not.toContain(UNIT_A);
    expect(unitsList).toHaveBeenCalledTimes(1);
  });

  it('of a unit and a person are said in words in the rule of a named action too', async () => {
    const lead = {
      v: 1,
      root: {
        op: 'and',
        args: [inNorth.root, { op: 'eq', left: { field: LEAD }, right: { value: PERSON_A } }],
      },
    };
    const { host } = await opened({
      read: { allow: true },
      actions: { export: { allow: true, when: lead, via: [{ field: COMPANY }] } },
    });
    await expand(host, 'Export');
    await settle();
    const words = textOf(host, 'actions.export');
    expect(words).toContain('Anna');
    expect(words).toContain('North');
    expect(words).not.toContain('not here any more');
  });

  it('of the units stand as in every other list of units: by name, each below its parent', async () => {
    const [north] = UNITS as [(typeof UNITS)[number]];
    const unit = (n: number, name: string, parentId: string | null) => ({
      ...north,
      id: `0190f302-0000-7000-8000-00000000d0f${n}`,
      name: { en: name },
      parentId,
    });
    const units = [
      unit(1, 'West', null),
      unit(2, 'Harbour', UNIT_A),
      unit(3, 'Airport', UNIT_A),
      north,
      // Each names the other as its parent: none is left out.
      unit(4, 'Old', unit(5, '', null).id),
      unit(5, 'Older', unit(4, '', null).id),
    ];
    const source = await ruleSource({
      read: { allow: true, when: { v: 1, root: { op: 'eq', ...eqNorth } } },
    });
    const { host } = await open(source, KEYS, { units: false }, units);
    await openRuleRole(host);
    await settle();
    const values = [...actionOf(host, 'read').querySelectorAll('select')].find((s) =>
      [...s.options].some((o) => o.value === UNIT_A),
    );
    expect([...(values?.options ?? [])].map((o) => o.textContent)).toEqual([
      'Choose a unit',
      'my primary unit',
      'North',
      '\u00a0\u00a0Airport',
      '\u00a0\u00a0Harbour',
      'West',
      'Old',
      '\u00a0\u00a0Older',
    ]);
  });

  it('that cannot be loaded are said so, with another try', async () => {
    const source = await ruleSource({ update: keptRule });
    const failing = { units: true };
    const { host, unitsList } = await open(source, KEYS, failing);
    await openRuleRole(host);
    await settle();
    expect(host.querySelector('[data-slot="role-units-failed"]')?.textContent).toContain(
      'The units could not be loaded.',
    );
    expect(textOf(host)).toContain('a name that could not be loaded');
    expect(textOf(host)).not.toContain(UNIT_A);
    failing.units = false;
    await click(named(host, 'Try again'));
    await settle();
    expect(host.querySelector('[data-slot="role-units-failed"]')).toBeNull();
    expect(textOf(host)).toContain('North');
    expect(unitsList).toHaveBeenCalledTimes(2);
  });
});

describe('links', () => {
  it('chosen and left for the stored condition again: its lines stand there, nothing held', async () => {
    const when = { v: 1, root: { op: 'eq', left: { field: TITLE }, right: { value: 'Roof' } } };
    const { host, source } = await opened({ update: { allow: true, when } });
    await chooseReach(host, 'update', 'linked');
    expect(mayPublish(host)).toBe(false);
    await chooseReach(host, 'update', 'condition');
    await settle();
    expect(rules(actionOf(host, 'update'))).toHaveLength(1);
    expect(mayPublish(host)).toBe(true);
    expect(source.calls).toEqual([]);
  });

  it('writes the ticked fields alone, and holds publishing with none', async () => {
    const { host, source } = await opened({ update: { allow: true } });
    await chooseReach(host, 'update', 'linked');
    expect(source.calls).toEqual([]);
    expect(mayPublish(host)).toBe(false);
    expect(textOf(host)).toContain('Not stored yet: tick at least one link.');
    const company = boxes(host).find((b) => b.parentElement?.textContent === 'Company (Firm)');
    await click(company);
    await settle();
    expect(stored(source)).toStrictEqual({ allow: true, via: [{ field: COMPANY }] });
    expect(textOf(host)).toContain('The role may change a Deal when it can see its Company.');
    expect(mayPublish(host)).toBe(true);
    // Read back.
    await click(roleButton(host, 'sales'));
    await openRuleRole(host);
    expect(modeOf(host).value).toBe('linked');
    expect(boxes(host).filter((b) => b.checked)).toHaveLength(1);
    // The last link taken away: the stored rule stays.
    await click(boxes(host).find((b) => b.checked));
    await settle();
    expect(stored(source)).toStrictEqual({ allow: true, via: [{ field: COMPANY }] });
    expect(mayPublish(host)).toBe(false);
  });

  it('takes 20 links and not a 21st', async () => {
    const via = LINK_FIELDS.map((f) => ({ field: f.id }));
    const { host, source } = await opened({ update: { allow: true, via } });
    const all = boxes(host);
    expect(all.length).toBeGreaterThan(20);
    expect(all.filter((b) => b.checked)).toHaveLength(20);
    expect(all.filter((b) => !b.checked).every((b) => b.disabled)).toBe(true);
    expect(textOf(host)).toContain('At most 20 links.');
    await click(all.find((b) => b.checked));
    await settle();
    expect((stored(source) as { via: unknown[] }).via).toHaveLength(19);
    expect(boxes(host).some((b) => b.disabled)).toBe(false);
  });
});

describe('a rule the choices do not stand for', () => {
  const rule = { allow: true, via: [{ field: COMPANY, action: 'update' }] };

  it('is said in words, with what the link asks, and left as it is', async () => {
    const { host, source } = await opened({ update: rule });
    expect(actionOf(host, 'update').querySelector('select')).toBeNull();
    expect(textOf(host)).toContain('linked through Company, when the role may change that Firm');
    await click(host.querySelector('[data-slot="role-grants"] input[type="checkbox"]'));
    await settle();
    expect(stored(source)).toStrictEqual(rule);
  });

  it('says a link that asks to read as a link without an action', async () => {
    const { host } = await opened({
      update: { allow: true, via: [{ field: COMPANY, action: 'read' }] },
    });
    expect(actionOf(host, 'update').querySelector('li')?.textContent).toBe(
      'linked through Company',
    );
  });

  it('says that one of several links is enough, also beside a condition', async () => {
    const via = [{ field: COMPANY, action: 'update' }, { field: LINK_FIELDS[0]?.id }];
    const when = { v: 1, root: { op: 'eq', left: { field: TITLE }, right: { value: 'Roof' } } };
    const { host } = await opened({
      update: { allow: true, when, via },
      read: { allow: true, when, via: [{ field: COMPANY }] },
    });
    expect(textOf(host)).toContain('And:Any of these:linked through Company');
    expect(textOf(host, 'read')).toContain('And:linked through Company');
  });

  it('is replaced, or left when the person keeps it', async () => {
    const { host, source } = await opened({ update: rule });
    await click(named(host, 'Replace this rule'));
    expect(modeOf(host).value).toBe('');
    expect(document.activeElement).toBe(modeOf(host));
    await click(named(host, 'Keep the rule'));
    expect(actionOf(host, 'update').querySelector('select')).toBeNull();
    expect(document.activeElement).toBe(named(host, 'Replace this rule'));
    expect(source.calls).toEqual([]);
    await click(named(host, 'Replace this rule'));
    await chooseReach(host, 'update', 'condition');
    expect(source.calls).toEqual([]);
    expect(mayPublish(host)).toBe(false);
    await chooseReach(host, 'update', 'all');
    await settle();
    expect(stored(source)).toStrictEqual({ allow: true });
    expect(mayPublish(host)).toBe(true);
  });
});

describe('without the key access.rules', () => {
  const KEYLESS = ['core', 'builder', 'org.units'];

  it('offers no unit, colleague or linked choice', async () => {
    const { host } = await opened({}, KEYLESS);
    expect(offered(host)).toEqual([
      'Not allowed',
      'Every record',
      'Own records',
      'Records that match a condition',
    ]);
  });

  for (const [name, rule] of [
    ['units', { allow: true, when: unitIn(BRANCH, 'user.orgUnits') }],
    ['colleagues', { allow: true, when: unitIn('ownerId', 'user.colleagues') }],
    ['links', { allow: true, via: [{ field: COMPANY }] }],
  ] as const) {
    it(`shows a rule with ${name} in words only`, async () => {
      const { host, source } = await opened({ update: rule }, KEYLESS);
      expect(actionOf(host, 'update').querySelector('select')).toBeNull();
      expect(named(actionOf(host, 'update'), 'Replace this rule')).toBeUndefined();
      expect(textOf(host)).toContain('Your plan does not include rules by unit, colleague or link');
      expect(source.calls).toEqual([]);
    });
  }

  // QU02.1, review of TUI02S13c: every change is a save of the whole role, so what the admin
  // cannot change here must go back exactly as it is stored, or the role would widen (or the
  // server would refuse the save, `feature_off`).
  it('sends every rule the keys govern back as stored when the rest of the role is saved', async () => {
    const typeRule = {
      read: { allow: true },
      update: { allow: true, when: unitIn(BRANCH, 'user.orgUnitsBelow') },
      delete: { allow: true, when: unitIn('ownerId', 'user.colleagues') },
      actions: { export: { allow: true, via: [{ field: COMPANY }] } },
      tags: { x_mine: 'readonly' },
    };
    const tagRules = { personal: 'hidden' };
    const body = { name: { en: 'Rules' }, grants: {}, rules: { [TYPE_ID]: typeRule }, tagRules };
    // Neither `access.rules` nor `access.tags`.
    const { host, source } = await opened({}, KEYLESS, [
      { op: 'update', id: RULE_ROLE, body: body as unknown as RoleBody },
    ]);
    await expand(host, 'Export');
    await expand(host, 'Fields');
    // What the admin sees: the rules in words, said to hold, and nothing to change them with.
    for (const action of ['update', 'delete', 'actions.export']) {
      expect(textOf(host, action), action).toContain(
        'Your plan does not include rules by unit, colleague or link',
      );
      expect(actionOf(host, action).querySelector('select, button, input'), action).toBeNull();
    }
    expect(textOf(host, 'update')).toContain('my units and the units below');
    expect(textOf(host, 'delete')).toContain('my colleagues');
    expect(textOf(host, 'actions.export')).toContain('linked through Company');
    const tagBoxes = [...host.querySelectorAll('[data-slot="role-tags"]')];
    expect(tagBoxes.map((box) => box.textContent).join(' ')).toContain('Personal data: Hidden');
    expect(tagBoxes.map((box) => box.textContent).join(' ')).toContain('x_mine: Read-only');
    expect(host.querySelectorAll('[data-slot="role-tags"] select')).toHaveLength(0);
    expect(source.calls).toEqual([]);

    // The rest of the role is saved three times: an action, a grant and a field.
    await chooseReach(host, 'create', 'all');
    await settle();
    await click(host.querySelector('[data-slot="role-grants"] input[type="checkbox"]'));
    await settle();
    await setValue(host.querySelector('select[aria-label="Title in Deals"]'), 'hidden');
    await settle();
    expect(source.calls.length).toBeGreaterThanOrEqual(3);
    const after = ruleRoleIn(source) as RoleBody & { tagRules?: unknown };
    expect(after.rules[TYPE_ID]).toStrictEqual({
      ...typeRule,
      create: { allow: true },
      fields: { [TITLE]: 'hidden' },
    });
    expect(after.tagRules).toStrictEqual(tagRules);
    expect(Object.values(after.grants)).toEqual([true]);
  });
});

describe('a rule that allows nothing, without the key', () => {
  it('reads "Not allowed", never the links it still holds', async () => {
    const rule = { allow: false, via: [{ field: COMPANY }] };
    const { host, source } = await opened({ update: rule }, ['core', 'builder']);
    expect(textOf(host)).toContain('Not allowed');
    expect(textOf(host)).not.toContain('linked through');
    expect(textOf(host)).toContain('Your plan does not include rules by unit, colleague or link');
    expect(source.calls).toEqual([]);
  });
});

// A portal role has main's list for the four actions (`PortalReach`, portal.test.tsx); its named
// actions are chosen here.
describe('the portal record', () => {
  const EXPORT = 'actions.export';
  const variables = (host: ParentNode, action = 'update') =>
    [
      ...(actionOf(host, action).querySelector('select[aria-label="Compare with"]')?.children ??
        []),
    ].map((o) => o.textContent);
  const PORTAL_WORDS = "the portal user's own record";
  /** A portal role with this rule for its export, which is unfolded. */
  const exporting = async (rule?: unknown) => {
    const actions = rule === undefined ? {} : { actions: { export: rule } };
    const shown = await opened({}, [...KEYS, 'portal'], [portal(actions)]);
    await expand(shown.host, 'Export');
    await settle();
    return shown;
  };
  const exported = (source: Source) => (stored(source, 'actions') as { export?: unknown }).export;

  it('is not offered in a member role; a stored rule is kept, in words', async () => {
    for (const when of [portalEq, not(portalEq)]) {
      const rule = { allow: true, when };
      const { host, source } = await opened({ update: rule });
      expect(offered(host, 'read')).not.toContain("The portal user's own record");
      expect(textOf(host)).toContain(PORTAL_WORDS);
      expect(textOf(host).includes('A portal user without a record of their own')).toBe(
        when !== portalEq,
      );
      expect(actionOf(host, 'update').querySelector('select')).toBeNull();
      await click(host.querySelector('[data-slot="role-grants"] input[type="checkbox"]'));
      await settle();
      expect(stored(source)).toStrictEqual(rule);
      view?.unmount();
      view = undefined;
    }
    const { host } = await opened({});
    await chooseReach(host, 'update', 'condition');
    await click(named(actionOf(host, 'update'), 'Add condition'));
    await choose(rules(actionOf(host, 'update'))[0] as HTMLElement, '.rule-fields', 'id');
    expect(variables(host)).not.toContain(PORTAL_WORDS);
  });

  it('is a choice of a portal role, which offers no unit and no colleague choice', async () => {
    const { host, source } = await exporting();
    expect(offered(host, EXPORT)).toEqual([
      'As reading',
      'Not allowed',
      'Every record',
      'Own records',
      'Records linked through a field',
      "The portal user's own record",
      'Records that match a condition',
    ]);
    await chooseReach(host, EXPORT, 'portalRecord');
    await settle();
    expect(exported(source)).toStrictEqual({ allow: true, when: portalEq });
    expect(modeOf(host, EXPORT).value).toBe('portalRecord');
  });

  it('is offered on the record and on a link with "is" and "is one of", never "is not"', async () => {
    const { host } = await exporting();
    for (const action of ['update', EXPORT]) {
      await chooseReach(host, action, 'condition');
      await click(named(actionOf(host, action), 'Add condition'));
      const row = () => rules(actionOf(host, action))[0] as HTMLElement;
      for (const field of ['id', COMPANY]) {
        await choose(row(), '.rule-fields', field);
        await choose(row(), '.rule-operators', 'eq');
        expect(variables(host, action)).toContain(PORTAL_WORDS);
        await choose(row(), '.rule-operators', 'ne');
        expect(variables(host, action)).not.toContain(PORTAL_WORDS);
        await choose(row(), '.rule-operators', 'in');
        expect(row().textContent).toContain(PORTAL_WORDS);
      }
      await choose(row(), '.rule-fields', 'ownerId');
      await choose(row(), '.rule-operators', 'in');
      expect(row().textContent).not.toContain('my colleagues');
    }
  });

  it('says under "not" whom a rule reaches, also for colleagues', async () => {
    const { host } = await opened(
      {},
      [...KEYS, 'portal'],
      [
        portal({
          read: { allow: true, when: not(portalEq) },
          update: { allow: true, when: notColleagues },
          actions: { export: { allow: true, when: not(portalEq) } },
        }),
      ],
    );
    await expand(host, 'Export');
    await settle();
    for (const action of ['read', EXPORT]) {
      expect(textOf(host, action)).toContain(
        'A portal user with a record of their own reaches every record except those of that record',
      );
    }
    expect(textOf(host, 'update')).toContain('Somebody without a unit reaches every record');
    // Once in each: the editor does not say it a second time.
    expect(textOf(host, 'read').split('A portal user without a record').length).toBe(2);
    expect(textOf(host, 'update').split('Somebody without a unit').length).toBe(2);
  });

  it('says nothing of whom it reaches where the rule allows nothing', async () => {
    const { host } = await opened(
      {},
      [...KEYS, 'portal'],
      [
        portal({
          read: { allow: false, when: not(portalEq) },
          actions: { export: { allow: false, when: not(portalEq) } },
        }),
      ],
    );
    await expand(host, 'Export');
    await settle();
    for (const action of ['read', EXPORT]) {
      expect(modeOf(host, action).value).toBe('none');
      expect(textOf(host, action)).not.toContain('reaches every record');
    }
    expect(host.querySelector('[data-slot="role-portal-not"]')).toBeNull();
  });

  it('keeps a condition of status beside it as lines', async () => {
    const when = {
      v: 1,
      root: { op: 'eq', left: { field: STATUS }, right: { value: 'opt_open' } },
    };
    const rule = { allow: true, when };
    const { host } = await opened(
      {},
      [...KEYS, 'portal'],
      [portal({ update: rule, actions: { export: rule } })],
    );
    await expand(host, 'Export');
    await settle();
    for (const action of ['update', EXPORT]) {
      expect(modeOf(host, action).value).toBe('condition');
      expect(rules(actionOf(host, action))).toHaveLength(1);
    }
  });
});
