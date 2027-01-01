// KU2b on the screen: a condition that is not finished never reaches the draft, not even as "every
// record", and publishing waits until it is finished or left.
import type { DraftOp } from '@erp/config';
import type { Expr } from '@erp/records/expr';
import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import type { DraftSource, DraftStore } from '../../src';
import { useDraftStore } from '../../src';
import { useBuilder } from '../../src/context.tsx';
import { RolesEditor } from '../../src/roles-editor/RolesEditor.tsx';
import { type BuilderSection, defaultSections } from '../../src/sections.ts';
import { OPEN, OPEN_CASES, STATUS, TITLE, TYPE_ID } from '../condition/cases.ts';
import { byText, choose, rules, typeGroup, typeGroupAtOnce } from '../condition/kit.tsx';
import { click, type Mounted, mount, setValue } from '../forms/helpers.tsx';
import {
  actionOf,
  chooseReach,
  discardDraft,
  HOME_PAGE,
  mayPublish,
  memorySource,
  OWN_FIELDS,
  openRuleRole,
  openSection,
  RULE_ROLE,
  roleButton,
  ruleRoleIn,
  ruleSource,
  settle,
} from './helpers.tsx';

let view: Mounted | undefined;
afterEach(() => {
  view?.unmount();
  view = undefined;
});

const NOT_STORED = 'Not stored yet: finish the condition.';
const isOpen: Expr = {
  v: 1,
  root: { op: 'eq', left: { field: STATUS }, right: { value: OPEN } },
};
const conditionRule = { allow: true, when: isOpen };

/** The page editor's part of the store beside the roles: a page edit that waits, and its save. */
function RolesAndPage() {
  const { store } = useBuilder();
  return (
    <>
      <RolesEditor />
      <button
        type="button"
        onClick={() =>
          store.editPage(HOME_PAGE, (b) => ({ ...b, title: { en: 'Start' } }), { delayMs: 60_000 })
        }
      >
        Edit the page
      </button>
      <button type="button" onClick={() => void store.flush()}>
        Save the page
      </button>
    </>
  );
}
const sections: BuilderSection[] = defaultSections.map((s) =>
  s.key === 'roles' ? { ...s, Component: RolesAndPage } : s,
);

async function open(typeRule: unknown = {}) {
  const source = await ruleSource(typeRule);
  const opened = await openSection('Roles', source, undefined, sections);
  view = opened.view;
  await openRuleRole(opened.host);
  return { ...opened, source };
}

/** Every rule an operation held for `action` of the record type. */
const sent = (calls: readonly DraftOp[][], action: string): unknown[] =>
  calls.flat().flatMap((op) => {
    if (op.op !== 'update' || op.id !== RULE_ROLE) return [];
    const type = (op.body as { rules: Record<string, Record<string, unknown>> }).rules[TYPE_ID];
    return type && action in type ? [type[action]] : [];
  });
const group = (host: ParentNode, action: string) =>
  actionOf(host, action).querySelector('.queryBuilder > .ruleGroup') as Element;
const lines = (host: ParentNode, action: string) => rules(actionOf(host, action));
const note = (host: ParentNode, action: string) => actionOf(host, action).textContent ?? '';
const grant = (host: ParentNode) =>
  click(host.querySelector('[data-slot="role-grants"] input[type="checkbox"]'));

describe('a condition that is not finished', () => {
  it('has at least 25 cases', () => expect(OPEN_CASES.length).toBeGreaterThanOrEqual(25));

  for (const c of OPEN_CASES) {
    it(`is never sent and holds publishing: ${c.name}`, async () => {
      const { host, source } = await open();
      expect(mayPublish(host)).toBe(true);
      await chooseReach(host, 'update', 'condition');
      expect(mayPublish(host)).toBe(false);
      await typeGroupAtOnce(group(host, 'update'), c.lines, OWN_FIELDS);
      await settle();
      expect(source.calls).toEqual([]);
      expect(mayPublish(host)).toBe(false);
      expect(note(host, 'update')).toContain(NOT_STORED);

      // Another change of the same role goes out meanwhile, without a rule for this action.
      await grant(host);
      await chooseReach(host, 'read', 'all');
      await settle();
      expect(source.calls).toHaveLength(2);
      expect(sent(source.calls, 'update')).toEqual([]);
      expect(ruleRoleIn(source)).toStrictEqual({
        name: { en: 'Rules' },
        grants: { customize: true },
        rules: { [TYPE_ID]: { read: { allow: true } } },
      });
      expect(mayPublish(host)).toBe(false);
    });
  }

  it('is sent once it is finished, and again only when it is finished again', async () => {
    const { host, source } = await open();
    await chooseReach(host, 'update', 'condition');
    const line = { field: STATUS, operator: 'eq', value: OPEN };
    await typeGroup(group(host, 'update'), { combinator: 'and', rules: [line] }, OWN_FIELDS);
    await settle();
    expect(ruleRoleIn(source).rules[TYPE_ID]).toStrictEqual({ update: conditionRule });
    expect(mayPublish(host)).toBe(true);
    expect(note(host, 'update')).not.toContain(NOT_STORED);

    // A second line, not finished: the first one alone would be a wider rule than the one meant.
    await click(byText(actionOf(host, 'update'), 'Add condition'));
    await settle();
    expect(lines(host, 'update')).toHaveLength(2);
    expect(mayPublish(host)).toBe(false);
    const row = lines(host, 'update')[1] as HTMLElement;
    await choose(row, '.rule-fields', TITLE);
    const before = source.calls.length;
    expect(sent(source.calls, 'update')).toStrictEqual([conditionRule]);
    await setValue(row.querySelector('input.rule-value'), 'Roof');
    await settle();
    expect(source.calls).toHaveLength(before + 1);
    expect(ruleRoleIn(source).rules[TYPE_ID]?.update).toMatchObject({
      allow: true,
      when: { root: { op: 'and' } },
    });
    expect(mayPublish(host)).toBe(true);
  });

  it('leaves the rule before it in place: choosing "a condition" sends nothing', async () => {
    for (const rule of [{ allow: true }, { allow: false }, undefined]) {
      const { host, source } = await open(rule ? { update: rule } : {});
      await chooseReach(host, 'update', 'condition');
      await settle();
      expect(source.calls).toEqual([]);
      expect(lines(host, 'update')).toHaveLength(0);
      expect(mayPublish(host)).toBe(false);
      // Back to what is stored: nothing to send, nothing held.
      await chooseReach(host, 'update', rule?.allow ? 'all' : 'none');
      await settle();
      expect(source.calls).toEqual([]);
      expect(mayPublish(host)).toBe(true);
      expect(ruleRoleIn(source).rules[TYPE_ID]?.update).toStrictEqual(rule);
      view?.unmount();
      view = undefined;
    }
  });

  it('a stored condition whose last line is removed stays stored, never every record', async () => {
    const { host, source } = await open({ update: conditionRule });
    expect(mayPublish(host)).toBe(true);
    await click(lines(host, 'update')[0]?.querySelector('.rule-remove'));
    await settle();
    expect(lines(host, 'update')).toHaveLength(0);
    expect(note(host, 'update')).toContain(NOT_STORED);
    expect(mayPublish(host)).toBe(false);
    await grant(host);
    await settle();
    expect(sent(source.calls, 'update')).toStrictEqual([conditionRule]);
  });
});

/** Opens a role with a stored condition and begins a second line of it. */
async function halfTyped() {
  const opened = await open({ update: conditionRule });
  await click(byText(actionOf(opened.host, 'update'), 'Add condition'));
  expect(lines(opened.host, 'update')).toHaveLength(2);
  expect(mayPublish(opened.host)).toBe(false);
  return opened;
}
const press = async (host: ParentNode, name: string) => {
  await click([...host.querySelectorAll('button')].find((b) => b.textContent === name));
  await settle();
};

describe('the hold on publishing', () => {
  it('goes when the role is left, and the stored rule stands there on return', async () => {
    const { host, source } = await halfTyped();
    await click(roleButton(host, 'sales'));
    expect(mayPublish(host)).toBe(true);
    await openRuleRole(host);
    expect(lines(host, 'update')).toHaveLength(1);
    expect(note(host, 'update')).not.toContain(NOT_STORED);
    expect(mayPublish(host)).toBe(true);
    // And when the section is left.
    await click(byText(actionOf(host, 'update'), 'Add condition'));
    expect(mayPublish(host)).toBe(false);
    await press(host, 'Data');
    expect(mayPublish(host)).toBe(true);
    expect(source.calls).toEqual([]);
  });

  it('holds again after a refused page save, with the lines still there', async () => {
    const { host, source } = await halfTyped();
    await press(host, 'Edit the page');
    source.refuse = true;
    await press(host, 'Save the page');
    expect(host.querySelector('[data-slot="builder-error"]')?.textContent).toContain('refused');
    expect(lines(host, 'update')).toHaveLength(2);
    expect(note(host, 'update')).toContain(NOT_STORED);
    expect(mayPublish(host)).toBe(false);
    source.refuse = false;
    // The hold is still one that ends: finishing the line stores the condition.
    const row = lines(host, 'update')[1] as HTMLElement;
    await choose(row, '.rule-fields', TITLE);
    await setValue(row.querySelector('input.rule-value'), 'Roof');
    await settle();
    expect(mayPublish(host)).toBe(true);
    expect(sent(source.calls, 'update')).toHaveLength(1);
  });

  it('goes with the lines when the draft is discarded: the stored rule stands there', async () => {
    const { host, source } = await halfTyped();
    await discardDraft(host);
    expect(source.discard).toHaveBeenCalledTimes(1);
    expect(lines(host, 'update')).toHaveLength(1);
    expect(note(host, 'update')).not.toContain(NOT_STORED);
    expect(mayPublish(host)).toBe(true);
    expect(source.calls).toEqual([]);

    // A new condition on an action without a rule: "not allowed" stands there again.
    await chooseReach(host, 'delete', 'condition');
    expect(mayPublish(host)).toBe(false);
    await discardDraft(host);
    expect(actionOf(host, 'delete').querySelector('select')?.value).toBe('none');
    expect(mayPublish(host)).toBe(true);
  });

  it('stays, with the lines, when the discard fails', async () => {
    const { host, source } = await halfTyped();
    source.discard = async () => {
      throw new Error('offline');
    };
    await discardDraft(host);
    expect(lines(host, 'update')).toHaveLength(2);
    expect(mayPublish(host)).toBe(false);
  });

  it('goes when the rule itself was refused, and the stored rule stands there', async () => {
    const { host, source } = await halfTyped();
    const row = lines(host, 'update')[1] as HTMLElement;
    await choose(row, '.rule-fields', TITLE);
    // Finished and sent; the next line is begun before the draft answers.
    let answer: () => void = () => undefined;
    const waiting = new Promise<void>((resolve) => {
      answer = resolve;
    });
    source.apply = async () => {
      await waiting;
      throw new Error('refused');
    };
    await setValue(row.querySelector('input.rule-value'), 'Roof');
    await click(byText(actionOf(host, 'update'), 'Add condition'));
    await settle();
    expect(lines(host, 'update')).toHaveLength(3);
    expect(mayPublish(host)).toBe(false);
    await act(async () => answer());
    await settle();
    expect(lines(host, 'update')).toHaveLength(1);
    expect(note(host, 'update')).not.toContain(NOT_STORED);
    expect(mayPublish(host)).toBe(true);
    expect(ruleRoleIn(source).rules[TYPE_ID]?.update).toStrictEqual(conditionRule);
  });
});

describe('draft store', () => {
  function Probe({ source, out }: { source: DraftSource; out: { store?: DraftStore } }) {
    out.store = useDraftStore(source);
    return null;
  }
  async function storeOf(source: DraftSource) {
    const out: { store?: DraftStore } = {};
    view = mount();
    await view.render(<Probe source={source} out={out} />);
    return () => out.store as DraftStore;
  }

  it('does not publish when a page save is refused on the way, whatever was held', async () => {
    const source = memorySource();
    const store = await storeOf(source);
    source.refuse = true;
    let published: boolean | undefined;
    await act(async () => {
      store().editPage(HOME_PAGE, (b) => ({ ...b, title: { en: 'Start' } }), { delayMs: 60_000 });
      const going = store().publish();
      // Half typed after "Publish" was pressed: the refused save forgets it.
      store().setInvalid('role:x', true);
      published = await going;
    });
    expect(published).toBe(false);
    expect(source.publish).not.toHaveBeenCalled();
    expect(store().error).toContain('refused');
    source.refuse = false;
    await act(async () => {
      published = await store().publish();
    });
    expect(published).toBe(true);
    expect(source.publish).toHaveBeenCalledTimes(1);
  });

  it('counts a discard, and not one that failed', async () => {
    const source = memorySource();
    const store = await storeOf(source);
    expect(store().discards).toBe(0);
    await act(async () => void (await store().discard()));
    expect(store().discards).toBe(1);
    source.discard = async () => {
      throw new Error('offline');
    };
    await act(async () => void (await store().discard()));
    expect(store().discards).toBe(1);
  });
});
