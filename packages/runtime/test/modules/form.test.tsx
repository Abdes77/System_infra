// The small form of an operation (design part 60, 4.3 and 4.9), drawn by the runtime's own
// `parts.form` on a page: what it asks, what it sends, where a refusal stands, what stays, and where
// the focus goes.
import { readFileSync } from 'node:fs';
import { I18nextProvider } from '@erp/i18n';
import type { CatalogueOperation } from '@erp/module-registry/catalogue';
import { act, type ReactNode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearRuntimeCache, type OwnCache } from '../../src/data/cache.ts';
import type { FormLink } from '../../src/data/modules-run.ts';
import { askForm } from '../../src/render/OperationForm.tsx';
import { WINDOW_CLASS } from '../../src/render/window-class.ts';
import { deferred, FakeApiError } from '../data/helpers.tsx';
import { button, click, i18n, settle } from '../render/helpers.tsx';
import {
  blocks,
  COMMAND,
  type Drawn,
  drawPage,
  type Message,
  messages,
  operation,
  TEXT,
  texts,
} from './run-helpers.tsx';

const LABELS = {
  label: 'Send it',
  help: 'It is sent at once.',
  arg: 'Value',
  none: 'No value',
  unit: 'pieces',
  one: 'One',
  two: 'Two',
  entry: 'Entry of it',
  name: 'Name',
  nameHelp: 'As written.',
  taken: 'This address is taken.',
  bad: 'Not a role you may give.',
  done: 'Sent',
};
i18n.addResourceBundle('en', 'formt', LABELS);

// ---------- fields ----------

type Field = CatalogueOperation['args'][string]['field'];
const text = (more: object = {}) =>
  ({
    kind: 'text',
    format: 'plain',
    multiline: false,
    minLength: 0,
    maxLength: 200,
    ...more,
  }) as Field;
const number = {
  kind: 'number',
  integer: true,
  min: 0,
  max: 100,
  step: null,
  unitKey: 'formt:unit',
} as Field;
const options = [
  { value: 'one', labelKey: 'formt:one' },
  { value: 'two', labelKey: 'formt:two' },
];
const choice = (multiple: boolean) =>
  ({ kind: 'choice', multiple, options, minItems: 0, maxItems: 2 }) as Field;
const list = (item: Field = text()) =>
  ({
    kind: 'list',
    item,
    itemLabelKey: 'formt:entry',
    minItems: 0,
    maxItems: 5,
    unique: false,
  }) as Field;
const object = {
  kind: 'object',
  properties: [{ name: 'name', labelKey: 'formt:name', helpKey: 'formt:nameHelp', field: text() }],
} as Field;
const nullable = (inner: Field) =>
  ({ kind: 'nullable', inner, nullLabelKey: 'formt:none' }) as Field;
const money = (currencies: string[] | null = null) =>
  ({ kind: 'money', currencies, min: null, max: null }) as Field;
const duration = { kind: 'duration', unit: 'second', min: 0, max: 100000 } as Field;
const time = { kind: 'time', format: 'HH:MM' } as Field;
const bool = { kind: 'boolean' } as Field;

/** `things.form` with these args, quiet, so that nothing asks but the form. */
const entryOf = (fields: Record<string, Field>, more: Partial<CatalogueOperation> = {}) =>
  operation('form', {
    labelKey: 'formt:label',
    helpKey: 'formt:help',
    doneKey: 'formt:done',
    args: Object.fromEntries(
      Object.entries(fields).map(([name, field]) => [name, { field, labelKey: 'formt:arg' }]),
    ),
    ...more,
  });

// ---------- the page ----------

let shown: Message[];
let warned: ReturnType<typeof vi.spyOn>;
let drawn: Drawn | undefined;
beforeEach(() => {
  shown = messages();
  warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(async () => {
  await drawn?.app.unmount();
  drawn = undefined;
  blocks.clear();
  vi.restoreAllMocks();
});

const callOf = (answer: () => unknown = () => null) =>
  vi.fn(async (_procedure: string, _input: unknown) => answer());

interface Bound {
  args?: Record<string, unknown>;
  ask?: string[];
}
/** The page with the button "Run" bound to `things.form`. */
async function draw(entry: CatalogueOperation, { args = {}, ask }: Bound = {}, call = callOf()) {
  const action = {
    do: 'runOperation',
    operation: 'things.form',
    args: Object.fromEntries(Object.entries(args).map(([n, value]) => [n, { value }])),
    ...(ask ? { ask } : {}),
  };
  drawn = await drawPage([entry], action, { call });
  return call;
}

const dialogs = () => [...document.querySelectorAll<HTMLElement>('[role="dialog"]')];
const form = () => document.querySelector<HTMLElement>('[data-slot="operation-form"]');
const until = (what: () => void) => vi.waitFor(what);

/** Presses "Run" as a person does, and waits for the form. */
async function open(): Promise<HTMLElement> {
  const run = button('Run') as HTMLButtonElement;
  run.focus();
  await click(run);
  await until(() => expect(form()?.querySelector('form')).toBeTruthy());
  await settle();
  return form() as HTMLElement;
}
const submit = () => form()?.querySelector<HTMLButtonElement>('button[type="submit"]');
async function send(): Promise<void> {
  await click(submit());
}
const args = () => [...(form()?.querySelectorAll<HTMLElement>('[data-arg]') ?? [])];
const argOf = (name: string) => args().find((one) => one.dataset.arg === name) as HTMLElement;
const inputs = (name: string) => [
  ...argOf(name).querySelectorAll<HTMLInputElement>('input:not([aria-hidden]), textarea'),
];
const input = (name: string) => inputs(name)[0] as HTMLInputElement;
async function type(field: HTMLInputElement | HTMLTextAreaElement, value: string): Promise<void> {
  const owner = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement;
  await act(async () => {
    field.focus();
    Object.getOwnPropertyDescriptor(owner.prototype, 'value')?.set?.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await settle();
}
async function pressEscape(): Promise<void> {
  await act(async () => {
    (document.activeElement ?? document.body).dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
  });
  await settle();
}
/** What is said at a field, and that its control is marked and points to it. */
function refusalAt(name: string): string {
  const message = argOf(name).querySelector('[data-slot="setting-problem"]');
  if (!message) return '';
  expect(message.getAttribute('role')).toBe('alert');
  const marked = [...argOf(name).querySelectorAll('[aria-invalid="true"]')];
  expect(
    marked.some((one) => one.getAttribute('aria-describedby')?.split(' ').includes(message.id)),
  ).toBe(true);
  return message.textContent ?? '';
}
const closed = () => until(() => expect(dialogs()).toHaveLength(0));
const sentOf = (call: ReturnType<typeof callOf>, nth = 0) =>
  call.mock.calls[nth]?.[1] as Record<string, unknown>;

describe('every kind of field', () => {
  const ALL = {
    flag: bool,
    line: text(),
    long: text({ multiline: true }),
    count: number,
    one: choice(false),
    many: choice(true),
    items: list(),
    part: object,
    maybe: nullable(text()),
    price: money(),
    fee: money(['EUR', 'JPY']),
    wait: duration,
    at: time,
  };
  const VALUES = {
    flag: true,
    line: 'a line',
    long: 'two\nlines',
    count: 7,
    one: 'two',
    many: ['one'],
    items: ['x', 'y'],
    part: { name: 'n' },
    maybe: null,
    price: { amount: 1234, currency: 'EUR' },
    fee: { amount: 500, currency: 'JPY' },
    wait: 7200,
    at: '09:30',
  };

  it('is drawn with its name, starts with its value and is sent as it was', async () => {
    const call = await draw(entryOf(ALL), { args: VALUES, ask: Object.keys(ALL) });
    const window = await open();
    expect(window.querySelector('[data-slot="dialog-title"]')?.textContent).toBe('Send it');
    expect(window.querySelector('[data-slot="dialog-description"]')?.textContent).toBe(
      'It is sent at once.',
    );
    expect(submit()?.textContent).toBe('Send it');
    expect(args().map((one) => one.dataset.arg)).toEqual(Object.keys(ALL));
    for (const one of args()) {
      const label = document.getElementById(one.getAttribute('aria-labelledby') as string);
      expect(label?.textContent).toBe('Value');
    }
    expect(input('line').value).toBe('a line');
    expect(input('long').value).toBe('two\nlines');
    expect(input('count').value).toBe('7');
    expect(argOf('count').textContent).toContain('pieces');
    expect(argOf('one').textContent).toContain('Two');
    expect(inputs('items').map((one) => one.value)).toEqual(['x', 'y']);
    expect(input('part').value).toBe('n');
    expect(argOf('part').textContent).toContain('As written.');
    expect(argOf('maybe').textContent).toContain('No value');
    expect(inputs('price').map((one) => one.value)).toEqual(['12.34', 'EUR']);
    expect(input('fee').value).toBe('500');
    expect(input('wait').value).toBe('2');
    expect(input('at').value).toBe('09:30');
    await send();
    await closed();
    expect(sentOf(call)).toEqual(VALUES);
    expect(texts(shown)).toEqual(['Sent']);
  });

  it('is read as it was typed, money in the digits of its currency', async () => {
    const fields = { line: text(), count: number, price: money(), flag: bool };
    const call = await draw(entryOf(fields));
    await open();
    await type(input('line'), 'typed');
    await type(input('count'), '12');
    await type(inputs('price')[0] as HTMLInputElement, '3.5');
    await type(inputs('price')[1] as HTMLInputElement, 'kwd');
    await click(argOf('flag').querySelector('[role="switch"]'));
    await send();
    await closed();
    expect(sentOf(call)).toEqual({
      line: 'typed',
      count: 12,
      price: { amount: 3500, currency: 'KWD' },
      flag: true,
    });
  });

  it('says at its field what cannot be read, and sends nothing', async () => {
    const call = await draw(entryOf({ line: text(), count: number, at: time }));
    await open();
    await send();
    expect(refusalAt('count')).toContain('Enter a number');
    expect(refusalAt('at')).toContain('not in the expected format');
    expect(document.activeElement).toBe(input('count'));
    expect(call).not.toHaveBeenCalled();
    await type(input('count'), '1,000');
    await type(input('at'), '10:00');
    await send();
    expect(refusalAt('count')).toContain('Enter a number');
    expect(call).not.toHaveBeenCalled();
    await type(input('count'), '3');
    expect(refusalAt('count')).toBe('');
    await send();
    await closed();
    expect(sentOf(call)).toEqual({ line: '', count: 3, at: '10:00' });
  });
});

describe('which args', () => {
  const FIELDS = { first: text(), second: text(), third: nullable(text()), fourth: text() };

  it('the asked and the required without a value, in the order of the declaration', async () => {
    const call = await draw(entryOf(FIELDS), {
      args: { second: 'kept', fourth: 'start' },
      ask: ['fourth', 'third'],
    });
    await open();
    expect(args().map((one) => one.dataset.arg)).toEqual(['first', 'third', 'fourth']);
    expect(form()?.innerHTML).not.toContain('kept');
    expect(input('fourth').value).toBe('start');
    await type(input('first'), 'a');
    await send();
    await closed();
    expect(sentOf(call)).toEqual({ first: 'a', second: 'kept', third: null, fourth: 'start' });
  });

  it('nothing to ask: no form', async () => {
    const call = await draw(entryOf(FIELDS), {
      args: { first: 'a', second: 'b', fourth: 'd' },
    });
    await click(button('Run'));
    await until(() => expect(call).toHaveBeenCalledTimes(1));
    expect(dialogs()).toHaveLength(0);
    expect(sentOf(call)).toEqual({ first: 'a', second: 'b', fourth: 'd' });
  });

  it('one value for a field that takes several is a list of one, with a form or without', async () => {
    const fields = { many: choice(true), items: list(), line: text() };
    const call = await draw(entryOf(fields), {
      args: { many: 'two', items: 'x', line: 'l' },
    });
    await click(button('Run'));
    await until(() => expect(call).toHaveBeenCalledTimes(1));
    expect(sentOf(call)).toEqual({ many: ['two'], items: ['x'], line: 'l' });
    await drawn?.app.unmount();
    const again = await draw(entryOf(fields), { args: { many: 'two', items: 'x' } });
    await open();
    await send();
    await closed();
    expect(sentOf(again)).toEqual({ many: ['two'], items: ['x'], line: '' });
  });

  it('null for a required field is no value: it is asked', async () => {
    const call = await draw(entryOf({ line: text() }), { args: { line: null } });
    await open();
    await type(input('line'), 'given');
    await send();
    await closed();
    expect(sentOf(call)).toEqual({ line: 'given' });
  });

  it.each([
    ['text for a number', number, 'secret-1'],
    ['a value that is no option', choice(false), 'secret-2'],
    ['a line with a break', text(), 'secret\n3'],
    ['a currency that is not allowed', money(['EUR']), { amount: 1, currency: 'USD' }],
    ['a member nobody declared', object, { name: 'n', hidden: 'secret-4' }],
    ['one entry that does not fit', list(), ['a', 5]],
  ] as const)(
    'a bound value that the form cannot show is not sent: %s',
    async (_, field, value) => {
      const call = await draw(entryOf({ bound: field, line: text() }), { args: { bound: value } });
      await click(button('Run'));
      await until(() => expect(texts(shown)).toEqual([TEXT.unavailable]));
      expect(dialogs()).toHaveLength(0);
      expect(call).not.toHaveBeenCalled();
      const said = warned.mock.calls.flat().map(String).join('\n');
      expect(said).toContain('"bound"');
      expect(said).not.toContain('secret');
    },
  );
});

describe('a refusal', () => {
  const refused = (issues: { path: string; code: string }[]) =>
    new FakeApiError('VALIDATION', { issues });
  const FIELDS = { email: text({ format: 'email' }), roleIds: list(), note: text() };
  const ENTRY = entryOf(FIELDS, {
    ...COMMAND,
    errors: { 'VALIDATION:taken': 'formt:taken', 'VALIDATION:role': 'formt:bad' },
  });
  const ROLE = '0190b0a0-0000-7000-8000-000000000001';

  it.each(['roleIds.0', `roleIds.${ROLE}`])(
    'stands at the field of its path (%s), keeps what was typed, and takes the focus',
    async (path) => {
      let issues = [
        { path: 'email', code: 'taken' },
        { path, code: 'role' },
      ];
      const call = callOf(() => {
        if (issues.length > 0) throw refused(issues);
      });
      await draw(ENTRY, { args: { roleIds: [ROLE] }, ask: ['roleIds'] }, call);
      await open();
      await type(input('email'), 'a@b.test');
      await type(input('note'), 'hello');
      await send();
      await until(() => expect(refusalAt('email')).toBe('This address is taken.'));
      expect(refusalAt('roleIds')).toBe('Not a role you may give.');
      expect(document.activeElement).toBe(input('email'));
      expect(form()?.querySelector('[data-slot="alert"]')).toBeNull();
      expect([input('email').value, input('note').value]).toEqual(['a@b.test', 'hello']);
      expect(submit()?.textContent).toBe('Send it');
      expect(texts(shown)).toEqual([]);

      // Changed, its refusal goes; the other stays until it is sent again.
      await type(input('email'), 'c@d.test');
      expect(refusalAt('email')).toBe('');
      expect(refusalAt('roleIds')).not.toBe('');
      issues = [];
      await send();
      await closed();
      expect(sentOf(call, 1)).toMatchObject({ email: 'c@d.test', note: 'hello' });
      // Another press of the button is another command.
      expect(sentOf(call, 1).commandId).not.toBe(sentOf(call, 0).commandId);
      expect(texts(shown)).toEqual(['Sent']);
    },
  );

  it('of no asked arg stands above the button, by issue code or the general words', async () => {
    const call = callOf(() => {
      throw refused([
        { path: 'other', code: 'taken' },
        { path: 'note', code: 'unknown_code' },
        { path: '', code: 'whatever' },
      ]);
    });
    await draw(ENTRY, { args: { note: 'bound', roleIds: [] } }, call);
    await open();
    await type(input('email'), 'a@b.test');
    await send();
    const alert = () => form()?.querySelector('[data-slot="alert"]');
    await until(() => expect(alert()).toBeTruthy());
    expect([...(alert()?.querySelectorAll('p') ?? [])].map((p) => p.textContent)).toEqual([
      'This address is taken.',
      'Something in it is not right.',
    ]);
    expect(refusalAt('email')).toBe('');
    expect(input('email').value).toBe('a@b.test');
  });

  it('says all that is refused of one arg, each once', async () => {
    const call = callOf(() => {
      throw refused([
        { path: 'roleIds.0', code: 'role' },
        { path: 'roleIds.1', code: 'role' },
        { path: 'roleIds', code: 'taken' },
      ]);
    });
    await draw(ENTRY, { args: { email: 'a@b.test', note: '' } }, call);
    await open();
    await send();
    await until(() =>
      expect(refusalAt('roleIds')).toBe('Not a role you may give. This address is taken.'),
    );
  });

  it("of the contract's own schema (`BAD_REQUEST`, paths as lists) stands at its field", async () => {
    const call = callOf(() => {
      const issues = [
        { path: ['email'], code: 'too_big', message: 'server words' },
        { path: ['note'], code: 'taken' },
      ];
      throw Object.assign(new FakeApiError('BAD_REQUEST', { issues }), { status: 400 });
    });
    await draw(ENTRY, { args: { note: 'bound', roleIds: [] } }, call);
    await open();
    await type(input('email'), 'long');
    await send();
    await until(() => expect(refusalAt('email')).toBe('Something in it is not right.'));
    expect(document.activeElement).toBe(input('email'));
    expect(form()?.querySelector('[data-slot="alert"]')?.textContent).toBe(
      'This address is taken.',
    );
    expect(form()?.textContent).not.toContain('server words');
  });

  it.each([
    ['FORBIDDEN', TEXT.forbidden],
    ['CONFLICT', TEXT.conflict],
    ['BAD_REQUEST', TEXT.generic],
    ['QUOTA_EXCEEDED', TEXT.generic],
    ['SOMETHING_NEW', TEXT.generic],
  ])('of any other kind (%s) stands above the button, and the form stays', async (code, words) => {
    const call = callOf(() => {
      throw Object.assign(new FakeApiError(code), { status: 400 });
    });
    await draw(entryOf({ line: text() }), {}, call);
    await open();
    await type(input('line'), 'kept');
    await send();
    await until(() =>
      expect(form()?.querySelector('[data-slot="alert"]')?.textContent).toBe(words),
    );
    expect(input('line').value).toBe('kept');
    expect(input('line').disabled).toBe(false);
    expect(texts(shown)).toEqual([]);
    await send();
    await until(() => expect(call).toHaveBeenCalledTimes(2));
  });

  it('a connection gone at the press of the button is said in the form', async () => {
    const call = callOf();
    await draw(entryOf({ line: text() }), {}, call);
    await open();
    await type(input('line'), 'kept');
    const { onlineManager } = await import('@tanstack/react-query');
    onlineManager.setOnline(false);
    await send();
    await until(() =>
      expect(form()?.querySelector('[data-slot="alert"]')?.textContent).toBe(TEXT.offline),
    );
    expect(call).not.toHaveBeenCalled();
    onlineManager.setOnline(true);
    await send();
    await closed();
    expect(sentOf(call)).toEqual({ line: 'kept' });
  });

  it('a lost answer closes the form; *Try again* sends the same command and values', async () => {
    let isLost = true;
    const call = callOf(() => {
      if (isLost) throw new TypeError('network');
    });
    await draw(entryOf({ line: text() }, COMMAND), {}, call);
    await open();
    await type(input('line'), 'once');
    await send();
    await until(() => expect(texts(shown)).toEqual([TEXT.unknown]));
    await closed();
    isLost = false;
    await act(async () => void shown[0]?.press());
    await until(() => expect(texts(shown)).toEqual([TEXT.unknown, 'Sent']));
    expect(sentOf(call, 1)).toEqual(sentOf(call, 0));
    expect(sentOf(call, 1)).toMatchObject({ line: 'once', commandId: expect.any(String) });
  });
});

describe('while it is sent', () => {
  it('says so, sends nothing again and does not close', async () => {
    const answer = deferred<null>();
    const call = callOf(() => answer.promise);
    await draw(entryOf({ line: text() }), {}, call);
    await open();
    await type(input('line'), 'x');
    await send();
    await until(() => expect(call).toHaveBeenCalledTimes(1));
    expect(submit()?.textContent).toBe('Sending…');
    expect(submit()?.getAttribute('aria-disabled')).toBe('true');
    expect(form()?.querySelector('output')?.textContent).toBe('Sending…');
    expect(input('line').disabled).toBe(true);
    expect(document.activeElement).toBe(submit());
    expect(form()?.querySelector('[data-slot="dialog-close"]')).toBeNull();
    await send();
    await send();
    await pressEscape();
    expect(dialogs()).toHaveLength(1);
    expect(call).toHaveBeenCalledTimes(1);
    await act(async () => answer.resolve(null));
    await closed();
  });

  it('a second press before anything answered sends once', async () => {
    const call = callOf();
    await draw(entryOf({ line: text() }), {}, call);
    await open();
    await act(async () => {
      submit()?.click();
      submit()?.click();
    });
    await closed();
    expect(call).toHaveBeenCalledTimes(1);
  });
});

describe('closing', () => {
  const FIELDS = { line: text() };
  const running = async () => {
    const there = blocks.get('home');
    const outcome = there?.run('things.form', {});
    await until(() => expect(form()?.querySelector('form')).toBeTruthy());
    await settle();
    // In an object, so that the form is not waited for with its outcome.
    return { outcome };
  };

  it.each([
    ['Escape', () => pressEscape()],
    ['the cross', () => click(form()?.querySelector('[data-slot="dialog-close"]'))],
  ])('by %s with nothing typed ends the run as cancelled', async (_, close) => {
    const call = await draw(entryOf(FIELDS));
    const { outcome } = await running();
    await close();
    await expect(outcome).resolves.toEqual({ status: 'cancelled' });
    await closed();
    expect(call).not.toHaveBeenCalled();
    expect(texts(shown)).toEqual([]);
  });

  it('with something typed asks first', async () => {
    const call = await draw(entryOf(FIELDS));
    const { outcome } = await running();
    await type(input('line'), 'precious');
    await pressEscape();
    expect(dialogs()).toHaveLength(2);
    expect(document.body.textContent).toContain('What you typed is lost.');
    await click(button('Keep editing'));
    await until(() => expect(dialogs()).toHaveLength(1));
    expect(input('line').value).toBe('precious');
    await until(() => expect(document.activeElement).toBe(input('line')));
    await click(form()?.querySelector('[data-slot="dialog-close"]'));
    await click(
      [...(dialogs().at(-1)?.querySelectorAll('button') ?? [])].find(
        (one) => one.textContent === 'Close' && one.dataset.slot === 'button',
      ),
    );
    await expect(outcome).resolves.toEqual({ status: 'cancelled' });
    await closed();
    expect(call).not.toHaveBeenCalled();
  });

  it('keeps the place in the form when a press outside took the focus before it asked', async () => {
    await draw(entryOf({ first: text(), line: text() }));
    await open();
    await type(input('line'), 'precious');
    await act(async () => input('line').blur());
    expect(document.activeElement).toBe(document.body);
    await pressEscape();
    await click(button('Keep editing'));
    await until(() => expect(dialogs()).toHaveLength(1));
    await until(() => expect(document.activeElement).toBe(input('line')));
  });

  it('a refusal that comes when the form was taken away with its page ends the run', async () => {
    const answer = deferred<null>();
    const call = callOf(() => answer.promise);
    await draw(entryOf(FIELDS), {}, call);
    const { outcome } = await running();
    await send();
    await until(() => expect(call).toHaveBeenCalledTimes(1));
    await drawn?.app.unmount();
    drawn = undefined;
    await settle();
    answer.reject(new FakeApiError('FORBIDDEN'));
    await expect(outcome).resolves.toEqual({ status: 'cancelled' });
  });

  it('a form that follows another at once begins with nothing of it', async () => {
    const entry = entryOf(FIELDS);
    let show: (window: ReactNode) => void = () => {};
    const Place = () => {
      const [window, setWindow] = useState<ReactNode>(null);
      show = setWindow;
      return <I18nextProvider i18n={i18n}>{window}</I18nextProvider>;
    };
    const root = createRoot(document.createElement('div'));
    await act(async () => root.render(<Place />));
    const own = { mine: () => true } as OwnCache;
    const ask = (link: FormLink) =>
      askForm({ entry, names: ['line'], values: {}, link }, own, show, () => {});
    const first: FormLink = {};
    await act(async () => void ask(first));
    await type(input('line'), 'of the first');
    const second: FormLink = {};
    await act(async () => {
      void first.stays?.close();
      void ask(second);
    });
    expect(input('line').value).toBe('');
    await act(async () => void second.stays?.close());
    await closed();
    await act(async () => root.unmount());
  });

  it('puts the focus on the first field, and back on the button that opened it', async () => {
    await draw(entryOf(FIELDS));
    await open();
    expect(document.activeElement).toBe(input('line'));
    await pressEscape();
    await closed();
    await until(() => expect(document.activeElement).toBe(button('Run')));
    await open();
    await send();
    await closed();
    await until(() => expect(document.activeElement).toBe(button('Run')));
  });

  it('at sign-out the form goes, with what was typed, and nothing is called', async () => {
    const call = await draw(entryOf(FIELDS));
    await open();
    await type(input('line'), 'mine');
    await act(async () => clearRuntimeCache());
    await settle();
    await until(() => expect(form()).toBeNull());
    expect(call).not.toHaveBeenCalled();
  });
});

describe('on a phone, in another language, with hostile texts', () => {
  it('is the window of the runtime: on a narrow screen the whole screen', async () => {
    await draw(entryOf({ line: text() }));
    const window = await open();
    for (const name of WINDOW_CLASS.split(' ').filter((one) => /^(inset-0|h-dvh|sm:)/.test(one))) {
      expect(window.classList.contains(name), name).toBe(true);
    }
  });

  it('takes its texts from the catalog in ar-XB', async () => {
    const catalog = JSON.parse(readFileSync('packages/i18n/locales/ar-XB.json', 'utf8'));
    for (const namespace of ['common', 'modules', 'shell']) {
      i18n.addResourceBundle('ar-XB', namespace, catalog[namespace]);
    }
    i18n.addResourceBundle('ar-XB', 'formt', LABELS);
    const answer = deferred<null>();
    await draw(
      entryOf({ line: text() }),
      {},
      callOf(() => answer.promise),
    );
    await act(async () => void (await i18n.changeLanguage('ar-XB')));
    try {
      await open();
      await send();
      expect(submit()?.textContent).toBe(catalog.modules.form.sending);
      expect(catalog.modules.form.sending).not.toBe('Sending…');
      await act(async () => answer.resolve(null));
      await closed();
    } finally {
      await act(async () => void (await i18n.changeLanguage('en')));
    }
  });

  it('shows a hostile value and a hostile refusal as text', async () => {
    const hostile = '<img src=x onerror="alert(1)">{{name}}';
    i18n.addResourceBundle('en', 'formt', { hostile }, true, true);
    const call = callOf(() => {
      throw new FakeApiError('VALIDATION', { issues: [{ path: 'line', code: 'x' }] });
    });
    const entry = entryOf({ line: text() }, { errors: { VALIDATION: 'formt:hostile' } });
    await draw(entry, { args: { line: hostile }, ask: ['line'] }, call);
    await open();
    expect(input('line').value).toBe(hostile);
    await send();
    await until(() => expect(refusalAt('line')).toContain('<img src=x'));
    expect(form()?.querySelector('img')).toBeNull();
  });
});
