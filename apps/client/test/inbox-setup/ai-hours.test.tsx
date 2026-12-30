// The tab "Opening hours" (TUI18S09): the week, holidays and what happens after hours; the form's
// own checks and the server's refusals at the right input. The server of the tests refuses what the
// server's own schema refuses.
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  defaultAiSettings,
  parseAiSettings,
} from '../../../../packages/server/src/inbox/ai/settings.ts';
import type { PageMe } from '../../src/page-chunk';
import {
  callsOf,
  describedBy,
  en,
  fake,
  i18n,
  invalid,
  meOf,
  mount,
  press,
  refusal,
  settle,
  stubBuild,
  type,
  unmount,
} from './harness';

vi.mock('@orpc/client/fetch', () => import('./harness'));

stubBuild();
const { queryClient } = await import('../../src/api');
const { SETUP_PAGES } = await import('../../src/views/settings/inbox-setup/routes');
const { AiPage, loadData } = await import('../../src/views/settings/inbox-setup/ai/ai-page');

const words = en.channels;
const ENTRY = SETUP_PAGES[1];
const FEATURES = ['core', 'inbox.core', 'inbox.ai.reply'];

type Settings = ReturnType<typeof defaultAiSettings>;
let stored: { settings: Settings; version: number; issues: never[] };

const settingsOf = (over: Partial<Record<keyof Settings, unknown>> = {}): Settings => ({
  ...defaultAiSettings(),
  ...(structuredClone(over) as Partial<Settings>),
});

async function open(me: Record<string, unknown> = {}) {
  const who = meOf({ features: FEATURES, ...me }) as unknown as PageMe;
  queryClient.setQueryData(['me'], who);
  await loadData(who, queryClient, ENTRY);
  return mount(<AiPage entry={ENTRY} pages={SETUP_PAGES} />);
}

const all = <T extends Element = HTMLElement>(selector: string): T[] => [
  ...document.querySelectorAll<T>(selector),
];
const one = <T extends Element = HTMLElement>(selector: string): T => {
  const found = all<T>(selector);
  if (found.length !== 1) throw new Error(`${found.length} of ${selector}`);
  return found[0] as T;
};
const isOff = (e: Element) => e.getAttribute('aria-disabled') === 'true';
const discard = () => one<HTMLButtonElement>('[data-action="discard"]');
const sets = () =>
  callsOf('inbox.ai.settings.set').map(
    (c) => c.input as { expectedVersion: number; settings: Settings },
  );
const sent = () => sets().at(-1)?.settings as Settings;
/** The words shown with a field that was refused. */
const why = (field: Element) =>
  field.getAttribute('aria-invalid') === 'true' ? describedBy(field) : null;

async function click(selector: string, times = 1) {
  await press(one<HTMLButtonElement>(selector), times);
  await settle();
}
const submit = () => click('[data-action="save"]');
async function toTab(id: string) {
  await act(async () => one<HTMLButtonElement>(`[data-tab="${id}"]`).focus());
  await settle();
}
const openTabNow = () => one('[data-tab][aria-selected="true"]').getAttribute('data-tab');
async function choose(select: HTMLSelectElement, value: string) {
  const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
  await act(async () => {
    set?.call(select, value);
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

/** The server of the tests: the real schema decides what is refused, at the server's paths. */
function serve() {
  queryClient.clear();
  stored = { settings: settingsOf(), version: 4, issues: [] };
  fake.answers['me.get'] = () => meOf({ features: FEATURES });
  fake.answers['inbox.channels.list'] = () => ({ items: [] });
  fake.answers['inbox.ai.settings.get'] = () => stored;
  fake.answers['inbox.ai.settings.set'] = (input) => {
    const { expectedVersion, settings } = input as { expectedVersion: number; settings: Settings };
    if (expectedVersion !== stored.version) throw refusal('CONFLICT');
    try {
      parseAiSettings(settings);
    } catch (error) {
      const { issues } = error as { issues: { path: string; code: string }[] };
      throw invalid(...issues.map(({ path, code }) => ({ code, path: `settings.${path}` })));
    }
    stored = { settings, version: stored.version + 1, issues: [] };
    return { settings: stored.settings, version: stored.version };
  };
}
const refuseWith = (...issues: { path: string; code: string }[]) => {
  fake.answers['inbox.ai.settings.set'] = () => {
    throw invalid(...issues);
  };
};

const text = words.hours;

const P = (open: string, close: string) => ({ open, close });
const day = (name: string) => one(`[data-day="${name}"]`);
const time = (path: string) => one<HTMLInputElement>(`[data-time="${path}"]`);
const mon = (i: number, end: 'open' | 'close') => time(`hours.weekly.monday.${i}.${end}`);
const holidayTime = (h: number, i: number, end: 'open' | 'close') =>
  time(`hours.holidays.${h}.hours.${i}.${end}`);
const periods = (path: string) => all(`[data-time^="${path}."][data-time$=".open"]`);
const addTo = (path: string) => one<HTMLButtonElement>(`[data-add="${path}"]`);
const addHoliday = () => one<HTMLButtonElement>('[data-add="holiday"]');
const holidays = () => all('[data-holiday]');
const dateOf = (h: number) => one<HTMLInputElement>(`[data-holiday="${h}"] input[type="date"]`);
const nameOf = (h: number) => one<HTMLInputElement>(`[data-holiday="${h}"] input:not([type])`);
const message = () => all<HTMLTextAreaElement>('[data-setting="hours.afterHoursMessage"] textarea');
const messageBox = () =>
  one<HTMLTextAreaElement>('[data-setting="hours.afterHoursMessage"] textarea');
const mode = (value: string) =>
  one<HTMLInputElement>(`[data-setting="hours.afterHoursMode"] input[value="${value}"]`);
const holiday = (date: string, name = '', hours: ReturnType<typeof P>[] = []) => ({
  date,
  name,
  hours,
});
const hoursOf = (over: Record<string, unknown>) => ({ ...defaultAiSettings().hours, ...over });
const weekOf = (over: Record<string, unknown>) =>
  hoursOf({ weekly: { ...defaultAiSettings().hours.weekly, ...over } });

async function visit(me: Record<string, unknown> = {}) {
  await open(me);
  await toTab('hours');
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-24T12:00:00Z') });
  serve();
});
afterEach(async () => {
  await unmount();
  queryClient.clear();
  vi.useRealTimers();
  await i18n.changeLanguage('en');
});

describe('the week', () => {
  it('names every input of every period for a screen reader', async () => {
    stored.settings = settingsOf({
      hours: weekOf({ monday: [P('08:00', '10:00'), P('11:00', '12:00')] }),
    });
    await visit();
    expect(mon(1, 'open').getAttribute('aria-label')).toBe('Monday, second period, opens');
    expect(mon(1, 'close').getAttribute('aria-label')).toBe('Monday, second period, closes');
    expect([mon(0, 'open').type, mon(0, 'open').max]).toEqual(['time', '23:59']);
    expect(one('[data-remove="hours.weekly.monday.1"]').getAttribute('aria-label')).toBe(
      'Remove Monday, second period',
    );
    expect(addTo('hours.weekly.monday').getAttribute('aria-label')).toBe(
      'Add opening hours: Monday',
    );
  });

  it('starts the week as the reader language does', async () => {
    await visit();
    const order = () => all('[data-day]').map((e) => e.getAttribute('data-day'));
    expect(order()[0]).toBe('sunday');
    expect(order()).toHaveLength(7);
    await unmount();
    serve();
    await i18n.changeLanguage('de');
    await visit();
    expect(order()[0]).toBe('monday');
    expect(day('monday').querySelector('legend')?.textContent).toBe('Montag');
  });

  it('takes four periods and no fifth, and keeps the focus on "Add"', async () => {
    stored.settings = settingsOf({ hours: weekOf({ monday: [] }) });
    await visit();
    const add = () => addTo('hours.weekly.monday');
    expect(day('monday').querySelector('[data-slot="closed"]')?.textContent).toBe(text.closed);
    await press(add());
    expect([mon(0, 'open').value, mon(0, 'close').value]).toEqual(['08:00', '17:00']);
    for (let i = 0; i < 3; i++) await press(add());
    expect(periods('hours.weekly.monday')).toHaveLength(4);
    expect(document.activeElement).toBe(add());
    expect(isOff(add())).toBe(true);
    expect(describedBy(add())).toContain(text.fullDay);
    await press(add(), 2);
    expect(periods('hours.weekly.monday')).toHaveLength(4);
  });

  it('removes periods, keeping the focus in place, until the day is closed', async () => {
    stored.settings = settingsOf({
      hours: weekOf({
        monday: [P('01:00', '02:00'), P('03:00', '04:00'), P('05:00', '06:00')],
      }),
    });
    await visit();
    await click('[data-remove="hours.weekly.monday.1"]');
    expect([mon(0, 'open').value, mon(1, 'open').value]).toEqual(['01:00', '05:00']);
    expect(document.activeElement).toBe(one('[data-remove="hours.weekly.monday.1"]'));
    await click('[data-remove="hours.weekly.monday.1"]');
    expect(document.activeElement).toBe(one('[data-remove="hours.weekly.monday.0"]'));
    await click('[data-remove="hours.weekly.monday.0"]');
    expect(document.activeElement).toBe(addTo('hours.weekly.monday'));
    expect(day('monday').querySelector('[data-slot="closed"]')?.textContent).toBe(text.closed);
    await submit();
    expect(sent().hours.weekly.monday).toEqual([]);
    expect(sent().hours.weekly.tuesday).toEqual([P('08:00', '17:00')]);
  });

  it('copies a weekday to the other weekdays and leaves the weekend', async () => {
    const monday = [P('07:00', '12:00'), P('13:00', '18:00')];
    stored.settings = settingsOf({
      hours: weekOf({ monday, saturday: [P('10:00', '11:00')] }),
    });
    await visit();
    expect(all('[data-copy]').map((e) => e.getAttribute('data-copy'))).toEqual([
      'monday',
      'tuesday',
      'wednesday',
      'thursday',
      'friday',
    ]);
    await click('[data-copy="monday"]');
    expect(one('[data-slot="copied"]').textContent).toBe(text.copied.replace('{{day}}', 'Monday'));
    await submit();
    const weekly = sent().hours.weekly;
    for (const name of ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'] as const) {
      expect(weekly[name]).toEqual(monday);
    }
    expect([weekly.saturday, weekly.sunday]).toEqual([[P('10:00', '11:00')], []]);
  });
});

describe('the note that a day was copied', () => {
  const note = () => one('[data-slot="copied"]').textContent;

  it('goes when the copy is discarded or one of the days is changed', async () => {
    await visit();
    await type(mon(0, 'open'), '07:00');
    await click('[data-copy="monday"]');
    expect(note()).not.toBe('');
    await press(discard());
    expect(mon(0, 'open').value).toBe('08:00');
    expect(note()).toBe('');

    await type(mon(0, 'open'), '07:00');
    await click('[data-copy="monday"]');
    expect(note()).not.toBe('');
    await type(time('hours.weekly.friday.0.open'), '09:00');
    expect(note()).toBe('');

    await click('[data-copy="monday"]');
    expect(note()).not.toBe('');
    await type(mon(0, 'open'), '06:00');
    expect(note()).toBe('');
  });

  it('goes when a conflict gives one of the days another value', async () => {
    stored.settings = settingsOf({ hours: weekOf({ friday: [P('07:00', '17:00')] }) });
    await visit();
    await type(mon(0, 'open'), '07:00');
    await click('[data-copy="monday"]');
    const theirs = settingsOf({ hours: weekOf({ friday: [P('10:00', '11:00')] }) });
    stored = { ...stored, settings: theirs, version: 9 };
    await submit();
    expect(time('hours.weekly.friday.0.open').value).toBe('10:00');
    expect(note()).toBe('');
  });
});

describe('what the form checks itself', () => {
  it('holds back a closing time that is not later, and shows it at that input', async () => {
    stored.settings = settingsOf({
      hours: weekOf({ monday: [P('08:00', '10:00'), P('11:00', '12:00')] }),
    });
    await visit();
    await type(mon(1, 'close'), '11:00');
    expect(why(mon(1, 'close'))).toBeNull();
    await toTab('onOff');
    await submit();
    expect(sets()).toEqual([]);
    expect(openTabNow()).toBe('hours');
    expect(why(mon(1, 'close'))).toContain(words.errors.close_before_open);
    expect([why(mon(0, 'close')), why(mon(1, 'open'))]).toEqual([null, null]);
    expect(document.activeElement).toBe(mon(1, 'close'));
    expect(one('[data-tab="hours"] [data-slot="tab-issues"]').textContent).toContain('1');
    await type(mon(1, 'close'), '11:01');
    expect(why(mon(1, 'close'))).toBeNull();
    await submit();
    expect(sent().hours.weekly.monday[1]).toEqual(P('11:00', '11:01'));
  });

  it('holds back periods that overlap, in a day and in a holiday', async () => {
    stored.settings = settingsOf({
      hours: hoursOf({
        weekly: {
          ...defaultAiSettings().hours.weekly,
          monday: [P('08:00', '12:00'), P('11:59', '13:00')],
        },
        holidays: [holiday('2027-01-02', '', [P('08:00', '12:00'), P('09:00', '10:00')])],
      }),
    });
    await visit();
    await type(nameOf(0), 'x');
    await submit();
    expect(sets()).toEqual([]);
    expect(why(mon(1, 'open'))).toContain(words.errors.overlap);
    expect(why(holidayTime(0, 1, 'open'))).toContain(words.errors.overlap);
    expect([why(mon(0, 'open')), why(holidayTime(0, 0, 'open'))]).toEqual([null, null]);
    await type(mon(1, 'open'), '12:00');
    await type(holidayTime(0, 1, 'open'), '12:00');
    await type(holidayTime(0, 1, 'close'), '13:00');
    await submit();
    expect(sets()).toHaveLength(1);
  });

  it('measures a period against the latest closing before it, as the server does', async () => {
    stored.settings = settingsOf({
      hours: weekOf({
        monday: [P('08:00', '12:00'), P('09:00', '10:00'), P('11:00', '13:00')],
      }),
    });
    await visit();
    await click('[data-setting="hours.usFederalHolidays"] [role="switch"]');
    await submit();
    expect(why(mon(2, 'open'))).toContain(words.errors.overlap);
  });

  it('holds back a time or a date left empty', async () => {
    await visit();
    await press(addTo('hours.weekly.monday'));
    await press(addHoliday());
    await submit();
    expect(sets()).toEqual([]);
    expect(why(mon(1, 'open'))).toContain(words.errors.time_missing);
    expect(why(mon(1, 'close'))).toContain(words.errors.time_missing);
    expect(why(dateOf(0))).toContain(words.errors.date_missing);
  });

  it('holds back a date with a year of five digits', async () => {
    // A browser's date input takes one; the test's DOM does not, so it comes from the store.
    stored.settings = settingsOf({ hours: hoursOf({ holidays: [holiday('12027-01-01')] }) });
    await visit();
    // A past one by its text ("1" before "2"): opened, as every problem in one.
    await click('[data-setting="hours.usFederalHolidays"] [role="switch"]');
    await submit();
    expect(sets()).toEqual([]);
    expect(why(dateOf(0))).toContain(words.errors.invalid_date);
    await type(dateOf(0), '2027-01-01');
    await submit();
    expect(sent().hours.holidays).toEqual([holiday('2027-01-01')]);
  });

  it('forgets what it held back when the changes are discarded', async () => {
    await visit();
    await press(addTo('hours.weekly.monday'));
    await submit();
    await press(discard());
    await press(addTo('hours.weekly.monday'));
    expect(why(mon(1, 'open'))).toBeNull();
  });
});

describe('what the server refuses', () => {
  const four = () =>
    settingsOf({
      hours: hoursOf({
        holidays: [1, 2, 3, 4].map((n) => holiday(`2027-01-0${n}`, '', [P('08:00', '09:00')])),
      }),
    });

  it('stands at the right period', async () => {
    stored.settings = four();
    stored.settings.hours.weekly.monday = [P('08:00', '09:00'), P('10:00', '11:00')];
    await visit();
    refuseWith(
      { path: 'settings.hours.weekly.monday.0.close', code: 'close_before_open' },
      { path: 'settings.hours.weekly.monday.1.open', code: 'overlap' },
      { path: 'settings.hours.holidays.3.hours.0.close', code: 'close_before_open' },
      { path: 'settings.hours.holidays.3.date', code: 'duplicate' },
    );
    await type(nameOf(0), 'x');
    // Any change to the list after the save would clear its refusals.
    await submit();
    expect(why(mon(0, 'close'))).toContain(words.errors.close_before_open);
    expect(why(mon(1, 'open'))).toContain(words.errors.overlap);
    expect(why(holidayTime(3, 0, 'close'))).toContain(words.errors.close_before_open);
    expect(why(dateOf(3))).toContain(words.errors.duplicate);
    expect([why(mon(1, 'close')), why(holidayTime(2, 0, 'close')), why(dateOf(2))]).toEqual([
      null,
      null,
      null,
    ]);
    // A change to Monday takes Monday's refusals and no other.
    await type(mon(0, 'open'), '07:00');
    expect([why(mon(0, 'close')), why(mon(1, 'open'))]).toEqual([null, null]);
    expect(why(dateOf(3))).toContain(words.errors.duplicate);
  });

  it('names a date twice and a date that is none', async () => {
    stored.settings = four();
    await visit();
    await type(dateOf(3), '2027-01-01');
    await submit();
    expect(why(dateOf(3))).toContain(words.errors.duplicate);
    expect(document.activeElement).toBe(dateOf(3));

    refuseWith({ path: 'settings.hours.holidays.3.date', code: 'invalid_date' });
    await type(dateOf(3), '2027-02-01');
    await submit();
    expect(why(dateOf(3))).toContain(words.errors.invalid_date);
  });

  it('names a variable it does not know at the message', async () => {
    await visit();
    await type(messageBox(), 'Back soon, {{customer}}.');
    await submit();
    expect(why(messageBox())).toContain(words.errors.unknown_variable);
  });

  it('shows one of a whole day under that day', async () => {
    await visit();
    refuseWith({ path: 'settings.hours.weekly.friday', code: 'too_big' });
    await click('[data-remove="hours.weekly.friday.0"]');
    await submit();
    expect(day('friday').querySelector('[role="alert"]')?.textContent).toBe(words.errors.too_big);
  });
});

describe('holidays', () => {
  it('saves one with hours and one without, closed all day', async () => {
    await visit();
    expect(one('[data-slot="no-holidays"]').textContent).toBe(text.noHolidays);
    await press(addHoliday());
    await type(dateOf(0), '2027-01-01');
    await type(nameOf(0), 'New Year');
    expect(one('[data-holiday="0"] [data-slot="closed"]').textContent).toBe(text.closedAllDay);
    expect(nameOf(0).maxLength).toBe(80);
    await press(addHoliday());
    await type(dateOf(1), '2027-05-01');
    await press(addTo('hours.holidays.1.hours'));
    await type(holidayTime(1, 0, 'close'), '12:00');
    expect(holidayTime(1, 0, 'open').getAttribute('aria-label')).toBe(
      'Holiday 2, first period, opens',
    );
    await submit();
    expect(sent().hours.holidays).toEqual([
      holiday('2027-01-01', 'New Year'),
      holiday('2027-05-01', '', [P('08:00', '12:00')]),
    ]);
  });

  it('takes the 120th and no 121st', async () => {
    const many = Array.from({ length: 119 }, (_, i) =>
      holiday(new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10)),
    );
    stored.settings = settingsOf({ hours: hoursOf({ holidays: many }) });
    await visit();
    expect(isOff(addHoliday())).toBe(false);
    await press(addHoliday());
    expect(holidays()).toHaveLength(120);
    expect(isOff(addHoliday())).toBe(true);
    expect(describedBy(addHoliday())).toContain(text.fullHolidays);
    await press(addHoliday());
    expect(holidays()).toHaveLength(120);
  });

  it('folds the past ones away and never drops them', async () => {
    const list = [
      holiday('2026-01-01', 'old'),
      holiday('2026-12-24', 'today'),
      holiday('2026-12-23', 'yesterday'),
    ];
    stored.settings = settingsOf({ hours: hoursOf({ holidays: list }) });
    await visit();
    const details = () => one<HTMLDetailsElement>('[data-slot="past-holidays"]');
    const inside = () =>
      [...details().querySelectorAll('[data-holiday]')].map((e) => e.getAttribute('data-holiday'));
    expect([details().open, details().querySelector('summary')?.textContent]).toEqual([
      false,
      '2 past holidays',
    ]);
    expect(inside()).toEqual(['0', '2']);
    await press(addHoliday());
    // A date typed into a new row does not move it away from under the person typing.
    await type(dateOf(3), '2020-01-01');
    expect(inside()).toEqual(['0', '2']);
    // Nor does a change to the date of a past one bring it out.
    await type(dateOf(0), '2030-01-01');
    expect(inside()).toEqual(['0', '2']);
    await press(discard());
    await type(nameOf(1), 'Christmas Eve');
    await submit();
    expect(sent().hours.holidays).toEqual([
      list[0],
      holiday('2026-12-24', 'Christmas Eve'),
      list[2],
    ]);
  });

  it('takes "today" from the time zone of the business', async () => {
    stored.settings = settingsOf({
      business: { ...defaultAiSettings().business, timeZone: 'Pacific/Kiritimati' },
      hours: hoursOf({ holidays: [holiday('2026-12-24')] }),
    });
    await visit();
    expect(all('[data-slot="past-holidays"]')).toHaveLength(1);
  });

  it('is drawn with a stored time zone that this browser does not know', async () => {
    stored.settings = settingsOf({
      business: { ...defaultAiSettings().business, timeZone: 'Mars/Base' },
      hours: hoursOf({ holidays: [holiday('2026-01-01')] }),
    });
    await visit();
    expect(all('[data-slot="past-holidays"]')).toHaveLength(1);
  });

  it('opens the past ones for a problem in them', async () => {
    stored.settings = settingsOf({
      hours: hoursOf({ holidays: [holiday('2026-01-01', '', [P('10:00', '09:00')])] }),
    });
    await visit();
    await click('[data-setting="hours.usFederalHolidays"] [role="switch"]');
    await submit();
    expect(one<HTMLDetailsElement>('[data-slot="past-holidays"]').open).toBe(true);
    expect(document.activeElement).toBe(holidayTime(0, 0, 'close'));
  });

  it('removes one and keeps the focus in its group', async () => {
    const list = ['2026-01-01', '2027-01-01', '2027-02-01', '2027-03-01'].map((d) => holiday(d, d));
    stored.settings = settingsOf({ hours: hoursOf({ holidays: list }) });
    await visit();
    await click('[data-remove-holiday="2"]');
    expect(holidays().map((_, i) => nameOf(i).value)).toEqual([
      '2026-01-01',
      '2027-01-01',
      '2027-03-01',
    ]);
    expect(document.activeElement).toBe(one('[data-remove-holiday="2"]'));
    await click('[data-remove-holiday="2"]');
    expect(document.activeElement).toBe(one('[data-remove-holiday="1"]'));
    await click('[data-remove-holiday="1"]');
    expect(document.activeElement).toBe(addHoliday());
    await submit();
    expect(sent().hours.holidays).toEqual([list[0]]);
  });
});

describe('after hours', () => {
  it('shows the message for the modes that send it and keeps it for the others', async () => {
    await visit();
    const kept = defaultAiSettings().hours.afterHoursMessage;
    for (const value of ['normal', 'silent']) {
      await act(async () => mode(value).click());
      expect(message()).toEqual([]);
    }
    for (const value of ['take_message', 'auto_reply', 'set_expectations']) {
      await act(async () => mode(value).click());
      expect(message()[0]?.value).toBe(kept);
    }
    for (const value of Object.values(text.mode).filter((v) => typeof v === 'object')) {
      expect(one('[data-setting="hours.afterHoursMode"]').textContent).toContain(value.help);
    }
    await type(messageBox(), 'See you, {{business_name}}.');
    await act(async () => mode('silent').click());
    await submit();
    expect(sent().hours).toMatchObject({
      afterHoursMode: 'silent',
      afterHoursMessage: 'See you, {{business_name}}.',
    });
  });

  it('shows the message under a mode that hides it while it is what was refused', async () => {
    await visit();
    await type(messageBox(), 'Bye, {{customer}}.');
    await act(async () => mode('silent').click());
    expect(message()).toEqual([]);
    await submit();
    expect(why(messageBox())).toContain(words.errors.unknown_variable);
    expect(document.activeElement).toBe(messageBox());
    // It stays while it is corrected, and goes once that is saved.
    await type(messageBox(), '');
    expect(message()).toHaveLength(1);
    await submit();
    expect(why(messageBox())).toContain(words.errorsAt.settings_hours_afterHoursMessage.too_small);
    await type(messageBox(), 'Bye.');
    await submit();
    expect(sent().hours).toMatchObject({ afterHoursMode: 'silent', afterHoursMessage: 'Bye.' });
    expect(message()).toEqual([]);
  });

  it('hides a refused message again when the changes are discarded', async () => {
    await visit();
    await act(async () => mode('take_message').click());
    await submit();
    await type(messageBox(), '');
    await act(async () => mode('silent').click());
    await submit();
    expect(message()).toHaveLength(1);
    await press(discard());
    await act(async () => mode('silent').click());
    expect(message()).toEqual([]);
  });

  it('inserts the two variables into the message', async () => {
    await visit();
    await type(messageBox(), 'From ');
    await click('[data-setting="hours.afterHoursMessage"] [data-variable="bot_name"]');
    expect(message()[0]?.value).toBe('From {{bot_name}}');
    expect(message()[0]?.maxLength).toBe(500);
  });

  it('saves the switch for US federal holidays', async () => {
    await visit();
    await click('[data-setting="hours.usFederalHolidays"] [role="switch"]');
    await submit();
    expect(sent().hours.usFederalHolidays).toBe(false);
  });
});

describe('the time zone', () => {
  it('is named, with a link that opens its tab at the choice', async () => {
    await visit();
    const panel = () => one('[data-action="time-zone"]').parentElement?.textContent;
    expect(panel()).toContain('Times are in UTC.');
    await click('[data-action="time-zone"]');
    expect(openTabNow()).toBe('business');
    const select = one<HTMLSelectElement>('[data-setting="business.timeZone"] select');
    expect(document.activeElement).toBe(select);
    await choose(select, 'Europe/Berlin');
    expect(panel()).toContain('Times are in Europe/Berlin.');
  });
});

describe('after someone else saved', () => {
  it('keeps the changed day and takes every other one', async () => {
    await visit();
    await type(mon(0, 'open'), '07:00');
    const theirs = settingsOf({ hours: weekOf({ tuesday: [P('10:00', '11:00')] }) });
    stored = { ...stored, settings: theirs, version: 9 };
    await submit();
    expect(day('monday').querySelector('[data-kept]')?.getAttribute('data-kept')).toBe('yours');
    expect(day('tuesday').querySelector('[data-kept]')).toBeNull();
    await submit();
    expect(sent().hours.weekly.monday).toEqual([P('07:00', '17:00')]);
    expect(sent().hours.weekly.tuesday).toEqual([P('10:00', '11:00')]);
  });
});

describe('the list of holidays as a whole', () => {
  it('says under the list what was refused of it, and that a conflict kept it', async () => {
    await visit();
    await press(addHoliday());
    await type(dateOf(0), '2027-01-01');
    const serves = fake.answers['inbox.ai.settings.set'];
    refuseWith({ path: 'settings.hours.holidays', code: 'too_big' });
    await submit();
    const section = () => one('[data-add="holiday"]').closest('section') as HTMLElement;
    expect(section().querySelector('[role="alert"]')?.textContent).toBe(words.errors.too_big);
    fake.answers['inbox.ai.settings.set'] = serves as (input: unknown) => unknown;
    stored = { ...stored, version: 9 };
    await submit();
    expect(section().querySelector('[data-kept]')?.getAttribute('data-kept')).toBe('yours');
  });
});

describe('a message that both changed, under a mode that hides it', () => {
  it('is shown with its mark before it replaces theirs', async () => {
    await visit();
    await type(messageBox(), 'Mine.');
    await act(async () => mode('silent').click());
    stored = {
      ...stored,
      settings: settingsOf({ hours: hoursOf({ afterHoursMessage: 'Theirs.' }) }),
      version: 9,
    };
    await submit();
    expect(one('[data-setting="hours.afterHoursMessage"] [data-kept]').dataset.kept).toBe('both');
    expect(messageBox().value).toBe('Mine.');
    await submit();
    expect(sent().hours.afterHoursMessage).toBe('Mine.');
    expect(message()).toEqual([]);
  });
});

describe('a workspace that is read-only', () => {
  it('shows everything and changes nothing', async () => {
    stored.settings = settingsOf({
      hours: hoursOf({ holidays: [holiday('2027-01-01', 'x', [P('08:00', '09:00')])] }),
    });
    await visit({ stage: 'restricted' });
    const buttons = all(
      '[data-add], [data-remove], [data-remove-holiday], [data-copy], [data-variable]',
    ).filter((b) => !b.matches('[data-add="price"], [data-add="language"]'));
    expect(buttons.length).toBeGreaterThan(10);
    for (const button of buttons) {
      expect(isOff(button)).toBe(true);
      expect(describedBy(button)).toContain(words.readOnly);
      await press(button as HTMLButtonElement);
    }
    expect(holidays()).toHaveLength(1);
    expect(periods('hours.weekly.monday')).toHaveLength(1);
    expect([mon(0, 'open').readOnly, dateOf(0).readOnly, nameOf(0).readOnly]).toEqual([
      true,
      true,
      true,
    ]);
    expect(sets()).toEqual([]);
  });
});
