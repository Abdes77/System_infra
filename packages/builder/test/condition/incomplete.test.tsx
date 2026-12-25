// KU2b: what is not finished is never handed on as finished, however it was typed.
import { afterEach, describe, expect, expectTypeOf, it } from 'vitest';
import type { ConditionChange } from '../../src/condition/index.ts';
import { type ConditionField, type Line, type Lines, toLines } from '../../src/condition/index.ts';
import { BRANCH, DUE, FIELDS, OPEN, OPEN_CASES, STATUS, TITLE, UNIT_A } from './cases.ts';
import {
  all,
  byText,
  check,
  choose,
  click,
  rules,
  type Shown,
  setValue,
  show,
  variables,
} from './kit.tsx';

let shown: Shown;
afterEach(() => shown?.view.unmount());

/** The direct "Add condition" or "Add group" button of a group. */
const adder = (group: Element, name: 'Rule' | 'Group') =>
  group.querySelector(`:scope > .ruleGroup-header > .ruleGroup-add${name}`);
const childRules = (group: Element) => [
  ...group.querySelectorAll(
    ':scope > .ruleGroup-body > .rule, :scope > .ruleGroup-body > .ruleGroup',
  ),
];

/**
 * Puts the value of a line into whatever control takes it; what no control takes stays unset. A
 * list naming an option the field does not have cannot be entered: none of it is.
 */
async function typeValue(rule: Element, line: Line): Promise<void> {
  const value = line.value;
  if (value === undefined) return;
  const one = async (entry: unknown, at: number) => {
    if (typeof entry === 'object' && entry !== null) {
      const name = (entry as { var: string }).var;
      const label = variables().find((v) => v.name === name)?.label ?? name;
      if (!(await check(rule, label)))
        await choose(rule, 'select[aria-label="Compare with"]', name);
      return;
    }
    const inputs = all<HTMLInputElement>(rule, 'input.rule-value:not([type="checkbox"])');
    const input = inputs[at] ?? inputs.at(-1);
    if (input) await setValue(input, String(entry));
    else await choose(rule, 'select.rule-value', String(entry));
  };
  if (!Array.isArray(value)) return one(value, 0);
  const options = fieldOptions(line.field);
  if (options && value.some((e) => typeof e === 'string' && !options.includes(e))) return;
  const add = byText(rule, 'Add value');
  let at = 0;
  if (!add && rule.querySelector('input[aria-label="Value"]')) {
    const ids = value.filter((v) => typeof v === 'string');
    await setValue(rule.querySelector('input[aria-label="Value"]'), ids.join(','));
    for (const entry of value) if (typeof entry === 'object') await one(entry, 0);
    return;
  }
  for (const entry of value) {
    if (typeof entry === 'string') {
      if (add) {
        await click(add);
        await one(entry, at++);
      } else if (!(await check(rule, String(entry)))) {
        const field = rule.querySelector<HTMLSelectElement>('.rule-fields')?.selectedOptions[0];
        const option = OPTION_LABELS[`${field?.textContent}/${entry}`];
        if (option) await check(rule, option);
      }
    } else await one(entry, at);
  }
}
const fieldOptions = (id: string) => FIELDS.find((f) => f.id === id)?.options?.map((o) => o.id);
const OPTION_LABELS: Record<string, string> = {
  'Tags/opt_rush': 'Rush',
  'Tags/opt_export': 'Abroad',
};

async function typeGroup(group: Element, lines: Lines, fields: readonly ConditionField[]) {
  if (lines.combinator === 'or') {
    await setValue(
      group.querySelector(':scope > .ruleGroup-header > label > .ruleGroup-combinators'),
      'or',
    );
  }
  if (lines.not) {
    await click(group.querySelector(':scope > .ruleGroup-header > .ruleGroup-notToggle input'));
  }
  for (const rule of lines.rules) {
    if ('rules' in rule) {
      await click(adder(group, 'Group'));
      await typeGroup(childRules(group).at(-1) as Element, rule, fields);
      continue;
    }
    await click(adder(group, 'Rule'));
    const row = childRules(group).at(-1) as Element;
    if (!fields.some((f) => f.id === rule.field)) continue;
    await choose(row, '.rule-fields', rule.field);
    // An operator the field does not have is not offered: the person gets no further.
    if (rule.operator !== '' && !(await choose(row, '.rule-operators', rule.operator))) continue;
    await typeValue(row, rule);
  }
}

describe('unfinished conditions typed into the editor', () => {
  it('has at least 25 cases', () => expect(OPEN_CASES.length).toBeGreaterThanOrEqual(25));

  for (const c of OPEN_CASES) {
    it(`is never complete: ${c.name}`, async () => {
      shown = await show({ fields: c.fields });
      const root = shown.view.host.querySelector('.queryBuilder > .ruleGroup') as Element;
      await typeGroup(root, c.lines, c.fields);
      const last = shown.seen.at(-1);
      if (c.lines.rules.length === 0 && !c.lines.not) expect(last).toBeUndefined();
      else expect(['incomplete', 'empty']).toContain(last?.status);
    });
  }

  it('says how many lines are unfinished', async () => {
    shown = await show();
    const status = () => shown.view.host.querySelector('[role="status"]')?.textContent;
    expect(status()).toBe('');
    await click(byText(shown.view.host, 'Add condition'));
    expect(status()).toBe('1 line is not finished.');
    await click(byText(shown.view.host, 'Add condition'));
    expect(status()).toBe('2 lines are not finished.');
  });

  it('removing the last line gives empty', async () => {
    shown = await show({
      value: { v: 1, root: { op: 'eq', left: { field: STATUS }, right: { value: OPEN } } },
    });
    await click(shown.view.host.querySelector('.rule-remove'));
    expect(shown.seen).toEqual([{ status: 'empty' }]);
    expect(rules(shown.view.host)).toEqual([]);
  });

  it('a condition the check refuses is incomplete, with its reason', async () => {
    shown = await show({
      check: () => {
        throw new Error('not for a role');
      },
    });
    await click(byText(shown.view.host, 'Add condition'));
    await setValue(shown.view.host.querySelector('.rule input.rule-value'), 'x');
    expect(shown.seen.at(-1)).toEqual({ status: 'incomplete', open: 1 });
    expect(shown.view.host.querySelector('[role="alert"]')?.textContent).toContain(
      'not for a role',
    );
  });

  it('a change of operator or field leaves no hidden value behind', async () => {
    shown = await show({
      value: {
        v: 1,
        root: { op: 'eq', left: { field: BRANCH }, right: { var: 'user.primaryOrgUnit' as never } },
      },
    });
    await choose(shown.view.host, '.rule-operators', 'ne');
    expect(shown.seen.at(-1)).toEqual({ status: 'incomplete', open: 1 });
    await choose(shown.view.host, '.rule-operators', 'eq');
    expect(shown.seen.at(-1)).toEqual({ status: 'incomplete', open: 1 });
    await choose(shown.view.host, '.rule-fields', TITLE);
    await choose(shown.view.host, '.rule-fields', DUE);
    expect(shown.seen.at(-1)).toEqual({ status: 'incomplete', open: 1 });
    await choose(shown.view.host, '.rule-fields', BRANCH);
    await choose(shown.view.host, '.rule-operators', 'in');
    await setValue(shown.view.host.querySelector('input[aria-label="Value"]'), UNIT_A);
    expect(shown.seen.at(-1)?.status).toBe('complete');
  });

  it('has no way to hand on a partial condition: the type has no expression for it', () => {
    type Incomplete = Extract<ConditionChange, { status: 'incomplete' }>;
    type Empty = Extract<ConditionChange, { status: 'empty' }>;
    expectTypeOf<Incomplete>().toEqualTypeOf<{ status: 'incomplete'; open: number }>();
    expectTypeOf<Incomplete>().not.toHaveProperty('value');
    expectTypeOf<Empty>().not.toHaveProperty('value');
    // Nor does a finished line set ever come back as lines where nothing is stored.
    expect(toLines(undefined, [], [])).toEqual({ combinator: 'and', rules: [] });
  });
});
