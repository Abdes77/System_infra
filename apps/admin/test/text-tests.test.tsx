// The staff page "Tests of texts" (TAB6S09a): the real admin router and query client, rendered at
// `/text-tests`, with a fake staff API (`createORPCClient` of `@orpc/client` returns it).
import { readFileSync } from 'node:fs';
import { act, createElement } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Fn = ReturnType<typeof vi.fn>;
const fake = vi.hoisted(() => ({ api: null as unknown }));
vi.mock('@orpc/client', () => ({ createORPCClient: () => fake.api }));

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as {
  admin: Record<string, unknown>;
};
/** A text of the page's catalog by its dotted key, `{{…}}` filled; a missing key fails the test. */
function tx(key: string, values: Record<string, string | number> = {}): string {
  let node: unknown = en.admin.textTests;
  for (const part of key.split('.')) node = (node as Record<string, unknown> | undefined)?.[part];
  if (typeof node !== 'string') throw new Error(`no catalog text admin.textTests.${key}`);
  return node.replace(/\{\{(\w+)\}\}/g, (all, name: string) => String(values[name] ?? all));
}

const PARTS = ['subject', 'preview', 'heading', 'intro', 'deadline', 'action'];
const keyOf = (mail: string, part: string) => `billingMail.${mail}.${part}`;
const builtIn = (mail: string, part: string) => `The ${part} of ${mail} for {{workspace}}`;

function groupOf(mail: string, texts: Record<string, Record<string, string>> = {}) {
  return {
    key: `mail.${mail}`,
    inUse: {
      ref: Object.keys(texts).length === 0 ? 'builtin' : 'a'.repeat(64),
      content: { group: `mail.${mail}`, texts, builtIn: 'b'.repeat(64) },
    },
    keys: PARTS.map((part) => ({
      key: keyOf(mail, part),
      part,
      builtIn: builtIn(mail, part),
      marks: ['workspace'],
    })),
  };
}

const rowOf = (id: string, state: string, more: Record<string, unknown> = {}) => ({
  scope: 'platform',
  id,
  kind: 'text',
  subject: 'mail.trial_ending',
  name: `Test ${id}`,
  state,
  outcome: null,
  shares: { a: 5000, b: 5000 },
  rev: 3,
  createdAt: '2026-01-02T03:04:05.000Z',
  startedAt: state === 'draft' ? null : '2026-01-03T03:04:05.000Z',
  endedAt: null,
  ...more,
});

const refusal = (code: string, data: unknown) => Object.assign(new Error(code), { code, data });
const conflict = (reason: string) => refusal('CONFLICT', { reason });

interface Api {
  staff: { me: Fn };
  tenants: { list: Fn };
  experiments: {
    list: Fn;
    create: Fn;
    start: Fn;
    stop: Fn;
    texts: { groups: Fn; check: Fn };
  };
}
let api: Api;
const later = <T,>(value: T) => new Promise<T>((done) => setTimeout(() => done(value), 0));

const me = (permissions: string[]) => ({ staffId: 's1', roleKey: 'owner', permissions });
const VERSION = { ref: 'c'.repeat(64), content: { group: 'mail.trial_ending', texts: {} } };

beforeEach(() => {
  api = {
    staff: { me: vi.fn(() => later(me(['experiments.read', 'experiments.manage']))) },
    tenants: { list: vi.fn(() => later({ tenants: [], total: 0, nextCursor: null })) },
    experiments: {
      list: vi.fn(() => later({ rows: [], nextCursor: null })),
      create: vi.fn(() => later({ testId: 't9', rev: 1 })),
      start: vi.fn(() => later({ rev: 4 })),
      stop: vi.fn(() => later({ rev: 4 })),
      texts: {
        groups: vi.fn(() =>
          later({ groups: [groupOf('trial_ending'), groupOf('payment_failed')] }),
        ),
        check: vi.fn(() => later({ faults: [], version: VERSION })),
      },
    },
  };
  fake.api = api;
  vi.stubGlobal('__APP_ENV__', 'test');
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ design: 'default' }))),
  );
});

let mounted: { root: Root; host: HTMLElement } | null = null;
afterEach(async () => {
  if (mounted) {
    const { root, host } = mounted;
    await act(async () => root.unmount());
    host.remove();
    mounted = null;
  }
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

async function settle(n = 8): Promise<void> {
  for (let k = 0; k < n; k++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

async function mountApp(path = '/text-tests') {
  vi.resetModules();
  window.history.replaceState(null, '', path);
  const { I18nextProvider, initI18n } = await import('@erp/i18n');
  const { QueryClientProvider } = await import('@tanstack/react-query');
  const { RouterProvider } = await import('@tanstack/react-router');
  const { createRoot } = await import('react-dom/client');
  const app = await import('../src/api');
  const { router } = await import('../src/router');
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
          { client: app.queryClient },
          createElement(RouterProvider, { router }),
        ),
      ),
    );
  });
  await settle();
  return { host, router };
}

/** Everything on screen, dialogs (portals) included. */
const text = () => document.body.textContent ?? '';
const one = <T extends Element = HTMLElement>(selector: string): T => {
  const found = document.querySelector<T>(selector);
  if (!found) throw new Error(`nothing matches ${selector}`);
  return found;
};
const button = (name: string, within: ParentNode = document.body): HTMLButtonElement => {
  const found = [...within.querySelectorAll('button')].find(
    (b) => (b.getAttribute('aria-label') ?? b.textContent) === name,
  );
  if (!found) throw new Error(`no button "${name}"`);
  return found;
};
const hasButton = (name: string) =>
  [...document.querySelectorAll('button')].some(
    (b) => (b.getAttribute('aria-label') ?? b.textContent) === name,
  );
async function click(element: HTMLElement): Promise<void> {
  await act(async () => {
    element.focus();
    element.click();
  });
  await settle();
}
async function type(element: Element, value: string): Promise<void> {
  const proto = Object.getPrototypeOf(element) as object;
  const set = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  await act(async () => {
    set?.call(element, value);
    element.dispatchEvent(
      new Event(element.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }),
    );
  });
}
const field = (part: string, mail = 'trial_ending') =>
  one<HTMLTextAreaElement>(`[id="text-${keyOf(mail, part)}"]`);
const save = () => button(tx('form.save'));
const openForm = async () => {
  await click(button(tx('new')));
};
const alerts = () => [...document.querySelectorAll('[role="alert"]')].map((e) => e.textContent);

describe('the list', () => {
  it('shows the page once its data is there, asked once', async () => {
    let open: (value: unknown) => void = () => {};
    api.experiments.list.mockImplementation(() => new Promise((resolve) => (open = resolve)));
    const app = await mountApp('/tenants');
    await act(async () => app.router.history.push('/text-tests'));
    await settle();
    expect(app.router.state.resolvedLocation?.pathname).toBe('/tenants');
    await act(async () => open({ rows: [], nextCursor: null }));
    await settle();
    expect(app.router.state.resolvedLocation?.pathname).toBe('/text-tests');
    expect(text()).toContain(tx('empty'));
    expect(api.experiments.list.mock.calls).toEqual([[{ kind: 'text' }]]);
    expect(one('a[href="/text-tests"]').textContent).toBe(tx('nav'));
  });

  it('is empty with one sentence and the button for a new test', async () => {
    await mountApp();
    expect(one('[data-slot="empty-state"]').textContent).toBe(tx('empty') + tx('new'));
  });

  it('shows name, mail, state, start, end with outcome, and more with the cursor', async () => {
    api.experiments.list.mockImplementation((input: { cursor?: string }) =>
      later(
        input.cursor
          ? { rows: [rowOf('2', 'draft', { subject: 'mail.payment_failed' })], nextCursor: null }
          : {
              rows: [
                rowOf('1', 'ended', {
                  outcome: 'no_difference',
                  endedAt: '2026-02-04T00:00:00.000Z',
                }),
              ],
              nextCursor: 'next',
            },
      ),
    );
    await mountApp();
    const first = one('[data-test="1"]').textContent;
    expect(first).toContain('Test 1');
    expect(first).toContain(tx('groups.mail.trial_ending'));
    expect(first).toContain(tx('state.ended'));
    expect(first).toContain('Jan 3, 2026');
    expect(first).toContain(
      tx('endedWith', { date: 'Feb 4, 2026', outcome: tx('outcome.no_difference') }),
    );
    // An ended test is neither started nor stopped.
    expect(one('[data-test="1"]').querySelector('button')).toBeNull();
    await click(button(tx('more')));
    expect(api.experiments.list).toHaveBeenLastCalledWith({ kind: 'text', cursor: 'next' });
    expect(one('[data-test="2"]').textContent).toContain(tx('groups.mail.payment_failed'));
    expect(one('[data-test="2"]').textContent).toContain(tx('state.draft'));
    expect(document.querySelectorAll('[data-test]')).toHaveLength(2);
    expect(hasButton(tx('more'))).toBe(false);
  });

  it('says that it could not be loaded, and loads on "Try again"', async () => {
    api.experiments.list.mockRejectedValueOnce(refusal('INTERNAL_SERVER_ERROR', null));
    await mountApp();
    expect(alerts()).toEqual([tx('failed')]);
    await click(button(tx('retry')));
    expect(text()).toContain(tx('empty'));
  });

  it('asks nothing without experiments.read, and shows no menu entry', async () => {
    api.staff.me.mockImplementation(() => later(me(['tenants.read'])));
    await mountApp();
    expect(text()).toContain(tx('forbidden'));
    expect(api.experiments.list).not.toHaveBeenCalled();
    expect(api.experiments.texts.groups).not.toHaveBeenCalled();
    expect(document.querySelector('a[href="/text-tests"]')).toBeNull();
  });

  it('says so when the API refuses the read', async () => {
    api.experiments.list.mockRejectedValue(refusal('FORBIDDEN', null));
    await mountApp();
    expect(text()).toContain(tx('forbidden'));
  });

  it('offers no change without experiments.manage', async () => {
    api.staff.me.mockImplementation(() => later(me(['experiments.read'])));
    api.experiments.list.mockImplementation(() =>
      later({ rows: [rowOf('1', 'draft'), rowOf('2', 'running')], nextCursor: null }),
    );
    await mountApp();
    expect(document.querySelectorAll('[data-test]')).toHaveLength(2);
    expect(document.querySelector('[data-slot="text-tests"] button')).toBeNull();
  });
});

describe('a new test', () => {
  it('shows the words in use, the marks and a counter for each of the six parts', async () => {
    await mountApp();
    await openForm();
    expect(document.activeElement?.textContent).toBe(tx('new'));
    for (const part of PARTS) {
      const row = one(`[data-key="${keyOf('trial_ending', part)}"]`);
      expect(row.querySelector('[data-slot="words-now"]')?.textContent).toBe(
        builtIn('trial_ending', part),
      );
      expect(row.textContent).toContain(tx('form.keep', { marks: '{{workspace}}' }));
      expect(row.textContent).toContain(
        tx('form.counter', { n: 0, max: part === 'subject' ? 120 : 600 }),
      );
    }
    await type(field('subject'), 'two\nlines');
    expect(field('subject').value).toBe('two lines');
    expect(text()).toContain(tx('form.counter', { n: 9, max: 120 }));
    await type(one('#text-test-mail'), 'mail.payment_failed');
    expect(field('intro', 'payment_failed').value).toBe('');
  });

  it('shows the words of a mail as text, never as HTML', async () => {
    api.experiments.texts.groups.mockImplementation(() =>
      later({
        groups: [
          groupOf('trial_ending', {
            [keyOf('trial_ending', 'heading')]: { en: '<img src=x> hello' },
          }),
        ],
      }),
    );
    await mountApp();
    await openForm();
    expect(text()).toContain('<img src=x> hello');
    expect(document.querySelector('img[src="x"]')).toBeNull();
  });

  it('waits for the words, and says when they cannot be loaded', async () => {
    let fail: (error: unknown) => void = () => {};
    api.experiments.texts.groups.mockImplementationOnce(
      () => new Promise((_resolve, reject) => (fail = reject)),
    );
    await mountApp();
    await openForm();
    expect(one('[data-slot="new-text-test"] [role="status"]').textContent).toBe('Loading…');
    await act(async () => fail(refusal('INTERNAL_SERVER_ERROR', null)));
    await settle();
    expect(alerts()).toEqual([tx('form.loadFailed')]);
    await click(button(tx('retry')));
    expect(field('subject').value).toBe('');
  });

  it('sends exactly the words to the check and the draft to create', async () => {
    await mountApp();
    await openForm();
    await type(field('subject'), 'Your trial of {{workspace}} is nearly over');
    await click(save());
    expect(api.experiments.texts.check.mock.calls).toEqual([
      [
        {
          group: 'mail.trial_ending',
          texts: {
            [keyOf('trial_ending', 'subject')]: {
              en: 'Your trial of {{workspace}} is nearly over',
            },
          },
        },
      ],
    ]);
    const today = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' }).format(
      new Date(),
    );
    expect(api.experiments.create.mock.calls).toEqual([
      [
        {
          kind: 'text',
          subject: 'mail.trial_ending',
          name: tx('form.defaultName', { mail: tx('groups.mail.trial_ending'), date: today }),
          versions: [groupOf('trial_ending').inUse, VERSION],
          shares: { a: 5000, b: 5000 },
          minDays: 14,
          maxDays: 90,
        },
      ],
    ]);
    expect(document.querySelector('[data-slot="new-text-test"]')).toBeNull();
    expect(document.activeElement?.textContent).toBe(tx('notice.saved'));
    expect(api.experiments.list).toHaveBeenCalledTimes(2);
  });

  it('keeps the other words of a stored version in use when one field is filled', async () => {
    const stored = {
      [keyOf('trial_ending', 'heading')]: { en: 'A stored heading', fr: 'Un titre' },
      [keyOf('trial_ending', 'intro')]: { en: 'A stored first paragraph' },
      [keyOf('trial_ending', 'action')]: { en: 'A stored action' },
    };
    api.experiments.texts.groups.mockImplementation(() =>
      later({ groups: [groupOf('trial_ending', stored)] }),
    );
    await mountApp();
    await openForm();
    expect(text()).toContain('A stored heading');
    await type(field('heading'), '  A new heading  ');
    // The same words as in use count as not filled.
    await type(field('intro'), 'A stored first paragraph');
    await type(one('#text-test-name'), '  My test ');
    await click(save());
    expect(api.experiments.texts.check.mock.calls[0]?.[0]).toEqual({
      group: 'mail.trial_ending',
      texts: { ...stored, [keyOf('trial_ending', 'heading')]: { en: 'A new heading' } },
    });
    expect(api.experiments.create.mock.calls[0]?.[0]).toMatchObject({
      name: 'My test',
      versions: [groupOf('trial_ending', stored).inUse, VERSION],
    });
  });

  it('sends nothing while no field holds other words', async () => {
    await mountApp();
    await openForm();
    expect(save().disabled).toBe(true);
    await type(field('subject'), builtIn('trial_ending', 'subject'));
    await type(field('intro'), '   ');
    expect(save().disabled).toBe(true);
    await act(async () => {
      one('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await settle();
    expect(api.experiments.texts.check).not.toHaveBeenCalled();
    expect(api.experiments.create).not.toHaveBeenCalled();
  });

  const CODES = [
    'text_shape',
    'text_group',
    'text_key',
    'text_english',
    'text_language',
    'text_marks',
    'text_length',
    'text_link',
    'text_address',
    'text_phone',
    'text_money',
    'text_percent',
    'text_characters',
    'text_size',
    'text_ref',
  ];

  it('says each fault at its field and gives the first one the focus', async () => {
    await mountApp();
    await openForm();
    await type(field('heading'), 'A new heading for {{workspace}}');
    for (const code of CODES) {
      api.experiments.texts.check.mockImplementationOnce(() =>
        later({
          faults: [
            { key: keyOf('trial_ending', 'intro'), lang: 'en', code },
            { key: keyOf('trial_ending', 'heading'), lang: 'en', code },
          ],
          version: null,
        }),
      );
      (document.activeElement as HTMLElement | null)?.blur();
      await click(save());
      for (const part of ['heading', 'intro']) {
        const list = one(`[id="text-${keyOf('trial_ending', part)}-faults"]`);
        expect(list.textContent, code).toBe(tx(`faults.${code}`));
        expect(field(part).getAttribute('aria-invalid'), code).toBe('true');
        expect(field(part).getAttribute('aria-describedby'), code).toContain(list.id);
      }
      expect(field('subject').getAttribute('aria-invalid'), code).toBeNull();
      expect(document.activeElement, code).toBe(field('heading'));
    }
    expect(api.experiments.create).not.toHaveBeenCalled();
    expect(field('heading').value).toBe('A new heading for {{workspace}}');
    // Typing in a field takes its own fault away.
    await type(field('heading'), 'Another heading for {{workspace}}');
    expect(field('heading').getAttribute('aria-invalid')).toBeNull();
  });

  it('says a fault of the whole, of another language and of an unknown code', async () => {
    api.experiments.texts.check.mockImplementation(() =>
      later({
        faults: [
          { key: null, lang: null, code: 'text_size' },
          { key: keyOf('trial_ending', 'intro'), lang: 'fr', code: 'text_link' },
          { key: keyOf('trial_ending', 'action'), lang: 'en', code: 'text_new' },
        ],
        version: null,
      }),
    );
    await mountApp();
    await openForm();
    await type(field('heading'), 'A new heading for {{workspace}}');
    await click(save());
    expect(alerts()).toEqual([tx('faults.text_size')]);
    expect(document.activeElement?.getAttribute('role')).toBe('alert');
    expect(one(`[id="text-${keyOf('trial_ending', 'intro')}-faults"]`).textContent).toBe(
      tx('faults.inLanguage', { lang: 'fr', text: tx('faults.text_link') }),
    );
    expect(one(`[id="text-${keyOf('trial_ending', 'action')}-faults"]`).textContent).toBe(
      tx('faults.other', { code: 'text_new' }),
    );
  });

  it('asks for a name, also when the server does', async () => {
    api.experiments.create.mockRejectedValueOnce(
      refusal('VALIDATION', { issues: [{ path: 'name', code: 'length' }] }),
    );
    await mountApp();
    await openForm();
    await type(field('heading'), 'A new heading for {{workspace}}');
    await type(one('#text-test-name'), '  ');
    await click(save());
    expect(api.experiments.texts.check).not.toHaveBeenCalled();
    expect(text()).toContain(tx('form.nameWrong'));
    expect(document.activeElement?.id).toBe('text-test-name');
    await type(one('#text-test-name'), 'A name');
    (document.activeElement as HTMLElement | null)?.blur();
    await click(save());
    expect(text()).toContain(tx('form.nameWrong'));
    expect(document.activeElement?.id).toBe('text-test-name');
  });

  it('refuses a name longer than the server takes', async () => {
    await mountApp();
    await openForm();
    await type(field('heading'), 'A new heading for {{workspace}}');
    await type(one('#text-test-name'), 'x'.repeat(201));
    await click(save());
    expect(api.experiments.texts.check).not.toHaveBeenCalled();
    expect(one('#text-test-name-fault').textContent).toBe(tx('form.nameWrong'));
    await type(one('#text-test-name'), 'x'.repeat(200));
    await click(save());
    expect(api.experiments.create).toHaveBeenCalledTimes(1);
  });

  it('does not say that no mail was tested when the list fails after a save', async () => {
    await mountApp();
    await openForm();
    await type(field('heading'), 'A new heading for {{workspace}}');
    api.experiments.list.mockRejectedValueOnce(refusal('INTERNAL_SERVER_ERROR', null));
    await click(save());
    expect(text()).toContain(tx('notice.saved'));
    expect(alerts()).toEqual([tx('failed')]);
    expect(text()).not.toContain(tx('empty'));
    api.experiments.list.mockImplementation(() =>
      later({ rows: [rowOf('9', 'draft')], nextCursor: null }),
    );
    await click(button(tx('retry')));
    expect(alerts()).toEqual([]);
    expect(document.querySelectorAll('[data-test]')).toHaveLength(1);
  });

  it('keeps what was typed when a call fails, and says why', async () => {
    api.experiments.texts.check.mockRejectedValueOnce(new TypeError('offline'));
    api.experiments.create.mockRejectedValueOnce(
      refusal('VALIDATION', { issues: [{ path: 'kind', code: 'unknown_kind' }] }),
    );
    await mountApp();
    await openForm();
    await type(field('heading'), 'A new heading for {{workspace}}');
    await click(save());
    expect(alerts()).toEqual([tx('refusal.failed')]);
    await click(save());
    expect(alerts()).toEqual([tx('refusal.other', { code: 'unknown_kind' })]);
    expect(document.activeElement?.getAttribute('role')).toBe('alert');
    expect(field('heading').value).toBe('A new heading for {{workspace}}');
  });

  it('gives the focus back to "New test" on cancel', async () => {
    await mountApp();
    await openForm();
    await click(button('Cancel'));
    expect(document.querySelector('[data-slot="new-text-test"]')).toBeNull();
    expect(document.activeElement).toBe(button(tx('new')));
  });
});

describe('start and stop', () => {
  const rows = () =>
    api.experiments.list.mockImplementation(() =>
      later({ rows: [rowOf('1', 'draft'), rowOf('2', 'running')], nextCursor: null }),
    );
  const dialog = () => one('[role="dialog"]');
  const startButton = () => button(tx('start.button', { name: 'Test 1' }));
  const stopButton = () => button(tx('stop.button', { name: 'Test 2' }));

  it('starts a draft after one sentence about what happens', async () => {
    rows();
    await mountApp();
    expect(hasButton(tx('start.button', { name: 'Test 2' }))).toBe(false);
    await click(startButton());
    expect(dialog().textContent).toContain(tx('start.description'));
    await click(button(tx('start.confirm'), dialog()));
    expect(api.experiments.start.mock.calls).toEqual([[{ testId: '1', rev: 3 }]]);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement?.textContent).toBe(tx('notice.started'));
    expect(api.experiments.list).toHaveBeenCalledTimes(2);
  });

  it('stops with a reason of 3 to 500 characters', async () => {
    rows();
    await mountApp();
    await click(stopButton());
    for (const bad of ['', ' ab ', 'x'.repeat(501)]) {
      await type(one('#stop-reason'), bad);
      await click(button(tx('stop.confirm'), dialog()));
      expect(alerts(), bad).toEqual([tx('stop.reasonHelp')]);
      expect(document.activeElement?.id).toBe('stop-reason');
    }
    expect(api.experiments.stop).not.toHaveBeenCalled();
    await type(one('#stop-reason'), '  Wrong mail ');
    await click(button(tx('stop.confirm'), dialog()));
    expect(api.experiments.stop.mock.calls).toEqual([
      [{ testId: '2', rev: 3, reason: 'Wrong mail' }],
    ]);
    expect(document.activeElement?.textContent).toBe(tx('notice.stopped'));
  });

  it('gives the focus back to the button that opened a closed dialog', async () => {
    rows();
    await mountApp();
    for (const opener of [startButton, stopButton]) {
      await click(opener());
      await click(button('Cancel', dialog()));
      expect(document.querySelector('[role="dialog"]')).toBeNull();
      expect(document.activeElement).toBe(opener());
    }
  });

  it.each([
    ['no_guard', 'refusal.no_guard'],
    ['switched_off', 'refusal.switched_off'],
    ['changed_since', 'refusal.changed_since'],
    ['subject_busy', 'refusal.subject_busy'],
    ['text_words_never', 'refusal.text_words_never'],
    ['wrong_state', 'refusal.wrong_state'],
    ['too_many', 'refusal.other'],
  ])('says the refusal %s in words', async (reason, key) => {
    rows();
    api.experiments.start.mockRejectedValue(conflict(reason));
    api.experiments.stop.mockRejectedValue(conflict(reason));
    await mountApp();
    await click(startButton());
    await click(button(tx('start.confirm'), dialog()));
    expect(alerts()).toEqual([tx(key, { code: reason })]);
    expect(hasButton(tx('loadAgain'))).toBe(['changed_since', 'wrong_state'].includes(reason));
    await click(button('Cancel', dialog()));
    await click(stopButton());
    await type(one('#stop-reason'), 'No longer wanted');
    await click(button(tx('stop.confirm'), dialog()));
    expect(alerts()).toEqual([tx(key, { code: reason })]);
  });

  it('loads the list again after changed_since', async () => {
    rows();
    api.experiments.start.mockRejectedValue(conflict('changed_since'));
    await mountApp();
    await click(startButton());
    await click(button(tx('start.confirm'), dialog()));
    await click(button(tx('loadAgain'), dialog()));
    expect(api.experiments.list).toHaveBeenCalledTimes(2);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(startButton());
  });

  it('offers each move only in the states the engine takes it in', async () => {
    const states = ['draft', 'running', 'waits', 'watching', 'ended'];
    api.experiments.list.mockImplementation(() =>
      later({ rows: states.map((state) => rowOf(state, state)), nextCursor: null }),
    );
    await mountApp();
    const offered = (move: string) =>
      states.filter((state) => hasButton(tx(`${move}.button`, { name: `Test ${state}` })));
    // As `nextState` of packages/experiments/src/state.ts says: a draft cannot be stopped.
    expect(offered('start')).toEqual(['draft']);
    expect(offered('stop')).toEqual(['running', 'waits', 'watching']);
  });

  it('keeps the typed reason when the test is loaded again before a stop', async () => {
    rows();
    api.experiments.stop.mockRejectedValueOnce(conflict('changed_since'));
    await mountApp();
    await click(stopButton());
    await type(one('#stop-reason'), 'No longer wanted');
    await click(button(tx('stop.confirm'), dialog()));
    api.experiments.list.mockImplementation(() =>
      later({ rows: [rowOf('1', 'draft'), rowOf('2', 'running', { rev: 8 })], nextCursor: null }),
    );
    await click(button(tx('loadAgain'), dialog()));
    expect(alerts()).toEqual([]);
    expect(one<HTMLTextAreaElement>('#stop-reason').value).toBe('No longer wanted');
    await click(button(tx('stop.confirm'), dialog()));
    expect(api.experiments.stop).toHaveBeenLastCalledWith({
      testId: '2',
      rev: 8,
      reason: 'No longer wanted',
    });
  });

  it('gives the focus to the list when someone else made the move', async () => {
    rows();
    api.experiments.start.mockRejectedValue(conflict('wrong_state'));
    await mountApp();
    await click(startButton());
    await click(button(tx('start.confirm'), dialog()));
    api.experiments.list.mockImplementation(() =>
      later({ rows: [rowOf('1', 'running'), rowOf('2', 'running')], nextCursor: null }),
    );
    await click(button(tx('loadAgain'), dialog()));
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(hasButton(tx('start.button', { name: 'Test 1' }))).toBe(false);
    expect(document.activeElement?.getAttribute('aria-label')).toBe(tx('listLabel'));
  });

  it('stays open while the call is under way, so its refusal is not lost', async () => {
    rows();
    let fail: (error: unknown) => void = () => {};
    api.experiments.start.mockImplementation(
      () => new Promise((_resolve, reject) => (fail = reject)),
    );
    await mountApp();
    await click(startButton());
    await click(button(tx('start.confirm'), dialog()));
    await click(button('Cancel', dialog()));
    await click(button('Close', dialog()));
    await act(async () => fail(conflict('no_guard')));
    await settle();
    expect(alerts()).toEqual([tx('refusal.no_guard')]);
    await click(button('Cancel', dialog()));
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it('says a refused permission and a failed connection', async () => {
    rows();
    api.experiments.start
      .mockRejectedValueOnce(refusal('FORBIDDEN', null))
      .mockRejectedValueOnce(new TypeError('offline'));
    await mountApp();
    await click(startButton());
    await click(button(tx('start.confirm'), dialog()));
    expect(alerts()).toEqual([tx('refusal.forbidden')]);
    await click(button(tx('start.confirm'), dialog()));
    expect(alerts()).toEqual([tx('refusal.failed')]);
  });
});
