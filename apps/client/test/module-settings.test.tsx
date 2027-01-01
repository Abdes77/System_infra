// `/settings/modules` and `/settings/modules/$module` (TUI08, QU08.12): the list, the one form,
// where each value comes from, save and reset, refusals, the conflict, the read-only stage,
// without the feature, the states and the keyboard. The API is stubbed with a small
// server that keeps versions; the catalog is the real English one.
import { useRouterState } from '@tanstack/react-router';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReadOnlyBanner } from '../src/views/billing/read-only-banner';
import { loadData, ModulePage, ModulesPage } from '../src/views/settings/module-settings/list';
import { NavigationSettingsPage } from '../src/views/settings/navigation';
import { accessProblems, en, i18n, mount, settle } from './plan-page';

const stub = vi.hoisted(() => ({
  me: {
    features: ['core', 'settings.module'] as string[],
    grants: {} as Record<string, boolean>,
    stage: 'ok',
    user: { id: 'u-1' },
  },
  list: vi.fn(),
  get: vi.fn(),
  set: vi.fn(),
  reset: vi.fn(),
  client: null as null | import('@tanstack/react-query').QueryClient,
}));

vi.mock('../src/api', async () => {
  const { QueryClient, queryOptions } = await import('@tanstack/react-query');
  stub.client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return {
    errorCode: (e: unknown) => (e as { code?: string } | null)?.code,
    queryClient: stub.client,
    meQuery: () => queryOptions({ queryKey: ['me'], queryFn: async () => ({ ...stub.me }) }),
    // Read when the device module loads (`src/page-data.ts` imports it).
    configQuery: () => queryOptions({ queryKey: ['config'], queryFn: async () => null }),
    brandingQuery: () => queryOptions({ queryKey: ['branding'], queryFn: async () => null }),
    onAppEvent: () => () => {},
    api: {
      billing: { status: async () => ({}) },
      settings: { module: { list: stub.list, get: stub.get, set: stub.set, reset: stub.reset } },
    },
  };
});

const TEXT = {
  kind: 'text',
  format: 'plain',
  multiline: false,
  minLength: 0,
  maxLength: 200,
};
const NUMBER = { kind: 'number', integer: true, min: 0, max: 5000, step: null, unitKey: null };

const meOf = (
  grants: Record<string, boolean>,
  features = ['core', 'settings.module'],
  stage = 'ok',
) => ({ features, grants, stage, user: { id: 'u-1' } });

type Row = Record<string, unknown> & { key: string };
function row(key: string, labelKey: string, field: unknown, over: Record<string, unknown>): Row {
  const value = over.value;
  return {
    key,
    labelKey,
    helpKey: null,
    field,
    default: value,
    scopes: ['preset', 'tenant'],
    tenantEditable: true,
    source: 'default',
    inherited: { value, source: 'default' },
    tenant: null,
    tenantVersion: null,
    ...over,
  };
}

/** What the server holds. */
let rows: Row[] = [];
let issues: unknown[] = [];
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
    tenant: { value: 'Mine already', version: 3, valid: true },
    tenantVersion: 3,
  }),
  row('fixed', 'shell:navigation.member', TEXT, { value: 'Locked', tenantEditable: false }),
];
const find = (key: string) => rows.find((r) => r.key === key) as Row;
const fail = (code: string, data?: unknown) => Object.assign(new Error(code), { code, data });
/** A colleague stores a value. */
function colleague(key: string, value: unknown, version: number) {
  Object.assign(find(key), {
    value,
    source: 'tenant',
    tenant: { value, version, valid: true },
    tenantVersion: version,
  });
}

type SetInput = { key: string; value: unknown; expectedVersion: number | null };
const serverSet = async ({ key, value, expectedVersion }: SetInput) => {
  if (find(key).tenantVersion !== expectedVersion) throw fail('CONFLICT', { reason: 'version' });
  const version = (expectedVersion ?? 0) + 1;
  colleague(key, value, version);
  return { version, changed: true };
};
const serverReset = async ({ key, expectedVersion }: { key: string; expectedVersion: number }) => {
  const r = find(key);
  if (r.tenantVersion !== expectedVersion) throw fail('CONFLICT', { reason: 'version' });
  const inherited = r.inherited as { value: unknown; source: string };
  Object.assign(r, {
    value: inherited.value,
    source: inherited.source,
    tenant: null,
    tenantVersion: expectedVersion + 1,
  });
  return { removed: true };
};

let page: Awaited<ReturnType<typeof mount>> | undefined;

beforeEach(() => {
  stub.me = meOf({ customize: true });
  rows = seed();
  issues = [];
  stub.list
    .mockReset()
    .mockResolvedValue({ modules: [{ module: 'shell', settings: 4, editable: 3 }] });
  stub.get
    .mockReset()
    .mockImplementation(async () =>
      structuredClone({ module: 'shell', hash: 'h', settings: rows, issues }),
    );
  stub.set.mockReset().mockImplementation(serverSet);
  stub.reset.mockReset().mockImplementation(serverReset);
  stub.client?.clear();
});
afterEach(() => {
  page?.unmount();
  page = undefined;
});

async function open(module?: string) {
  page = await mount(
    module === undefined ? <ModulesPage /> : <ModulePage module={module} />,
    stub.client ?? undefined,
  );
  await settle();
  return page;
}
const form = () => open('shell');

/** The list and the forms by address, as the routes of `router.tsx` draw them. */
function ByAddress({ start }: { start: string }) {
  const path = useRouterState({ select: (s) => s.location.pathname });
  if (path === '/settings/modules') return <ModulesPage />;
  return <ModulePage module={path === '/' ? start : (path.split('/').at(-1) as string)} />;
}

const host = () => page?.host as HTMLElement;
const card = (key: string) => host().querySelector(`[data-setting="${key}"]`) as HTMLElement;
const input = (key: string, suffix = '') =>
  host().querySelector(`#module-setting-${key}${suffix}`) as HTMLInputElement;
const button = (name: string, within: ParentNode = host()) =>
  [...within.querySelectorAll('button')].find(
    (b) => (b.getAttribute('aria-label') ?? b.textContent) === name,
  ) as HTMLButtonElement;
const saveOf = (key: string) =>
  card(key).querySelector('[aria-label^="Save:"]') as HTMLButtonElement;
const resetOf = (key: string) =>
  card(key).querySelector('[aria-label^="Use the inherited value:"]') as HTMLButtonElement;
const note = (key: string) => card(key).querySelector('[data-slot="setting-note"]')?.textContent;
const refusal = (key: string) =>
  card(key).querySelector('[data-slot="setting-refusal"]')?.textContent ?? '';
const source = (key: string) => card(key).querySelector('[data-source]')?.textContent;

async function type(element: HTMLInputElement, text: string) {
  await act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    set?.call(element, text);
    element.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await settle();
}
async function click(element: HTMLElement | undefined) {
  await act(async () => element?.click());
  await settle();
}
/** Opens a select from the keyboard and takes the option of that name. */
async function pick(trigger: HTMLElement, option: string) {
  const enter = async (el: HTMLElement | undefined) => {
    await act(async () => {
      el?.focus();
      el?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
      );
    });
    await settle();
  };
  await enter(trigger);
  await enter(
    [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
      (o) => o.textContent === option,
    ),
  );
}
/** A promise the test ends when it likes. */
function held<T>() {
  let resolve: (value: T) => void = () => {};
  let reject: (error: unknown) => void = () => {};
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

describe('the list of modules', () => {
  it('lists each module with what it is about and a link to its form', async () => {
    await open();
    const item = host().querySelector('[data-module="shell"]');
    expect(item?.querySelector('a')?.getAttribute('href')).toBe('/settings/modules/shell');
    expect(item?.textContent).toContain('Navigation');
    expect(item?.textContent).toContain(en.shell.moduleSettings.modules.shell.about);
    expect(item?.textContent).toContain('Settings: 4. You can change: 3.');
    expect(accessProblems(host())).toEqual([]);
  });

  it('opens without taking the focus, and is linked from the navigation settings', async () => {
    await open();
    expect(document.activeElement).toBe(document.body);
    page?.unmount();
    page = await mount(<NavigationSettingsPage />, stub.client ?? undefined);
    await settle();
    expect(host().querySelector('a[href="/settings/modules"]')?.textContent).toBe(
      en.shell.moduleSettings.all,
    );
  });

  it('a module without words of its own is shown by its name', async () => {
    stub.list.mockResolvedValue({ modules: [{ module: 'zz', settings: 1, editable: 1 }] });
    await open();
    const item = host().querySelector('[data-module="zz"]');
    expect(item?.querySelector('a')?.textContent).toBe('zz');
    expect(item?.textContent).not.toContain('moduleSettings');
  });

  it('a module with a page of its own is not listed, also when it is the only one', async () => {
    const personal = { module: 'personal', settings: 6, editable: 6 };
    stub.list.mockResolvedValue({
      modules: [personal, { module: 'shell', settings: 4, editable: 3 }],
    });
    await open();
    const listed = [...host().querySelectorAll('[data-module]')];
    expect(listed.map((el) => el.getAttribute('data-module'))).toEqual(['shell']);
    expect(host().textContent).not.toContain(en.shell.moduleSettings.modules.personal.title);
    page?.unmount();
    stub.client?.clear();
    stub.list.mockResolvedValue({ modules: [personal] });
    await open();
    expect(host().textContent).toContain('No module has settings yet.');
  });

  it('loading: says so while the list is on its way', async () => {
    stub.list.mockReturnValue(new Promise(() => {}));
    await open();
    expect(host().textContent).toContain('Loading module settings…');
  });

  it('empty: says what will stand here', async () => {
    stub.list.mockResolvedValue({ modules: [] });
    await open();
    expect(host().textContent).toContain('No module has settings yet.');
  });

  it('error: offers "Try again", which reads again and takes the focus to the heading', async () => {
    stub.list.mockRejectedValueOnce(new Error('no'));
    await open();
    expect(host().querySelector('[role="alert"]')?.textContent).toContain('could not be loaded');
    button('Try again').focus();
    await click(button('Try again'));
    expect(host().querySelector('[data-module="shell"]')).not.toBeNull();
    expect(document.activeElement).toBe(host().querySelector('h1'));
  });

  it('error: a second failure takes the focus to the new "Try again", not from elsewhere', async () => {
    stub.list.mockRejectedValue(new Error('no'));
    await open();
    const again = held<unknown>();
    stub.list.mockReturnValue(again.promise);
    button('Try again').focus();
    await click(button('Try again'));
    expect(button('Try again')).toBeUndefined();
    await act(async () => again.reject(new Error('no')));
    await settle();
    expect(document.activeElement).toBe(button('Try again'));
    const wait = held<unknown>();
    stub.list.mockReturnValue(wait.promise);
    await click(button('Try again'));
    const elsewhere = host().querySelector('a') as HTMLElement;
    elsewhere.focus();
    await act(async () => wait.resolve({ modules: [] }));
    await settle();
    expect(host().textContent).toContain('No module has settings yet.');
    expect(document.activeElement).toBe(elsewhere);
  });

  it('no permission: not found, and no call, from the page and from its loader', async () => {
    stub.me = meOf({});
    await open();
    await loadData(stub.me as never, stub.client as never);
    await loadData(stub.me as never, stub.client as never, 'shell');
    expect(host().textContent).toContain('Page not found');
    expect(stub.list).not.toHaveBeenCalled();
    expect(stub.get).not.toHaveBeenCalled();
  });
});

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
    rows = [row('kind', 'shell:navigation.desktop', field, { value: before })];
    await form();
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
    rows = [row('kind', 'shell:navigation.desktop', { kind: 'later' }, { value: 'As it is' })];
    await form();
    expect(at('[data-slot="setting-unknown"]').textContent).toBe('As it is');
    expect(saveOf('kind').disabled).toBe(true);
  });

  it('shows the value as the server tidied it after a save', async () => {
    stub.set.mockImplementation(async (sent: SetInput) =>
      serverSet({ ...sent, value: String(sent.value).trim() }),
    );
    await form();
    await type(input('greeting'), '  Welcome ');
    await click(saveOf('greeting'));
    expect(input('greeting').value).toBe('Welcome');
    expect(saveOf('greeting').disabled).toBe(true);
  });
});

describe('texts of a part of the catalog that is not loaded at the start', () => {
  it('are loaded for the settings on the page, never shown as keys', async () => {
    i18n.removeResourceBundle('en', 'knowledge');
    rows = [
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
    await form();
    expect(card('sends').textContent).toContain(en.knowledge.settings.aiSends);
    expect(card('sends').textContent).toContain(en.knowledge.settings.aiSendsHelp);
    expect(card('sends').textContent).toContain(en.knowledge.settings.aiSendsModes.public);
    expect(card('sends').textContent).not.toContain('settings.aiSends');
  });
});

describe('the form of a module', () => {
  it('names the module and, for a screen reader, the setting of each button', async () => {
    await form();
    expect(host().querySelector('h2')?.textContent).toBe('Navigation');
    expect(saveOf('motto').getAttribute('aria-label')).toBe('Save: Members with their own choice');
  });

  it('takes the whole name of a button from the catalog, not two texts put together', async () => {
    // A copy: the store changes the object it was given.
    const own = { ...en.shell.moduleSettings };
    i18n.addResource('en', 'shell', 'moduleSettings.saveFor', '{{name}} / save');
    i18n.addResource('en', 'shell', 'moduleSettings.resetFor', '{{name}} / reset');
    try {
      await form();
      const names = [...host().querySelectorAll('button')].map((b) => b.getAttribute('aria-label'));
      expect(names).toContain('Members with their own choice / save');
      expect(names.some((name) => name?.endsWith(' / reset'))).toBe(true);
    } finally {
      i18n.addResource('en', 'shell', 'moduleSettings.saveFor', own.saveFor);
      i18n.addResource('en', 'shell', 'moduleSettings.resetFor', own.resetFor);
    }
  });

  it('says where each value comes from, with the inherited one under an own one', async () => {
    await form();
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
    await form();
    expect(card('fixed').textContent).toContain('Set by us');
    expect(card('fixed').textContent).toContain(en.shell.navigation.desktopHelp);
    expect(input('fixed').disabled).toBe(true);
    expect(card('fixed').querySelector('[data-slot="setting-source"] button')).toBeNull();
    expect(saveOf('fixed')).toBeNull();
  });

  it('saves one setting with the version it was read with, then reads again', async () => {
    await form();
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
    await form();
    await type(input('greeting'), 'Bad');
    await click(saveOf('greeting'));
    expect(input('greeting').getAttribute('aria-invalid')).toBe('true');
    const wait = held<{ version: number; changed: boolean }>();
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

  it('a save and a reset read again who is signed in, so the shell follows', async () => {
    await form();
    const reads = () => stub.client?.getQueryState(['me'])?.dataUpdateCount ?? 0;
    const before = reads();
    await type(input('greeting'), 'Welcome');
    await click(saveOf('greeting'));
    expect(reads()).toBe(before + 1);
    await click(resetOf('greeting'));
    expect(reads()).toBe(before + 2);
  });

  it('a value typed and taken back follows what is stored', async () => {
    await form();
    await type(input('greeting'), 'Mine');
    await type(input('greeting'), 'Hello');
    expect(saveOf('greeting').disabled).toBe(true);
    colleague('greeting', 'Theirs', 5);
    await type(input('count'), '8');
    await click(saveOf('count'));
    expect(input('greeting').value).toBe('Theirs');
  });

  it('a typed value that a colleague stored meanwhile has nothing left to save', async () => {
    await form();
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
    await form();
    await type(input('count'), '9000');
    await click(saveOf('count'));
    expect(card('count').textContent).toContain('This is too large or too long.');
    await type(input('count'), '9,000');
    expect(card('count').textContent).not.toContain('This is too large or too long.');
    expect(note('count')).toBe('');
  });

  it('two quick clicks send once', async () => {
    const wait = held<{ version: number; changed: boolean }>();
    stub.set.mockReturnValue(wait.promise);
    await form();
    await type(input('greeting'), 'Welcome');
    const save = saveOf('greeting');
    await act(async () => {
      save.click();
      save.click();
    });
    expect(stub.set).toHaveBeenCalledTimes(1);
  });

  it('goes back to the inherited value, naming the version', async () => {
    await form();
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
    await form();
    await type(input('count'), '1,000');
    await type(input('greeting'), 'Welcome');
    colleague('count', 9, 2);
    await click(saveOf('greeting'));
    expect(input('count').value).toBe('1,000');
    expect(saveOf('count').disabled).toBe(true);
    expect(card('count').textContent).toContain('digits only');
  });

  it("never overwrites a colleague's value that a later read brought in", async () => {
    await form();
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
    await form();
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
    await form();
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
    await form();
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
    await form();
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
    await form();
    colleague('motto', 'Theirs', 4);
    await click(resetOf('motto'));
    expect(input('motto').value).toBe('Theirs');
    expect(refusal('motto')).toContain('Someone else changed this setting');
  });

  it('a reset that lost the race while something was typed offers both values', async () => {
    await form();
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
    await form();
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
    await form();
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
    stub.reset.mockImplementationOnce(async (sent: { key: string; expectedVersion: number }) => {
      await serverReset(sent);
      throw new Error('offline');
    });
    await form();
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
    await form();
    await type(input('greeting'), ' Welcome ');
    await click(saveOf('greeting'));
    expect(note('greeting')).toBe('Saved.');
    expect(input('greeting').value).toBe('Welcome');
  });

  it('a save that did not arrive is not said as saved because its trimmed text is in force', async () => {
    stub.set.mockRejectedValue(new Error('offline'));
    await form();
    await type(input('motto'), 'Mine already ');
    await click(saveOf('motto'));
    expect(refusal('motto')).toBe('Not saved. Try again.');
    // Nor because a colleague's value came and went.
    await type(input('greeting'), 'Hello ');
    find('greeting').tenantVersion = 2;
    await click(saveOf('greeting'));
    expect(refusal('greeting')).toBe('Not saved. Try again.');
  });

  it("a try again after a lost answer and a lost read is no colleague's change", async () => {
    stub.set.mockImplementationOnce(async (sent: SetInput) => {
      await serverSet(sent);
      throw new Error('offline');
    });
    await form();
    await type(input('greeting'), 'Welcome');
    stub.get.mockRejectedValueOnce(new Error('offline'));
    await click(saveOf('greeting'));
    expect(refusal('greeting')).toBe('Not saved. Try again.');
    await click(saveOf('greeting'));
    expect(stub.set).toHaveBeenCalledTimes(2);
    expect(note('greeting')).toBe('Saved.');
    expect(refusal('greeting')).toBe('');
    expect(find('greeting').tenantVersion).toBe(1);
  });

  it('"Use mine" that failed is not asked for again', async () => {
    await form();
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
    await form();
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
    await form();
    await type(input('greeting'), 'Welcome');
    for (let i = 0; i < 4; i++) {
      await click(saveOf('greeting'));
      expect(refusal('greeting')).toBe('Not saved. Try again.');
      expect(note('greeting')).toBe('');
      expect(input('greeting').value).toBe('Welcome');
    }
  });

  it('puts a refusal inside a value at its entry', async () => {
    rows = [row('kind', 'shell:navigation.desktop', LIST, { value: ['a', 'b'] })];
    stub.set.mockRejectedValue(
      fail('VALIDATION', { issues: [{ path: 'value.1', code: 'too_big' }] }),
    );
    await form();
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
    await form();
    await type(input('greeting'), 'Long');
    await click(saveOf('greeting'));
    expect(card('greeting').textContent).toContain('This value takes too much space.');
    expect(note('greeting')).toBe('Not saved. Check the value.');
    expect(input('greeting').value).toBe('Long');
  });

  it('unreadable text dropped by a reset does not hold the next save', async () => {
    Object.assign(find('count'), {
      source: 'tenant',
      tenant: { value: 7, version: 2, valid: true },
      tenantVersion: 2,
    });
    await form();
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
    Object.assign(find('greeting'), {
      tenant: { value: { old: 'shape' }, version: 2, valid: false },
      tenantVersion: 2,
    });
    issues = [
      { layer: 'tenant', key: 'greeting', reason: 'invalid_value', codes: ['invalid_type'] },
    ];
    await form();
    expect(input('greeting').value).toBe('Hello');
    expect(source('greeting')).toBe('Built in');
    issues = [];
    expect(saveOf('greeting').disabled).toBe(true);
    await type(input('greeting'), 'Hello you');
    await click(saveOf('greeting'));
    expect(stub.set.mock.calls[0]?.[0]).toMatchObject({ value: 'Hello you', expectedVersion: 2 });
    expect(card('greeting').textContent).not.toContain('no longer fits');
  });

  it('names a stored value that no longer fits, at its setting', async () => {
    Object.assign(find('greeting'), {
      tenant: { value: 3, version: 2, valid: false },
      tenantVersion: 2,
    });
    issues = [
      { layer: 'tenant', key: 'greeting', reason: 'invalid_value', codes: ['invalid_type'] },
      { layer: 'preset', key: 'count', reason: 'invalid_value', codes: ['too_big'] },
      { layer: 'tenant', key: 'fixed', reason: 'scope_not_allowed', codes: [] },
      { layer: 'tenant', key: 'gone.key', reason: 'unknown_key', codes: [] },
    ];
    await form();
    expect(card('greeting').textContent).toContain('Your stored value no longer fits');
    expect(card('count').textContent).toContain('The value from your plan no longer fits');
    expect(card('motto').textContent).not.toContain('no longer fits');
    // Nothing the reader could save or reset is advised where nothing can be changed.
    expect(card('fixed').textContent).toContain('because this setting is set by us');
    expect(card('fixed').textContent).not.toContain('Save a new value');
    expect(host().textContent).toContain('“gone.key” belongs to no setting');
    expect(resetOf('greeting')).not.toBeNull();
  });

  it('a read asked before a save that answers later brings no old value back', async () => {
    await form();
    const old = held<unknown>();
    const before = structuredClone({ module: 'shell', hash: 'h', settings: rows, issues });
    stub.get.mockReturnValueOnce(old.promise);
    void stub.client?.refetchQueries({ queryKey: ['settings-module', 'shell'] });
    await type(input('greeting'), 'Welcome');
    await click(saveOf('greeting'));
    await act(async () => old.resolve(before));
    await settle();
    expect(input('greeting').value).toBe('Welcome');
  });

  it('what a save and a reset did stands when no read after them succeeds', async () => {
    Object.assign(find('greeting'), {
      tenant: { value: 3, version: 2, valid: false },
      tenantVersion: 2,
    });
    issues = [
      { layer: 'tenant', key: 'greeting', reason: 'invalid_value', codes: ['invalid_type'] },
    ];
    await form();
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
    await form();
    stub.get.mockRejectedValue(new Error('no'));
    await type(input('greeting'), 'Welcome');
    await click(saveOf('greeting'));
    expect(input('greeting').value).toBe('Welcome');
    expect(source('greeting')).toBe('Your own');
    expect(note('greeting')).toBe('Saved.');
    expect(host().textContent).toContain('could not be loaded');
  });

  it('an answer that comes after the page was left is kept and moves nobody', async () => {
    const wait = held<{ version: number; changed: boolean }>();
    stub.set.mockReturnValue(wait.promise);
    await form();
    await type(input('greeting'), 'Welcome');
    await click(saveOf('greeting'));
    const router = page?.router;
    page?.unmount();
    page = undefined;
    await act(async () => wait.reject(fail('NOT_FOUND')));
    await settle();
    expect(router?.state.location.pathname).toBe('/');
  });

  it('an unknown module: the list says so, is read again and takes its place', async () => {
    await stub.client?.prefetchQuery({ queryKey: ['settings-modules'], queryFn: stub.list });
    stub.get.mockRejectedValue(fail('NOT_FOUND'));
    page = await mount(<ByAddress start="nothing" />, stub.client ?? undefined);
    await settle();
    expect(host().querySelector('[data-module="shell"]')).not.toBeNull();
    expect(host().querySelector('[data-slot="modules-gone"]')?.textContent).toBe(
      en.shell.moduleSettings.gone,
    );
    expect(stub.list).toHaveBeenCalledTimes(2);
    expect(page.router.history.length).toBe(1);
  });

  it('what is typed in one module is not carried into another', async () => {
    page = await mount(<ByAddress start="shell" />, stub.client ?? undefined);
    await settle();
    // The other module is read already, so its form is drawn at once.
    await stub.client?.prefetchQuery({
      queryKey: ['settings-module', 'other'],
      queryFn: () => structuredClone({ module: 'other', hash: 'h', settings: rows, issues }),
    });
    await type(input('greeting'), 'Welcome');
    await act(async () => page?.router.history.push('/settings/modules/other'));
    await settle();
    expect(host().querySelector('h2')?.textContent).toBe('other');
    expect(input('greeting').value).toBe('Hello');
  });

  it('an unknown module leads back to the list', async () => {
    stub.get.mockRejectedValue(fail('NOT_FOUND'));
    await open('nothing');
    expect(page?.router.state.location.pathname).toBe('/settings/modules');
    expect(host().textContent).not.toContain('could not be loaded');
  });

  it('a name no module can have, refused by the contract, leads back to the list', async () => {
    stub.get.mockRejectedValue(fail('BAD_REQUEST', { issues: [{ path: ['module'] }] }));
    await open('Not-a-name');
    expect(page?.router.state.location.pathname).toBe('/settings/modules');
    expect(host().textContent).not.toContain('could not be loaded');
  });

  it('a module that is gone at a save leads back to the list', async () => {
    stub.set.mockRejectedValue(fail('NOT_FOUND'));
    await form();
    await type(input('greeting'), 'Welcome');
    await click(saveOf('greeting'));
    expect(page?.router.state.location.pathname).toBe('/settings/modules');
  });

  it('a feature switched off meanwhile takes the page away', async () => {
    stub.set.mockRejectedValue(fail('NOT_FOUND'));
    await form();
    await type(input('greeting'), 'Welcome');
    stub.me = { ...stub.me, features: ['core'] };
    await click(saveOf('greeting'));
    expect(host().textContent).toContain('Page not found');
    expect(host().querySelector('[data-setting]')).toBeNull();
  });

  it('names a member by id and links to where members are chosen by name', async () => {
    rows = [
      row(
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
        { value: [{ user: 'u-1' }] },
      ),
    ];
    await form();
    expect(host().textContent).toContain('The member’s id.');
    // The link stands alone in its line, so at phone width it is a control of 44 px.
    const byName = host().querySelector('a[href="/settings/navigation"]');
    expect(byName?.className.split(' ')).toEqual(
      expect.arrayContaining(['inline-flex', 'max-md:min-h-11']),
    );
    expect(accessProblems(host())).toEqual([]);
    // Another module's setting of that name is no choice of the navigation.
    page?.unmount();
    await open('other');
    expect(card('navigation.members')).not.toBeNull();
    expect(host().querySelector('a[href="/settings/navigation"]')).toBeNull();
  });

  it('loading: says so while the settings are on their way', async () => {
    stub.get.mockReturnValue(new Promise(() => {}));
    await form();
    expect(host().querySelector('p.text-sm[role="status"]')?.textContent).toBe(
      'Loading module settings…',
    );
  });

  it('empty: a module without settings says so', async () => {
    rows = [];
    await form();
    expect(host().textContent).toContain('This module has no settings.');
  });

  it('error: offers "Try again", which reads again', async () => {
    stub.get.mockRejectedValueOnce(new Error('no'));
    await form();
    await click(button('Try again'));
    expect(card('greeting')).not.toBeNull();
  });

  it.each(['restricted', 'shut'])(
    'read-only (%s): every field is disabled and the reason is said once, by the banner',
    async (stage) => {
      stub.me = meOf({ customize: true }, undefined, stage);
      page = await mount(
        <>
          <ReadOnlyBanner shutAt={null} onBillingPage={false} />
          <ModulePage module="shell" />
        </>,
        stub.client ?? undefined,
      );
      await settle();
      expect(host().textContent?.split(en.billing.readOnly.unknownTextNoDate)).toHaveLength(2);
      expect(host().textContent).not.toContain(READ_ONLY);
      for (const element of host().querySelectorAll('input')) expect(element.disabled).toBe(true);
      for (const element of host().querySelectorAll('button')) expect(element.disabled).toBe(true);
      expect(accessProblems(host())).toEqual([]);
    },
  );

  it('keeps what was typed when a save is refused as read-only', async () => {
    stub.set.mockRejectedValue(fail('TENANT_READ_ONLY'));
    await form();
    await type(input('greeting'), 'Welcome');
    stub.me = { ...stub.me, stage: 'restricted' };
    await click(saveOf('greeting'));
    expect(refusal('greeting')).toBe(READ_ONLY);
    expect(input('greeting').value).toBe('Welcome');
    expect(input('greeting').disabled).toBe(true);
    expect(saveOf('greeting').disabled).toBe(true);
  });

  it('follows the app when the page around it has a query client of its own', async () => {
    stub.set.mockRejectedValue(fail('TENANT_READ_ONLY'));
    page = await mount(<ModulePage module="shell" />);
    await settle();
    await type(input('greeting'), 'Welcome');
    stub.me = { ...stub.me, stage: 'restricted' };
    await click(saveOf('greeting'));
    expect(input('greeting').disabled).toBe(true);
  });

  it('conflict in a workspace that became read-only: theirs can be taken, mine not sent', async () => {
    await form();
    await type(input('greeting'), 'Mine');
    colleague('greeting', 'Theirs', 5);
    await click(saveOf('greeting'));
    stub.me = { ...stub.me, stage: 'restricted' };
    await act(async () => stub.client?.invalidateQueries({ queryKey: ['me'] }));
    await settle();
    expect(button('Use mine', card('greeting')).disabled).toBe(true);
    await click(button('Use theirs', card('greeting')));
    expect(input('greeting').value).toBe('Theirs');
  });

  it('keyboard: type, save and reset, and the focus stays with the setting', async () => {
    await form();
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

describe('a module with a page of its own', () => {
  it('its address leads to that page: nothing is drawn or asked, from the page and its loader', async () => {
    const { router } = await open('personal');
    await loadData(stub.me as never, stub.client as never, 'personal');
    expect(router.state.location.pathname).toBe('/settings/personal');
    expect(host().textContent).toBe('');
    for (const call of [stub.list, stub.get, stub.set, stub.reset]) {
      expect(call).not.toHaveBeenCalled();
    }
  });

  it('a name that every object has is a module like any other', async () => {
    stub.get.mockRejectedValue(fail('NOT_FOUND'));
    await open('constructor');
    expect(stub.get).toHaveBeenCalledWith({ module: 'constructor' });
  });
});

describe('without the feature', () => {
  // Who could buy it gets the shell's page of the module in its place: plan-entries.test.tsx.
  it.each([
    ['the list', undefined],
    ['a module', 'shell'],
  ])(
    '%s is not found and calls no module setting, from the page and its loader',
    async (_, module) => {
      stub.me = meOf({ customize: true }, ['core', 'billing.self_service']);
      await open(module);
      await loadData(stub.me as never, stub.client as never, module);
      expect(host().textContent).toContain('Page not found');
      for (const call of [stub.list, stub.get, stub.set, stub.reset]) {
        expect(call).not.toHaveBeenCalled();
      }
    },
  );
});
