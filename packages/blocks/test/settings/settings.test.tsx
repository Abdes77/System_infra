// The block `settings` on a module of the settings registry (design part 60, 4.8 and 4.9): the cases
// of TUI08's page (apps/client/test/module-settings.test.tsx) that a block can have, by the same
// names, then what the block adds: `keys`, `title`, `sources`, its states and the keyboard alone.
import { act } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { settingsBlock } from '../../src/blocks/settings/definition.ts';
import { en, i18n } from './catalog.ts';
import {
  accessProblems,
  begin,
  block,
  button,
  card,
  click,
  colleague,
  draw,
  emitted,
  fail,
  find,
  host,
  input,
  keep,
  leave,
  modules,
  NUMBER,
  note as noteIn,
  open,
  opened,
  pending,
  pick,
  redraw,
  refusal as refusalIn,
  row,
  type SetInput,
  serverReset,
  serverSet,
  settle,
  shop,
  stub,
  TEXT,
  tabStops,
  type,
} from './stand-in.tsx';

const seed = () => [
  row('greeting', 'shell:navigation.desktop', TEXT, { value: 'Hello' }),
  row('count', 'shell:navigation.mobile', NUMBER, {
    value: 7,
    source: 'preset',
    inherited: { value: 7, source: 'preset' },
  }),
  row('motto', 'shell:navigation.members', TEXT, {
    value: 'Mine already',
    source: 'tenant',
    inherited: { value: 'Given', source: 'preset' },
    own: true,
    version: 3,
  }),
  row('fixed', 'shell:navigation.member', TEXT, { value: 'Locked', editable: false }),
];

beforeAll(async () => {
  await settingsBlock.component();
});
beforeEach(() => {
  begin();
  keep('shell', { rows: seed() });
});
afterEach(leave);

const saveOf = (key: string) =>
  card(key).querySelector('[aria-label^="Save:"]') as HTMLButtonElement;
const resetOf = (key: string) =>
  card(key).querySelector('[aria-label^="Use the inherited value:"]') as HTMLButtonElement;
const note = (key: string) => noteIn(card(key));
const refusal = (key: string) => refusalIn(card(key));
const source = (key: string) => card(key).querySelector('[data-source]')?.textContent;

/** Neutral: true after an ended trial and after a failed payment alike. */
const READ_ONLY =
  'This workspace is read-only, so settings cannot be saved. What you typed is kept.';
const OPTIONS = [
  { value: 'side', labelKey: 'shell:navigation.modes.side' },
  { value: 'bottom', labelKey: 'shell:navigation.modes.bottom' },
];
const CHOICE = { kind: 'choice', multiple: false, options: OPTIONS, minItems: 1, maxItems: 1 };
const LIST = {
  kind: 'list',
  item: TEXT,
  itemLabelKey: null,
  minItems: 0,
  maxItems: 5,
  unique: false,
};
const at = (selector: string) => card('kind').querySelector(selector) as HTMLInputElement;
/** Each kind of `FieldDescription`: the stored value, what a person does, and what is stored next. */
const KINDS: [string, unknown, unknown, () => Promise<void>, unknown][] = [
  ['boolean', { kind: 'boolean' }, false, () => click(at('[role="switch"]')), true],
  ['text', TEXT, 'a', () => type(input('kind'), 'b'), 'b'],
  ['number', NUMBER, 7, () => type(input('kind'), '12'), 12],
  ['choice', CHOICE, 'side', () => pick(input('kind'), en.shell.navigation.modes.bottom), 'bottom'],
  [
    'choice of several',
    { ...CHOICE, multiple: true, minItems: 0, maxItems: 2 },
    ['bottom'],
    () => click(at('[role="checkbox"]')),
    ['side', 'bottom'],
  ],
  ['list', LIST, ['a', 'b'], () => click(at('[data-action="remove"]')), ['b']],
  [
    'list without its last entry',
    LIST,
    ['a', 'b'],
    () => click(at('li:last-child [data-action="remove"]')),
    ['a'],
  ],
  [
    'object',
    {
      kind: 'object',
      properties: [
        { name: 'one', labelKey: 'shell:navigation.desktop', helpKey: null, field: TEXT },
        { name: 'two', labelKey: 'shell:navigation.mobile', helpKey: null, field: NUMBER },
      ],
    },
    { one: 'a', two: 2 },
    () => type(input('kind', '--two'), '3'),
    { one: 'a', two: 3 },
  ],
  [
    'nullable',
    { kind: 'nullable', inner: NUMBER, nullLabelKey: 'shell:navigation.workspaceDefault' },
    5,
    () => click(at('[role="checkbox"]')),
    null,
  ],
  [
    'money with two decimals',
    { kind: 'money', currencies: ['EUR'], min: null, max: null },
    { amount: 1250, currency: 'EUR' },
    async () => {
      expect(input('kind').value).toBe('12.50');
      await type(input('kind'), '13.75');
    },
    { amount: 1375, currency: 'EUR' },
  ],
  [
    'money without decimals',
    { kind: 'money', currencies: null, min: null, max: null },
    { amount: 500, currency: 'JPY' },
    async () => {
      expect(input('kind').value).toBe('500');
      await type(input('kind'), '700');
    },
    { amount: 700, currency: 'JPY' },
  ],
  [
    'duration',
    { kind: 'duration', unit: 'second', min: 0, max: 86_400 },
    3600,
    async () => {
      expect(input('kind').value).toBe('1');
      await type(input('kind'), '1.5');
    },
    5400,
  ],
  ['time', { kind: 'time', format: 'HH:MM' }, '08:00', () => type(input('kind'), '09:30'), '09:30'],
];

describe('every kind of setting', () => {
  it.each(KINDS)('%s: is shown, changed and sent as the server stores it', async (...kind) => {
    const [, field, before, change, after] = kind;
    shop().rows = [
      row('kind', 'shell:navigation.desktop', field, {
        value: before,
        helpKey: 'shell:navigation.desktopHelp',
      }),
    ];
    await open();
    // The help is tied to the field, whatever control or group that is.
    expect(
      [...card('kind').querySelectorAll('[aria-describedby]')].map(
        (one) => document.getElementById(one.getAttribute('aria-describedby') as string)?.id,
      ),
    ).toContain('module-setting-kind-help');
    expect(saveOf('kind').disabled).toBe(true);
    await change();
    expect(saveOf('kind').disabled).toBe(false);
    await click(saveOf('kind'));
    expect(stub.set.mock.calls[0]?.[0].value).toEqual(after);
    expect(note('kind')).toBe('Saved.');
    expect(source('kind')).toBe('Your own');
    expect(accessProblems(host())).toEqual([]);
  });

  it('a kind this version does not know is shown and cannot be changed', async () => {
    shop().rows = [
      row('kind', 'shell:navigation.desktop', { kind: 'later' }, { value: 'As it is' }),
    ];
    await open();
    expect(at('[data-slot="setting-unknown"]').textContent).toBe('As it is');
    expect(saveOf('kind').disabled).toBe(true);
  });

  it('shows the value as the server tidied it after a save', async () => {
    stub.set.mockImplementation(async (sent: SetInput) =>
      serverSet({ ...sent, value: String(sent.value).trim() }),
    );
    await open();
    await type(input('greeting'), '  Welcome ');
    await click(saveOf('greeting'));
    expect(input('greeting').value).toBe('Welcome');
    expect(saveOf('greeting').disabled).toBe(true);
  });
});

describe('texts of a part of the catalog that is not loaded at the start', () => {
  it('are loaded for the settings on the page, never shown as keys', async () => {
    i18n.removeResourceBundle('en', 'knowledge');
    shop().rows = [
      row(
        'sends',
        'knowledge:settings.aiSends',
        {
          ...CHOICE,
          options: [{ value: 'public', labelKey: 'knowledge:settings.aiSendsModes.public' }],
        },
        { value: 'public', helpKey: 'knowledge:settings.aiSendsHelp' },
      ),
    ];
    await open();
    expect(card('sends').textContent).toContain(en.knowledge.settings.aiSends);
    expect(card('sends').textContent).toContain(en.knowledge.settings.aiSendsHelp);
    expect(card('sends').textContent).toContain(en.knowledge.settings.aiSendsModes.public);
    expect(card('sends').textContent).not.toContain('settings.aiSends');
  });
});

describe('the form of a module', () => {
  it('names the module and, for a screen reader, the setting of each button', async () => {
    await open();
    expect(host().querySelector('h2')?.textContent).toBe('Navigation');
    expect(saveOf('motto').getAttribute('aria-label')).toBe('Save: Members with their own choice');
  });

  it('takes the whole name of a button from the catalog, not two texts put together', async () => {
    // A copy: the store changes the object it was given.
    const own = { ...en.shell.moduleSettings };
    i18n.addResource('en', 'shell', 'moduleSettings.saveFor', '{{name}} / save');
    i18n.addResource('en', 'shell', 'moduleSettings.resetFor', '{{name}} / reset');
    try {
      await open();
      const names = [...host().querySelectorAll('button')].map((b) => b.getAttribute('aria-label'));
      expect(names).toContain('Members with their own choice / save');
      expect(names.some((name) => name?.endsWith(' / reset'))).toBe(true);
    } finally {
      i18n.addResource('en', 'shell', 'moduleSettings.saveFor', own.saveFor);
      i18n.addResource('en', 'shell', 'moduleSettings.resetFor', own.resetFor);
    }
  });

  it('says where each value comes from, with the inherited one under an own one', async () => {
    await open();
    expect(source('greeting')).toBe('Built in');
    expect(source('count')).toBe('From your plan');
    expect(source('motto')).toBe('Your own');
    const inherited = card('motto').querySelector('[data-slot="setting-inherited"]');
    expect(inherited?.textContent).toContain('Without your own value (From your plan)');
    expect(input('motto', '-inherited').value).toBe('Given');
    expect(input('motto', '-inherited').disabled).toBe(true);
    expect(card('greeting').querySelector('[data-slot="setting-inherited"]')).toBeNull();
    expect(accessProblems(host())).toEqual([]);
  });

  it('shows a setting that cannot be changed read-only, as set by us', async () => {
    find('fixed').helpKey = 'shell:navigation.desktopHelp';
    await open();
    expect(card('fixed').textContent).toContain('Set by us');
    expect(card('fixed').textContent).toContain(en.shell.navigation.desktopHelp);
    expect(input('fixed').disabled).toBe(true);
    expect(card('fixed').querySelector('[data-slot="setting-source"] button')).toBeNull();
    expect(saveOf('fixed')).toBeNull();
  });

  it('saves one setting with the version it was read with, then reads again', async () => {
    await open();
    expect(saveOf('greeting').disabled).toBe(true);
    await type(input('greeting'), 'Welcome');
    await click(saveOf('greeting'));
    expect(stub.set).toHaveBeenCalledWith({
      module: 'shell',
      key: 'greeting',
      value: 'Welcome',
      expectedVersion: null,
    });
    expect(stub.get).toHaveBeenCalledTimes(2);
    expect(note('greeting')).toBe('Saved.');
    expect(source('greeting')).toBe('Your own');
    // The next change names the new version.
    await type(input('greeting'), 'Welcome again');
    expect(note('greeting')).toBe('');
    await click(saveOf('greeting'));
    expect(stub.set.mock.calls[1]?.[0].expectedVersion).toBe(1);
  });

  it('while a save is on its way the setting waits, without the old refusal', async () => {
    stub.set.mockRejectedValueOnce(fail('VALIDATION', { issues: [{ path: 'value' }] }));
    await open();
    await type(input('greeting'), 'Bad');
    await click(saveOf('greeting'));
    expect(input('greeting').getAttribute('aria-invalid')).toBe('true');
    const wait = pending<{ version: number }>();
    stub.set.mockReturnValue(wait.promise);
    await type(input('motto'), 'Better');
    await click(saveOf('motto'));
    expect(saveOf('motto').disabled).toBe(true);
    expect(resetOf('motto').disabled).toBe(true);
    await click(saveOf('greeting'));
    expect(note('greeting')).toBe('');
    expect(input('greeting').getAttribute('aria-invalid')).toBeNull();
    expect(input('greeting').disabled).toBe(true);
    // Someone who went on to another setting stays there.
    input('count').focus();
    await act(async () => wait.reject(new Error('offline')));
    await settle();
    expect(refusal('greeting')).toBe('Not saved. Try again.');
    expect(document.activeElement).toBe(input('count'));
  });

  it('a value typed and taken back follows what is stored', async () => {
    await open();
    await type(input('greeting'), 'Mine');
    await type(input('greeting'), 'Hello');
    expect(saveOf('greeting').disabled).toBe(true);
    colleague('greeting', 'Theirs', 5);
    await type(input('count'), '8');
    await click(saveOf('count'));
    expect(input('greeting').value).toBe('Theirs');
  });

  it('a typed value that a colleague stored meanwhile has nothing left to save', async () => {
    await open();
    await type(input('greeting'), 'Theirs');
    colleague('greeting', 'Theirs', 5);
    await type(input('count'), '8');
    await click(saveOf('count'));
    expect(saveOf('greeting').disabled).toBe(true);
  });

  it('unreadable text takes the old refusal away', async () => {
    stub.set.mockRejectedValue(
      fail('VALIDATION', { issues: [{ path: 'value', code: 'too_big' }] }),
    );
    await open();
    await type(input('count'), '9000');
    await click(saveOf('count'));
    expect(card('count').textContent).toContain('This is too large or too long.');
    await type(input('count'), '9,000');
    expect(card('count').textContent).not.toContain('This is too large or too long.');
    expect(note('count')).toBe('');
  });

  it('two quick clicks send once', async () => {
    const wait = pending<{ version: number }>();
    stub.set.mockReturnValue(wait.promise);
    await open();
    await type(input('greeting'), 'Welcome');
    const save = saveOf('greeting');
    await act(async () => {
      save.click();
      save.click();
    });
    expect(stub.set).toHaveBeenCalledTimes(1);
  });

  it('goes back to the inherited value, naming the version', async () => {
    await open();
    await click(resetOf('motto'));
    expect(stub.reset).toHaveBeenCalledWith({
      module: 'shell',
      key: 'motto',
      expectedVersion: 3,
    });
    expect(input('motto').value).toBe('Given');
    expect(source('motto')).toBe('From your plan');
    expect(note('motto')).toBe('The inherited value is in use.');
    expect(resetOf('motto')).toBeNull();
  });

  it('keeps what is typed in one setting when another is saved', async () => {
    await open();
    await type(input('count'), '1,000');
    await type(input('greeting'), 'Welcome');
    colleague('count', 9, 2);
    await click(saveOf('greeting'));
    expect(input('count').value).toBe('1,000');
    expect(saveOf('count').disabled).toBe(true);
    expect(card('count').textContent).toContain('digits only');
  });

  it("never overwrites a colleague's value that a later read brought in", async () => {
    await open();
    await type(input('greeting'), 'Mine');
    colleague('greeting', 'Theirs', 5);
    await type(input('count'), '8');
    await click(saveOf('count'));
    await click(saveOf('greeting'));
    expect(stub.set.mock.calls[1]?.[0].expectedVersion).toBeNull();
    expect(find('greeting').value).toBe('Theirs');
    expect(refusal('greeting')).toContain('someone else changed this setting');
  });

  it('conflict: shows the newest value beside the typed one; "Use mine" saves over it', async () => {
    await open();
    await type(input('greeting'), 'Mine');
    colleague('greeting', 'Theirs', 5);
    await click(saveOf('greeting'));
    expect(input('greeting').value).toBe('Mine');
    expect(input('greeting', '-newest').value).toBe('Theirs');
    expect(input('greeting', '-newest').disabled).toBe(true);
    expect(note('greeting')).toBe('');
    expect(accessProblems(host())).toEqual([]);
    // Working on the value does not take the choice away.
    await type(input('greeting'), 'Mine too');
    await click(button('Use mine', card('greeting')));
    expect(stub.set.mock.calls[1]?.[0]).toMatchObject({ value: 'Mine too', expectedVersion: 5 });
    expect(find('greeting').value).toBe('Mine too');
    expect(note('greeting')).toBe('Saved.');
    expect(refusal('greeting')).toBe('');
  });

  it('conflict: at the newest value there is nothing left to choose', async () => {
    await open();
    await type(input('count'), '8');
    colleague('count', 9, 5);
    await click(saveOf('count'));
    // Not to be sent while it cannot be read.
    await type(input('count'), '8,000');
    expect(button('Use mine', card('count')).disabled).toBe(true);
    await type(input('count'), '9');
    expect(button('Use mine', card('count'))).toBeUndefined();
    expect(refusal('count')).toBe('');
  });

  it('conflict: no old value is shown as the newest when it cannot be read', async () => {
    await open();
    await type(input('greeting'), 'Mine');
    colleague('greeting', 'Theirs', 5);
    stub.get.mockRejectedValue(new Error('no'));
    await click(saveOf('greeting'));
    expect(refusal('greeting')).toContain('someone else changed this setting');
    expect(input('greeting', '-newest')).toBeNull();
    expect(input('greeting').value).toBe('Mine');
    expect(saveOf('greeting').disabled).toBe(false);
  });

  it('conflict: "Use theirs" drops the typed value and writes nothing', async () => {
    await open();
    await type(input('greeting'), 'Mine');
    colleague('greeting', 'Theirs', 5);
    await click(saveOf('greeting'));
    button('Use theirs', card('greeting')).focus();
    await click(button('Use theirs', card('greeting')));
    expect(input('greeting').value).toBe('Theirs');
    expect(stub.set).toHaveBeenCalledTimes(1);
    expect(refusal('greeting')).toBe('');
    expect(saveOf('greeting').disabled).toBe(true);
    expect(document.activeElement).toBe(card('greeting').querySelector('h3'));
  });

  it('a reset that lost the race shows the newest value and says so', async () => {
    await open();
    colleague('motto', 'Theirs', 4);
    await click(resetOf('motto'));
    expect(input('motto').value).toBe('Theirs');
    expect(refusal('motto')).toContain('Someone else changed this setting');
  });

  it('a reset that lost the race while something was typed offers both values', async () => {
    await open();
    await type(input('motto'), 'Mine');
    colleague('motto', 'Theirs', 4);
    await click(resetOf('motto'));
    expect(input('motto').value).toBe('Mine');
    expect(input('motto', '-newest').value).toBe('Theirs');
    await click(button('Use theirs', card('motto')));
    expect(input('motto').value).toBe('Theirs');
    // The way back to the inherited value is open again.
    await click(resetOf('motto'));
    expect(stub.reset.mock.calls[1]?.[0].expectedVersion).toBe(4);
    expect(note('motto')).toBe('The inherited value is in use.');
  });

  it("a reset over a colleague's first value, typed over meanwhile, offers both values", async () => {
    await open();
    await type(input('greeting'), 'Mine');
    colleague('greeting', 'Theirs', 1);
    await type(input('count'), '8');
    await click(saveOf('count'));
    // A person who presses a button is on it; `click()` alone leaves the focus where it was.
    resetOf('greeting').focus();
    await click(resetOf('greeting'));
    expect(stub.reset).not.toHaveBeenCalled();
    expect(input('greeting', '-newest').value).toBe('Theirs');
    expect(document.activeElement).toBe(card('greeting').querySelector('h3'));
  });

  it("the old value typed again over a colleague's change can be saved, and meets the choice", async () => {
    await open();
    await type(input('greeting'), 'Mine');
    colleague('greeting', 'Theirs', 5);
    await type(input('count'), '8');
    await click(saveOf('count'));
    await type(input('greeting'), 'Hello');
    expect(source('greeting')).toBe('Your own');
    await click(saveOf('greeting'));
    expect(input('greeting', '-newest').value).toBe('Theirs');
    expect(find('greeting').value).toBe('Theirs');
  });

  it('a save and a reset that arrived although their answers were lost are said as done', async () => {
    stub.set.mockImplementationOnce(async (sent: SetInput) => {
      await serverSet(sent);
      throw new Error('offline');
    });
    stub.reset.mockImplementationOnce(async (sent: Omit<SetInput, 'value'>) => {
      await serverReset(sent);
      throw new Error('offline');
    });
    await open();
    await type(input('greeting'), 'Welcome');
    await click(saveOf('greeting'));
    expect(note('greeting')).toBe('Saved.');
    expect(refusal('greeting')).toBe('');
    await click(resetOf('greeting'));
    expect(note('greeting')).toBe('The inherited value is in use.');
    expect(input('greeting').value).toBe('Hello');
  });

  it('a lost answer is recognised when the server trimmed the text', async () => {
    stub.set.mockImplementationOnce(async (sent: SetInput) => {
      await serverSet({ ...sent, value: String(sent.value).trim() });
      throw new Error('offline');
    });
    await open();
    await type(input('greeting'), ' Welcome ');
    await click(saveOf('greeting'));
    expect(note('greeting')).toBe('Saved.');
    expect(input('greeting').value).toBe('Welcome');
  });

  it('a save that did not arrive is not said as saved because its trimmed text is in force', async () => {
    stub.set.mockRejectedValue(new Error('offline'));
    await open();
    await type(input('motto'), 'Mine already ');
    await click(saveOf('motto'));
    expect(refusal('motto')).toBe('Not saved. Try again.');
    // Nor because a colleague's value came and went.
    await type(input('greeting'), 'Hello ');
    find('greeting').version = 2;
    await click(saveOf('greeting'));
    expect(refusal('greeting')).toBe('Not saved. Try again.');
  });

  it("a try again after a lost answer and a lost read is no colleague's change", async () => {
    stub.set.mockImplementationOnce(async (sent: SetInput) => {
      await serverSet(sent);
      throw new Error('offline');
    });
    await open();
    await type(input('greeting'), 'Welcome');
    stub.get.mockRejectedValueOnce(new Error('offline'));
    await click(saveOf('greeting'));
    expect(refusal('greeting')).toBe('Not saved. Try again.');
    await click(saveOf('greeting'));
    expect(stub.set).toHaveBeenCalledTimes(2);
    expect(note('greeting')).toBe('Saved.');
    expect(refusal('greeting')).toBe('');
    expect(find('greeting').version).toBe(1);
  });

  it('"Use mine" that failed is not asked for again', async () => {
    await open();
    await type(input('greeting'), 'Mine');
    colleague('greeting', 'Theirs', 5);
    await click(saveOf('greeting'));
    stub.set.mockRejectedValueOnce(new Error('offline'));
    await click(button('Use mine', card('greeting')));
    expect(refusal('greeting')).toBe('Not saved. Try again.');
    await click(saveOf('greeting'));
    expect(stub.set.mock.calls[2]?.[0]).toMatchObject({ value: 'Mine', expectedVersion: 5 });
    expect(find('greeting').value).toBe('Mine');
    expect(note('greeting')).toBe('Saved.');
  });

  it('puts a refused value at its place, until it is changed', async () => {
    stub.set.mockRejectedValue(fail('VALIDATION', { issues: [{ path: 'value', code: 'custom' }] }));
    await open();
    await type(input('greeting'), 'Bad');
    await click(saveOf('greeting'));
    expect(input('greeting').value).toBe('Bad');
    expect(input('greeting').getAttribute('aria-invalid')).toBe('true');
    expect(card('greeting').querySelector('[data-slot="setting-problem"]')?.textContent).toContain(
      'This value is not allowed.',
    );
    expect(note('greeting')).toBe('Not saved. Check the value.');
    expect(accessProblems(host())).toEqual([]);
    await type(input('greeting'), 'Better');
    expect(input('greeting').getAttribute('aria-invalid')).toBeNull();
    expect(note('greeting')).toBe('');
  });

  it('says "not saved" for a refusal without a place and for any other error', async () => {
    stub.set
      .mockRejectedValueOnce(fail('VALIDATION', { issues: [{ path: 'key', code: 'custom' }] }))
      .mockRejectedValueOnce(fail('FORBIDDEN'))
      .mockRejectedValueOnce(fail('BAD_REQUEST', { issues: [{ path: ['key'] }] }))
      .mockRejectedValueOnce(new Error('offline'));
    await open();
    await type(input('greeting'), 'Welcome');
    for (let i = 0; i < 4; i++) {
      await click(saveOf('greeting'));
      expect(refusal('greeting')).toBe('Not saved. Try again.');
      expect(note('greeting')).toBe('');
      expect(input('greeting').value).toBe('Welcome');
    }
  });

  it('puts a refusal inside a value at its entry', async () => {
    shop().rows = [row('kind', 'shell:navigation.desktop', LIST, { value: ['a', 'b'] })];
    stub.set.mockRejectedValue(
      fail('VALIDATION', { issues: [{ path: 'value.1', code: 'too_big' }] }),
    );
    await open();
    const [first, second] = card('kind').querySelectorAll('input');
    await type(second as HTMLInputElement, 'bb');
    await click(saveOf('kind'));
    expect(second?.getAttribute('aria-invalid')).toBe('true');
    expect(first?.getAttribute('aria-invalid')).toBeNull();
    expect(card('kind').textContent).toContain('This is too large or too long.');
  });

  it('says that a value is too large when the contract refuses it', async () => {
    stub.set.mockRejectedValue(
      fail('BAD_REQUEST', { issues: [{ path: ['value'], message: 'a JSON value of at most' }] }),
    );
    await open();
    await type(input('greeting'), 'Long');
    await click(saveOf('greeting'));
    expect(card('greeting').textContent).toContain('This value takes too much space.');
    expect(note('greeting')).toBe('Not saved. Check the value.');
    expect(input('greeting').value).toBe('Long');
  });

  it('unreadable text dropped by a reset does not hold the next save', async () => {
    Object.assign(find('count'), { source: 'tenant', own: true, version: 2 });
    await open();
    await type(input('count'), '1,000');
    expect(saveOf('count').disabled).toBe(true);
    await click(resetOf('count'));
    expect(input('count').value).toBe('7');
    expect(card('count').querySelector('[data-slot="setting-problem"]')).toBeNull();
    await type(input('count'), '12');
    expect(saveOf('count').disabled).toBe(false);
    await click(saveOf('count'));
    // A reset leaves a version behind, which the next value names.
    expect(stub.set.mock.calls[0]?.[0]).toMatchObject({ value: 12, expectedVersion: 3 });
    expect(note('count')).toBe('Saved.');
  });

  it('a stored value that no longer fits is not on screen, and what is typed is what is sent', async () => {
    Object.assign(find('greeting'), { own: true, version: 2, skipped: ['tenant'] });
    await open();
    expect(input('greeting').value).toBe('Hello');
    expect(source('greeting')).toBe('Built in');
    expect(saveOf('greeting').disabled).toBe(true);
    await type(input('greeting'), 'Hello you');
    await click(saveOf('greeting'));
    expect(stub.set.mock.calls[0]?.[0]).toMatchObject({ value: 'Hello you', expectedVersion: 2 });
    expect(card('greeting').textContent).not.toContain('no longer fits');
  });

  it('names a stored value that no longer fits, at its setting', async () => {
    Object.assign(find('greeting'), { own: true, version: 2, skipped: ['tenant'] });
    find('count').skipped = ['preset'];
    find('fixed').skipped = ['tenant'];
    shop().unknownKeys = ['gone.key'];
    await open();
    expect(card('greeting').textContent).toContain('Your stored value no longer fits');
    expect(card('count').textContent).toContain('The value from your plan no longer fits');
    expect(card('motto').textContent).not.toContain('no longer fits');
    // Nothing the reader could save or reset is advised where nothing can be changed.
    expect(card('fixed').textContent).toContain('because this setting is set by us');
    expect(card('fixed').textContent).not.toContain('Save a new value');
    expect(host().textContent).toContain('“gone.key” belongs to no setting');
    expect(resetOf('greeting')).not.toBeNull();
  });

  it('what a save and a reset did stands when no read after them succeeds', async () => {
    Object.assign(find('greeting'), { own: true, version: 2, skipped: ['tenant'] });
    await open();
    stub.get.mockRejectedValue(new Error('no'));
    await type(input('greeting'), 'Welcome');
    await click(saveOf('greeting'));
    expect(card('greeting').textContent).not.toContain('no longer fits');
    await type(input('greeting'), 'Welcome again');
    await click(saveOf('greeting'));
    expect(stub.set.mock.calls[1]?.[0].expectedVersion).toBe(3);
    expect(note('greeting')).toBe('Saved.');
    await click(resetOf('motto'));
    expect(input('motto').value).toBe('Given');
    expect(source('motto')).toBe('From your plan');
    expect(resetOf('motto')).toBeNull();
  });

  it('shows the saved value when the read after the save fails', async () => {
    await open();
    stub.get.mockRejectedValue(new Error('no'));
    await type(input('greeting'), 'Welcome');
    await click(saveOf('greeting'));
    expect(input('greeting').value).toBe('Welcome');
    expect(source('greeting')).toBe('Your own');
    expect(note('greeting')).toBe('Saved.');
    expect(host().textContent).toContain('could not be loaded');
  });

  it('an answer that comes after the page was left is kept and moves nobody', async () => {
    const wait = pending<{ version: number }>();
    stub.set.mockReturnValue(wait.promise);
    await open();
    await type(input('greeting'), 'Welcome');
    await click(saveOf('greeting'));
    leave();
    await act(async () => wait.resolve({ version: 1 }));
    await settle();
    expect(emitted).not.toHaveBeenCalled();
  });

  it('what is typed in one module is not carried into another', async () => {
    keep('other', { rows: seed() });
    const settings = { module: { var: 'page.module' } };
    await draw(block(settings), { module: 'other' });
    await draw(block(settings), { module: 'shell' });
    await type(input('greeting'), 'Welcome');
    // The other module is read already, so its form is drawn at once.
    await draw(block(settings), { module: 'other' });
    expect(host().querySelector('h2')?.textContent).toBe('other');
    expect(input('greeting').value).toBe('Hello');
  });

  it('names a member by id and links to where members are chosen by name', async () => {
    const members = row(
      'navigation.members',
      'shell:navigation.members',
      {
        kind: 'list',
        itemLabelKey: 'shell:navigation.member',
        minItems: 0,
        maxItems: 100,
        unique: 'user',
        item: {
          kind: 'object',
          properties: [
            {
              name: 'user',
              labelKey: 'shell:navigation.member',
              helpKey: 'shell:moduleSettings.memberIdHelp',
              field: TEXT,
            },
          ],
        },
      },
      {
        value: [{ user: 'u-1' }],
        elsewhere: {
          href: '/settings/navigation',
          labelKey: 'shell:moduleSettings.chooseByName',
        },
      },
    );
    shop().rows = [members];
    await open();
    expect(host().textContent).toContain('The member’s id.');
    // The link stands alone in its line, so at phone width it is a control of 44 px.
    const byName = host().querySelector<HTMLElement>('a[href="/settings/navigation"]');
    expect(byName?.className.split(' ')).toEqual(
      expect.arrayContaining(['inline-flex', 'max-md:min-h-11']),
    );
    expect(accessProblems(host())).toEqual([]);
    // It opens in the app, without a new load.
    await click(byName);
    expect(opened).toHaveBeenCalledWith('/settings/navigation');
    // Another module's setting of that name is no choice of the navigation.
    const { elsewhere: _, ...plain } = members;
    keep('other', { rows: [plain] });
    leave();
    await open('other');
    expect(card('navigation.members')).not.toBeNull();
    expect(host().querySelector('a[href="/settings/navigation"]')).toBeNull();
  });

  it('loading: says so while the settings are on their way', async () => {
    stub.get.mockReturnValue(new Promise(() => {}));
    await open();
    expect(host().querySelector('p.text-sm[role="status"]')?.textContent).toBe(
      'Loading module settings…',
    );
  });

  it('empty: a module without settings says so', async () => {
    shop().rows = [];
    await open();
    expect(host().textContent).toContain('This module has no settings.');
  });

  it('error: offers "Try again", which reads again', async () => {
    stub.get.mockRejectedValueOnce(new Error('no'));
    await open();
    await click(button('Try again'));
    expect(card('greeting')).not.toBeNull();
  });

  it.each(['restricted', 'shut'])(
    'read-only (%s): every field is disabled and the reason is said once, by the banner',
    async () => {
      // The access has one word for both stages; the banner is the app's.
      stub.person.readOnly = true;
      await open();
      expect(host().textContent).not.toContain(READ_ONLY);
      expect(host().textContent).not.toContain('Ask an admin');
      for (const element of host().querySelectorAll('input')) expect(element.disabled).toBe(true);
      for (const element of host().querySelectorAll('button')) expect(element.disabled).toBe(true);
      expect(accessProblems(host())).toEqual([]);
    },
  );

  it('keeps what was typed when a save is refused as read-only', async () => {
    stub.set.mockRejectedValue(fail('TENANT_READ_ONLY'));
    await open();
    await type(input('greeting'), 'Welcome');
    stub.person.readOnly = true;
    await click(saveOf('greeting'));
    expect(refusal('greeting')).toBe(READ_ONLY);
    expect(input('greeting').value).toBe('Welcome');
    expect(input('greeting').disabled).toBe(true);
    expect(saveOf('greeting').disabled).toBe(true);
  });

  it('conflict in a workspace that became read-only: theirs can be taken, mine not sent', async () => {
    await open();
    await type(input('greeting'), 'Mine');
    colleague('greeting', 'Theirs', 5);
    await click(saveOf('greeting'));
    stub.person.readOnly = true;
    await redraw();
    expect(button('Use mine', card('greeting')).disabled).toBe(true);
    await click(button('Use theirs', card('greeting')));
    expect(input('greeting').value).toBe('Theirs');
  });

  it('keyboard: type, save and reset, and the focus stays with the setting', async () => {
    await open();
    input('greeting').focus();
    await type(input('greeting'), 'Welcome');
    const save = saveOf('greeting');
    save.focus();
    expect(document.activeElement).toBe(save);
    expect(save.getAttribute('tabindex')).toBeNull();
    // Enter or space on a native button is a click.
    await click(save);
    expect(note('greeting')).toBe('Saved.');
    expect(document.activeElement).toBe(card('greeting').querySelector('h3'));
    resetOf('greeting').focus();
    await click(resetOf('greeting'));
    expect(document.activeElement).toBe(card('greeting').querySelector('h3'));
  });
});

describe('the focus after a press', () => {
  const heading = () => card('greeting').querySelector('h3');

  it('is on the setting when the browser took it from the button that was disabled', async () => {
    stub.set.mockImplementation(async () => {
      (document.activeElement as HTMLElement).blur();
      throw new Error('offline');
    });
    await open();
    await type(input('greeting'), 'Mine');
    saveOf('greeting').focus();
    await click(saveOf('greeting'));
    expect(saveOf('greeting').disabled).toBe(false);
    expect(document.activeElement).toBe(heading());
  });

  it('stays on a button that stands, and follows nobody who left it', async () => {
    stub.set.mockRejectedValue(new Error('offline'));
    await open();
    await type(input('greeting'), 'Mine');
    saveOf('greeting').focus();
    await click(saveOf('greeting'));
    expect(document.activeElement).toBe(saveOf('greeting'));
    saveOf('greeting').blur();
    await redraw();
    expect(document.activeElement).toBe(document.body);
  });
});

describe('what the block is told', () => {
  const keysShown = () =>
    [...host().querySelectorAll<HTMLElement>('[data-setting]')].map((one) => one.dataset.setting);

  it('`keys`: only these and in this order; an unknown one is left out without a word', async () => {
    shop().unknownKeys = ['gone.key'];
    await open('shell', { keys: ['motto', 'no.such', 'gone.key', 'greeting'] });
    expect(keysShown()).toEqual(['motto', 'greeting']);
    expect(host().textContent).not.toMatch(/no\.such|gone\.key/);
    expect(accessProblems(host())).toEqual([]);
  });

  it('`keys`: none named means all, and only unknown ones leave nothing to change', async () => {
    await open('shell', { keys: [] });
    expect(keysShown()).toEqual(['greeting', 'count', 'motto', 'fixed']);
    leave();
    await open('shell', { keys: ['no.such'] });
    expect(host().textContent).toContain('This module has no settings.');
  });

  it('`title` takes the place of the module’s own', async () => {
    await open('shell', { title: { en: 'How it looks' } });
    expect(host().querySelector('h2')?.textContent).toBe('How it looks');
    expect(host().querySelector('section')?.getAttribute('aria-labelledby')).toBe(
      host().querySelector('h2')?.id,
    );
  });

  it('`sources` off: no source and no inherited value, but still what is ours and what is skipped', async () => {
    find('greeting').skipped = ['preset'];
    await open('shell', { sources: false });
    expect(host().querySelector('[data-source], [data-slot="setting-inherited"]')).toBeNull();
    expect(host().textContent).not.toContain('Comes from');
    expect(card('fixed').textContent).toContain('Set by us');
    expect(card('greeting').textContent).toContain('The value from your plan no longer fits');
    expect(resetOf('motto')).not.toBeNull();
  });

  it('a module by a parameter of the page; without a value nothing is asked', async () => {
    await draw(block({ module: { var: 'page.module' } }));
    expect(host().textContent).toBe('');
    expect(stub.get).not.toHaveBeenCalled();
    await draw(block({ module: { var: 'page.module' } }), { module: 'shell' });
    expect(card('greeting')).not.toBeNull();
  });

  it('`params` are bound to the page; while one has no value nothing is asked', async () => {
    const settings = {
      module: { value: 'shell' },
      params: { entity: { var: 'page.entity' }, year: { value: 2026 } },
    };
    await draw(block(settings));
    expect(host().textContent).toBe('');
    expect(stub.get).not.toHaveBeenCalled();
    await draw(block(settings), { entity: 'e1' });
    expect(modules.settings).toHaveBeenLastCalledWith('shell', { entity: 'e1', year: 2026 });
  });

  it('`saved` is emitted after a save and a reset, not after a refusal', async () => {
    await open();
    await type(input('greeting'), 'Welcome');
    await click(saveOf('greeting'));
    expect(emitted.mock.calls).toEqual([['saved', { module: 'shell', key: 'greeting' }]]);
    await click(resetOf('greeting'));
    expect(emitted).toHaveBeenCalledTimes(2);
    stub.set.mockRejectedValue(new Error('offline'));
    await type(input('greeting'), 'Again');
    await click(saveOf('greeting'));
    expect(emitted).toHaveBeenCalledTimes(2);
  });

  it('a refusal stands at its own setting also where one key begins with another', async () => {
    shop().rows = [
      row('rules', 'shell:navigation.desktop', TEXT, { value: 'a' }),
      row('rules.on', 'shell:navigation.mobile', TEXT, { value: 'b' }),
    ];
    stub.set.mockRejectedValue(
      fail('VALIDATION', { issues: [{ path: 'value', code: 'too_big' }] }),
    );
    await open();
    await type(input('rules-on'), 'c');
    await click(saveOf('rules.on'));
    await type(input('rules'), 'd');
    expect(card('rules').textContent).not.toContain('too large');
    expect(card('rules.on').textContent).toContain('This is too large or too long.');
  });

  it('two blocks with the same settings on one page share no id', async () => {
    keep('other', { rows: seed() });
    const settings = (module: string) => ({ module: { value: module } });
    const SECOND = '0190a2c4-0000-7000-8000-0000000000c2';
    await draw([block(settings('shell')), block(settings('other'), SECOND)]);
    const second = host().querySelector(`[data-block-id="${SECOND}"]`) as HTMLElement;
    expect(second.querySelectorAll('[data-setting]')).toHaveLength(4);
    expect(accessProblems(host())).toEqual([]);
    expect(host().querySelectorAll('#module-setting-greeting')).toHaveLength(1);
  });
});

describe('the states of the block', () => {
  it('loading: a skeleton per setting, as many as `keys` names', async () => {
    stub.get.mockReturnValue(new Promise(() => {}));
    await open('shell', { keys: ['motto', 'greeting'] });
    expect(host().querySelectorAll('[data-slot="card"][aria-hidden="true"]')).toHaveLength(2);
    expect(host().querySelector('[data-setting]')).toBeNull();
    expect(accessProblems(host())).toEqual([]);
  });

  it('error: "Try again" takes the focus to the title, a second failure to the new button', async () => {
    stub.get.mockRejectedValueOnce(new Error('no'));
    await open();
    expect(host().querySelector('[role="alert"]')?.textContent).toContain('could not be loaded');
    expect(accessProblems(host())).toEqual([]);
    const again = pending<never>();
    stub.get.mockReturnValueOnce(again.promise);
    button('Try again').focus();
    await click(button('Try again'));
    expect(button('Try again')).toBeUndefined();
    await act(async () => again.reject(new Error('no')));
    await settle();
    expect(document.activeElement).toBe(button('Try again'));
    await click(button('Try again'));
    expect(card('greeting')).not.toBeNull();
    expect(document.activeElement).toBe(host().querySelector('h2'));
  });

  it('no permission, or a module nobody knows: nothing is drawn', async () => {
    stub.person.reads = false;
    await open();
    expect(host().textContent).toBe('');
    leave();
    stub.person.reads = true;
    await open('nothing');
    expect(host().textContent).toBe('');
  });

  it('a module with a page of its own: says so, with the way there', async () => {
    stub.page = '/settings/personal';
    await open();
    expect(host().textContent).toContain('These settings have a page of their own.');
    const link = host().querySelector<HTMLElement>('a[href="/settings/personal"]');
    await click(link);
    expect(opened).toHaveBeenCalledWith('/settings/personal');
    expect(stub.get).not.toHaveBeenCalled();
    expect(accessProblems(host())).toEqual([]);
  });

  it('readable and not editable: the values with "Ask an admin", and no button', async () => {
    stub.person.writes = false;
    await open();
    expect(host().textContent).toContain('Ask an admin');
    expect(input('greeting').value).toBe('Hello');
    for (const element of host().querySelectorAll('input')) expect(element.disabled).toBe(true);
    expect(host().querySelector('button')).toBeNull();
    expect(accessProblems(host())).toEqual([]);
  });

  it('a module that goes at a save: the block says so and stays, and the focus is on its title', async () => {
    stub.set.mockRejectedValue(fail('NOT_FOUND'));
    await open();
    await type(input('greeting'), 'Welcome');
    saveOf('greeting').focus();
    await click(saveOf('greeting'));
    expect(host().querySelector('[data-slot="settings-gone"]')?.textContent).toBe(
      en.shell.moduleSettings.gone,
    );
    expect(host().querySelector('[data-setting]')).toBeNull();
    expect(document.activeElement).toBe(host().querySelector('h2'));
  });

  it('every control is 44 px high on a phone', async () => {
    await open();
    await type(input('greeting'), 'Mine');
    colleague('greeting', 'Theirs', 5);
    await click(saveOf('greeting'));
    for (const one of host().querySelectorAll('button, a[href], input')) {
      expect(one.className.split(' '), one.outerHTML).toContain('max-md:min-h-11');
    }
  });
});

describe('the keyboard alone', () => {
  /** A native button is pressed with Enter or space, which is a click on what has the focus. */
  const pressHere = () => click(document.activeElement as HTMLElement);

  it('reaches each control in the order it is read, and goes through a conflict', async () => {
    await open('shell', { keys: ['greeting', 'motto'] });
    await type(input('greeting'), 'Mine');
    expect(tabStops().map((one) => one.id || one.getAttribute('aria-label'))).toEqual([
      'module-setting-greeting',
      'Save: Desktop',
      'module-setting-motto',
      'Use the inherited value: Members with their own choice',
    ]);
    colleague('greeting', 'Theirs', 5);
    tabStops()[1]?.focus();
    await pressHere();
    const heading = card('greeting').querySelector('h3');
    expect(document.activeElement).toBe(heading);
    const [, mine, theirs] = tabStops(card('greeting'));
    expect([mine?.textContent, theirs?.textContent]).toEqual(['Use mine', 'Use theirs']);
    mine?.focus();
    await pressHere();
    expect(find('greeting').value).toBe('Mine');
    expect(note('greeting')).toBe('Saved.');
    expect(document.activeElement).toBe(heading);
  });
});
