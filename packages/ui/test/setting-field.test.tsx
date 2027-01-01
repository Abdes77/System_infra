import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  blankOf,
  draftOf,
  SettingField,
  type SettingFieldDescription,
  type SettingFieldProps,
  type SettingFieldTexts,
  type SettingProblem,
  // biome-ignore lint/suspicious/noShadowRestrictedNames: the name the step's interface gives.
  valueOf,
} from '../src/components/setting-field';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLElement;
let root: Root;

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = '';
});

const digits = (currency: string) => (currency === 'JPY' ? 0 : currency === 'KWD' ? 3 : 2);

const texts: SettingFieldTexts = {
  label: (key) => `[${key}]`,
  problem: (code) => `!${code}`,
  add: (item) => `add ${item}`,
  remove: (n) => `remove ${n}`,
  moveUp: (n) => `up ${n}`,
  moveDown: (n) => `down ${n}`,
  entry: (n) => `entry ${n}`,
  emptyList: 'nothing here',
  currency: 't.currency',
  amount: 't.amount',
  on: 't.on',
  off: 't.off',
  unit: 't.unit',
  seconds: 't.seconds',
  minutes: 't.minutes',
  hours: 't.hours',
  days: 't.days',
};

const text = (format: 'plain' | 'color' | 'email' = 'plain', multiline = false) => ({
  kind: 'text' as const,
  format,
  multiline,
  minLength: 0,
  maxLength: 200,
});
const sides = {
  kind: 'choice' as const,
  multiple: false,
  options: [
    { value: 'side', labelKey: 'side' },
    { value: 'bottom', labelKey: 'bottom' },
    { value: 'both', labelKey: 'both' },
  ],
  minItems: 1,
  maxItems: 1,
};
const several = { ...sides, multiple: true, minItems: 0, maxItems: 3 };
const nullableSides = { kind: 'nullable' as const, inner: sides, nullLabelKey: 'none' };
/** The shape of `shell` `navigation.members`. */
const members = {
  kind: 'list' as const,
  itemLabelKey: 'member',
  minItems: 0,
  maxItems: 100,
  unique: 'user',
  item: {
    kind: 'object' as const,
    properties: [
      { name: 'user', labelKey: 'user', helpKey: 'userHelp', field: text() },
      { name: 'desktop', labelKey: 'desktop', helpKey: null, field: nullableSides },
      { name: 'mobile', labelKey: 'mobile', helpKey: null, field: nullableSides },
    ],
  },
};
const money = { kind: 'money' as const, currencies: null, min: null, max: null };
const duration = { kind: 'duration' as const, unit: 'second' as const, min: 0, max: 10 ** 9 };
const number = {
  kind: 'number' as const,
  integer: true,
  min: 0,
  max: 100,
  step: 1,
  unitKey: 'percent',
};
const time = { kind: 'time' as const, format: 'HH:MM' as const };
const boolean = { kind: 'boolean' as const };

const changes = vi.fn<(value: unknown) => void>();
const shapes = vi.fn<(problems: readonly SettingProblem[]) => void>();

type Extra = Partial<Pick<SettingFieldProps, 'disabled' | 'problems'>>;

function Harness({
  field,
  initial,
  ...extra
}: Extra & { field: SettingFieldDescription; initial: unknown }) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <label id="f-label" htmlFor="f">
        Setting
      </label>
      <SettingField
        id="f"
        field={field}
        value={value}
        onChange={(next) => {
          changes(next);
          setValue(next);
        }}
        onShapeChange={shapes}
        texts={texts}
        lang="en"
        currencyDigits={digits}
        {...extra}
      />
      <button type="button" onClick={() => setValue(initial)}>
        reset
      </button>
    </>
  );
}

let drawn = 0;

function draw(field: SettingFieldDescription, value: unknown, extra: Extra = {}) {
  changes.mockClear();
  shapes.mockClear();
  // A new key: nothing of the last drawing stays.
  act(() => root.render(<Harness key={++drawn} field={field} initial={value} {...extra} />));
}

const one = <T extends Element = HTMLElement>(selector: string): T => {
  const found = document.querySelector<T>(selector);
  if (!found) throw new Error(`nothing matches ${selector}`);
  return found;
};
const named = (name: string) => one<HTMLButtonElement>(`[aria-label="${name}"]`);
const last = () => changes.mock.lastCall?.[0];

/** Types as a keyboard does: the control takes the focus and its text changes. */
function type(el: HTMLElement, next: string) {
  const proto =
    el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  act(() => {
    el.focus();
    Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, next);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

/** A key on the focused control; Enter and Space click a button, as a browser does. */
async function key(el: HTMLElement, k: string) {
  await act(async () => {
    el.focus();
    const down = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });
    const used = !el.dispatchEvent(down);
    if (!used && el.tagName === 'BUTTON' && (k === 'Enter' || k === ' ')) el.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

/** Opens a select from the keyboard and takes the option of that name. */
async function pick(trigger: HTMLElement, option: string) {
  await key(trigger, 'Enter');
  const found = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
    (o) => o.textContent === option,
  );
  if (!found) throw new Error(`no option ${option}`);
  await key(found, 'Enter');
}

const described = (el: Element) =>
  (el.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent ?? `missing ${id}`)
    .join(' | ');

/** The name the caller's label gives to the control or group with id `f`. */
function labelled() {
  const el = one('#f');
  const by = el.getAttribute('aria-labelledby');
  if (by)
    return by
      .split(' ')
      .map((id) => document.getElementById(id)?.textContent)
      .join(' ');
  return document.querySelector('label[for="f"]')?.textContent;
}

interface Case {
  name: string;
  field: SettingFieldDescription;
  value: unknown;
  /** The controls of the kind. */
  controls: string;
  change(): Promise<void> | void;
  changed: unknown;
}

const CASES: Case[] = [
  {
    name: 'boolean',
    field: boolean,
    value: false,
    controls: '#f',
    change: () => key(one('#f'), ' '),
    changed: true,
  },
  {
    name: 'text',
    field: text(),
    value: 'old',
    controls: '#f',
    change: () => type(one('#f'), 'new'),
    changed: 'new',
  },
  {
    name: 'number',
    field: number,
    value: 5,
    controls: '#f',
    change: () => type(one('#f'), '42'),
    changed: 42,
  },
  {
    name: 'choice',
    field: sides,
    value: 'side',
    controls: '#f',
    change: () => pick(one('#f'), '[both]'),
    changed: 'both',
  },
  {
    name: 'list',
    field: { ...members, item: text() },
    value: ['a'],
    controls: '#f input, #f button',
    change: () => key(one('[data-action="add"]'), 'Enter'),
    changed: ['a', ''],
  },
  {
    name: 'object',
    field: { kind: 'object', properties: [members.item.properties[0]] } as SettingFieldDescription,
    value: { user: 'u1' },
    controls: '#f input',
    change: () => type(one('#f--user'), 'u2'),
    changed: { user: 'u2' },
  },
  {
    name: 'nullable',
    field: nullableSides,
    value: 'side',
    controls: '#f, #f-none',
    change: () => key(one('#f-none'), ' '),
    changed: null,
  },
  {
    name: 'money',
    field: money,
    value: { amount: 1250, currency: 'EUR' },
    controls: '#f, #f-currency',
    change: () => type(one('#f'), '20.5'),
    changed: { amount: 2050, currency: 'EUR' },
  },
  {
    name: 'duration',
    field: duration,
    value: 7200,
    controls: '#f, #f-unit',
    change: () => pick(one('#f-unit'), 't.days'),
    changed: 172800,
  },
  {
    name: 'time',
    field: time,
    value: '08:30',
    controls: '#f',
    change: () => type(one('#f'), '17:05'),
    changed: '17:05',
  },
];

describe.each(CASES)('the kind $name', (c) => {
  it('is drawn with its label and controls 44 px high below md', () => {
    draw(c.field, c.value);
    expect(labelled()).toContain('Setting');
    const controls = [...document.querySelectorAll(c.controls)];
    expect(controls.length).toBeGreaterThan(0);
    for (const control of controls) {
      const role = control.getAttribute('role');
      const holder = role === 'switch' || role === 'checkbox' ? control.closest('label') : control;
      expect(holder?.className).toContain('max-md:min-h-11');
    }
  });

  it('is changed by keyboard', async () => {
    draw(c.field, c.value);
    await c.change();
    expect(last()).toEqual(c.changed);
  });

  it('is disabled', () => {
    draw(c.field, c.value, { disabled: true });
    for (const control of document.querySelectorAll<HTMLButtonElement>(
      '[data-slot="setting-field"] :is(input, textarea, button)',
    )) {
      expect(control.disabled).toBe(true);
    }
    expect(document.querySelector('[data-slot="setting-field"] button:not([disabled])')).toBeNull();
  });

  it('shows a problem at its place', () => {
    draw(c.field, c.value, { problems: [{ path: [], code: 'too_big' }] });
    const marked = one('[data-slot="setting-field"] [aria-invalid="true"]');
    expect(described(marked)).toContain('!too_big');
    expect(one('[role="alert"]').textContent).toBe('!too_big');
  });
});

it('draws a list of objects with a nullable choice inside, and places a problem in an entry', async () => {
  draw(members, [{ user: 'u1', desktop: null, mobile: 'bottom' }], {
    problems: [
      { path: [0, 'user'], code: 'duplicate' },
      { path: [0, 'mobile'], code: 'nonsense' },
    ],
  });
  expect(host.textContent).toContain('[user]');
  expect(host.textContent).toContain('[userHelp]');
  expect(host.textContent).toContain('[none]');
  expect(one('[data-action="add"]').textContent).toBe('add [member]');
  const user = one<HTMLInputElement>('#f-1--user');
  expect(user.getAttribute('aria-invalid')).toBe('true');
  expect(described(user)).toBe('[userHelp] | !duplicate');
  // An unknown code is worded like `invalid_value`.
  expect(described(one('#f-1--mobile'))).toBe('!invalid_value');
  const desktopNone = one('#f-1--desktop-none');
  expect(desktopNone.getAttribute('aria-checked')).toBe('true');
  expect(one<HTMLButtonElement>('#f-1--desktop').disabled).toBe(true);

  await key(desktopNone, ' ');
  expect(last()).toEqual([{ user: 'u1', desktop: 'side', mobile: 'bottom' }]);
  await pick(one('#f-1--desktop'), '[both]');
  expect(last()).toEqual([{ user: 'u1', desktop: 'both', mobile: 'bottom' }]);
});

it('shows a problem with a path that fits nothing at the top of the field', () => {
  draw(members, [], { problems: [{ path: [4, 'user'], code: 'duplicate' }] });
  const field = one('[data-slot="setting-field"]');
  expect(field.firstElementChild?.textContent).toBe('!duplicate');
  expect(described(one('#f'))).toBe('!duplicate');
  expect(one('#f').getAttribute('aria-invalid')).toBe('true');
});

it('places a problem whose path was split from the text of the server', () => {
  draw(members, [{ user: 'u1', desktop: null, mobile: null }], {
    problems: [{ path: 'value.0.user'.split('.').slice(1), code: 'duplicate' }],
  });
  expect(described(one('#f-1--user'))).toBe('[userHelp] | !duplicate');
  expect(document.querySelector('#f-unplaced')).toBeNull();
});

it('describes a control only by texts that are there', () => {
  draw(nullableSides, null);
  expect(one('#f-none').getAttribute('aria-describedby')).toBeNull();
  draw(nullableSides, null, { problems: [{ path: [], code: 'invalid_value' }] });
  expect(described(one('#f-none'))).toBe('!invalid_value');
});

it('gives every element an id of its own, whatever a property is called', () => {
  const names = ['label', 'problem', 'none', 'help', 'unit', 'currency'];
  draw(
    {
      kind: 'object',
      properties: names.map((name) => ({ name, labelKey: name, helpKey: 'help', field: text() })),
    },
    Object.fromEntries(names.map((name) => [name, name])),
    { problems: [{ path: [], code: 'invalid_value' }] },
  );
  const all = [...document.querySelectorAll('[id]')].map((el) => el.id);
  expect(all.filter((id, index) => all.indexOf(id) !== index)).toEqual([]);
  expect(labelled()).toBe('Setting');
  expect(described(one('#f'))).toBe('!invalid_value');
});

it('ties a text beside the field to it, together with what is wrong', () => {
  const show = (field: SettingFieldDescription, value: unknown, code?: string) =>
    act(() =>
      root.render(
        <>
          <p id="help">Help</p>
          <SettingField
            id="f"
            field={field}
            value={value}
            describedBy="help"
            problems={code ? [{ path: [], code }] : []}
            onChange={() => {}}
            texts={texts}
            lang="en"
            currencyDigits={digits}
          />
        </>,
      ),
    );
  for (const [field, value] of [
    [text(), 'a'],
    [several, ['side']],
    [{ ...members, item: number }, [1]],
  ] as const) {
    show(field, value);
    expect(described(one('#f'))).toBe('Help');
    show(field, value, 'invalid_value');
    expect(described(one('#f'))).toBe('Help | !invalid_value');
  }
});

it('shows a new value and a new description that come from outside', () => {
  const show = (field: SettingFieldDescription, value: unknown) =>
    act(() =>
      root.render(
        <SettingField
          id="f"
          field={field}
          value={value}
          onChange={() => {}}
          texts={texts}
          lang="en"
          currencyDigits={digits}
        />,
      ),
    );
  show(number, 5);
  type(one('#f'), '4x');
  show(number, 8);
  expect(one<HTMLInputElement>('#f').value).toBe('8');
  show({ ...members, item: number }, [1, 2]);
  expect(document.querySelectorAll('#f input')).toHaveLength(2);
});

it('keeps the order of the options in a choice of several', async () => {
  draw(several, ['both']);
  const boxes = document.querySelectorAll<HTMLElement>('#f [role="checkbox"]');
  expect(boxes).toHaveLength(3);
  await key(boxes[0] as HTMLElement, ' ');
  expect(last()).toEqual(['side', 'both']);
  await key(boxes[2] as HTMLElement, ' ');
  expect(last()).toEqual(['side']);
});

it('draws a color with a swatch, several lines as a text area and an unknown kind as text', () => {
  draw(text('color'), '#aa0000');
  expect(one('[data-slot="setting-swatch"]').style.backgroundColor).not.toBe('');
  draw(text('plain', true), 'a\nb');
  expect(one<HTMLTextAreaElement>('textarea#f').value).toBe('a\nb');
  draw({ kind: 'colorWheel' }, { hue: 4 });
  expect(one('output#f').textContent).toBe('{"hue":4}');
  expect(document.querySelector('[data-slot="setting-field"] input')).toBeNull();
});

it('hands over nothing it cannot read and says so at the control', () => {
  draw(number, 5);
  type(one('#f'), '4x');
  expect(changes).not.toHaveBeenCalled();
  expect(one<HTMLInputElement>('#f').value).toBe('4x');
  expect(described(one('#f'))).toContain('!invalid_type');
  expect(shapes).toHaveBeenLastCalledWith([{ path: [], code: 'invalid_type' }]);
  type(one('#f'), '4');
  expect(last()).toBe(4);
  expect(shapes).toHaveBeenLastCalledWith([]);
  // A value from outside replaces the draft.
  act(() => {
    [...document.querySelectorAll('button')].find((b) => b.textContent === 'reset')?.click();
  });
  expect(one<HTMLInputElement>('#f').value).toBe('5');
});

it('says so at the control when a comma may group thousands, and hands over nothing', () => {
  for (const [field, value] of [
    [number, 5],
    [duration, 60],
    [money, { amount: 100, currency: 'KWD' }],
  ] as const) {
    draw(field, value);
    type(one('#f'), '1,000');
    expect(changes).not.toHaveBeenCalled();
    expect(one('#f').getAttribute('aria-invalid')).toBe('true');
    expect(described(one('#f'))).toMatch(/!invalid_(type|value)$/); // after the unit, when there is one
  }
});

it('shows no amount for money without a currency, so none is read in other units', () => {
  const none = { amount: 500, currency: '' };
  expect(draftOf(money, none, digits)).toEqual({ amount: '', currency: '' });
});

it('ties a problem to the value of a kind it does not know', () => {
  draw({ kind: 'colorWheel' }, 'x', { problems: [{ path: [], code: 'invalid_value' }] });
  expect(described(one('output#f'))).toBe('!invalid_value');
  expect(one('output#f').getAttribute('aria-invalid')).toBe('true');
});

it('reads money of a currency that is typed, and refuses decimals it does not have', () => {
  draw(money, { amount: 1000, currency: 'EUR' });
  type(one('#f-currency'), 'jpy');
  expect(changes).not.toHaveBeenCalled();
  expect(one('#f').getAttribute('aria-invalid')).toBe('true');
  type(one('#f'), '1500');
  expect(last()).toEqual({ amount: 1500, currency: 'JPY' });
  type(one('#f-currency'), 'j');
  expect(described(one('#f-currency'))).toContain('!currency');
});

it('keeps the focus in the list when entries are added, removed and moved', async () => {
  draw({ ...members, item: text() }, ['a', 'b', 'c']);
  const values = () =>
    [...document.querySelectorAll<HTMLInputElement>('#f input')].map((i) => i.value);
  const focused = () => document.activeElement as HTMLElement;

  await key(named('down 1'), 'Enter');
  expect(values()).toEqual(['b', 'a', 'c']);
  expect(focused()).toBe(named('down 2'));
  await key(focused(), 'Enter');
  // The entry is last now, so its "down" is off: the focus goes to its "up".
  expect(values()).toEqual(['b', 'c', 'a']);
  expect(focused()).toBe(named('up 3'));
  await key(focused(), 'Enter');
  expect(focused()).toBe(named('up 2'));

  await key(named('remove 2'), 'Enter');
  expect(values()).toEqual(['b', 'c']);
  expect(focused()).toBe(named('remove 2'));
  await key(focused(), 'Enter');
  expect(focused()).toBe(named('remove 1'));
  await key(focused(), 'Enter');
  expect(values()).toEqual([]);
  expect(host.textContent).toContain('nothing here');
  expect(focused()).toBe(one('[data-action="add"]'));

  await key(focused(), 'Enter');
  expect(values()).toEqual(['']);
  expect(focused()).toBe(one('#f input'));
});

it('writes no text of its own and uses logical directions only', () => {
  const mine = ['Setting', 'reset', ...Object.values(texts).filter((t) => typeof t === 'string')];
  for (const c of CASES) {
    draw(c.field, c.value, { problems: [{ path: [], code: 'too_big' }] });
    let rest = host.textContent ?? '';
    for (const known of [/\[[A-Za-z]+\]/g, /!too_big/g, /(entry|add) (\d+)?/g]) {
      rest = rest.replace(known, '');
    }
    for (const known of mine.sort((a, b) => b.length - a.length)) rest = rest.replaceAll(known, '');
    // What is left are currency codes, which are values.
    expect(rest.trim(), c.name).toBe('');
    for (const el of host.querySelectorAll('[class]')) {
      expect(el.getAttribute('class')).not.toMatch(/(^|[\s:])-?(ml|mr|pl|pr|left|right)-/);
    }
  }
});

describe('a value comes back from its draft', () => {
  // A small seeded generator, so a failure repeats.
  let seed = 7;
  const random = () => {
    seed = (seed * 48271) % 2147483647;
    return seed / 2147483647;
  };
  const int = (min: number, max: number) => min + Math.floor(random() * (max - min + 1));
  const any = <T,>(list: readonly T[]) => list[int(0, list.length - 1)] as T;
  const word = () => Array.from({ length: int(0, 12) }, () => any([...'aZ0 .,-#é€\n"\\'])).join('');
  const amount = () =>
    any([
      0,
      int(-99, 99),
      int(-(10 ** 9), 10 ** 9),
      Number.MAX_SAFE_INTEGER,
      Number.MIN_SAFE_INTEGER,
    ]);
  const side = () => any(['side', 'bottom', 'both']);

  const kinds: [string, SettingFieldDescription, () => unknown][] = [
    ['boolean', boolean, () => random() < 0.5],
    ['text', text('plain', true), word],
    [
      'number',
      { ...number, integer: false },
      () => any([0, int(-1000, 1000), (random() - 0.5) * 10 ** int(-9, 25)]),
    ],
    [
      'whole number',
      { ...number, min: -(10 ** 9), max: 10 ** 9 },
      () => any([0, int(-999, 999), int(-(10 ** 9), 10 ** 9)]),
    ],
    ['choice', sides, side],
    ['choice of several', several, () => ['side', 'bottom', 'both'].filter(() => random() < 0.5)],
    [
      'list',
      { ...members, item: number },
      () => Array.from({ length: int(0, 5) }, () => int(-500, 500)),
    ],
    [
      'object',
      members.item,
      () => ({ user: word(), desktop: any([null, side()]), mobile: any([null, side()]) }),
    ],
    ['nullable', nullableSides, () => any([null, side()])],
    ['money in EUR', money, () => ({ amount: amount(), currency: 'EUR' })],
    ['money in JPY', money, () => ({ amount: amount(), currency: 'JPY' })],
    ['money in KWD', money, () => ({ amount: amount(), currency: 'KWD' })],
    ['duration', duration, () => any([0, int(0, 10 ** 7), int(0, 999) * any([60, 3600, 86400])])],
    [
      'time',
      time,
      () => `${String(int(0, 23)).padStart(2, '0')}:${String(int(0, 59)).padStart(2, '0')}`,
    ],
  ];

  it.each(kinds)('%s', (_name, field, generate) => {
    for (let i = 0; i < 250; i++) {
      const value = generate();
      expect(valueOf(field, draftOf(field, value, digits), digits)).toEqual({ ok: true, value });
    }
  });
});

it('reads what is typed, or says at which path it cannot', () => {
  const read = (field: SettingFieldDescription, draft: unknown) => valueOf(field, draft, digits);
  const no = (code: string, ...path: (string | number)[]) => ({
    ok: false,
    problems: [{ path, code }],
  });
  expect(read(number, ' ')).toEqual(no('invalid_type'));
  expect(read(number, '1.5')).toEqual(no('invalid_type'));
  expect(read({ ...number, integer: false }, '1,5')).toEqual({ ok: true, value: 1.5 });
  // A mark that may group thousands is refused, not read as a thousandth of what was meant.
  const decimal = { ...number, integer: false };
  expect(read(number, '1,000')).toEqual(no('invalid_type'));
  expect(read(number, '1.000')).toEqual(no('invalid_type'));
  expect(read(number, '1000')).toEqual({ ok: true, value: 1000 });
  expect(read(decimal, '1,000')).toEqual(no('invalid_type'));
  expect(read(decimal, '0,125')).toEqual({ ok: true, value: 0.125 });
  expect(read(duration, { amount: '1,000', unit: 'days' })).toEqual(no('invalid_type'));
  expect(read(money, { amount: '1,000', currency: 'KWD' })).toEqual(no('invalid_value', 'amount'));
  expect(read(money, { amount: '1,50', currency: 'EUR' })).toEqual({
    ok: true,
    value: { amount: 150, currency: 'EUR' },
  });
  expect(read(time, '24:00')).toEqual(no('invalid_format'));
  expect(read(sides, '')).toEqual(no('invalid_value'));
  expect(read(money, { amount: '1.5', currency: 'JPY' })).toEqual(no('invalid_value', 'amount'));
  expect(read(money, { amount: '1.2345', currency: 'KWD' })).toEqual(no('invalid_value', 'amount'));
  expect(read(money, { amount: '1', currency: '' })).toEqual(no('currency', 'currency'));
  expect(read({ ...money, currencies: ['EUR'] }, { amount: '1', currency: 'usd' })).toEqual(
    no('currency', 'currency'),
  );
  expect(read(duration, { amount: '1.5', unit: 'hours' })).toEqual({ ok: true, value: 5400 });
  expect(read(duration, { amount: '0.5', unit: 'seconds' })).toEqual(no('invalid_value'));
  expect(read(duration, { amount: '-1', unit: 'days' })).toEqual(no('too_small'));
  expect(read({ ...members, item: number }, ['1', 'x'])).toEqual(no('invalid_type', 1));
});

it('starts a new list entry from a blank value', () => {
  expect(blankOf(members.item)).toEqual({ user: '', desktop: null, mobile: null });
  expect(blankOf({ ...number, min: 3 })).toBe(3);
  expect(blankOf({ ...money, currencies: ['JPY'] })).toEqual({ amount: 0, currency: 'JPY' });
  expect(blankOf(sides)).toBe('side');
});
