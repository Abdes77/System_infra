// Named actions in the role editor (TUI02S08a): `export` with "as reading" as no rule at all, "Not
// allowed" always written, a reach of its own, and the other keys a role of the draft has.
import { afterEach, describe, expect, it } from 'vitest';
import { BRANCH, COMPANY, TITLE, TYPE_ID } from '../condition/cases.ts';
import { byText } from '../condition/kit.tsx';
import { click, type Mounted, setValue } from '../forms/helpers.tsx';
import {
  actionOf,
  chooseReach,
  dealBox,
  expand,
  live,
  mayPublish,
  openRuleRole,
  openSection,
  ruleRoleIn,
  ruleSource,
  SALES,
  select,
  settle,
} from './helpers.tsx';

let view: Mounted | undefined;
afterEach(() => {
  view?.unmount();
  view = undefined;
});

const READ = { read: { allow: true } };
const EXPORT = 'actions.export';
const RULES = ['core', 'builder', 'access.rules'];

async function open(typeRule: unknown, features?: string[], salesRule?: unknown) {
  const source = await ruleSource(typeRule);
  if (salesRule) {
    const sales = live(source).find((o) => o.id === SALES)?.body as object;
    await source.apply(source.state(), [
      { op: 'update', id: SALES, body: { ...sales, rules: { [TYPE_ID]: salesRule } } as never },
    ]);
    source.calls.length = 0;
  }
  const opened = await openSection('Roles', source, features);
  view = opened.view;
  await openRuleRole(opened.host);
  await expand(opened.host, 'Export');
  return { host: opened.host, source };
}
const control = (host: ParentNode, action: string) =>
  actionOf(host, action).querySelector('select') as HTMLSelectElement;
const namedButton = (host: HTMLElement) =>
  dealBox(host).querySelector(
    '[data-slot="role-named-actions"] button[aria-expanded]',
  ) as HTMLButtonElement;
/** What the description of the button of the named actions says. */
const besides = (host: HTMLElement) =>
  document.getElementById(namedButton(host).getAttribute('aria-describedby') ?? '')?.textContent;
const optionsOf = (s: HTMLSelectElement) => [...s.options].map((o) => o.textContent);

describe('export', () => {
  it('is "as reading" without a rule, and "not allowed" is written', async () => {
    const { host, source } = await open(READ);
    expect(actionOf(host, EXPORT).querySelector('legend')?.textContent).toBe(
      'Export (CSV and PDF): Deals',
    );
    expect(optionsOf(control(host, EXPORT))).toEqual([
      'As reading',
      'Not allowed',
      'Every record',
      'Own records',
      'Records that match a condition',
    ]);
    expect(control(host, EXPORT).value).toBe('asRead');
    expect(besides(host)).toBeUndefined();
    await chooseReach(host, EXPORT, 'none');
    await settle();
    expect(ruleRoleIn(source).rules[TYPE_ID]).toStrictEqual({
      ...READ,
      actions: { export: { allow: false } },
    });
    expect(control(host, EXPORT).value).toBe('none');
    // The button says it too, also closed.
    await click(namedButton(host));
    expect(namedButton(host).getAttribute('aria-expanded')).toBe('false');
    expect(besides(host)).toBe('Exporting is not allowed.');
    await chooseReach(host, EXPORT, 'asRead');
    await settle();
    expect(ruleRoleIn(source).rules[TYPE_ID]).toStrictEqual(READ);
    expect(besides(host)).toBeUndefined();
  });

  it('"not allowed" survives every other edit of the role', async () => {
    const { host, source } = await open(
      { ...READ, actions: { export: { allow: false }, approve: { allow: true } } },
      [...RULES, 'access.tags'],
    );
    const kept = () =>
      expect(ruleRoleIn(source).rules[TYPE_ID]?.actions?.export).toStrictEqual({ allow: false });
    await expand(host, 'Fields');
    for (const [label, value] of [
      ['Read: Deals', 'own'],
      ['Create: Deals', 'all'],
      ['Read: Deals', 'none'],
      ['Create: Deals', 'none'],
      ['Title in Deals', 'hidden'],
      ['Title in Deals', 'visible'],
      ['Tag Secret in Deals', 'hidden'],
      ['Tag Secret in Deals', ''],
      ['Tag Secret in every record type', 'hidden'],
      ['approve: Deals', 'none'],
    ] as const) {
      const before = source.calls.length;
      await setValue(select(host, label), value);
      await settle();
      expect(source.calls.length, label).toBe(before + 1);
      kept();
    }
    await click(host.querySelector('[data-slot="role-grants"] input'));
    await settle();
    kept();
    expect(ruleRoleIn(source).rules[TYPE_ID]).toStrictEqual({
      actions: { export: { allow: false } },
    });
  });

  it('takes a reach of its own: a condition, held until it is finished, and links', async () => {
    const { host, source } = await open(READ, RULES);
    await chooseReach(host, EXPORT, 'condition');
    await click(byText(actionOf(host, EXPORT), 'Add condition'));
    expect(mayPublish(host)).toBe(false);
    // What holds publishing back cannot be closed out of sight.
    const button = namedButton(host);
    expect(button.disabled).toBe(true);
    expect(source.calls).toEqual([]);
    await setValue(actionOf(host, EXPORT).querySelector('input.rule-value'), 'Roof');
    await settle();
    expect(mayPublish(host)).toBe(true);
    expect(ruleRoleIn(source).rules[TYPE_ID]?.actions).toStrictEqual({
      export: {
        allow: true,
        when: { v: 1, root: { op: 'eq', left: { field: TITLE }, right: { value: 'Roof' } } },
      },
    });
    await chooseReach(host, EXPORT, 'linked');
    await click(actionOf(host, EXPORT).querySelector('input[type="checkbox"]'));
    await settle();
    const { actions } = ruleRoleIn(source).rules[TYPE_ID] ?? {};
    expect(actions?.export).toMatchObject({ allow: true, via: [{ field: COMPANY }] });
    expect(actionOf(host, EXPORT).textContent).toContain('The role may do this with a Deal when');
    expect(button.textContent).toBe('Export and other actions (1 rule)');
    await click(button);
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(besides(host)).toBe('Exporting has a rule of its own.');
  });

  it('says that no PDF is made where a link stands beside another rule', async () => {
    // permissions.md §2.13: no link is joined with another condition, so a PDF is refused (fail
    // closed), while a list (CSV) follows both rules record by record.
    const link = { allow: true, via: [{ field: COMPANY }] };
    const titled = {
      allow: true,
      when: { v: 1, root: { op: 'eq', left: { field: TITLE }, right: { value: 'Roof' } } },
    };
    const note = 'With these two rules the role makes no PDF';
    const cases: [read: unknown, exporting: unknown, isSaid: boolean][] = [
      [link, titled, true],
      [titled, link, true],
      [link, { ...link, ...titled }, true],
      [link, structuredClone(link), false],
      [titled, { ...titled, when: { v: 1, root: { op: 'or', args: [] } } }, false],
      [link, { allow: true }, false],
      [{ allow: true }, link, false],
      [link, { allow: false }, false],
      [link, undefined, false],
      [undefined, link, false],
    ];
    for (const [read, exporting, isSaid] of cases) {
      const { host } = await open(
        { ...(read ? { read } : {}), ...(exporting ? { actions: { export: exporting } } : {}) },
        RULES,
      );
      const box = dealBox(host).querySelector('[data-slot="role-named-actions"]');
      expect(box?.textContent?.includes(note), JSON.stringify([read, exporting])).toBe(isSaid);
      view?.unmount();
      view = undefined;
    }
  });

  it('keeps a link with an action in words, and one the key governs locked without it', async () => {
    const rule = { allow: true, via: [{ field: COMPANY, action: 'update' }] };
    const { host, source } = await open({ ...READ, actions: { export: rule } }, RULES);
    expect(actionOf(host, EXPORT).textContent).toContain('when the role may change that Firm');
    expect(actionOf(host, EXPORT).querySelector('select')).toBeNull();
    await setValue(select(host, 'Create: Deals'), 'all');
    await settle();
    expect(ruleRoleIn(source).rules[TYPE_ID]?.actions).toStrictEqual({ export: rule });
    await click(byText(actionOf(host, EXPORT), 'Replace this rule'));
    await chooseReach(host, EXPORT, 'asRead');
    await settle();
    expect(ruleRoleIn(source).rules[TYPE_ID]).not.toHaveProperty('actions');

    view?.unmount();
    const units = {
      allow: true,
      when: {
        v: 1,
        root: { op: 'in', left: { field: BRANCH }, right: [{ var: 'user.orgUnits' }] },
      },
    };
    const off = await open({ ...READ, actions: { export: units } });
    expect(actionOf(off.host, EXPORT).textContent).toContain(
      'Your plan does not include rules by unit, colleague or link',
    );
    expect(actionOf(off.host, EXPORT).querySelector('button, select')).toBeNull();
  });
});

describe('every other key', () => {
  it('has a row when any role of the draft has it, by its key, and means not allowed', async () => {
    const { host, source } = await open(READ, undefined, {
      actions: { approve: { allow: true }, export: { allow: false }, constructor: { allow: true } },
    });
    const rows = [...dealBox(host).querySelectorAll('[data-action^="actions."]')];
    expect(rows.map((r) => r.getAttribute('data-action'))).toEqual([
      EXPORT,
      'actions.approve',
      'actions.constructor',
    ]);
    expect(control(host, 'actions.approve').value).toBe('none');
    expect(control(host, 'actions.constructor').value).toBe('none');
    expect(optionsOf(control(host, 'actions.approve'))[0]).toBe('Not allowed');
    await setValue(select(host, 'approve: Deals'), 'all');
    await settle();
    expect(ruleRoleIn(source).rules[TYPE_ID]).toStrictEqual({
      ...READ,
      actions: { approve: { allow: true } },
    });
    await setValue(select(host, 'approve: Deals'), 'none');
    await settle();
    expect(ruleRoleIn(source).rules[TYPE_ID]).toStrictEqual(READ);
  });

  it('keeps the row of a key that only this role had, to be set back', async () => {
    const { host, source } = await open({ ...READ, actions: { post: { allow: true } } });
    await setValue(select(host, 'Issue invoices and credit notes: Deals'), 'none');
    await settle();
    expect(ruleRoleIn(source).rules[TYPE_ID]).toStrictEqual(READ);
    expect(select(host, 'Issue invoices and credit notes: Deals').value).toBe('none');
  });
});
