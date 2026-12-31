// The portal's pages under attack (TUI23S19), with the app's real modules and the server answered here:
// by who wants in (addresses, fragments, what the page is told before anybody signed in), by who wants
// more (what a page, a record or a file of the company holds), and by who comes after somebody else on
// the same device (work that ends late, another tab, a browser that keeps nothing). What needs a real
// browser is `e2e/portal/attacks.spec.ts`; each attack stands in docs/THREAT_MODEL.md, "The portal in the
// browser".
import { readFileSync } from 'node:fs';
import type { BlockNode, ResolvedConfig, ResolvedField, ResolvedPage } from '@erp/config';
import { act } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { keepListeners, TOKEN_A } from './link-support';
import { ANNA, BO, later, portalServer } from './server';
import {
  answer,
  BOOTSTRAP,
  configOf,
  fieldOf,
  hear,
  mountPortal,
  press,
  problemOf,
  refusal,
  SERVER_TEXT,
  settle,
  stubFetch,
  told,
  type,
  unmountPortal,
} from './support';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const id = (n: number) => `0190b7d1-0000-7000-8000-${String(n).padStart(12, '0')}`;
const AN_ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/;
const CREATE = 'rpc/portal/records/create';

/** Runs when it is taken for markup, and turns the text around it when it is taken as it is. */
const MARKUP = '<img src=x onerror="window.hit=1"><script>window.hit=1</script>';
const TURNED = '\u202Egnp.exe\u202C \u2067abc';

const TYPE = id(1);
const DEAL = id(2);
const NAME = id(11);
const OF_DEAL = id(12);
const SITE = id(13);
const STATE = id(14);
const FILES = id(15);
const WHO = id(16);
const TEAM = id(17);
const RECORD = id(21);
const FILE = id(22);
const ALL = id(31);
const FORM = id(32);
const NOT_SHARED = id(33);

const field = (fieldId: string, kind: string, name: string, more: object = {}) =>
  ({
    id: fieldId,
    key: `f${fieldId.slice(-2)}`,
    typeId: TYPE,
    type: kind,
    name: { en: name },
    order: 1,
    readonly: false,
    ...more,
  }) as ResolvedField;
const allowed = { allow: true } as const;
const node = (n: number, kind: string, settings: object, more: object = {}): BlockNode =>
  ({ id: id(n), type: kind, v: kind === 'list' ? 2 : 1, settings, ...more }) as BlockNode;
const page = (pageId: string, root: BlockNode, more: object = {}) =>
  ({
    id: pageId,
    key: `p${pageId.slice(-2)}`,
    title: { en: 'A page' },
    params: [],
    vars: [],
    root,
    ...more,
  }) as ResolvedPage;

const fields = [NAME, OF_DEAL, SITE, STATE, FILES, WHO, TEAM];
const click = (action: object) => ({ on: { click: action } });

/** Each of the nine blocks once, on the page of one record. */
const blocks = (href = 'javascript:window.hit=1'): BlockNode[] => [
  node(41, 'text', { text: { en: `${MARKUP}\n\n[the offer](${href})\n\n${TURNED}` } }),
  node(
    42,
    'button',
    { label: { en: `Go ${MARKUP}` } },
    click({ do: 'openPage', pageId: NOT_SHARED }),
  ),
  node(43, 'figure', { typeId: TYPE, label: { en: MARKUP } }),
  node(44, 'chart', { typeId: TYPE, groupBy: { field: OF_DEAL } }),
  node(45, 'list', {
    typeId: TYPE,
    columns: fields.map((f) => ({ field: f })),
    sort: [],
    pageSize: 10,
    userFilter: false,
  }),
  node(46, 'board', {
    typeId: TYPE,
    columnFieldId: STATE,
    titleFieldId: OF_DEAL,
    cardFieldIds: [NAME, WHO, TEAM],
  }),
  node(47, 'detail', { typeId: TYPE, recordId: { var: 'page.id' }, sections: [{ fields }] }),
  node(48, 'form', {
    typeId: TYPE,
    mode: 'edit',
    recordId: { var: 'page.id' },
    sections: [{ fields }],
  }),
];

const shared = (inTab = blocks()): ResolvedConfig =>
  configOf({
    recordTypes: [
      {
        id: TYPE,
        key: 'ticket',
        name: { en: 'Ticket' },
        pluralName: { en: 'Tickets' },
        storage: 'json',
        labelFieldId: NAME,
        fields: [
          field(NAME, 'text', 'Name'),
          field(OF_DEAL, 'reference', 'Deal', { targetTypeId: DEAL }),
          field(SITE, 'url', 'Site'),
          field(STATE, 'choice', 'State', { options: [{ id: 'open', label: { en: 'Open' } }] }),
          field(FILES, 'attachment', 'Files'),
          field(WHO, 'user', 'Agent'),
          field(TEAM, 'orgUnit', 'Team'),
        ],
        access: { read: allowed, create: allowed, update: allowed, delete: allowed },
      },
    ] as unknown as ResolvedConfig['recordTypes'],
    pages: [
      page(
        ALL,
        node(
          40,
          'tabs',
          { tabs: [{ id: 'all', label: { en: `All ${MARKUP}` } }], variable: 'tab' },
          { slots: { all: inTab } },
        ),
        {
          params: [{ name: 'id', type: 'id', required: true }],
          vars: [{ name: 'tab', type: 'text', default: 'all' }],
        },
      ),
      page(
        FORM,
        node(49, 'form', { typeId: TYPE, mode: 'create', sections: [{ fields: [NAME] }] }),
      ),
    ],
    navigation: [ALL, FORM].map((pageId, n) => ({
      id: id(50 + n),
      key: `m${n}`,
      label: { en: `Menu ${n}` },
      pageId,
      children: [],
    })),
  });

const at = '2030-01-01T00:00:00.000Z';
const ticket = {
  id: RECORD,
  typeId: TYPE,
  ownerId: id(24),
  createdAt: at,
  createdBy: id(24),
  updatedAt: at,
  updatedBy: null,
  version: 3,
  values: {
    [NAME]: `${MARKUP}${TURNED}`,
    [OF_DEAL]: id(23),
    [SITE]: 'javascript:window.hit=1',
    [STATE]: 'open',
    [FILES]: [FILE],
    [WHO]: id(24),
    [TEAM]: id(25),
  },
};

const shown = (): string => document.body.textContent ?? '';
const heading = () => document.querySelector('h1')?.textContent;
const address = (): string => window.location.pathname + window.location.search;
const toasts = () =>
  [...document.querySelectorAll('[data-sonner-toast]')].map((toast) => toast.textContent);
const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
async function until(done: () => boolean): Promise<void> {
  for (let k = 0; k < 200 && !done(); k++) await settle(2);
  if (!done()) throw new Error(`never happened; on the page: ${shown()}`);
}
const pressAnd = async (name: string) => {
  await press(name);
  await settle();
};
const formField = () =>
  document.querySelector<HTMLInputElement>(`[data-slot="form-block"] [data-field="${NAME}"] input`);
const typeInForm = (text: string) =>
  act(async () => {
    const input = formField() as HTMLInputElement;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
async function signInAs(email: string): Promise<void> {
  await type('Email', email);
  await pressAnd('Send code');
  await type('Code', '123456');
  await pressAnd('Sign in');
}

let server: ReturnType<typeof portalServer>;
let dropListeners = () => {};

beforeAll(async () => {
  const drop = keepListeners();
  stubFetch(() => refusal(404, 'NOT_FOUND'));
  const { registry } = await import('../src/registry');
  await Promise.all([import('../src/pages'), ...registry.list().map((block) => block.component())]);
  drop();
  vi.unstubAllGlobals();
}, 120_000);

beforeEach(async () => {
  dropListeners = keepListeners();
  server = portalServer();
  server.cookie = ANNA;
  server.config = () => answer(shared());
  server.data = {
    'records/list': () => answer({ rows: [ticket], nextCursor: null }),
    'records/get': () => answer(ticket),
    'records/labels': () => answer({}),
    'records/computed': () => answer({}),
    'records/totals': () => answer({ groups: [{ key: id(23), values: [3] }], truncated: false }),
    'files/info': () =>
      answer({
        files: [
          { id: FILE, name: `${MARKUP}.pdf`, size: 10, contentType: 'text/html', status: 'clean' },
        ],
      }),
  };
  // The toaster shows again what the test before left there.
  (await import('@erp/ui')).toast.dismiss();
});

afterEach(async () => {
  const text = shown();
  vi.useRealTimers();
  await unmountPortal();
  dropListeners();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.sessionStorage.clear();
  expect(text).not.toContain(SERVER_TEXT);
  expect((window as { hit?: number }).hit).toBeUndefined();
});

describe('an address somebody else wrote', () => {
  it.each([
    ['a sentence', 'your account is shut, call +1 555 0100 to open it'],
    ['two lines', 'anna@alpha.test\r\nBcc: all@alpha.test'],
    ['a control character', 'anna\u0000@alpha.test'],
    ['marks that turn the text', 'anna\u202Etset.ahpla@alpha.test'],
    ['marks nobody sees', 'an\u200Bna@alpha.test'],
    ['letters that look like spaces', 'your\u3164account\u2800is\u115Fshut@alpha.test'],
    ['no address', 'administrator'],
  ])('that holds %s in place of an email address offers nothing of it', async (_what, text) => {
    // Signed in: the page would name the address in a button of its own.
    server.config = () => answer(configOf());
    await mountPortal(`/signin#email=${encodeURIComponent(text)}`);
    expect(address()).toBe('/');
    server.cookie = null;
    await unmountPortal();
    await mountPortal(`/signin?next=//evil.example#email=${encodeURIComponent(text)}`);
    expect(fieldOf('Email').value).toBe('');
    expect(address()).toBe('/signin');
    expect(window.location.hash).toBe('');
  });

  it('with markup and text of the catalog in it is text, in the field, a button and a sentence', async () => {
    const hostile = '<b>$t(portal:signin.title){{email}}</b>@alpha.test';
    await mountPortal(`/signin#email=${encodeURIComponent(hostile)}`);
    await until(() => shown().includes('You are signed in as'));
    expect(shown()).toContain(`Sign out and go on as ${hostile}`);
    expect(document.querySelector('main b')).toBeNull();
    await pressAnd(`Sign out and go on as ${hostile}`);
    expect(fieldOf('Email').value).toBe(hostile);
  });

  it('with a page of somebody else and an invitation leads to the first page', async () => {
    server.cookie = null;
    server.config = () => answer(configOf());
    await mountPortal('/signin?next=//evil.example/#email=anna%40alpha.test');
    await signInAs('anna@alpha.test');
    expect(window.location.origin + address()).toBe(`${window.location.origin}/`);
  });
});

describe('a fragment that is a token and more', () => {
  it.each([
    `/l#${TOKEN_A}&email=anna%40alpha.test`,
    `/l#email=anna%40alpha.test&${TOKEN_A}`,
    `/l?x=1#${TOKEN_A}/../profile`,
    `/l/#${TOKEN_A}#${TOKEN_A}`,
    `/%6C#${TOKEN_A}&more`,
    `/%4c#${TOKEN_A}&more`,
    `/%4C#${TOKEN_A}&more`,
    `${window.location.origin}//l#${TOKEN_A}&more`,
    `${window.location.origin}//signin#${TOKEN_A}`,
    `/signin#${TOKEN_A}`,
    `/#${TOKEN_A}`,
    `/profile#${TOKEN_A}`,
  ])('opens nothing by %s, and leaves the address and the history', async (path) => {
    window.history.replaceState(null, '', '/');
    const asked: (string | null)[] = [];
    server.cookie = null;
    await mountPortal(path);
    await settle();
    asked.push(...server.requests.map((r) => r.path));
    expect(asked).not.toContain('rpc/portal/linkOpen');
    expect(window.location.href).not.toContain(TOKEN_A);
    expect(JSON.stringify(window.history.state)).not.toContain(TOKEN_A);
    expect(document.documentElement.outerHTML).not.toContain(TOKEN_A);
    expect(JSON.stringify({ ...sessionStorage })).not.toContain(TOKEN_A);
  });
});

describe('one person after another', () => {
  it('a change of the first that is refused late says nothing to the second, and does not sign them out', async () => {
    const [save, name] = [later(), later()];
    server.data['records/create'] = save.reply;
    server.save = name.reply;
    const { router, portalApi } = await mountPortal(`/p/${FORM}`);
    await until(() => formField() !== null);
    await typeInForm('Written by Anna');
    await press('Save');
    void portalApi.portal.profileSet({ name: 'Anna the second' }).catch(() => {});
    await until(() => server.count(CREATE) === 1 && server.count('rpc/portal/profileSet') === 1);
    const { signOut } = await import('../src/session');
    await act(async () => void (await signOut()));
    await settle();
    await signInAs('bo@beta.test');
    await act(async () => router.navigate({ to: '/p/$pageId', params: { pageId: FORM } }));
    await until(() => formField() !== null);
    await typeInForm('Written by Bo');

    await act(async () => save.give(refusal(403, 'TENANT_READ_ONLY')));
    await act(async () => name.give(refusal(401, 'UNAUTHENTICATED')));
    await settle();
    expect(address()).toBe(`/p/${FORM}`);
    expect(formField()?.value).toBe('Written by Bo');
    expect(toasts()).toEqual([]);
    expect(document.body.innerHTML).not.toMatch(/Anna/);
    expect(server.count(CREATE)).toBe(1);
  });

  it('a read of the first that waits for its next try is not made in the name of the second', async () => {
    // Bo has nothing to read himself.
    server.config = () => answer(server.cookie === BO ? configOf() : shared());
    vi.useFakeTimers({ shouldAdvanceTime: true });
    server.data['records/labels'] = () => refusal(429, 'RATE_LIMITED', { retryAfterSeconds: 20 });
    await mountPortal(`/p/${ALL}?id=${RECORD}`);
    await until(() => server.count('rpc/portal/records/labels') > 0);
    await pass(5000);
    const { signOut } = await import('../src/session');
    await act(async () => void (await signOut()));
    await settle();
    const asked = server.requests.length;
    await signInAs('bo@beta.test');
    await pass(60_000);
    const after = server.requests.slice(asked).filter(({ path }) => path.includes('/records/'));
    expect(after).toEqual([]);
    expect(document.querySelector('[data-slot="slow-line"]')?.textContent).toBe('');
  });

  it('a session that ends while a form is saved takes the form with it, and leads back to its page', async () => {
    const save = later();
    server.data['records/create'] = save.reply;
    await mountPortal(`/p/${FORM}`);
    await until(() => formField() !== null);
    await typeInForm('Written by Anna');
    await press('Save');
    server.cookie = null;
    await act(async () => save.give(refusal(401, 'UNAUTHENTICATED')));
    await settle();
    expect(address()).toBe(`/signin?next=${encodeURIComponent(`/p/${FORM}`)}`);
    expect(document.body.innerHTML).not.toMatch(/Anna/);
    await signInAs('bo@beta.test');
    await until(() => formField() !== null);
    expect(formField()?.value).toBe('');
    expect(server.count(CREATE)).toBe(1);
  });
});

describe('another tab of the same browser', () => {
  it('draws nothing of who signed out in this one, answered or not, and asks for nobody', async () => {
    await mountPortal(`/p/${ALL}?id=${RECORD}`);
    await until(() => shown().includes('Anna Alpha'));
    const asked = server.requests.length;
    await act(async () => hear('left'));
    await settle();
    expect(address()).toBe('/signin?left=1');
    expect(shown()).toContain('This device may still be signed in');
    expect(document.body.innerHTML).not.toMatch(/Anna|Ticket/);
    expect(server.requests.slice(asked)).toEqual([]);
    server.cookie = null;
    await act(async () => hear('ended'));
    await settle();
    expect(address()).toBe('/signin');
    // It repeats nothing it heard.
    expect(told).toEqual([]);
  });

  it('is told of a sign-out before its answer, of the answer, and of who comes next', async () => {
    server.config = () => answer(configOf());
    const out = later();
    server.signout = out.reply;
    await mountPortal('/profile');
    await press('Sign out');
    expect(told).toEqual(['left']);
    await act(async () => out.fail());
    await settle();
    // Nobody knows whether it ended, so nobody is told that it did.
    expect(told).toEqual(['left']);
    await signInAs('bo@beta.test');
    expect(told).toEqual(['left', 'entered']);
    server.signout = () => Response.json({ ok: true });
    await act(async () => void (await (await import('../src/session')).signOut()));
    expect(told).toEqual(['left', 'entered', 'left', 'ended']);
  });

  it('shows the next person at once, and nothing of the first beside them', async () => {
    server.config = () => answer(configOf());
    await mountPortal('/');
    expect(heading()).toBe('Hello, Anna Alpha');
    server.cookie = BO;
    await act(async () => hear('entered'));
    await settle();
    expect(heading()).toBe('Hello, Bo Beta');
    expect(document.body.innerHTML).not.toMatch(/Anna/);
  });

  it('forgets who was signed in at the page of an invitation for somebody else too', async () => {
    await mountPortal('/signin#email=bo%40beta.test');
    await until(() => shown().includes('You are signed in as anna@alpha.test'));
    server.cookie = null;
    await act(async () => hear('left'));
    await act(async () => hear('ended'));
    await settle();
    expect(document.body.innerHTML).not.toMatch(/anna/i);
    expect(fieldOf('Email').value).toBe('bo@beta.test');
    await signInAs('bo@beta.test');
    expect(document.body.innerHTML).not.toMatch(/anna/i);
  });

  it('no longer offers to sign out once the next person is signed in', async () => {
    server.config = () => answer(configOf());
    await mountPortal('/');
    await act(async () => hear('left'));
    await settle();
    expect(shown()).toContain('This device may still be signed in');
    server.cookie = BO;
    await act(async () => hear('entered'));
    await settle();
    expect(shown()).not.toContain('may still be signed in');
    expect(document.body.innerHTML).not.toMatch(/Anna/);
    expect(server.count('portal/signout')).toBe(0);
    expect(server.cookie).toBe(BO);
  });

  it('with the page of a link in it reads nothing anew', async () => {
    window.sessionStorage.setItem(
      'erp.portal.link',
      JSON.stringify({ token: TOKEN_A, expiresAt: null }),
    );
    await mountPortal('/l');
    await settle();
    const asked = server.requests.length;
    for (const word of ['left', 'ended', 'entered']) await act(async () => hear(word));
    await settle();
    expect(address()).toBe('/l');
    expect(server.requests.slice(asked)).toEqual([]);
  });
});

describe('what the company, its pages and its records hold', () => {
  it('is text in all nine blocks: no markup, no script address, no id', async () => {
    await mountPortal(`/p/${ALL}?id=${RECORD}`);
    await until(
      () =>
        document.querySelectorAll('[data-block-id]').length >= 9 &&
        document.querySelector('[data-slot="record-file"]') !== null,
    );
    await settle();
    expect(document.querySelectorAll('main img, main script')).toHaveLength(0);
    expect(shown()).toContain(MARKUP);
    for (const link of document.querySelectorAll<HTMLAnchorElement>('main a[href]'))
      expect(link.protocol).toMatch(/^(?:https?|mailto|tel):$/);
    const said = [
      ...['aria-label', 'title', 'placeholder', 'alt'].flatMap((name) =>
        [...document.querySelectorAll(`[${name}]`)].map((e) => e.getAttribute(name)),
      ),
      ...[...document.querySelectorAll('input, textarea')].map(
        (e) => (e as HTMLInputElement).value,
      ),
      document.title,
      shown(),
    ].join('\n');
    expect(said).not.toMatch(AN_ID);
  });

  it('leads nowhere by a button to a page that is not shared: its id is all there is of it', async () => {
    await mountPortal(`/p/${ALL}?id=${RECORD}`);
    await until(
      () =>
        document.querySelector(
          '[data-slot="button-block"] button, button[data-slot="button-block"]',
        ) !== null,
    );
    const asked = server.requests.length;
    await act(async () =>
      document
        .querySelector<HTMLElement>(
          '[data-slot="button-block"] button, button[data-slot="button-block"]',
        )
        ?.click(),
    );
    await settle();
    const [there, said] = [address(), document.querySelector('main')?.textContent];
    expect(there).toBe(`/p/${NOT_SHARED}`);
    expect(server.requests.slice(asked)).toEqual([]);
    await unmountPortal();
    await mountPortal(`/p/${id(99)}`);
    await settle();
    expect(document.querySelector('main')?.textContent).toBe(said);
  });

  it.each(['//evil.example', 'https://evil.example', 'javascript:window.hit=1', '../../signin'])(
    'an action to %s stays in the portal',
    async (pageId) => {
      const to = [node(42, 'button', { label: { en: 'Go' } }, click({ do: 'openPage', pageId }))];
      server.config = () => answer(shared(to));
      await mountPortal(`/p/${ALL}?id=${RECORD}`);
      await until(() => shown().includes('Go'));
      await press('Go');
      await settle();
      expect(window.location.origin).toBe(new URL(document.baseURI).origin);
      expect(window.location.pathname).toMatch(/^\/p\//);
    },
  );
});

describe('what the page is told before anybody signed in', () => {
  it('gives no style, address, pack or script of its own', async () => {
    server.cookie = null;
    server.bootstrap = () =>
      Response.json({
        ...BOOTSTRAP,
        name: `Acme ${MARKUP}`,
        title: { en: `Acme ${TURNED} ${MARKUP}`, __proto__: { fr: 'x' } },
        colors: {
          primary: 'red;} body{display:none',
          accent: '#ffffff\n;background:url(https://evil.example)',
        },
        design: '__proto__',
        mode: 'dark" onload="window.hit=1',
        logoUrl: '/api/portal/logo/../../../evil',
      });
    await mountPortal('/signin');
    expect(heading()).toBe('Sign in');
    expect(document.querySelectorAll('img, main script')).toHaveLength(0);
    expect(document.documentElement.outerHTML).not.toMatch(/evil|onload|display:none/);
    expect(document.title).toContain(MARKUP);
    for (const logoUrl of ['//evil.example/x', 'data:image/svg+xml,x', '/api/rpc/portal/me?x']) {
      await unmountPortal();
      server.bootstrap = () => Response.json({ ...BOOTSTRAP, logoUrl });
      await mountPortal('/signin');
      expect(document.querySelector('img')).toBeNull();
    }
  });
});

describe('a browser that keeps nothing', () => {
  it.each(['refuses its storage', 'has a full storage'])(
    'and %s signs in, out and on',
    async (how) => {
      const no = () => {
        throw new DOMException('no', 'QuotaExceededError');
      };
      const names = ['localStorage', 'sessionStorage', 'indexedDB'] as const;
      const before = names.map((name) => Object.getOwnPropertyDescriptor(window, name));
      if (how.startsWith('refuses')) {
        for (const name of names)
          Object.defineProperty(window, name, { configurable: true, get: no });
        expect(() => localStorage).toThrow();
        vi.stubGlobal('BroadcastChannel', no);
      } else vi.spyOn(Storage.prototype, 'setItem').mockImplementation(no);
      server.config = () => answer(configOf());
      try {
        await mountPortal('/profile');
        await pressAnd('Sign out');
        expect(address()).toBe('/signin');
        await signInAs('bo@beta.test');
        expect(heading()).toBe('Hello, Bo Beta');
        expect(document.body.innerHTML).not.toMatch(/Anna/);
      } finally {
        names.forEach((name, n) => {
          const own = before[n];
          if (own) Object.defineProperty(window, name, own);
          else delete (window as unknown as Record<string, unknown>)[name];
        });
      }
    },
  );
});

describe('a company whose data can not be changed, is shut or is moved', () => {
  const MOVING = () => refusal(503, 'TENANT_MOVING');

  it('says so at the sign-in, and keeps the address and the code', async () => {
    server.cookie = null;
    server.start = MOVING;
    await mountPortal('/signin');
    await type('Email', 'anna@alpha.test');
    await pressAnd('Send code');
    const sentence = 'Signing in is not possible for a moment. Try again in a minute.';
    expect(problemOf('Email')).toBe(sentence);
    expect(fieldOf('Email').value).toBe('anna@alpha.test');
    server.start = () => Response.json({ challengeId: 'c' });
    server.verify = MOVING;
    await pressAnd('Send code');
    await type('Code', '123456');
    await pressAnd('Sign in');
    expect(problemOf('Code')).toBe(sentence);
    expect(fieldOf('Code').value).toBe('123456');
  });

  it.each<[string, () => Response, string]>([
    ['moved', MOVING, 'The service is briefly unavailable. Please try again in a minute.'],
    [
      'can only be read',
      () => refusal(403, 'TENANT_READ_ONLY'),
      'Nothing can be changed at the moment. Your change was not saved.',
    ],
  ])(
    'says so when it is %s, and keeps what was typed in the profile and in a form',
    async (_how, refused, sentence) => {
      server.save = refused;
      server.data['records/create'] = refused;
      const { router } = await mountPortal('/profile');
      await type('Name', 'Anna the second');
      await pressAnd('Save');
      await until(() => toasts().includes(sentence));
      expect(problemOf('Name')).toBe('Your name was not saved. Try again in a moment.');
      expect(fieldOf('Name').value).toBe('Anna the second');
      (await import('@erp/ui')).toast.dismiss();
      await act(async () => router.navigate({ to: '/p/$pageId', params: { pageId: FORM } }));
      await until(() => formField() !== null);
      await typeInForm('Typed');
      await press('Save');
      await until(() => shown().includes('The record could not be saved.'));
      await until(() => toasts().includes(sentence));
      expect(formField()?.value).toBe('Typed');
    },
  );
});

describe('the portal in a frame', () => {
  it('is refused by the hosting of every page, which allows no script or style of others', () => {
    const { headers } = JSON.parse(readFileSync('apps/portal/vercel.json', 'utf8')) as {
      headers: { source: string; headers: { key: string; value: string }[] }[];
    };
    const [every] = headers;
    expect(every?.source).toBe('/(.*)');
    const of = (key: string) => every?.headers.find((header) => header.key === key)?.value;
    expect(of('X-Frame-Options')).toBe('DENY');
    expect(of('Referrer-Policy')).toBe('no-referrer');
    expect(of('X-Content-Type-Options')).toBe('nosniff');
    const policy = Object.fromEntries(
      (of('Content-Security-Policy') ?? '').split('; ').map((part) => {
        const [name, ...sources] = part.split(' ');
        return [name, sources.join(' ')];
      }),
    );
    expect(policy).toMatchObject({
      'default-src': "'self'",
      'script-src': "'self'",
      'connect-src': "'self'",
      'frame-ancestors': "'none'",
      'base-uri': "'none'",
      'form-action': "'self'",
      'object-src': "'none'",
    });
    expect(Object.values(policy).join(' ')).not.toMatch(/\*|https?:|unsafe-eval/);
  });
});
