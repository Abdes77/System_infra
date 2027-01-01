// `/settings/network` (TUI02S13): every situation, state and refusal of the page, on the real
// client router with the real shell and the real English catalog. The API client is a fake that
// stands in for the server, whose own rules are tested in packages/server; the page shows what it
// answers and works out nothing itself.
import { readFileSync } from 'node:fs';
import { act, createElement } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { compileAppFirst } from './compile-app.ts';
import { withShell } from './shell-of.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Stored = {
  cidrs: string[];
  version: number;
  active: boolean;
  editable: boolean;
  address: string | null;
};

const fake = vi.hoisted(() => ({
  me: null as unknown,
  /** What `signin.networkGet` answers; null: `NOT_FOUND`. */
  stored: null as unknown,
  /** The errors the next calls fail with, by procedure. */
  meError: null as string | null,
  getError: null as string | null,
  setError: null as { code: string; data?: unknown } | null,
  /** Holds `signin.networkGet` or `networkSet` until released. */
  hold: null as Promise<void> | null,
  counts: {} as Record<string, number>,
  sent: [] as Record<string, unknown>[],
}));

/** The fake `api`: `api.<group>.<procedure>(input)`. */
function fakeApi(): unknown {
  const answer = async (name: string, input: unknown): Promise<unknown> => {
    fake.counts[name] = (fake.counts[name] ?? 0) + 1;
    await new Promise((resolve) => setTimeout(resolve, 0));
    const fail = (code: string, data?: unknown): never => {
      throw Object.assign(new Error(code), { code, data });
    };
    switch (name) {
      case 'me.get':
        if (fake.meError) fail(fake.meError);
        return structuredClone(fake.me);
      case 'config.resolved':
        return RESOLVED;
      case 'branding.get':
        return { name: 'Acme', logoUrl: null };
      case 'tenants.mine':
        return [];
      case 'signin.networkGet':
        await fake.hold;
        if (fake.getError) fail(fake.getError);
        if (!fake.stored) fail('NOT_FOUND');
        return structuredClone(fake.stored);
      case 'signin.networkSet': {
        fake.sent.push(structuredClone(input) as Record<string, unknown>);
        await fake.hold;
        if (fake.setError) fail(fake.setError.code, fake.setError.data);
        const { cidrs } = input as { cidrs: string[] };
        return { cidrs, version: cidrs.length > 0 ? 8 : 0 };
      }
      default:
        return fail('NOT_FOUND');
    }
  };
  const call = (name: string): unknown =>
    new Proxy(() => {}, {
      apply: (_target, _self, args) => answer(name, args[0]),
      get: (_, part) =>
        typeof part === 'string' && part !== 'then' ? call(`${name}.${part}`) : undefined,
    });
  return new Proxy(
    {},
    { get: (_, name) => (typeof name === 'string' && name !== 'then' ? call(name) : undefined) },
  );
}

vi.mock('@orpc/client', () => ({ createORPCClient: () => fakeApi() }));
vi.mock('../src/host.ts', async (original) => ({
  ...(await original<typeof import('../src/host.ts')>()),
  isAppHost: () => false,
}));

const RESOLVED = {
  version: 1,
  config: { recordTypes: [], navigation: [], pages: [], roles: [], heldRoleIds: [], grants: {} },
};
const GRANTS = {
  customize: false,
  manageMembers: true,
  'config.edit.pages': false,
  'config.edit.data': false,
  'config.edit.workflows': false,
  'config.edit.roles': false,
  'config.publish': false,
};
const meOf = (over: Record<string, unknown> = {}) =>
  withShell({
    user: { id: 'u1', email: 'a@b.c', name: 'A' },
    tenant: { id: 't1', name: 'Acme', subdomain: 'acme' },
    roles: [],
    grants: GRANTS,
    features: ['core', 'signin.network'],
    permissionsVersion: 1,
    configVersion: 1,
    billingAlert: null,
    locked: false,
    support: null,
    ...over,
  });
const SUPPORT = { staffId: 's1', expiresAt: '2030-01-01T00:00:00.000Z' };

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8'));
const text = en.access.network;

const OFFICE = '203.0.113.0/24';
const HOME = '198.51.100.7/32';
const stored = (over: Partial<Stored> = {}): Stored => ({
  cidrs: [OFFICE, HOME],
  version: 7,
  active: true,
  editable: true,
  address: '203.0.113.7',
  ...over,
});
const none = (over: Partial<Stored> = {}) =>
  stored({ cidrs: [], version: 0, active: false, ...over });

let mounted: { root: Root; host: HTMLElement } | null = null;

async function settle(n = 10): Promise<void> {
  for (let k = 0; k < n; k++) await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
}

async function mount(path = '/settings/network') {
  window.history.replaceState(null, '', path);
  const { I18nextProvider, initI18n } = await import('@erp/i18n');
  const { QueryClientProvider } = await import('@tanstack/react-query');
  const { RouterProvider } = await import('@tanstack/react-router');
  const { createRoot } = await import('react-dom/client');
  const { queryClient } = await import('../src/api.ts');
  const { router } = await import('../src/router.tsx');
  const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  mounted = { root, host };
  await act(async () => {
    root.render(
      createElement(
        I18nextProvider,
        { i18n },
        createElement(
          QueryClientProvider,
          { client: queryClient },
          createElement(RouterProvider, { router }),
        ),
      ),
    );
  });
  await settle();
  return { host, router };
}

const main = () => mounted?.host as HTMLElement;
const said = () => main().textContent ?? '';
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const fields = () => [...main().querySelectorAll<HTMLInputElement>('input[id^="network-range-"]')];
const values = () => fields().map((f) => f.value);
const problem = () => main().querySelector('[data-slot="network-problem"]')?.textContent ?? '';
const status = () =>
  [...main().querySelectorAll('[role="status"]')].map((s) => s.textContent).join('');
const calls = (name: string) => fake.counts[`signin.${name}`] ?? 0;

function button(name: string, within: ParentNode = main()): HTMLButtonElement {
  const found = [...within.querySelectorAll('button')].find(
    (b) => (b.getAttribute('aria-label') ?? b.textContent) === name,
  );
  if (!found) throw new Error(`no button "${name}"`);
  return found;
}
const has = (name: string, within: ParentNode = main()) =>
  [...within.querySelectorAll('button')].some(
    (b) => (b.getAttribute('aria-label') ?? b.textContent) === name,
  );

async function click(element: HTMLElement) {
  element.focus();
  await act(async () => element.click());
  await settle();
}

async function type(field: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto =
    field instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

async function enter(field: HTMLElement) {
  field.focus();
  await act(async () => {
    field.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
    );
  });
  await settle();
}

const save = () => click(button(en.common.save));
const confirm = (name: string) => click(button(name, dialog() as HTMLElement));
const invalid = (code: string, path = 'cidrs') => ({
  code: 'VALIDATION',
  data: { issues: [{ path, code }] },
});

compileAppFirst(() => import('../src/screens/settings.network.tsx'));

beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal('__BUILD_ID__', 'test');
  vi.stubGlobal('__APP_ENV__', 'test');
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('{}')),
  );
  fake.me = meOf();
  fake.stored = stored();
  fake.meError = null;
  fake.getError = null;
  fake.setError = null;
  fake.hold = null;
  fake.counts = {};
  fake.sent = [];
});

afterEach(async () => {
  await act(async () => mounted?.root.unmount());
  mounted?.host.remove();
  mounted = null;
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

describe('who sees the page', () => {
  it('is not found without the right, and neither procedure is called', async () => {
    fake.me = meOf({ grants: { ...GRANTS, manageMembers: false } });
    await mount();
    expect(said()).toContain('Page not found');
    expect([calls('networkGet'), calls('networkSet')]).toEqual([0, 0]);
  });

  it('is not found without the key and without a list', async () => {
    fake.me = meOf({ features: ['core'] });
    fake.stored = null;
    await mount();
    expect(said()).toContain('Page not found');
    expect(calls('networkGet')).toBe(1);
  });

  it('opens by its address for a list kept without the key: text, and only its removal', async () => {
    fake.me = meOf({ features: ['core'] });
    fake.stored = stored({ editable: false });
    await mount();
    expect(said()).toContain(text.kept);
    expect(said()).toContain(OFFICE);
    expect(said()).toContain('203.0.113.7');
    expect(main().querySelectorAll('input, textarea')).toHaveLength(0);
    expect(has(text.add)).toBe(false);
    expect(has(text.addMine)).toBe(false);

    await click(button(text.removeList));
    expect(dialog()?.textContent).toContain(text.ask.empty.text);
    expect(dialog()?.textContent).toContain(text.ask.noNewList);
    await confirm(text.ask.empty.confirm);
    expect(fake.sent).toEqual([{ cidrs: [], version: 7 }]);
    expect(said()).toContain(text.anywhere);
    expect(status()).toContain(text.done.removed);
    expect(has(text.removeList)).toBe(false);
    // The button that was pressed is gone; the focus stays in the page.
    expect(main().contains(document.activeElement)).toBe(true);
  });

  it('keeps the words of the question while its dialog closes', async () => {
    fake.stored = stored({ editable: false });
    await mount();
    // An exit animation, which the test's document has none of, holds the dialog.
    const real = window.getComputedStyle.bind(window);
    const styles = vi.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudo) => {
      // Read when it is asked for, as a browser's styles are.
      return new Proxy(real(element, pseudo), {
        get: (from, name) =>
          name === 'animationName'
            ? (element.getAttribute('data-state') ?? 'none')
            : Reflect.get(from, name, from),
      });
    });
    try {
      await click(button(text.removeList));
      await confirm(en.common.cancel);
      expect(dialog()?.getAttribute('data-state')).toBe('closed');
      expect(dialog()?.textContent).toContain(text.ask.empty.title);
      expect(dialog()?.textContent).not.toContain(text.ask.apply.title);
    } finally {
      styles.mockRestore();
    }
  });
});

describe('loading and failing', () => {
  it('says that it loads, then that it could not, and tries again', async () => {
    let release = () => {};
    fake.hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    fake.getError = 'INTERNAL';
    await mount();
    // The route waits for the data and says so after its usual delay.
    await act(() => new Promise((resolve) => setTimeout(resolve, 1100)));
    expect(said()).toContain(text.loading);
    release();
    fake.hold = null;
    // The loading text stays for the router's shortest time.
    await act(() => new Promise((resolve) => setTimeout(resolve, 600)));
    await settle();
    expect(main().querySelector('[role="alert"]')?.textContent).toContain(text.loadFailed);
    fake.getError = null;
    await click(button(en.common.tryAgain));
    expect(values()).toEqual([OFFICE, HOME]);
  });
});

describe('the list with the key', () => {
  it('warns before the first list applies; Cancel saves nothing', async () => {
    fake.stored = none();
    await mount();
    expect(said()).toContain(text.anywhere);
    expect(said()).toContain(text.hint);
    expect(fields()).toHaveLength(0);
    await click(button(text.addMine));
    expect(values()).toEqual(['203.0.113.7/32']);
    expect(document.activeElement).toBe(fields()[0]);
    // Asked again, the range is not there twice.
    await click(button(text.addMine));
    expect(values()).toEqual(['203.0.113.7/32']);

    await save();
    expect(dialog()?.textContent).toContain(text.ask.apply.text);
    await confirm(en.common.cancel);
    expect(dialog()).toBeNull();
    expect(fake.sent).toEqual([]);

    await save();
    await confirm(text.ask.apply.confirm);
    // Without a list there is no version to send.
    expect(fake.sent).toEqual([{ cidrs: ['203.0.113.7/32'] }]);
    expect(status()).toContain(text.done.saved);
    expect(said()).not.toContain(text.anywhere);
  });

  it('saves an added range at once and warns when one is taken out or changed', async () => {
    await mount();
    await click(button(text.add));
    await type(fields()[2] as HTMLInputElement, ' 192.0.2.0/24 ');
    await click(button(text.add));
    await save();
    expect(dialog()).toBeNull();
    // Only the rows that hold text, and the version that was read.
    expect(fake.sent).toEqual([{ cidrs: [OFFICE, HOME, '192.0.2.0/24'], version: 7 }]);

    await click(button('Remove range 1'));
    await save();
    expect(dialog()?.textContent).toContain(text.ask.apply.text);
    await confirm(text.ask.apply.confirm);
    expect(fake.sent[1]).toEqual({ cidrs: [HOME, '192.0.2.0/24'], version: 8 });

    await type(fields()[0] as HTMLInputElement, '198.51.100.8/32');
    await save();
    expect(dialog()?.textContent).toContain(text.ask.apply.title);
  });

  it('asks before the list is emptied', async () => {
    await mount();
    await click(button('Remove range 2'));
    await click(button('Remove range 1'));
    expect(document.activeElement).toBe(button(text.add));
    await save();
    expect(dialog()?.textContent).toContain(text.ask.empty.text);
    expect(dialog()?.textContent).not.toContain(text.ask.noNewList);
    await confirm(text.ask.empty.confirm);
    expect(fake.sent).toEqual([{ cidrs: [], version: 7 }]);
    expect(said()).toContain(text.anywhere);
    expect(status()).toContain(text.done.removed);
  });

  it('adds a row with Enter in the last one and moves the focus on after a removal', async () => {
    await mount();
    await enter(fields()[0] as HTMLElement);
    expect(document.activeElement).toBe(fields()[1]);
    await enter(fields()[1] as HTMLElement);
    expect(fields()).toHaveLength(3);
    expect(document.activeElement).toBe(fields()[2]);
    await click(button('Remove range 1'));
    expect(document.activeElement).toBe(fields()[0]);
    expect((document.activeElement as HTMLInputElement).value).toBe(HOME);
    expect(fake.sent).toEqual([]);
  });

  it('takes an IPv6 address as a /128', async () => {
    fake.stored = none({ address: '2001:db8::7' });
    await mount();
    await click(button(text.addMine));
    expect(values()).toEqual(['2001:db8::7/128']);
  });

  it('cannot save a list without an address, but can still empty one', async () => {
    fake.stored = stored({ address: null });
    await mount();
    expect(said()).toContain(text.noAddress);
    expect(has(text.addMine)).toBe(false);
    expect(button(en.common.save).disabled).toBe(true);
    await click(button('Remove range 2'));
    await click(button('Remove range 1'));
    expect(button(en.common.save).disabled).toBe(false);
    await save();
    await confirm(text.ask.empty.confirm);
    expect(fake.sent).toEqual([{ cidrs: [], version: 7 }]);
  });

  it('sends 50 ranges and says why the server refused 51', async () => {
    const ranges = Array.from({ length: 50 }, (_, i) => `10.0.${i}.0/24`);
    fake.stored = stored({ cidrs: ranges });
    await mount();
    await save();
    expect((fake.sent[0] as { cidrs: string[] }).cidrs).toHaveLength(50);
    expect(status()).toContain(text.done.saved);

    fake.setError = invalid('too_many_ranges');
    await click(button(text.add));
    await type(fields()[50] as HTMLInputElement, '10.0.50.0/24');
    await save();
    expect((fake.sent[1] as { cidrs: string[] }).cidrs).toHaveLength(51);
    expect(problem()).toContain(text.problem.too_many_ranges);
    expect(fields()).toHaveLength(51);
  });

  it('shows a range that cannot be read at its row, counted among what was sent', async () => {
    await mount();
    await click(button(text.add));
    await click(button(text.add));
    await type(fields()[3] as HTMLInputElement, 'the office');
    fake.setError = invalid('invalid_cidr', 'cidrs.2');
    await save();
    const bad = fields()[3] as HTMLInputElement;
    expect(bad.getAttribute('aria-invalid')).toBe('true');
    const described = (bad.getAttribute('aria-describedby') ?? '').split(' ');
    expect(document.getElementById(described[0] as string)?.textContent).toBe(
      text.problem.invalid_cidr,
    );
    expect(fields().filter((f) => f.getAttribute('aria-invalid'))).toHaveLength(1);
    expect(values()).toEqual([OFFICE, HOME, '', 'the office']);
    await type(bad, '10.0.0.0/8');
    expect(bad.getAttribute('aria-invalid')).toBeNull();
  });

  it.each([
    [
      'would_lock_out',
      invalid('would_lock_out'),
      text.problem.would_lock_out.replace('{{address}}', '203.0.113.7'),
    ],
    ['FORBIDDEN', { code: 'FORBIDDEN' }, text.problem.forbidden],
    ['TENANT_READ_ONLY', { code: 'TENANT_READ_ONLY' }, text.problem.readOnly],
    ['TENANT_LOCKED', { code: 'TENANT_LOCKED' }, text.problem.readOnly],
    ['an unknown code', { code: 'INTERNAL' }, text.problem.failed],
  ])('says why it was refused (%s) and keeps what was typed', async (_name, error, sentence) => {
    await mount();
    await click(button(text.add));
    await type(fields()[2] as HTMLInputElement, '192.0.2.0/24');
    fake.setError = error;
    await save();
    expect(problem()).toContain(sentence);
    expect(values()).toEqual([OFFICE, HOME, '192.0.2.0/24']);
    expect(status()).toBe('');
  });

  it('is not found for whoever lost the right while the page was open', async () => {
    await mount();
    await click(button(text.add));
    await type(fields()[2] as HTMLInputElement, '192.0.2.0/24');
    fake.setError = { code: 'FORBIDDEN' };
    fake.getError = 'FORBIDDEN';
    await save();
    const said = document.querySelector('main')?.textContent ?? '';
    expect(said).toContain(en.shell.notFoundTitle);
    expect(said).not.toContain(text.title);
    expect(said).not.toContain('203.0.113');
  });

  it('says that it saves, and takes no second press meanwhile', async () => {
    await mount();
    let release = () => {};
    fake.hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    await save();
    expect(button(text.saving).getAttribute('aria-disabled')).toBe('true');
    await click(button(text.saving));
    expect(fake.sent).toHaveLength(1);
    release();
    await settle();
    expect(status()).toContain(text.done.saved);
  });

  it('asks before the new list replaces what was typed', async () => {
    await mount();
    await click(button(text.add));
    await type(fields()[2] as HTMLInputElement, '192.0.2.0/24');
    fake.setError = { code: 'CONFLICT', data: { reason: 'version' } };
    await save();
    expect(problem()).toContain(text.problem.conflict);
    fake.stored = stored({ cidrs: ['10.0.0.0/8'], version: 9 });
    await click(button(text.load, main()));
    expect(dialog()?.textContent).toContain(text.ask.discard.text);
    await confirm(en.common.cancel);
    expect(values()).toEqual([OFFICE, HOME, '192.0.2.0/24']);

    await click(button(text.load, main()));
    await confirm(text.ask.discard.confirm);
    expect(values()).toEqual(['10.0.0.0/8']);
    expect(problem()).toBe('');
    expect(status()).toContain(text.done.reloaded);
    expect(main().contains(document.activeElement)).toBe(true);
    fake.setError = null;
    await save();
    expect(fake.sent.at(-1)).toEqual({ cidrs: ['10.0.0.0/8'], version: 9 });
  });

  it('says that the sign-in is too old, and leaves the way on to the window over the page', async () => {
    const { router } = await mount();
    await click(button(text.add));
    await type(fields()[2] as HTMLInputElement, '192.0.2.0/24');
    fake.setError = { code: 'SIGNIN_REQUIRED', data: { reason: 'fresh' } };
    await save();
    expect(problem()).toContain(text.problem.signIn);
    expect(values()).toEqual([OFFICE, HOME, '192.0.2.0/24']);
    // No second way beside the window (sign-in-again.ts): one that signs out throws the rows away.
    expect(main().querySelectorAll('[data-slot="network-problem"] button')).toHaveLength(0);
    expect(fetch).not.toHaveBeenCalledWith('/api/auth/sign-out', expect.anything());
    expect(router.state.location.pathname).toBe('/settings/network');

    // Signed in again in the window: the same press saves what was typed.
    fake.setError = null;
    await save();
    expect(problem()).toBe('');
    expect(fake.sent.at(-1)).toMatchObject({ cidrs: expect.arrayContaining(['192.0.2.0/24']) });
  });

  it('reads the list again when the key went off, what was typed still to be seen', async () => {
    await mount();
    await click(button(text.add));
    await type(fields()[2] as HTMLInputElement, '192.0.2.0/24');
    fake.setError = invalid('editing_locked');
    fake.stored = stored({ editable: false });
    await save();
    expect(problem()).toContain(text.problem.editing_locked);
    expect(main().querySelectorAll('input')).toHaveLength(0);
    expect(main().querySelector('[data-slot="network-typed"]')?.textContent).toContain(
      '192.0.2.0/24',
    );
    expect(has(text.removeList)).toBe(true);
    expect(has(text.add)).toBe(false);
  });
});

describe('a support session', () => {
  beforeEach(() => {
    fake.me = meOf({ support: SUPPORT });
  });
  const reason = () => main().querySelector('textarea') as HTMLTextAreaElement;

  it('can only remove the list, and gives a reason', async () => {
    await mount();
    expect(said()).toContain(OFFICE);
    expect(said()).toContain(text.reasonHint);
    expect(main().querySelectorAll('input')).toHaveLength(0);
    expect(has(text.add)).toBe(false);
    expect(reason().getAttribute('aria-required')).toBe('true');

    for (const [code, sentence] of [
      ['required', text.problem.reason_required],
      ['too_long', text.problem.reason_too_long],
    ] as const) {
      fake.setError = invalid(code, 'reason');
      await click(button(text.removeList));
      await confirm(text.ask.empty.confirm);
      expect(reason().getAttribute('aria-invalid')).toBe('true');
      expect(said()).toContain(sentence);
    }

    // Support has no window to sign in again, so it is not told to.
    fake.setError = { code: 'SIGNIN_REQUIRED', data: { reason: 'fresh' } };
    await click(button(text.removeList));
    await confirm(text.ask.empty.confirm);
    expect(problem()).toBe(text.problem.signInSupport);

    fake.setError = null;
    await type(reason(), 'Asked by the admin');
    await click(button(text.removeList));
    await confirm(text.ask.empty.confirm);
    expect(fake.sent.at(-1)).toEqual({ cidrs: [], version: 7, reason: 'Asked by the admin' });
    expect(status()).toContain(text.done.removed);
  });

  it('has nothing to do without a list', async () => {
    fake.stored = none();
    await mount();
    expect(said()).toContain(text.anywhere);
    expect(main().querySelectorAll('input, textarea')).toHaveLength(0);
    expect(has(text.removeList)).toBe(false);
    expect(has(text.add)).toBe(false);
  });
});

describe('a session outside the networks', () => {
  it.each([
    ['NETWORK_NOT_ALLOWED', text.blocked],
    ['INTERNAL', en.shell.error],
  ])('the error page for %s', async (code, sentence) => {
    fake.meError = code;
    await mount();
    expect(main().querySelector('h1')?.textContent).toBe(sentence);
  });
});
