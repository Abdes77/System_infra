// `report.params` on the page (QU10.9, QU10.14): what each item sets and shows, the periods on hard
// days, a date that does not fit, two bars over one variable, "Reset", the wait after typing, the
// phone's fold, and what the bar leaves out without a word.
import { act } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { COMPANY } from '../../../print/test/blocks/fake-ctx.ts';
import { ACME_ID, D, DEAL, DEAL_TYPE, GLOBEX, OPEN } from '../../../print/test/report/fixtures.ts';
import { reportParamsBlock } from '../../src/blocks/report.params/definition.ts';
import { choiceOf, datesOf, isWhole, periodText } from '../../src/report/period.ts';
import { i18n } from '../contract/helpers.tsx';
import {
  at,
  button,
  field,
  key,
  type OpenedPage,
  openPage,
  type PageOptions,
  params,
  period,
  press,
  type,
} from './page.tsx';

let page: OpenedPage;
const open = async (items: unknown[], options: PageOptions = {}) => {
  page = await openPage([params(...items)], options);
  return page;
};
beforeAll(async () => {
  await reportParamsBlock.component();
});
afterEach(async () => {
  page?.view.unmount();
  document.body.innerHTML = '';
  vi.useRealTimers();
  vi.restoreAllMocks();
  await i18n.changeLanguage('en');
});

const DATES = { from: null, to: null };
const select = (name = 'Period') => field<HTMLSelectElement>(page.host, name);
const alertText = () => page.host.querySelector('[role="alert"]')?.textContent ?? '';
const optionsOf = (el: HTMLSelectElement) => [...el.options].map((o) => o.textContent);
const ann = 'a0000000-0000-4000-8000-000000000001';
const bo = 'a0000000-0000-4000-8000-000000000002';

describe('a period', () => {
  it('offers the seven periods, all time and own dates, and starts with the one of the page', async () => {
    at('2026-12-29T12:00:00.000Z');
    await open([period()], { vars: DATES });
    expect(optionsOf(select())).toEqual([
      'This month',
      'Last month',
      'This quarter',
      'Last quarter',
      'This year',
      'Last year',
      'Last 12 months',
      'All time',
      'Own dates',
    ]);
    expect(select().value).toBe('thisMonth');
    expect(page.vars()).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    // The bar itself set nothing: the page was drawn with one set of variables.
    expect(page.seen).toHaveLength(1);
    expect(page.host.querySelector('input')).toBeNull();
  });

  it('sets both variables in one go, so the blocks ask once', async () => {
    at('2026-12-29T12:00:00.000Z');
    await open([period()], { vars: DATES });
    await type(select(), 'lastYear');
    expect(page.seen).toEqual([
      { from: '2026-12-01', to: '2026-12-31' },
      { from: '2025-01-01', to: '2025-12-31' },
    ]);
    await type(select(), 'none');
    expect(page.seen).toHaveLength(3);
    expect(page.vars()).toEqual(DATES);
    expect(select().value).toBe('none');
  });

  // By day: this month, last month, this quarter, last quarter, this year, last year, last 12 months.
  const DAYS: [string, string, string[]][] = [
    [
      '1 March 2026 in UTC',
      '2026-03-01T12:00:00.000Z|UTC',
      [
        '2026-03-01 2026-03-31',
        '2026-02-01 2026-02-28',
        '2026-01-01 2026-03-31',
        '2025-10-01 2025-12-31',
        '2026-01-01 2026-12-31',
        '2025-01-01 2025-12-31',
        '2025-03-02 2026-03-01',
      ],
    ],
    [
      '29 February 2028, where it is still that day (New York)',
      '2028-03-01T02:00:00.000Z|America/New_York',
      [
        '2028-02-01 2028-02-29',
        '2028-01-01 2028-01-31',
        '2028-01-01 2028-03-31',
        '2027-10-01 2027-12-31',
        '2028-01-01 2028-12-31',
        '2027-01-01 2027-12-31',
        '2027-03-01 2028-02-29',
      ],
    ],
    [
      '1 March 2028 at the same instant (Tokyo)',
      '2028-03-01T02:00:00.000Z|Asia/Tokyo',
      [
        '2028-03-01 2028-03-31',
        '2028-02-01 2028-02-29',
        '2028-01-01 2028-03-31',
        '2027-10-01 2027-12-31',
        '2028-01-01 2028-12-31',
        '2027-01-01 2027-12-31',
        '2027-03-02 2028-03-01',
      ],
    ],
    [
      '31 December 2026, where it is still that day (New York)',
      '2027-01-01T02:00:00.000Z|America/New_York',
      [
        '2026-12-01 2026-12-31',
        '2026-11-01 2026-11-30',
        '2026-10-01 2026-12-31',
        '2026-07-01 2026-09-30',
        '2026-01-01 2026-12-31',
        '2025-01-01 2025-12-31',
        '2026-01-01 2026-12-31',
      ],
    ],
    [
      '1 January 2027 at the same instant (Tokyo)',
      '2027-01-01T02:00:00.000Z|Asia/Tokyo',
      [
        '2027-01-01 2027-01-31',
        '2026-12-01 2026-12-31',
        '2027-01-01 2027-03-31',
        '2026-10-01 2026-12-31',
        '2027-01-01 2027-12-31',
        '2026-01-01 2026-12-31',
        '2026-01-02 2027-01-01',
      ],
    ],
  ];
  it.each(DAYS)('has its dates on %s and stays chosen', async (_day, when, expected) => {
    const [now, zone] = when.split('|') as [string, string];
    at(now, zone);
    await open([period({ initial: 'none' })], { vars: DATES });
    expect(select().value).toBe('none');
    const choices = [...select().options].slice(0, 7).map((o) => o.value);
    for (const [i, choice] of choices.entries()) {
      await type(select(), choice);
      expect(`${page.vars().from} ${page.vars().to}`, choice).toBe(expected[i]);
      // On 31 December "Last 12 months" and "This year" have the same dates.
      expect(select().value).toBe(choice);
    }
  });

  it('is shown by the dates the page has: the initial period first, else the first that fits', async () => {
    at('2026-12-31T12:00:00.000Z');
    await open([period({ initial: 'last12Months' })], { vars: DATES });
    expect(select().value).toBe('last12Months');
    await page.set({ from: '2026-12-01' });
    expect(select().value).toBe('thisMonth');
    await page.set({ from: '2026-12-02' });
    expect(select().value).toBe('own');
    expect(field(page.host, 'From').value).toBe('2026-12-02');
    await page.set({ from: '2026-01-01' });
    expect(select().value).toBe('last12Months');
    // One date alone is own dates; a text that is no date is none, as for the blocks.
    await page.set({ from: null });
    expect(select().value).toBe('own');
    await page.set({ to: 'soon' });
    expect(select().value).toBe('none');
  });
});

describe('own dates', () => {
  it('start from the dates shown, set each whole date and stay while they fit a period', async () => {
    at('2026-12-29T12:00:00.000Z');
    await open([period()], { vars: DATES });
    await type(select(), 'own');
    expect(page.seen).toHaveLength(1);
    expect(field(page.host, 'From').value).toBe('2026-12-01');
    await type(field(page.host, 'From'), '2026-11-01');
    expect(page.vars()).toEqual({ from: '2026-11-01', to: '2026-12-31' });
    await type(field(page.host, 'To'), '2026-11-30');
    // Last month by its dates, but the fields stay for whoever is typing.
    expect(page.vars()).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(select().value).toBe('own');
    expect(alertText()).toBe('');
  });

  it('may be open on one side or on both', async () => {
    at('2026-12-29T12:00:00.000Z');
    await open([period()], { vars: DATES });
    await type(select(), 'own');
    await type(field(page.host, 'From'), '');
    expect(page.vars()).toEqual({ from: null, to: '2026-12-31' });
    await type(field(page.host, 'To'), '');
    expect(page.vars()).toEqual(DATES);
    expect(alertText()).toBe('');
  });

  it('set nothing while the start is after the end; the error names the period that applies', async () => {
    at('2026-12-29T12:00:00.000Z');
    await open([period()], { vars: DATES });
    await type(select(), 'own');
    const [from, to] = [field(page.host, 'From'), field(page.host, 'To')];
    await type(from, '2027-02-01');
    expect(page.seen).toHaveLength(1);
    expect(from.value).toBe('2027-02-01');
    expect(alertText()).toMatch(
      /^The start is after the end\. Still shown: December 1\s–\s31, 2026$/,
    );
    for (const input of [from, to]) {
      expect(input.getAttribute('aria-invalid')).toBe('true');
      const error = document.getElementById(input.getAttribute('aria-describedby') ?? '');
      expect(error?.textContent).toBe(alertText());
    }
    // The other date makes it fit: both are set together.
    await type(to, '2027-02-28');
    expect(page.seen).toHaveLength(2);
    expect(page.vars()).toEqual({ from: '2027-02-01', to: '2027-02-28' });
    expect(alertText()).toBe('');
    expect(from.hasAttribute('aria-invalid')).toBe(false);
  });

  it('set nothing for half a date, for a year in the making, and for one left half typed', async () => {
    at('2026-12-29T12:00:00.000Z');
    await open([period({ initial: 'none' })], { vars: { from: '2026-12-05', to: null } });
    const [from, to] = [field(page.host, 'From'), field(page.host, 'To')];
    const still = 'This date is not complete. Still shown: from Dec 5, 2026';
    await type(from, '', true);
    expect(alertText()).toBe(still);
    expect([from, to].map((i) => i.getAttribute('aria-invalid'))).toEqual(['true', null]);
    for (const year of ['0002', '0020', '0202']) {
      await type(from, `${year}-12-05`);
      expect(alertText(), year).toBe(still);
    }
    expect(page.seen).toHaveLength(1);
    await type(from, '2026-12-05');
    expect(alertText()).toBe('');
    // An empty field half filled gives no event until it is left.
    Object.defineProperty(to, 'validity', { configurable: true, value: { badInput: true } });
    await act(async () => {
      to.focus();
      to.blur();
    });
    expect(alertText()).toBe(still);
    expect(page.vars()).toEqual({ from: '2026-12-05', to: null });
  });

  it('give way when another period is chosen or the page sets the dates', async () => {
    at('2026-12-29T12:00:00.000Z');
    await open([period()], { vars: DATES });
    await type(select(), 'own');
    await type(field(page.host, 'From'), '2027-02-01');
    await type(select(), 'thisMonth');
    expect(alertText()).toBe('');
    expect(button(page.host, 'Reset')).toBeUndefined();
    await type(select(), 'own');
    await type(field(page.host, 'From'), '2027-02-01');
    await page.set({ from: '2025-01-01', to: '2025-12-31' });
    expect(alertText()).toBe('');
    expect(select().value).toBe('lastYear');
  });
});

describe('the words of a period', () => {
  const t = (k: string, vars?: Record<string, string>) => i18n.t(k, vars ?? {});
  it('are one phrase, open ends and all time too, in the language of the page', () => {
    const whole = { from: '2026-12-01', to: '2026-12-31' };
    expect(periodText(whole, 'de', t)).toMatch(/^1\.\s?–\s?31\. Dezember 2026$/);
    expect(periodText({ from: null, to: '2026-12-31' }, 'en', t)).toBe('until Dec 31, 2026');
    expect(periodText({ from: null, to: null }, 'en', t)).toBe('All time');
    expect(periodText(whole, 'no language', t)).toBe('2026-12-01 – 2026-12-31');
  });
  it('fit no choice for other dates, and a whole date is a real one', () => {
    at('2026-12-29T12:00:00.000Z');
    expect(choiceOf({ from: '2026-12-01', to: null }, [])).toBe('own');
    expect(choiceOf(datesOf('last12Months'), [null, 'thisYear'])).toBe('last12Months');
    expect(['2026-02-30', '0999-01-01', '12026-01-01', '', '2026-02-28'].map(isWhole)).toEqual([
      false,
      false,
      false,
      false,
      true,
    ]);
  });
});

describe('the other items', () => {
  const ITEMS = [
    { kind: 'choice', var: 'stage', typeId: DEAL, fieldId: D.stage },
    { kind: 'record', var: 'company', typeId: COMPANY },
    { kind: 'user', var: 'owner' },
    { kind: 'text', var: 'word' },
    { kind: 'number', var: 'least', label: { en: 'At least' } },
  ];
  const vars = { stage: null, company: null, owner: null, word: null, least: null };
  const people = { [ann]: 'Ann Smith', [bo]: 'Bo Li' };
  const labels = { [ACME_ID]: 'Acme B.V.' };

  it('stand in a region "Filters" with a label each: the item own, else the catalog', async () => {
    await open(ITEMS, { vars, people });
    const bar = page.host.querySelector('search');
    expect(bar?.getAttribute('aria-label')).toBe('Filters');
    const names = [...page.host.querySelectorAll('label')].map((l) => l.textContent);
    expect(names).toEqual(['Choice', 'Record', 'Person', 'Text', 'At least']);
    for (const name of names) expect(field(page.host, name as string)).toBeTruthy();
    // A change is told by the blocks that follow, not by the bar.
    expect(bar?.querySelector('[role="status"]:not(:empty), [aria-live]')).toBeNull();
  });

  it('a choice is set and cleared', async () => {
    await open(ITEMS, { vars });
    const choice = field<HTMLSelectElement>(page.host, 'Choice');
    expect(optionsOf(choice)).toEqual(['None', 'Open', 'Won', 'Lost']);
    await type(choice, OPEN);
    expect(page.vars()).toEqual({ ...vars, stage: OPEN });
    await type(choice, '');
    expect(page.vars()).toEqual(vars);
  });

  it('a record is searched by name, chosen with the keyboard and cleared', async () => {
    await open(ITEMS, { vars, rows: [{ id: GLOBEX }, { id: ACME_ID }], labels });
    const record = field(page.host, 'Record');
    await type(record, 'Ac');
    const query = page.useRecords.mock.lastCall?.[0] as { typeId: string };
    expect(query.typeId).toBe(COMPANY);
    // A record without a name the person may read shows the words, never the id.
    const shown = [...page.host.querySelectorAll('[role="option"]')].map((o) => o.textContent);
    expect(shown[1]).toBe('Acme B.V.');
    expect(page.host.textContent).not.toContain(GLOBEX);
    await key(record, 'ArrowDown');
    await key(record, 'Enter');
    expect(page.vars().company).toBe(ACME_ID);
    expect(record.value).toBe('Acme B.V.');
    await press(button(page.host, 'Clear'));
    expect(page.vars()).toEqual(vars);
  });

  it('a colleague is searched, chosen with the keyboard and cleared', async () => {
    await open(ITEMS, { vars, people });
    const person = field(page.host, 'Person');
    await act(async () => person.focus());
    await type(person, 'bo');
    await key(person, 'Enter');
    expect(page.vars().owner).toBe(bo);
    expect(field(page.host, 'Person').placeholder).toBe('Bo Li');
    await press(button(page.host, 'Clear person'));
    expect(page.vars()).toEqual(vars);
  });

  it('the list of colleagues closes when the field is left', async () => {
    await open(ITEMS, { vars, people });
    await act(async () => field(page.host, 'Person').focus());
    await type(field(page.host, 'Person'), 'a');
    expect(page.host.querySelector('[data-type="user"] [role="listbox"]')).not.toBeNull();
    await act(async () => field(page.host, 'Text').focus());
    expect(page.host.querySelector('[data-type="user"] [role="listbox"]')).toBeNull();
    expect(document.activeElement).toBe(field(page.host, 'Text'));
  });

  it('the field of a colleague is off until the name it starts with is here', async () => {
    await open(ITEMS, { vars: { ...vars, owner: ann }, people, namesStatus: 'pending' });
    expect(field(page.host, 'Person').disabled).toBe(true);
    expect(page.host.textContent).not.toContain('Former member');
    await page.names('success');
    expect(field(page.host, 'Person').disabled).toBe(false);
    expect(field(page.host, 'Person').placeholder).toBe('Ann Smith');
    // A later name on its way does not take the field away.
    await page.names('pending');
    expect(field(page.host, 'Person').disabled).toBe(false);
  });

  it('a number takes what is a number; anything else sets nothing and says so', async () => {
    await open(ITEMS, { vars });
    const least = field(page.host, 'At least');
    await type(least, '12.5');
    await key(least, 'Enter');
    expect(page.vars().least).toBe(12.5);
    await type(least, '12.5x');
    await key(least, 'Enter');
    expect(alertText()).toBe('This value has the wrong kind.');
    expect(least.value).toBe('12.5x');
    expect(page.vars().least).toBe(12.5);
    await type(least, '0');
    await key(least, 'Enter');
    expect(page.vars().least).toBe(0);
    await type(least, '');
    await key(least, 'Enter');
    expect(page.vars()).toEqual(vars);
    expect(alertText()).toBe('');
  });
});

describe('the wait after typing', () => {
  const ITEMS = [
    { kind: 'text', var: 'word' },
    { kind: 'number', var: 'least' },
  ];
  const vars = { word: null, least: null };
  const wait = (ms: number) => act(async () => vi.advanceTimersByTimeAsync(ms));

  it('is 400 ms after the last key, for a text and for a number', async () => {
    await open(ITEMS, { vars });
    vi.useFakeTimers();
    for (const [name, variable, typed, value] of [
      ['Text', 'word', ['a', 'ab', 'abc'], 'abc'],
      ['Number', 'least', ['1', '12'], 12],
    ] as const) {
      const before = page.seen.length;
      for (const text of typed) {
        await wait(399);
        await type(field(page.host, name), text);
      }
      await wait(399);
      expect(page.seen).toHaveLength(before);
      await wait(1);
      expect(page.vars()[variable]).toBe(value);
      expect(page.seen).toHaveLength(before + 1);
      expect(field(page.host, name).value).toBe(typed.at(-1));
      await wait(5000);
      expect(page.seen).toHaveLength(before + 1);
    }
  });

  it('ends when the field is left or Enter is pressed, and is not asked twice', async () => {
    await open(ITEMS, { vars });
    vi.useFakeTimers();
    const text = field(page.host, 'Text');
    await act(async () => text.focus());
    await type(text, 'left');
    await act(async () => text.blur());
    expect(page.vars().word).toBe('left');
    await type(text, 'enter');
    await key(text, 'Enter');
    expect(page.vars().word).toBe('enter');
    await wait(1000);
    expect(page.seen).toHaveLength(3);
  });

  it('is dropped by a refused value, by another value of the page, and with the bar', async () => {
    await open(ITEMS, { vars });
    vi.useFakeTimers();
    await type(field(page.host, 'Number'), '12');
    await type(field(page.host, 'Number'), '12x');
    await wait(1000);
    expect(page.vars()).toEqual(vars);
    expect(field(page.host, 'Number').value).toBe('12x');
    await type(field(page.host, 'Text'), 'mine');
    await page.set({ word: 'theirs' });
    await wait(1000);
    expect(page.vars().word).toBe('theirs');
    expect(field(page.host, 'Text').value).toBe('theirs');
    await type(field(page.host, 'Text'), 'late');
    await page.show(false);
    await wait(1000);
    expect(page.vars().word).toBe('theirs');
  });
});

describe('two bars over one variable', () => {
  it('show the same, also when one of them holds a date that does not fit', async () => {
    at('2026-12-29T12:00:00.000Z');
    page = await openPage(
      [
        params(period(), { kind: 'text', var: 'word' }),
        params(period(), { kind: 'text', var: 'word' }),
      ],
      { vars: { ...DATES, word: null } },
    );
    const [first, second] = [...page.host.querySelectorAll('search')] as [HTMLElement, HTMLElement];
    const chosen = (bar: HTMLElement) => field<HTMLSelectElement>(bar, 'Period');
    await type(chosen(first), 'lastYear');
    expect(chosen(second).value).toBe('lastYear');
    await type(chosen(second), 'own');
    await type(field(second, 'From'), '2026-06-01');
    expect(second.querySelector('[role="alert"]')).not.toBeNull();
    expect(chosen(first).value).toBe('lastYear');
    await type(chosen(first), 'thisQuarter');
    expect(chosen(second).value).toBe('thisQuarter');
    expect(second.querySelector('[role="alert"]')).toBeNull();
    await type(field(first, 'Text'), 'both');
    await key(field(first, 'Text'), 'Enter');
    expect(field(second, 'Text').value).toBe('both');
    // "Reset" in either puts back what the page started with.
    await press(button(second, 'Reset'));
    expect(page.vars()).toEqual({ from: '2026-12-01', to: '2026-12-31', word: null });
    expect(button(first, 'Reset')).toBeUndefined();
    expect(field(first, 'Text').value).toBe('');
  });
});

describe('"Reset"', () => {
  it('shows when something differs, puts back the values of the page and keeps the focus', async () => {
    at('2026-12-29T12:00:00.000Z');
    await open([period(), { kind: 'text', var: 'word' }], {
      vars: { ...DATES, word: 'start', other: 'x' },
    });
    expect(button(page.host, 'Reset')).toBeUndefined();
    await type(select(), 'none');
    await type(field(page.host, 'Text'), '');
    await key(field(page.host, 'Text'), 'Enter');
    await page.set({ other: 'y' });
    const before = page.seen.length;
    await press(button(page.host, 'Reset'));
    expect(page.seen).toHaveLength(before + 1);
    expect(page.vars()).toEqual({
      from: '2026-12-01',
      to: '2026-12-31',
      word: 'start',
      other: 'y',
    });
    expect(field(page.host, 'Text').value).toBe('start');
    expect(button(page.host, 'Reset')).toBeUndefined();
    expect(document.activeElement).toBe(page.host.querySelector('search'));
  });

  it('clears a date and a number that were never set', async () => {
    at('2026-12-29T12:00:00.000Z');
    await open([period(), { kind: 'number', var: 'n' }], { vars: { ...DATES, n: null } });
    await type(select(), 'own');
    await type(field(page.host, 'From'), '', true);
    await press(button(page.host, 'Reset'));
    expect(alertText()).toBe('');
    expect(select().value).toBe('thisMonth');
    await type(field(page.host, 'Number'), 'x');
    await press(button(page.host, 'Reset'));
    expect(field(page.host, 'Number').value).toBe('');
    expect(button(page.host, 'Reset')).toBeUndefined();
    expect(page.seen).toHaveLength(1);
  });

  it('knows the start of the page when the bar is drawn again, for the same person only', async () => {
    at('2026-12-29T12:00:00.000Z');
    await open([period()], { vars: DATES });
    await type(select(), 'lastYear');
    // The tab with the bar is left and opened again.
    await page.show(false);
    await page.show(true);
    expect(select().value).toBe('lastYear');
    await press(button(page.host, 'Reset'));
    expect(page.vars()).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    await type(select(), 'lastYear');
    await page.show(false);
    await page.signIn('u2');
    await page.show(true);
    expect(button(page.host, 'Reset')).toBeUndefined();
  });
});

describe('what is left out', () => {
  it('is an item whose type or field the person does not see, or that has nothing to choose', async () => {
    await open(
      [
        { kind: 'choice', var: 'a', typeId: DEAL, fieldId: D.margin, label: { en: 'Secret' } },
        { kind: 'choice', var: 'a', typeId: DEAL, fieldId: D.name, label: { en: 'Free' } },
        { kind: 'record', var: 'a', typeId: COMPANY, label: { en: 'Firm' } },
        { kind: 'user', var: 'a' },
        { kind: 'text', var: 'a' },
      ],
      { vars: { a: null }, recordTypes: [DEAL_TYPE], without: ['people'] },
    );
    expect([...page.host.querySelectorAll('label')].map((l) => l.textContent)).toEqual(['Text']);
    expect(page.host.innerHTML).not.toMatch(/Secret|Firm/);
  });

  it('is an item one of whose variables the page does not declare; no variable is ever set', async () => {
    at('2026-12-29T12:00:00.000Z');
    await open(
      [
        period(),
        period({ toVar: 'nope', label: { en: 'Half' } }),
        period({ fromVar: 'no', toVar: 'nope', label: { en: 'None of it' } }),
        { kind: 'text', var: 'toString' },
      ],
      { vars: DATES },
    );
    expect([...page.host.querySelectorAll('label')].map((l) => l.textContent)).toEqual(['Period']);
    expect(page.vars()).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    // "Reset" sets the variables of the drawn items alone (the page of this test throws at others).
    await type(select(), 'none');
    await press(button(page.host, 'Reset'));
    expect(page.vars()).toEqual({ from: '2026-12-01', to: '2026-12-31' });
  });

  it('is the whole bar when no item is left', async () => {
    await open([{ kind: 'text', var: 'a' }], { vars: {} });
    expect(page.host.querySelector('[data-slot="report-params-block"]')).toBeNull();
    expect(page.host.textContent).toBe('');
  });
});

describe('the phone, the keyboard and right to left', () => {
  it('stands behind "Filters" with the number of items that are set', async () => {
    at('2026-12-29T12:00:00.000Z');
    await open([period(), { kind: 'text', var: 'word' }], { vars: { ...DATES, word: null } });
    const fold = button(page.host, 'Filters (1)');
    const fields = document.getElementById(fold.getAttribute('aria-controls') ?? '') as HTMLElement;
    // Only the phone folds: the button is not there on a wide screen, and the fields always are.
    expect(fold.className).toContain('sm:hidden');
    expect(fold.getAttribute('aria-expanded')).toBe('false');
    expect(fields.className).toContain('max-sm:hidden');
    await press(fold);
    expect(fold.getAttribute('aria-expanded')).toBe('true');
    expect(fields.className).not.toContain('max-sm:hidden');
    await type(field(page.host, 'Text'), 'x');
    await key(field(page.host, 'Text'), 'Enter');
    expect(fold.textContent).toBe('Filters (2)');
    await type(select(), 'none');
    await type(field(page.host, 'Text'), '');
    await key(field(page.host, 'Text'), 'Enter');
    expect(fold.textContent).toBe('Filters');
  });

  it('is reached in the order it is read; the two dates belong to the period', async () => {
    at('2026-12-29T12:00:00.000Z');
    await open([period({ label: { en: 'When' } }), { kind: 'text', var: 'word' }], {
      vars: { ...DATES, word: null },
    });
    await type(select('When'), 'own');
    await type(field(page.host, 'To'), '');
    const stops = [...page.host.querySelectorAll<HTMLElement>('button, select, input')];
    expect(stops.map((el) => el.textContent?.slice(0, 7) || el.id)).toEqual([
      'Filters',
      'This mo',
      field(page.host, 'From').id,
      field(page.host, 'To').id,
      field(page.host, 'Text').id,
      'Reset',
    ]);
    expect(stops.every((el) => el.tabIndex === 0)).toBe(true);
    expect(field(page.host, 'From').closest('[role="group"]')?.getAttribute('aria-label')).toBe(
      'When',
    );
  });

  it('names no side of the screen, so it turns with the language', async () => {
    document.documentElement.dir = 'rtl';
    await i18n.changeLanguage('ar-XB');
    await open(
      [period(), { kind: 'record', var: 'r', typeId: COMPANY }, { kind: 'number', var: 'n' }],
      {
        vars: { from: '2026-12-05', to: null, r: null, n: null },
      },
    );
    expect(page.host.innerHTML).not.toMatch(
      /[\s":](?:left|right|ml|mr|pl|pr|rounded-l|rounded-r|border-l|border-r)-/,
    );
    document.documentElement.dir = '';
  });
});
