// Who a step tells or asks: the search (one request per pause, late answers dropped, failures said),
// the names of stored people, the roles, the record's people, the limit and a builder without a
// people client.
import type { Recipients, Step } from '@erp/workflow';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PEOPLE_QUERY_MAX } from '../../../api-contract/src/contract/people.ts';
import { PEOPLE_SEARCH_MAX } from '../../src/workflow-editor/RecipientsPicker.tsx';
import Notify from '../../src/workflow-editor/steps/Notify.tsx';
import { click, setValue } from '../forms/helpers.tsx';
import { CUSTOMERS, id, SALES } from './fixtures.ts';
import { typeFormula } from './formula.ts';
import { focused, press, settle } from './helpers.tsx';
import {
  bodyOf,
  group,
  names,
  peopleApi,
  S1,
  S2,
  type Shown,
  show,
  slot,
  valid,
} from './messages-harness.tsx';

let form: Shown | undefined;
afterEach(async () => {
  vi.useRealTimers();
  form?.view.unmount();
  form = undefined;
  await settle();
  document.body.innerHTML = '';
});

const ANNA = id(501);
const BEA = id(502);
const GONE = id(999);
const members = new Map([
  [ANNA, 'Anna Berg'],
  [BEA, 'Bea Ek'],
]);

const notify = (to: Recipients = {}): Step => ({
  id: S1,
  type: 'notify',
  to,
  title: { en: 'Hi {record}' },
});
const open = async (to: Recipients = {}, options: Parameters<typeof show>[2] = {}) => {
  form = await show(Notify, bodyOf(notify(to)), options);
  return form;
};
const to = () => ((form as Shown).now() as Extract<Step, { type: 'notify' }>).to;
const personBox = () =>
  [...(form?.host.querySelectorAll<HTMLInputElement>('[role="combobox"]') ?? [])].find(
    (b) => b.labels?.[0]?.textContent === 'Tell: find a person',
  ) as HTMLInputElement;
const listed = () => [
  ...document.querySelectorAll<HTMLElement>('[data-slot="recipient-people"] [role="option"]'),
];
const status = () => slot(document.body, 'people-status')?.textContent;

const pause = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const type = async (text: string) => {
  await act(async () => personBox().focus());
  await setValue(personBox(), text);
};

describe('the search', () => {
  it('sends one request per pause, with at most 80 characters and 20 answers', async () => {
    expect(PEOPLE_SEARCH_MAX).toBe(PEOPLE_QUERY_MAX);
    const people = peopleApi(members);
    await open({}, { people });
    vi.useFakeTimers();
    expect(personBox().maxLength).toBe(80);
    await type('a');
    await pause(100);
    await type('an');
    await pause(249);
    expect(people.list).not.toHaveBeenCalled();
    await pause(1);
    expect(people.list).toHaveBeenCalledTimes(1);
    expect(people.list).toHaveBeenLastCalledWith({ query: 'an', limit: 20 });
    expect(listed().map((o) => o.textContent)).toEqual(['Anna Berg']);
    await type('x'.repeat(200));
    await pause(250);
    expect(people.list.mock.lastCall?.[0]?.query).toHaveLength(80);
  });

  it('drops an answer that comes after a newer term', async () => {
    const waiting: ((v: { people: { id: string; name: string }[] }) => void)[] = [];
    const people = {
      list: vi.fn(
        () => new Promise<{ people: { id: string; name: string }[] }>((r) => waiting.push(r)),
      ),
    };
    await open({}, { people: people as never });
    vi.useFakeTimers();
    await type('a');
    await pause(250);
    await type('b');
    await pause(250);
    await act(async () => waiting[1]?.({ people: [{ id: BEA, name: 'Bea Ek' }] }));
    await act(async () => waiting[0]?.({ people: [{ id: ANNA, name: 'Anna Berg' }] }));
    expect(listed().map((o) => o.textContent)).toEqual(['Bea Ek']);
  });

  it('says a failed search and asks again on "Try again"', async () => {
    const people = peopleApi(members);
    people.list.mockRejectedValueOnce(new Error('down'));
    await open({}, { people });
    vi.useFakeTimers();
    await type('bea');
    await pause(250);
    expect(status()).toBe('The search did not work.');
    const again = [...document.querySelectorAll('button')].find(
      (b) => b.textContent === 'Try again',
    );
    // The press itself must not take the focus from the box: the list would close before the click.
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    await act(async () => void again?.dispatchEvent(down));
    expect(down.defaultPrevented).toBe(true);
    await click(again);
    await pause(250);
    expect(listed().map((o) => o.textContent)).toEqual(['Bea Ek']);
    expect(status()).toBe('1 person found');
  });

  it('keeps the person the arrow keys are on in sight', async () => {
    const scrolled: (string | null)[] = [];
    const scroll = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (
      this: Element,
    ) {
      scrolled.push(this.id);
    });
    try {
      await open({}, { people: peopleApi(names(30)) });
      await type('person');
      await settle(300);
      expect(listed()).toHaveLength(20);
      scrolled.length = 0;
      await press(personBox(), 'ArrowUp');
      expect(personBox().getAttribute('aria-activedescendant')).toBe(listed()[19]?.id);
      expect(scrolled).toEqual([listed()[19]?.id]);
    } finally {
      scroll.mockRestore();
    }
  });

  it('is a labelled combobox worked by keyboard, and the chosen are a list that names each', async () => {
    await open({}, { people: peopleApi(members) });
    const input = personBox();
    expect(input.getAttribute('aria-expanded')).toBe('false');
    await type('e');
    await settle(300);
    expect(listed()).toHaveLength(2);
    expect(input.getAttribute('aria-expanded')).toBe('true');
    expect(document.getElementById(input.getAttribute('aria-controls') as string)).toBeTruthy();
    await press(input, 'ArrowDown');
    expect(input.getAttribute('aria-activedescendant')).toBe(listed()[1]?.id);
    await press(input, 'ArrowUp');
    await press(input, 'Enter');
    expect(to()).toEqual({ users: [ANNA] });
    expect(input.getAttribute('aria-expanded')).toBe('false');
    await type('e');
    await settle(300);
    expect(listed()).toHaveLength(2);
    await press(input, 'Escape');
    expect(listed()).toEqual([]);
    const chosen = form?.host.querySelector('ul[aria-label="Tell: chosen people"]');
    expect(chosen?.querySelector('button')?.getAttribute('aria-label')).toBe('Remove Anna Berg');
    await press(chosen?.querySelector('button'), 'Enter');
    expect(to()).toEqual({});
    expect(focused()).toBe(input);
    valid(bodyOf(notify()), notify({ users: [ANNA] }));
  });
});

describe('stored people', () => {
  it('asks the names of 200 in two requests of 100 and shows who left', async () => {
    const all = names(199);
    const ids = [...all.keys(), GONE];
    const people = peopleApi(all);
    await open({ users: ids }, { people });
    expect(people.list.mock.calls.map(([i]) => i.ids?.length)).toEqual([100, 100]);
    expect(form?.host.textContent).toContain('Person 0');
    const gone = form?.host.querySelector(`[data-user-id="${GONE}"]`);
    expect(gone?.textContent).toContain('No longer a member');
    expect(gone?.querySelector('button')?.getAttribute('aria-label')).toBe(
      'Remove No longer a member (200)',
    );
    expect(form?.changes).toEqual([]);
    await click(gone?.querySelector('button'));
    expect(to()?.users).toEqual(ids.slice(0, -1));
    // Nothing is asked again for people already known.
    expect(people.list).toHaveBeenCalledTimes(2);
    expect(slot(document.body, 'recipients-full')).toBeNull();
  });

  it('says that a member has no name, chosen or found, and never shows the id', async () => {
    const nameless = new Map([
      [ANNA, ''],
      [BEA, 'Bea Cole'],
    ]);
    await open({ users: [ANNA] }, { people: peopleApi(nameless) });
    const chosen = form?.host.querySelector(`[data-user-id="${ANNA}"]`);
    expect(chosen?.textContent).toBe('A member without a name×');
    expect(chosen?.querySelector('button')?.getAttribute('aria-label')).toBe(
      'Remove A member without a name (1)',
    );
    expect(form?.host.textContent).not.toContain(ANNA.slice(-6));
  });

  it('says names that could not be loaded and asks again', async () => {
    const people = peopleApi(members);
    people.list.mockRejectedValueOnce(new Error('down'));
    await open({ users: [ANNA] }, { people });
    expect(slot(document.body, 'names-failed')?.textContent).toContain(
      'Some names could not be loaded.',
    );
    await press(slot(document.body, 'names-failed')?.querySelector('button'), 'Enter');
    expect(form?.host.textContent).toContain('Anna Berg');
    expect(slot(document.body, 'names-failed')).toBeNull();
    // The button is gone, the focus is not.
    expect(focused()).toBe(personBox());
  });

  it('says no failure any more once the names came, or the person was removed', async () => {
    const people = peopleApi(members);
    people.list.mockRejectedValueOnce(new Error('down'));
    await open({ users: [ANNA] }, { people });
    expect(slot(document.body, 'names-failed')).toBeTruthy();
    await type('bea');
    await settle(300);
    await press(personBox(), 'Enter');
    expect(to()).toEqual({ users: [ANNA, BEA] });
    expect(form?.host.textContent).toContain('Anna Berg');
    expect(slot(document.body, 'names-failed')).toBeNull();
    form?.view.unmount();

    people.list.mockRejectedValueOnce(new Error('down'));
    await open({ users: [ANNA] }, { people });
    expect(slot(document.body, 'names-failed')).toBeTruthy();
    await click(form?.host.querySelector(`[data-user-id="${ANNA}"] button`));
    expect(slot(document.body, 'names-failed')).toBeNull();
  });

  it('without a people client says that names are not known, offers no adding and keeps them', async () => {
    await open({ users: [ANNA, BEA] }, { people: null });
    expect(slot(document.body, 'people-inside')?.textContent).toBe(
      'People can be chosen inside the workspace.',
    );
    expect(personBox()).toBeUndefined();
    const shown = form?.host.querySelectorAll('[data-user-id]') ?? [];
    expect([...shown].map((x) => x.textContent)).toEqual([
      'Name not available×',
      'Name not available×',
    ]);
    expect([...shown].map((x) => x.querySelector('button')?.getAttribute('aria-label'))).toEqual([
      'Remove Name not available (1)',
      'Remove Name not available (2)',
    ]);
    expect(form?.changes).toEqual([]);
    await click(form?.host.querySelector(`[data-user-id="${ANNA}"] button`));
    expect(to()).toEqual({ users: [BEA] });
  });
});

describe('roles, record and limit', () => {
  const roleBox = () =>
    group(form?.host as HTMLElement, 'Tell: roles').querySelector<HTMLInputElement>(
      '[role="combobox"]',
    ) as HTMLInputElement;

  it('chooses a role of the draft and leaves an emptied list out', async () => {
    await open();
    await act(async () => roleBox().focus());
    await press(roleBox(), 'Enter');
    expect(to()).toEqual({ roles: [SALES] });
    await click(group(form?.host as HTMLElement, 'Tell: roles').querySelector('button'));
    expect(to()).toEqual({});
  });

  it('offers no role of the portal; one that is stored keeps its name and can be taken out', async () => {
    const offered = () =>
      [...document.querySelectorAll<HTMLElement>('[role="option"]')].map((o) => o.textContent);
    await open();
    await act(async () => roleBox().focus());
    expect(offered()).toHaveLength(1);
    expect(offered()[0]).toContain('Sales');
    form?.view.unmount();
    await open({ roles: [CUSTOMERS] });
    const chip = document.querySelector(`[data-role-id="${CUSTOMERS}"]`);
    expect(chip?.textContent).toContain('Customers');
    await click(group(form?.host as HTMLElement, 'Tell: roles').querySelector('button'));
    expect(to()).toEqual({});
  });

  const record = () => slot(document.body, 'recipient-record') as HTMLElement;
  const choose = () => record().querySelector<HTMLSelectElement>('select') as HTMLSelectElement;

  it('offers the user values at this place, earlier records too, and writes the field', async () => {
    const made: Step = {
      id: S1,
      type: 'createRecord',
      typeId: (bodyOf(notify()).trigger as { typeId: string }).typeId,
      values: {},
      saveAs: 'made',
      next: S2,
    };
    const step: Step = { id: S2, type: 'notify', to: {}, title: { en: 'x' } };
    form = await show(Notify, bodyOf(step, [made]));
    const offered = [...choose().options].map((o) => o.value);
    expect(offered).toEqual(expect.arrayContaining(['seller', 'trigger_user', 'made.seller']));
    expect(offered).not.toContain('title');
    expect(offered).not.toContain('made.title');
    await setValue(choose(), 'made.seller');
    expect(to()).toEqual({ userFields: [{ formula: 'made.seller' }] });
    expect(record().textContent).toContain('made / Seller');
    expect([...choose().options].map((o) => o.value)).not.toContain('made.seller');
  });

  it('takes a formula for anything else, keeps members it does not know and removes', async () => {
    const stored = {
      userFields: [
        { formula: 'seller', later: 'kept' },
        { formula: 'IF(true, seller)', later: 'typed' },
      ],
    } as never;
    await open(stored);
    expect(form?.changes).toEqual([]);
    expect(record().querySelectorAll('[data-slot="formula-input"]')).toHaveLength(1);
    await click(slot(document.body, 'record-formula'));
    expect(to()?.userFields).toEqual([
      { formula: 'seller', later: 'kept' },
      { formula: 'IF(true, seller)', later: 'typed' },
      { formula: '' },
    ]);
    const typed = record().querySelectorAll<HTMLTextAreaElement>('textarea');
    await typeFormula(typed[0] as HTMLTextAreaElement, 'seller');
    expect(to()?.userFields?.[1]).toEqual({ formula: 'seller', later: 'typed' });
    const removes = () => [
      ...record().querySelectorAll<HTMLElement>('[data-slot="record-remove"]'),
    ];
    expect(removes()[0]?.getAttribute('aria-label')).toBe('Remove Seller');
    await press(removes()[0], 'Enter');
    await press(removes()[0], 'Enter');
    await press(removes()[0], 'Enter');
    expect(to()).toEqual({});
    expect(focused()).toBe(choose());
  });

  it('says problems at a person, a role and a record entry', async () => {
    await open(
      { users: [ANNA], roles: [SALES], userFields: [{ formula: 'seller' }] },
      {
        people: peopleApi(members),
        issues: [
          { path: `steps.${S1}.to.users.0`, code: 'missing_ref' },
          { path: `steps.${S1}.to.roles.0`, code: 'missing_ref' },
          { path: `steps.${S1}.to.userFields.0`, code: 'invalid_shape' },
          { path: `steps.${S1}.to`, code: 'too_large' },
        ],
      },
    );
    expect(form?.host.querySelector(`[data-user-id="${ANNA}"]`)?.textContent).toContain(
      'Something it names no longer exists, or you may not see it.',
    );
    const roles = group(form?.host as HTMLElement, 'Tell: roles');
    expect(roles.nextElementSibling?.textContent).toBe(
      'Something it names no longer exists, or you may not see it.',
    );
    expect(record().textContent).toContain(
      'Something is missing or has a form that is not allowed.',
    );
    expect(slot(document.body, 'recipients')?.textContent).toContain(
      'Something is longer or larger than allowed.',
    );
  });

  it('holds 200 entries together and adds no more', async () => {
    const users = Array.from({ length: 199 }, (_, i) => id(700 + i));
    await open({ users, roles: [SALES] }, { people: null });
    expect(slot(document.body, 'recipients-full')?.textContent).toBe(
      'A step can name at most 200 people, roles and record fields together.',
    );
    expect(slot(document.body, 'record-formula')?.getAttribute('aria-disabled')).toBe('true');
    await click(slot(document.body, 'record-formula'));
    await setValue(choose(), 'seller');
    expect(form?.changes).toEqual([]);
  });

  it('counts people, roles and record fields together, in the search and the roles too', async () => {
    const users = Array.from({ length: 199 }, (_, i) => id(700 + i));
    await open({ users, userFields: [{ formula: 'seller' }] }, { people: peopleApi(members) });
    expect(slot(document.body, 'recipients-full')).toBeTruthy();
    await type('anna');
    await settle(300);
    expect(listed()[0]?.getAttribute('aria-disabled')).toBe('true');
    await press(personBox(), 'Enter');
    await act(async () => roleBox().focus());
    await press(roleBox(), 'Enter');
    expect(form?.changes).toEqual([]);
  });
});
