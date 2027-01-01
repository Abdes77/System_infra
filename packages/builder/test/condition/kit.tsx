// What the component tests of the condition editor share: the editor under a caller that stores
// what is complete, and the ways a person acts on it.
import { parseRoleCondition } from '@erp/config';
import type { Expr } from '@erp/records/expr';
import { act, useState } from 'react';
import {
  type ConditionChange,
  ConditionEditor,
  type ConditionEditorProps,
  type ConditionField,
  type ConditionNames,
  type ConditionVariable,
  type Line,
  type Lines,
  roleVariables,
} from '../../src/condition/index.ts';
import { byLabel, click, i18n, type Mounted, mount, setValue } from '../forms/helpers.tsx';
import { COMPANY_A, CONTACT_A, FIELDS, PERSON_A, PERSON_B, UNIT_A, UNIT_B } from './cases.ts';

export const variables = (): ConditionVariable[] => roleVariables((key) => String(i18n.t(key)));

export const names: ConditionNames = {
  fields: Object.fromEntries(
    FIELDS.map((f) => [
      f.id,
      {
        name: typeof f.name === 'string' ? f.name : (f.name.en ?? ''),
        type: f.type,
        ...(f.targetTypeId ? { targetTypeId: f.targetTypeId } : {}),
        options: Object.fromEntries((f.options ?? []).map((o) => [o.id, o.label?.en ?? o.id])),
      },
    ]),
  ),
  variables: {
    'user.id': 'me',
    'user.orgUnits': 'my units',
    'user.orgUnitsBelow': 'my units and the units below',
    'user.primaryOrgUnit': 'my main unit',
    'user.portalRecord': 'the portal user’s own record',
  },
  units: { [UNIT_A]: 'North', [UNIT_B]: 'South' },
  people: { [PERSON_A]: 'Anna', [PERSON_B]: 'Bo' },
  records: { [COMPANY_A]: 'Nordic Bygg', [CONTACT_A]: 'Carl' },
};

export interface Shown {
  view: Mounted;
  seen: ConditionChange[];
  /** Renders again, with other props over the first ones. */
  again(over?: Partial<ConditionEditorProps>): Promise<void>;
}

type Over = Partial<ConditionEditorProps>;

function Caller({ over, seen }: { over: Over; seen: ConditionChange[] }) {
  const [value, set] = useState<Expr | undefined>(over.value);
  const [outside, setOutside] = useState(over.value);
  if (outside !== over.value) {
    setOutside(over.value);
    set(over.value);
  }
  return (
    <ConditionEditor
      fields={FIELDS}
      variables={variables()}
      names={names}
      label="Condition"
      // As the role editor calls it; a test of the default check passes `check={undefined}`.
      check={(raw) => {
        parseRoleCondition(raw);
      }}
      {...over}
      value={value}
      onChange={(change) => {
        seen.push(change);
        if (change.status === 'complete') set(change.value);
      }}
    />
  );
}

export async function show(over: Over = {}): Promise<Shown> {
  const view = mount();
  const seen: ConditionChange[] = [];
  let props = over;
  const again = async (next: Over = {}) => {
    props = { ...props, ...next };
    await view.render(<Caller over={props} seen={seen} />);
  };
  await again();
  return { view, seen, again };
}

export const all = <T extends Element = HTMLElement>(root: ParentNode, selector: string): T[] => [
  ...root.querySelectorAll<T>(selector),
];

export const byText = (root: ParentNode, text: string): HTMLElement | null =>
  all(root, 'button').find((b) => b.textContent === text) ?? null;

/** The rules of the tree, in reading order. */
export const rules = (root: ParentNode): HTMLElement[] => all(root, '.rule');

export async function choose(root: ParentNode, selector: string, value: string): Promise<boolean> {
  const el = root.querySelector<HTMLSelectElement>(selector);
  if (!el || ![...el.options].some((o) => o.value === value)) return false;
  await setValue(el, value);
  return true;
}

export async function check(root: ParentNode, label: string): Promise<boolean> {
  const found = all(root, 'label').find((l) => l.textContent === label);
  const box = found?.querySelector('input[type="checkbox"]');
  if (!box) return false;
  await click(box);
  return true;
}

export async function press(el: Element, key: string): Promise<void> {
  await act(async () => {
    el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
  });
}

export const settle = async (): Promise<void> => {
  for (let i = 0; i < 4; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
};

// ---------- lines typed the way a person does ----------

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
  if (!add && rule.querySelector('input[aria-label="Value"]')) {
    const ids = value.filter((v) => typeof v === 'string');
    await setValue(rule.querySelector('input[aria-label="Value"]'), ids.join(','));
    for (const entry of value) if (typeof entry === 'object') await one(entry, 0);
    return;
  }
  // The places first, then what stands in them: a list is not finished on the way.
  const texts = value.filter((entry) => typeof entry === 'string');
  if (add) for (const _ of texts) await click(add);
  let at = 0;
  for (const entry of value) {
    if (typeof entry === 'string') {
      if (add) {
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

/** Types the lines into a group of the editor as far as its controls take them. */
export async function typeGroup(group: Element, lines: Lines, fields: readonly ConditionField[]) {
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
    await typeLine(childRules(group).at(-1) as Element, rule, fields);
  }
}

async function typeLine(row: Element, line: Line, fields: readonly ConditionField[]) {
  if (!fields.some((f) => f.id === line.field)) return;
  await choose(row, '.rule-fields', line.field);
  // An operator the field does not have is not offered: the person gets no further.
  if (line.operator !== '' && !(await choose(row, '.rule-operators', line.operator))) return;
  await typeValue(row, line);
}

const blank = (lines: Lines): Lines => ({
  ...lines,
  rules: lines.rules.map((r) => ('rules' in r ? blank(r) : { field: '', operator: '' })),
});

/**
 * As `typeGroup`, with every line and group added before the first of them is filled in: no part
 * of the condition stands there finished on its own while it is typed.
 */
export async function typeGroupAtOnce(
  group: Element,
  lines: Lines,
  fields: readonly ConditionField[],
) {
  await typeGroup(group, blank(lines), fields);
  const fill = async (at: Element, part: Lines): Promise<void> => {
    for (const [i, rule] of part.rules.entries()) {
      const row = childRules(at)[i] as Element;
      await ('rules' in rule ? fill(row, rule) : typeLine(row, rule, fields));
    }
  };
  await fill(group, lines);
}

export { byLabel, click, setValue };
