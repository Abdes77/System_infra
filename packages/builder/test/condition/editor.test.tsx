// The editor's controls: what is chosen comes out in the stored form; what may not be offered is
// not; names instead of ids; lookups in every state; keyboard, focus and the phone's layout.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Expr } from '@erp/records/expr';
import { afterEach, describe, expect, it } from 'vitest';
import type { ConditionLookups } from '../../src/condition/index.ts';
import {
  BRANCH,
  COMPANY,
  COMPANY_A,
  CONTACT_A,
  CONTACT_B,
  CONTACTS,
  DUE,
  ENTITY_A,
  ENTITY_B,
  FIELDS,
  LEAD,
  MINIMUM,
  OPEN,
  PERSON_A,
  PERSON_B,
  PRICE,
  QUANTITY,
  SELLER,
  STATUS,
  TITLE,
  UNIT_A,
  UNIT_B,
  URGENT,
  VISIT,
} from './cases.ts';
import {
  all,
  byLabel,
  byText,
  check,
  choose,
  click,
  press,
  rules,
  type Shown,
  settle,
  setValue,
  show,
} from './kit.tsx';

let shown: Shown;
afterEach(() => shown?.view.unmount());

/** A quoted string of a source, and of its words those that look like a utility class. */
const CLASS_TEXT = /'[a-z0-9:\-./[\]() ]+'|"[a-z0-9:\-./[\]() ]+"/g;
const LAYOUT =
  /^(sm:|md:|lg:|max-sm:)?(flex|items|self|gap|[wh]|min-[wh]|max-[wh]|[mp][setblrxy]?)(-|$)/;

const UNITS = [
  { id: UNIT_A, label: 'North', depth: 0, archived: false },
  { id: UNIT_B, label: 'Old depot', depth: 1, archived: true },
];
const eq = (field: string, value: unknown) =>
  ({ v: 1, root: { op: 'eq', left: { field }, right: { value } } }) as unknown as Expr;
const q = <T extends Element = HTMLElement>(selector: string) =>
  shown.view.host.querySelector<T>(selector) as T;
const optionsOf = (selector: string) =>
  all<HTMLOptionElement>(shown.view.host, `${selector} option`).map((o) => o.value);
const last = () => shown.seen.at(-1);
const complete = (value: Expr) => ({ status: 'complete', value });

/** One new line on `field` with `op`. */
async function line(field: string, op: string, lookups: ConditionLookups = {}) {
  shown = await show({ lookups });
  await click(byText(shown.view.host, 'Add condition'));
  await choose(shown.view.host, '.rule-fields', field);
  await choose(shown.view.host, '.rule-operators', op);
}

describe('values', () => {
  it('a number, a date and money come out as stored', async () => {
    await line(QUANTITY, 'gt');
    await setValue(q('input.rule-value'), '25');
    expect(last()).toEqual(
      complete({ v: 1, root: { op: 'gt', left: { field: QUANTITY }, right: { value: 25 } } }),
    );
    await choose(shown.view.host, '.rule-fields', DUE);
    expect(q<HTMLInputElement>('input.rule-value').type).toBe('date');
    await setValue(q('input.rule-value'), '2026-03-01');
    expect(last()).toEqual(complete(eq(DUE, '2026-03-01')));
    await choose(shown.view.host, '.rule-fields', PRICE);
    await setValue(q('input.rule-value'), '10,50 sek');
    expect(last()).toEqual(complete(eq(PRICE, { amount: 1050, currency: 'SEK' })));
  });

  it('a date and time is shown in the reader’s zone and stored as an instant', async () => {
    const at = '2026-03-01T09:30:00.000Z';
    shown = await show({ value: eq(VISIT, at) });
    const input = q<HTMLInputElement>('input.rule-value');
    expect(input.type).toBe('datetime-local');
    expect(new Date(input.value).toISOString()).toBe(at);
    await setValue(input, '2026-04-02T10:00');
    expect(last()).toEqual(complete(eq(VISIT, new Date('2026-04-02T10:00').toISOString())));
  });

  it('yes or no and an option are chosen, never assumed', async () => {
    await line(URGENT, 'eq');
    expect(last()?.status).toBe('incomplete');
    await choose(shown.view.host, 'select.rule-value', 'false');
    expect(last()).toEqual(complete(eq(URGENT, false)));
    await choose(shown.view.host, '.rule-fields', STATUS);
    expect(last()?.status).toBe('incomplete');
    await choose(shown.view.host, 'select.rule-value', OPEN);
    expect(last()).toEqual(complete(eq(STATUS, OPEN)));
  });

  it('several options are ticked', async () => {
    await line(STATUS, 'in');
    await check(shown.view.host, 'Open');
    await check(shown.view.host, 'Won');
    expect(last()).toEqual(
      complete({
        v: 1,
        root: { op: 'in', left: { field: STATUS }, right: [{ value: OPEN }, { value: 'opt_won' }] },
      }),
    );
  });

  it('several numbers are entered one by one and removed', async () => {
    await line(MINIMUM, 'in');
    await click(byText(shown.view.host, 'Add value'));
    await setValue(byLabel(shown.view.host, 'Value 1'), '1');
    await click(byText(shown.view.host, 'Add value'));
    expect(last()?.status).toBe('incomplete');
    await setValue(byLabel(shown.view.host, 'Value 2'), '2');
    await click(byLabel(shown.view.host, 'Remove value 1'));
    expect(last()).toEqual(
      complete({ v: 1, root: { op: 'in', left: { field: MINIMUM }, right: [{ value: 2 }] } }),
    );
  });

  it('a unit is chosen, indented; an archived one is offered only where it is stored', async () => {
    await line(BRANCH, 'eq', { units: UNITS });
    expect(optionsOf('select.rule-value, select[aria-label="Value"]')).not.toContain(UNIT_B);
    await choose(shown.view.host, 'select[aria-label="Value"]', UNIT_A);
    expect(last()).toEqual(complete(eq(BRANCH, UNIT_A)));
    shown.view.unmount();
    shown = await show({ value: eq(BRANCH, UNIT_B), lookups: { units: UNITS } });
    const select = q<HTMLSelectElement>('select[aria-label="Value"]');
    expect(select.value).toBe(UNIT_B);
    expect(select.selectedOptions[0]?.textContent).toBe('\u00a0\u00a0Old depot (archived)');
    expect(shown.seen).toEqual([]);
  });

  it('a stored unit that is gone is said so, and no id is shown', async () => {
    shown = await show({ value: eq(BRANCH, UNIT_B), lookups: { units: [] } });
    const select = q<HTMLSelectElement>('select[aria-label="Value"]');
    expect(select.selectedOptions[0]?.textContent).toBe('a unit that is not here any more');
    expect(shown.view.host.textContent).toContain('There are no units yet.');
    expect(shown.view.host.textContent).not.toContain(UNIT_B);
  });

  it('variables are chosen, as a unit or beside several units', async () => {
    await line(BRANCH, 'eq', { units: UNITS });
    await choose(shown.view.host, 'select[aria-label="Value"]', 'user.primaryOrgUnit');
    expect(last()).toEqual(
      complete({
        v: 1,
        root: { op: 'eq', left: { field: BRANCH }, right: { var: 'user.primaryOrgUnit' as never } },
      }),
    );
    await choose(shown.view.host, '.rule-operators', 'in');
    await choose(shown.view.host, 'select[aria-label="Add a unit"]', UNIT_A);
    await check(shown.view.host, 'my units and the units below');
    expect(last()).toEqual(
      complete({
        v: 1,
        root: {
          op: 'in',
          left: { field: BRANCH },
          right: [
            { var: 'user.primaryOrgUnit' as never },
            { value: UNIT_A },
            { var: 'user.orgUnitsBelow' as never },
          ],
        },
      }),
    );
    expect(q('[data-slot="condition-chosen"]').textContent).toContain('North');
  });

  it('refuses a role variable unless the caller’s check takes it (the default is parseExpr)', async () => {
    shown = await show({ check: undefined, lookups: { units: UNITS } });
    await click(byText(shown.view.host, 'Add condition'));
    await choose(shown.view.host, '.rule-fields', BRANCH);
    await choose(shown.view.host, 'select[aria-label="Value"]', 'user.primaryOrgUnit');
    expect(last()).toEqual({ status: 'incomplete', open: 1 });
    expect(q('[role="alert"]').textContent).toContain('This is not accepted');
  });

  it('"me" and "now" are compared with', async () => {
    await line(LEAD, 'eq');
    await choose(shown.view.host, 'select[aria-label="Compare with"]', 'user.id');
    expect(last()).toEqual(
      complete({ v: 1, root: { op: 'eq', left: { field: LEAD }, right: { var: 'user.id' } } }),
    );
    await choose(shown.view.host, '.rule-fields', VISIT);
    await choose(shown.view.host, 'select[aria-label="Compare with"]', 'now');
    expect(last()).toEqual(
      complete({ v: 1, root: { op: 'eq', left: { field: VISIT }, right: { var: 'now' } } }),
    );
  });

  it('"is not" is not offered with a variable that may be empty', async () => {
    await line(BRANCH, 'ne', { units: UNITS });
    const values = optionsOf('select[aria-label="Value"]');
    expect(values).toContain(UNIT_A);
    expect(values.filter((v) => v.startsWith('user.'))).toEqual([]);
    await choose(shown.view.host, '.rule-operators', 'eq');
    expect(optionsOf('select[aria-label="Value"]')).toContain('user.primaryOrgUnit');
    await choose(shown.view.host, '.rule-fields', LEAD);
    await choose(shown.view.host, '.rule-operators', 'ne');
    // "me" is never empty, so it stays.
    expect(optionsOf('select[aria-label="Compare with"]')).toContain('user.id');
  });

  it('a negated group over a variable that may be empty says who it reaches, in words too', async () => {
    const value: Expr = {
      v: 1,
      root: {
        op: 'not',
        arg: { op: 'in', left: { field: BRANCH }, right: [{ var: 'user.orgUnits' as never }] },
      },
    };
    const note = 'Somebody without a unit reaches every record with this.';
    shown = await show({ value });
    expect(shown.view.host.querySelector('[data-slot="condition-reach-all"]')?.textContent).toBe(
      note,
    );
    await shown.again({ readOnly: true });
    expect(shown.view.host.textContent).toContain(note);
    await shown.again({ readOnly: false });
    await click(q('.ruleGroup-notToggle input'));
    expect(shown.view.host.querySelector('[data-slot="condition-reach-all"]')).toBeNull();
  });

  it('the record of the portal user is compared with, but not by "is not"', async () => {
    await line(COMPANY, 'eq');
    const compare = 'select[aria-label="Compare with"]';
    expect(optionsOf(compare)).toEqual(['', 'user.portalRecord']);
    await choose(shown.view.host, compare, 'user.portalRecord');
    const right = { var: 'user.portalRecord' as never };
    expect(last()).toEqual(complete({ v: 1, root: { op: 'eq', left: { field: COMPANY }, right } }));
    expect(shown.view.host.querySelector('[data-slot="condition-reach-all"]')).toBeNull();
    // Null for every member, so "is not" would reach every record: the choice is dropped.
    await choose(shown.view.host, '.rule-operators', 'ne');
    expect(last()).toEqual({ status: 'incomplete', open: 1 });
    expect(shown.view.host.querySelector(compare)).toBeNull();
    await choose(shown.view.host, '.rule-operators', 'in');
    await check(shown.view.host, "the portal user's own record");
    await setValue(q('input.rule-value'), COMPANY_A);
    expect(last()).toEqual(
      complete({
        v: 1,
        root: { op: 'in', left: { field: COMPANY }, right: [{ value: COMPANY_A }, right] },
      }),
    );
    // A field of several records takes no variable in the lines, and a legal entity none at all.
    await choose(shown.view.host, '.rule-fields', CONTACTS);
    await choose(shown.view.host, '.rule-operators', 'hasAny');
    expect(shown.view.host.textContent).not.toContain('the portal user');
    await choose(shown.view.host, '.rule-fields', SELLER);
    expect(shown.view.host.querySelector(compare)).toBeNull();
  });

  it('a negated line over the record of the portal user says who it reaches', async () => {
    const value = {
      v: 1,
      root: {
        op: 'not',
        arg: { op: 'eq', left: { field: 'id' }, right: { var: 'user.portalRecord' } },
      },
    } as unknown as Expr;
    shown = await show({ value });
    const notes = () =>
      all(shown.view.host, '[data-slot="condition-reach-all"]').map((x) => x.textContent);
    const note =
      'A portal user without a record of their own, and everybody who is not a portal user, reaches every record with this.';
    expect(notes()).toEqual([note]);
    await shown.again({ readOnly: true });
    expect(notes()).toEqual([note]);
  });

  it('a unit variable left behind by "is empty" says nothing about who is reached', async () => {
    await line(BRANCH, 'eq', { units: UNITS });
    await choose(shown.view.host, 'select[aria-label="Value"]', 'user.primaryOrgUnit');
    await choose(shown.view.host, '.rule-operators', 'empty');
    expect(last()).toEqual(complete({ v: 1, root: { op: 'empty', arg: { field: BRANCH } } }));
    expect(shown.view.host.querySelector('[data-slot="condition-reach-all"]')).toBeNull();
  });
});

describe('lookups', () => {
  const found = [
    { id: PERSON_A, name: 'Anna' },
    { id: PERSON_B, name: 'Bo' },
  ];
  const people = (search: NonNullable<ConditionLookups['people']>['search']) => ({
    search,
    names: async () => ({ [PERSON_A]: 'Anna' }),
  });

  it('a person is searched and chosen with the keyboard', async () => {
    await line(LEAD, 'eq', { people: people(async () => found) });
    const box = q<HTMLInputElement>('[role="combobox"]');
    await click(box);
    await (await import('react')).act(async () => box.focus());
    await settle();
    expect(all(shown.view.host, '[role="option"]').map((o) => o.textContent)).toEqual([
      'Anna',
      'Bo',
    ]);
    await press(box, 'ArrowDown');
    await press(box, 'Enter');
    await settle();
    expect(last()).toEqual(complete(eq(LEAD, PERSON_B)));
    expect(shown.view.host.textContent).not.toContain(PERSON_B);
  });

  it('several people: chosen ones are named and removed', async () => {
    await line(LEAD, 'in', { people: people(async () => found) });
    const box = q<HTMLInputElement>('[role="combobox"]');
    await (await import('react')).act(async () => box.focus());
    await settle();
    await click(q(`[data-person="${PERSON_A}"]`));
    await settle();
    expect(q('[data-slot="condition-chosen"]').textContent).toBe('Anna×');
    await click(byLabel(shown.view.host, 'Remove Anna'));
    expect(last()?.status).toBe('incomplete');
  });

  it('several nobody can name are told apart by number', async () => {
    shown = await show({
      value: {
        v: 1,
        root: {
          op: 'in',
          left: { field: LEAD },
          right: [{ value: PERSON_A }, { value: PERSON_B }],
        },
      } as unknown as Expr,
      lookups: {
        people: { search: async () => [], names: async () => ({ [PERSON_A]: '', [PERSON_B]: '' }) },
      },
    });
    await settle();
    for (const n of [1, 2]) {
      expect(byLabel(shown.view.host, `Remove A member without a name (${n})`)).toBeTruthy();
    }
  });

  it('shows loading, empty and failed searches, and tries again', async () => {
    let answer: 'never' | 'none' | 'fail' = 'never';
    await line(LEAD, 'eq', {
      people: people((text) => {
        if (answer === 'never') return new Promise(() => {});
        if (answer === 'none') return Promise.resolve([]);
        return text === '' ? Promise.resolve([]) : Promise.reject(new Error('down'));
      }),
    });
    const box = q<HTMLInputElement>('[role="combobox"]');
    await (await import('react')).act(async () => box.focus());
    expect(shown.view.host.textContent).toContain('Loading');
    answer = 'none';
    await setValue(box, 'z');
    await settle();
    expect(shown.view.host.textContent).toContain('No people match');
    answer = 'fail';
    await setValue(box, 'zz');
    await settle();
    expect(q('[role="alert"]').textContent).toContain('The search failed.');
    answer = 'none';
    await click(byText(shown.view.host, 'Try again'));
    await settle();
    expect(shown.view.host.querySelector('[role="alert"]')).toBeNull();
  });

  it('a member without a name is said to have none, found and chosen', async () => {
    const nameless = [{ id: PERSON_A, name: '' }];
    shown = await show({
      value: eq(LEAD, PERSON_A),
      lookups: {
        people: { search: async () => nameless, names: async () => ({ [PERSON_A]: '' }) },
      },
    });
    await settle();
    const box = q<HTMLInputElement>('[role="combobox"]');
    expect(box.placeholder).toBe('A member without a name');
    await (await import('react')).act(async () => box.focus());
    await settle();
    expect(q('[role="option"]').textContent).toBe('A member without a name');
    expect(shown.view.host.textContent).not.toContain(PERSON_A);
  });

  it('a stored person who is gone, or whose name fails, is never an id', async () => {
    shown = await show({
      value: eq(LEAD, PERSON_B),
      lookups: { people: { search: async () => [], names: async () => ({}) } },
    });
    await settle();
    expect(shown.view.host.textContent).toContain('a person who is not here any more');
    expect(shown.view.host.textContent).not.toContain(PERSON_B);
    shown.view.unmount();
    shown = await show({
      value: eq(LEAD, PERSON_B),
      lookups: { people: { search: async () => [], names: () => Promise.reject(new Error('x')) } },
    });
    await settle();
    expect(shown.view.host.textContent).toContain('a name that could not be loaded');
  });

  it('record ids are typed as text, with their label when it can be looked up', async () => {
    const asked: string[] = [];
    await line(COMPANY, 'eq', {
      recordLabels: async (type, ids) => {
        asked.push(type);
        return Object.fromEntries(
          ids.filter((i) => i === COMPANY_A).map((i) => [i, 'Nordic Bygg']),
        );
      },
    });
    await setValue(q('input.rule-value'), COMPANY_A);
    await settle();
    expect(last()).toEqual(complete(eq(COMPANY, COMPANY_A)));
    expect(q('[data-slot="condition-record-name"]').textContent).toBe('Nordic Bygg');
    expect(asked.length).toBe(1);
    expect(shown.view.host.textContent).toContain('Record id');
  });

  it('an id typed in capitals finds its label, and half an id or a space is not "loading"', async () => {
    const asked: string[] = [];
    await line(COMPANY, 'eq', {
      recordLabels: async (_type, ids) => {
        asked.push(...ids);
        return { [COMPANY_A]: 'Nordic Bygg' };
      },
    });
    const shownName = () => q('[data-slot="condition-record-name"]').textContent;
    await setValue(q('input.rule-value'), COMPANY_A.slice(0, 8));
    await settle();
    expect(shownName()).toBe('a record that cannot be named');
    await setValue(q('input.rule-value'), ' ');
    await settle();
    expect(shownName()).toBe('a record that cannot be named');
    expect(asked).toEqual([]);
    await setValue(q('input.rule-value'), ` ${COMPANY_A.toUpperCase()}`);
    await settle();
    expect(shownName()).toBe('Nordic Bygg');
    expect(asked).toEqual([COMPANY_A]);
    expect(last()).toEqual(complete(eq(COMPANY, COMPANY_A)));
  });

  it('a lookup that comes later is asked', async () => {
    shown = await show({ value: eq(LEAD, PERSON_A) });
    await shown.again({ lookups: { people: people(async () => found) } });
    await settle();
    expect(q('[data-slot="condition-person-chosen"]').textContent).toBe('Anna');
  });

  it('a remove button never says "not here any more" of what nobody looked up', async () => {
    const label = () => q('.rule-remove').getAttribute('aria-label');
    // Without a lookup: the name the caller gave, else a neutral sentence.
    shown = await show({ value: eq(BRANCH, UNIT_A) });
    expect(label()).toBe('Remove: Branch is North');
    await shown.again({ names: { fields: {}, variables: {} } });
    expect(label()).toBe('Remove: Branch is a value that cannot be shown');
    shown.view.unmount();
    shown = await show({
      value: eq(LEAD, PERSON_B),
      lookups: { people: { search: async () => [], names: () => Promise.reject(new Error('x')) } },
    });
    await settle();
    expect(label()).toBe('Remove: Lead is a name that could not be loaded');
  });

  it('"Try again" keeps the focus in the search, and leaving the box closes it', async () => {
    let fails = true;
    await line(LEAD, 'eq', {
      people: people(() => (fails ? Promise.reject(new Error('down')) : Promise.resolve(found))),
    });
    const { act } = await import('react');
    const box = q<HTMLInputElement>('[role="combobox"]');
    await act(async () => box.focus());
    await settle();
    const again = byText(shown.view.host, 'Try again') as HTMLElement;
    await act(async () => again.focus());
    expect(box.getAttribute('aria-expanded')).toBe('true');
    fails = false;
    await click(again);
    await settle();
    expect(document.activeElement).toBe(box);
    expect(all(shown.view.host, '[role="option"]')).toHaveLength(2);
    fails = true;
    await setValue(box, 'z');
    await settle();
    await act(async () => byText(shown.view.host, 'Try again')?.focus());
    await act(async () => q('.rule-remove').focus());
    expect(box.getAttribute('aria-expanded')).toBe('false');
  });

  it('a legal entity is an id typed as text, said to be one and never taken for a name', async () => {
    await line(SELLER, 'eq');
    expect(optionsOf('.rule-operators')).toEqual(['eq', 'ne', 'in', 'empty', 'notEmpty']);
    const input = q<HTMLInputElement>('input.rule-value');
    expect(document.getElementById(input.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      'Legal entity id',
    );
    await setValue(input, 'Nordic Bygg AB');
    expect(last()).toEqual({ status: 'incomplete', open: 1 });
    await setValue(input, ` ${ENTITY_A.toUpperCase()}`);
    expect(last()).toEqual(complete(eq(SELLER, ENTITY_A)));
    expect(q('.rule-remove').getAttribute('aria-label')).toBe(
      'Remove: Selling company is a legal entity that cannot be named',
    );
    await choose(shown.view.host, '.rule-operators', 'in');
    expect(shown.view.host.textContent).toContain('Legal entity id. Separate several with commas.');
    await setValue(q('input.rule-value'), `${ENTITY_A},${ENTITY_B}`);
    expect(last()).toEqual(
      complete({
        v: 1,
        root: {
          op: 'in',
          left: { field: SELLER },
          right: [{ value: ENTITY_A }, { value: ENTITY_B }],
        },
      }),
    );
    await shown.again({ readOnly: true });
    expect(shown.view.host.textContent).not.toContain(ENTITY_A);
  });

  it('without lookups an id is text, and the editor says which kind', async () => {
    await line(CONTACTS, 'hasAny');
    await setValue(q('input[aria-label="Value"]'), `${CONTACT_A},${CONTACT_B}`);
    expect(last()?.status).toBe('complete');
    expect(shown.view.host.textContent).toContain('Record id. Separate several with commas.');
    await choose(shown.view.host, '.rule-fields', BRANCH);
    expect(shown.view.host.textContent).toContain('Unit id');
  });
});

describe('keyboard, names and layout', () => {
  const three: Expr = {
    v: 1,
    root: {
      op: 'and',
      args: [
        { op: 'eq', left: { field: TITLE }, right: { value: 'a' } },
        { op: 'eq', left: { field: TITLE }, right: { value: 'b' } },
        { op: 'eq', left: { field: TITLE }, right: { value: 'c' } },
      ],
    },
  };
  const removes = () => all(shown.view.host, '.rule-remove');
  const firstOf = (rule: Element | undefined) => rule?.querySelector('select, input, button');
  const focusedValue = () =>
    document.activeElement?.closest('.rule')?.querySelector<HTMLInputElement>('.rule-value')?.value;

  it('remove buttons carry the sentence of their line', async () => {
    shown = await show({ value: three });
    expect(removes().map((b) => b.getAttribute('aria-label'))).toEqual([
      'Remove: Title is “a”',
      'Remove: Title is “b”',
      'Remove: Title is “c”',
    ]);
    await click(byText(shown.view.host, 'Add condition'));
    expect(removes()[3]?.getAttribute('aria-label')).toBe(
      'Remove the unfinished condition about Title',
    );
  });

  it('every control has a name, in reading order', async () => {
    shown = await show({ value: three });
    const controls = all(shown.view.host, 'select, input, button, textarea');
    for (const c of controls) {
      const name = c.getAttribute('aria-label') ?? c.getAttribute('title') ?? c.textContent ?? '';
      expect(name || c.closest('label')?.textContent, c.outerHTML).toBeTruthy();
      expect(c.getAttribute('tabindex')).not.toBe('1');
    }
    expect(byText(shown.view.host, 'Add condition')).not.toBeNull();
    expect(byText(shown.view.host, 'Add group')).not.toBeNull();
    expect(shown.view.host.querySelector('fieldset > legend')?.textContent).toBe('Condition');
  });

  /** What a screen reader says of a control: its own name, else its label or text, never a title. */
  const spoken = (el: Element): string => {
    const own = el.getAttribute('aria-label');
    if (own !== null) return own;
    const from = (el as HTMLInputElement).labels?.[0] ?? el;
    const copy = from.cloneNode(true) as Element;
    for (const x of copy.querySelectorAll('[aria-hidden="true"], select')) x.remove();
    return (copy.textContent ?? '').trim();
  };
  const named = (tags: string, name: string) =>
    all(shown.view.host, tags).filter((el) => spoken(el) === name);
  /** The text of the label that belongs to a control. */
  const labelOf = (el: Element | undefined) =>
    (el as HTMLInputElement | undefined)?.labels?.[0]?.querySelector('span')?.textContent;

  it('the selects and the value have a label, not a title alone', async () => {
    shown = await show({ value: three });
    expect(named('select', 'Combine with')).toEqual(all(shown.view.host, '.ruleGroup-combinators'));
    for (const [name, selector] of [
      ['Field', '.rule-fields'],
      ['Operator', '.rule-operators'],
      ['Value', '.rule-value'],
    ] as const) {
      const found = named('select, input', name);
      expect(found, name).toHaveLength(3);
      expect(found, name).toEqual(all(shown.view.host, selector));
      expect(found.map(labelOf), name).toEqual([name, name, name]);
    }
  });

  it('the value has its label whatever the type of the field, and leaves none without a control', async () => {
    const people = { search: async () => [], names: async () => ({}) };
    await line(TITLE, 'eq', { units: UNITS, people });
    const expected: [string, string, string[]][] = [
      [TITLE, 'eq', ['Value']],
      [STATUS, 'eq', ['Value']],
      [URGENT, 'eq', ['Value']],
      [BRANCH, 'eq', ['Value']],
      [BRANCH, 'in', ['Add a unit']],
      [COMPANY, 'eq', ['Compare with', 'Value']],
      [CONTACTS, 'hasAny', ['Value']],
      [SELLER, 'in', ['Value']],
      [LEAD, 'eq', ['Compare with']],
      [TITLE, 'empty', []],
    ];
    for (const [field, op, want] of expected) {
      await choose(shown.view.host, '.rule-fields', field);
      await choose(shown.view.host, '.rule-operators', op);
      const spans = all(q('.rule'), 'label > .sr-only').map((x) => x.textContent);
      expect(spans, `${field} ${op}`).toEqual(['Field', 'Operator', ...want]);
      for (const l of all<HTMLLabelElement>(shown.view.host, 'label')) {
        expect(l.control, `${field} ${op}: ${l.textContent}`).not.toBeNull();
      }
      // The label makes no box of its own: its control stays a part of the line, so the line looks
      // as it did and its controls still stand under each other at phone width.
      for (const hidden of all(shown.view.host, 'label > .sr-only')) {
        expect(hidden.parentElement?.className, `${field} ${op}: ${hidden.textContent}`).toBe(
          'contents',
        );
      }
    }
    await choose(shown.view.host, '.rule-operators', 'eq');
    await choose(shown.view.host, '.rule-fields', LEAD);
    const box = q<HTMLInputElement>('[role="combobox"]');
    expect(box.labels?.[0]?.textContent).toBe('Person');
  });

  it('the remove buttons say what they take away, and their cross is not read', async () => {
    const value = { v: 1, root: { op: 'and', args: [three.root, eq(STATUS, OPEN).root] } } as Expr;
    shown = await show({ value });
    const group = named('button', 'Remove group');
    expect(group).toEqual(all(shown.view.host, '.ruleGroup-remove'));
    expect(group).toHaveLength(1);
    for (const letter of ['a', 'b', 'c']) {
      expect(named('button', `Remove: Title is “${letter}”`)).toHaveLength(1);
    }
    expect(named('button', 'Remove: Status is Open')).toHaveLength(1);
    const crosses = [...removes(), ...group];
    expect(crosses).toHaveLength(5);
    for (const b of crosses) {
      expect(b.querySelector('[aria-hidden="true"]')?.textContent).toBe('×');
      const words = b.querySelector('.sr-only')?.textContent;
      expect(words).toBe(group.includes(b) ? 'Remove group' : 'Remove condition');
      // Nothing else is written in the button, so without its name it is not a bare cross either.
      expect(b.textContent).toBe(`×${words}`);
    }
    await click(named('button', 'Remove: Title is “b”')[0] as HTMLElement);
    expect(named('button', 'Remove: Title is “b”')).toEqual([]);
    await click(group[0] as HTMLElement);
    expect(removes()).toHaveLength(1);
  });

  it('a new line takes the focus', async () => {
    shown = await show({ value: three });
    await click(byText(shown.view.host, 'Add condition'));
    expect(document.activeElement).toBe(firstOf(rules(shown.view.host)[3]));
  });

  it('after removing the first, a middle and the last line the focus goes on', async () => {
    shown = await show({ value: three });
    await click(removes()[0]);
    expect(focusedValue()).toBe('b');
    shown.view.unmount();
    shown = await show({ value: three });
    await click(removes()[1]);
    expect(focusedValue()).toBe('c');
    await click(removes()[1]);
    expect(document.activeElement).toBe(byText(shown.view.host, 'Add condition'));
  });

  it('after removing a group the focus goes to the next line, else to "Add condition"', async () => {
    shown = await show({ value: three });
    await click(byText(shown.view.host, 'Add group'));
    const remove = q('.ruleGroup-remove');
    expect(remove.getAttribute('aria-label')).toBe('Remove group');
    await click(remove);
    expect(document.activeElement).toBe(byText(shown.view.host, 'Add condition'));
  });

  it('after removing a group in the middle the focus goes into the line that follows', async () => {
    const value = {
      v: 1,
      root: {
        op: 'and',
        args: [
          {
            op: 'or',
            args: [
              { op: 'eq', left: { field: TITLE }, right: { value: 'a' } },
              { op: 'eq', left: { field: TITLE }, right: { value: 'b' } },
            ],
          },
          { op: 'eq', left: { field: TITLE }, right: { value: 'c' } },
        ],
      },
    } as Expr;
    shown = await show({ value });
    await click(q('.ruleGroup-remove'));
    expect(focusedValue()).toBe('c');
  });

  it('a line’s controls stand under each other on a phone', async () => {
    shown = await show({ value: three });
    const classes = rules(shown.view.host)[0]?.className.split(' ') ?? [];
    expect(classes).toEqual(expect.arrayContaining(['flex', 'flex-col', 'sm:flex-row']));
    for (const control of all(shown.view.host, '.rule select, .rule input')) {
      expect(control.className).toContain('h-9');
    }
  });

  // The client's build reads classes from these four only (apps/client/tailwind.ts): one that
  // stands in this package alone has no effect in the browser.
  it('uses only classes the client’s build compiles', async () => {
    const root = join(import.meta.dirname, '..', '..', '..', '..');
    const built = new Set(
      ['packages/ui/src', 'packages/blocks/src', 'packages/runtime/src', 'apps/client/src'].flatMap(
        (dir) =>
          readdirSync(join(root, dir), { recursive: true, encoding: 'utf8' })
            .filter((file) => /\.tsx?$/.test(file))
            .flatMap((file) => readFileSync(join(root, dir, file), 'utf8').split(/[\s"'`]+/)),
      ),
    );
    const own = join(root, 'packages/builder/src/condition');
    const used = readdirSync(own)
      .filter((file) => file.endsWith('.tsx'))
      .flatMap((file) => readFileSync(join(own, file), 'utf8').match(CLASS_TEXT) ?? [])
      .flatMap((quoted) => quoted.slice(1, -1).split(' '))
      .filter((c) => LAYOUT.test(c));
    expect(used).toEqual(expect.arrayContaining(['flex-col', 'sm:flex-row', 'w-auto']));
    expect(used.filter((c) => !built.has(c))).toEqual([]);
  });

  it('takes every field of the record type', async () => {
    shown = await show();
    await click(byText(shown.view.host, 'Add condition'));
    expect(optionsOf('.rule-fields')).toEqual(FIELDS.map((f) => f.id));
  });
});
