// The twenty stored rules of the independent review (TUI02S13c), none of them from ../condition/
// cases.ts: each is looked at, half replaced and left again, while its neighbours change, and is in
// every saved role exactly as it was stored.
import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  BODY,
  BRANCH,
  COMPANY,
  COMPANY_A,
  CONTACTS,
  DUE,
  GONE,
  LEAD,
  LINK_FIELDS,
  OPEN,
  PERSON_A,
  PRICE,
  QUANTITY,
  STATUS,
  TAGS,
  TITLE,
  TYPE_ID,
  UNIT_A,
  UNIT_B,
  WON,
} from '../condition/cases.ts';
import { byText } from '../condition/kit.tsx';
import { click, i18n, type Mounted } from '../forms/helpers.tsx';
import {
  actionOf,
  chooseReach,
  mayPublish,
  openRuleRole,
  openSection,
  roleButton,
  ruleRoleIn,
  ruleSource,
  settle,
} from './helpers.tsx';

let view: Mounted | undefined;
afterEach(async () => {
  view?.unmount();
  view = undefined;
  await act(async () => void (await i18n.changeLanguage('en')));
});

const when = (root: unknown) => ({ v: 1, root });
const is = (op: string, field: string, right: unknown) => ({ op, left: { field }, right });
const value = (v: unknown) => ({ value: v });
const me = { var: 'user.id' };
const mine = is('eq', 'ownerId', me);

const RULES: [name: string, rule: unknown][] = [
  ['not my own', { allow: true, when: when({ op: 'not', arg: mine }) }],
  ['not not my own', { allow: true, when: when({ op: 'not', arg: { op: 'not', arg: mine } }) }],
  ['never', { allow: true, when: when({ op: 'or', args: [] }) }],
  ['always, as an empty and', { allow: true, when: when({ op: 'and', args: [] }) }],
  ['me on the left', { allow: true, when: when({ op: 'eq', left: me, right: { field: LEAD } }) }],
  [
    'no main unit or not in it',
    {
      allow: true,
      when: when({
        op: 'or',
        args: [
          { op: 'empty', arg: { var: 'user.primaryOrgUnit' } },
          is('ne', BRANCH, { var: 'user.primaryOrgUnit' }),
        ],
      }),
    },
  ],
  [
    'my units or one named unit',
    { allow: true, when: when(is('in', BRANCH, [{ var: 'user.orgUnits' }, value(UNIT_B)])) },
  ],
  [
    'my units on a field that is gone',
    { allow: true, when: when(is('in', GONE, [{ var: 'user.orgUnits' }])) },
  ],
  ['a link through a field that is gone', { allow: true, via: [{ field: GONE }] }],
  ['the same link twice', { allow: true, via: [{ field: COMPANY }, { field: COMPANY }] }],
  [
    'a link to change through a field that is gone, beside one that is there',
    { allow: true, via: [{ field: GONE, action: 'update' }, { field: COMPANY }] },
  ],
  ['a title that is not empty', { allow: true, when: when(is('ne', TITLE, value(''))) }],
  [
    'mine and linked, only where the role may change',
    { allow: true, when: when(mine), via: [{ field: CONTACTS, action: 'update' }] },
  ],
  [
    'two quantities compared with each other the other way',
    { allow: true, when: when({ op: 'lt', left: value(7), right: { field: QUANTITY } }) },
  ],
  [
    'an amount and a day',
    {
      allow: true,
      when: when({
        op: 'and',
        args: [
          is('lt', PRICE, value({ amount: 1999, currency: 'KWD' })),
          is('gte', DUE, { var: 'today' }),
          is('ne', STATUS, value(WON)),
        ],
      }),
    },
  ],
  [
    'an or in an and in an or',
    {
      allow: true,
      when: when({
        op: 'or',
        args: [
          mine,
          {
            op: 'and',
            args: [
              is('eq', STATUS, value(OPEN)),
              {
                op: 'or',
                args: [is('startsWith', TITLE, value('A')), { op: 'empty', arg: { field: BODY } }],
              },
            ],
          },
        ],
      }),
    },
  ],
  [
    'an option that no longer exists',
    { allow: true, when: when(is('hasAll', TAGS, [value('opt_dropped')])) },
  ],
  [
    'a person, a unit and a record by id',
    {
      allow: true,
      when: when({
        op: 'and',
        args: [
          is('eq', LEAD, value(PERSON_A)),
          is('in', BRANCH, [value(UNIT_A)]),
          is('eq', COMPANY, value(COMPANY_A)),
        ],
      }),
    },
  ],
  [
    'colleagues or my groups',
    {
      allow: true,
      when: when(is('in', 'ownerId', [{ var: 'user.colleagues' }, { var: 'user.groups' }])),
    },
  ],
  [
    'not allowed, with everything beside it',
    { allow: false, when: when({ op: 'and', args: [] }), via: [{ field: LINK_FIELDS[3]?.id }] },
  ],
];

describe('the twenty rules of the review', () => {
  it('are twenty', () => expect(RULES).toHaveLength(20));

  it.each(RULES)('stays as it was: %s', async (_name, rule) => {
    const type = {
      read: rule,
      update: rule,
      actions: { export: rule, approve: rule },
      tags: { secret: 'hidden' },
      fields: { [TITLE]: 'readonly' },
    };
    const source = await ruleSource(structuredClone(type));
    const opened = await openSection('Roles', source, [
      'core',
      'builder',
      'access.rules',
      'org.units',
    ]);
    view = opened.view;
    const { host } = opened;
    await openRuleRole(host);

    // Begun to be replaced, and left again.
    for (const action of ['read', 'update']) {
      const replace = byText(actionOf(host, action), 'Replace this rule');
      if (replace) await click(replace);
      const before = actionOf(host, action).querySelector('select')?.value;
      await chooseReach(host, action, 'condition');
      await settle();
      if (replace) await click(byText(actionOf(host, action), 'Keep the rule'));
      else if (before !== 'condition') await chooseReach(host, action, before as string);
      await settle();
      expect(byText(actionOf(host, action), 'Replace this rule') !== null).toBe(replace !== null);
    }
    expect(source.calls).toEqual([]);
    expect(mayPublish(host)).toBe(true);

    // The neighbours change, in two languages.
    await act(async () => void (await i18n.changeLanguage('ar-XB')));
    await chooseReach(host, 'delete', 'own');
    await settle();
    await act(async () => void (await i18n.changeLanguage('en')));
    await chooseReach(host, 'delete', 'all');
    await chooseReach(host, 'delete', 'none');
    await settle();
    await click(roleButton(host, 'sales'));
    await openRuleRole(host);
    expect(source.calls).toHaveLength(3);
    for (const [op] of source.calls) {
      if (op?.op !== 'update') throw new Error('not an update');
      const { rules } = op.body as { rules: Record<string, Record<string, unknown>> };
      const { delete: _delete, ...rest } = rules[TYPE_ID] ?? {};
      expect(rest).toStrictEqual(type);
    }
    expect(ruleRoleIn(source).rules).toStrictEqual({ [TYPE_ID]: type });
    expect(mayPublish(host)).toBe(true);
  });
});
