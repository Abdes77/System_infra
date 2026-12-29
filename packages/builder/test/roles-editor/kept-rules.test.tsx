// KU2a on the screen: a role is opened and saved after other edits, in another language and after a
// new render, and every rule nobody touched is in every saved role exactly as it was.
import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { KEPT_CASES, KEPT_RULES, TITLE, TYPE_ID } from '../condition/cases.ts';
import { click, i18n, type Mounted, setValue } from '../forms/helpers.tsx';
import {
  chooseReach,
  mayPublish,
  openRuleRole,
  openSection,
  RULE_ROLE,
  roleButton,
  ruleRoleIn,
  ruleSource,
  settle,
} from './helpers.tsx';
import { KEPT_LINK_RULES } from './link-rules.ts';

let view: Mounted | undefined;
afterEach(async () => {
  view?.unmount();
  view = undefined;
  await act(async () => {
    await i18n.changeLanguage('en');
  });
});

const speak = (language: string) =>
  act(async () => {
    await i18n.changeLanguage(language);
  });

const RULES: { name: string; rule: unknown }[] = [
  ...KEPT_RULES,
  ...KEPT_LINK_RULES,
  ...KEPT_CASES.map((c) => ({
    name: `condition: ${c.name}`,
    rule: { allow: true, when: c.when },
  })),
];

describe('a rule nobody touched', () => {
  it('is tried with every case', () => expect(RULES.length).toBeGreaterThanOrEqual(59));

  for (const { name, rule } of RULES) {
    it(`stays as it was: ${name}`, async () => {
      // As one of the four actions, and as the two kinds of named action.
      const untouched = { update: rule, actions: { approve: rule, export: rule } };
      const source = await ruleSource(untouched);
      const opened = await openSection('Roles', source);
      view = opened.view;
      const { host } = opened;
      await openRuleRole(host);
      const typeBox = () =>
        host.querySelector('[data-slot="role-type"][data-type-key="x_deal"]') as HTMLElement;

      await click(host.querySelector('[data-slot="role-grants"] input[type="checkbox"]'));
      await settle();
      await speak('ar-XB');
      await opened.again();
      await chooseReach(host, 'read', 'all');
      await settle();
      await speak('en');
      await click(typeBox().querySelector('button[aria-expanded]'));
      await setValue(typeBox().querySelector('[data-slot="role-fields"] select'), 'hidden');
      await settle();
      // Left and opened again.
      await click(roleButton(host, 'sales'));
      await openRuleRole(host);
      await chooseReach(host, 'read', 'none');
      await settle();

      expect(source.calls).toHaveLength(4);
      for (const [op, ...more] of source.calls) {
        expect(more).toEqual([]);
        if (op?.op !== 'update' || op.id !== RULE_ROLE) throw new Error('not the role');
        const { rules } = op.body as { rules: Record<string, Record<string, unknown>> };
        const { read: _read, fields: _fields, ...rest } = rules[TYPE_ID] ?? {};
        expect(rest).toStrictEqual(untouched);
      }
      expect(ruleRoleIn(source)).toStrictEqual({
        name: { en: 'Rules' },
        grants: { customize: true },
        rules: { [TYPE_ID]: { ...untouched, fields: { [TITLE]: 'hidden' } } },
      });
      expect(mayPublish(host)).toBe(true);
    });
  }

  it('stays as it was in all four actions at once', async () => {
    const ruleNamed = (name: string) => RULES.find((r) => r.name === name)?.rule;
    const type = {
      read: ruleNamed('not allowed'),
      create: ruleNamed('linked records of my units'),
      update: ruleNamed('members in another order'),
      delete: ruleNamed('not allowed, with a condition'),
      tags: { financial: 'hidden' },
    };
    expect(Object.values(type)).not.toContain(undefined);
    const source = await ruleSource(type);
    const opened = await openSection('Roles', source);
    view = opened.view;
    await openRuleRole(opened.host);
    await click(opened.host.querySelector('[data-slot="role-grants"] input[type="checkbox"]'));
    await settle();
    expect(ruleRoleIn(source).rules).toStrictEqual({ [TYPE_ID]: type });
  });
});
