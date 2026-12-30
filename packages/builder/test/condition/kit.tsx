// What the component tests of the condition editor share: the editor under a caller that stores
// what is complete, and the ways a person acts on it.
import { parseRoleCondition } from '@erp/config';
import type { Expr } from '@erp/records/expr';
import { act, useState } from 'react';
import {
  type ConditionChange,
  ConditionEditor,
  type ConditionEditorProps,
  type ConditionNames,
  type ConditionVariable,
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

export { byLabel, click, setValue };
