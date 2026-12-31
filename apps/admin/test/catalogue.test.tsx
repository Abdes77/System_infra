// `/catalogue` (track TUI19, QU19.21): the releases and what putting one into use sends and says, the
// changes and their undoing, the removed businesses and the form that takes one out, by the page's
// address against the faked staff API; each of the four writing calls once more on the real client
// with `fetch` faked (board order 160). What the page says holds for every customer at once, so the
// tests compare whole sentences.
import type {
  FinderCatalogueRelease,
  FinderChangeEntry,
  FinderRemovalEntry,
} from '@erp/api-contract-admin';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  checkRemoval,
  doneKeys,
  NOTHING_TYPED,
  type RemovalValues,
} from '../src/routes/catalogue/removal-check';
import { valueWords } from '../src/routes/catalogue/words';
import { validateCatalogueSearch } from '../src/views/care/routes';
import {
  type Answers,
  after,
  button,
  buttonsIn,
  click,
  dialog,
  dialogs,
  endCase,
  field,
  gate,
  i18n,
  loadStaff,
  press,
  refusal,
  refusalAt,
  renderStaff,
  renderStaffOverFetch,
  settle,
  staffApi,
  tabTo,
  tx,
  type,
  until,
} from './care-support';

const fake = vi.hoisted(() => ({ real: false }));
vi.mock('@orpc/client', async (actual) => {
  const mocked = (await import('./care-support')).orpcMock;
  const real = await actual<typeof import('@orpc/client')>();
  return {
    ...real,
    createORPCClient: (...args: Parameters<typeof real.createORPCClient>) =>
      fake.real ? real.createORPCClient(...args) : mocked.createORPCClient(),
  };
});

let page: Awaited<ReturnType<typeof renderStaff>> | null = null;

// Loading the console takes seconds on a cold start; they are not the first case's.
await loadStaff('/catalogue');

afterEach(async () => {
  await endCase();
  page = null;
  fake.real = false;
});

const OWNER = ['advertising.read', 'advertising.manage'];
const READER = ['advertising.read'];

const releaseOf = (
  release: string,
  more: Partial<FinderCatalogueRelease> = {},
): FinderCatalogueRelease => ({
  release,
  source: 'overture',
  state: 'ready',
  content: `content-of-${release}`,
  places: 18_600_000,
  countries: [
    {
      country: 'DE',
      places: 4_200_000,
      withSite: 0,
      withPhone: 3_100_000,
      packedBytes: 412_000_000,
    },
  ],
  importedAt: '2026-12-20T08:00:00.000Z',
  activatedAt: null,
  filesRemoved: false,
  ...more,
});
const ACTIVE = releaseOf('2026-11-18.0', {
  state: 'active',
  places: 17_900_000,
  activatedAt: '2026-11-20T09:00:00.000Z',
});
const READY = releaseOf('2026-12-16.0');
const OLD = releaseOf('2026-10-21.0', { state: 'old', activatedAt: '2026-10-22T09:00:00.000Z' });
const IMPORTING = releaseOf('2026-12-24.0', {
  state: 'importing',
  places: null,
  countries: [],
  importedAt: null,
});
const GONE = releaseOf('2026-09-16.0', {
  state: 'old',
  filesRemoved: true,
  activatedAt: '2026-09-20T09:00:00.000Z',
});
const ALL = [IMPORTING, READY, ACTIVE, OLD, GONE];

const PLACE = '0b9e3c5a-1f2d-4c3b-8a7e-5d6f7a8b9c0d';
const placed = (more: Record<string, unknown> = {}) => ({
  id: 'r1',
  placeId: PLACE,
  source: null,
  recordId: null,
  reason: 'The owner asked',
  ...more,
});
const changeOf = (id: string, more: Partial<FinderChangeEntry> = {}): FinderChangeEntry => ({
  id,
  kind: 'catalogue',
  subject: 'places',
  before: { release: '2026-10-21.0', content: 'c0' },
  after: { release: '2026-11-18.0', content: 'c1' },
  reason: `Reason ${id}`,
  by: 'staff-1',
  at: '2026-12-23T10:00:00.000Z',
  undoOf: null,
  undone: false,
  canUndo: true,
  ...more,
});
const removedOf = (id: string, more: Partial<FinderRemovalEntry> = {}): FinderRemovalEntry => ({
  id,
  placeId: PLACE,
  source: null,
  recordId: null,
  reason: `Reason ${id}`,
  by: 'staff-1',
  at: '2026-12-23T10:00:00.000Z',
  change: `change-of-${id}`,
  ...more,
});

const answersOf = (more: Answers = {}): Answers => ({
  'finder.catalogue.list': { releases: ALL },
  'finder.changes.list': { changes: [changeOf('c1')], next: null },
  'finder.removals.list': { removals: [removedOf('r1')], next: null },
  'staffUsers.list': { users: [{ staffId: 'staff-2', name: 'Grace Hopper' }] },
  ...more,
});

const text = () => page?.host.textContent ?? '';
const one = (selector: string): HTMLElement => {
  const found = document.querySelector<HTMLElement>(selector);
  if (!found) throw new Error(`${selector} is not drawn`);
  return found;
};
const done = () => one('[data-slot="told-done"]').textContent;
const warning = () => one('[data-slot="told-warning"]').textContent;

async function ready() {
  await until(() => expect(page?.host.querySelector('[data-care-page]')).not.toBeNull());
  await settle();
}

async function visit(address: string, answers: Answers = {}, permissions = OWNER) {
  const staff = staffApi(answersOf(answers), permissions);
  page = await renderStaff(address);
  await ready();
  return { ...page, staff };
}

/** Two clicks in one turn, as a fast hand makes them. */
async function twice(el: HTMLElement) {
  await act(async () => {
    el.click();
    el.click();
  });
  await settle();
}

/** happy-dom animates nothing; a browser keeps a closing drawer or dialog on screen for its fade. */
function fading() {
  const drawn = window.getComputedStyle.bind(window);
  return vi.spyOn(window, 'getComputedStyle').mockImplementation(
    (el, pseudo) =>
      new Proxy(drawn(el, pseudo), {
        get: (of, key) =>
          key === 'animationName'
            ? el.getAttribute('data-state') === 'closed'
              ? 'exit'
              : 'enter'
            : Reflect.get(of, key, of),
      }),
  );
}

async function choose(control: Element, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
  await act(async () => {
    setter?.call(control, value);
    control.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await settle();
}

const reasonField = () => field(dialog(), tx('catalogue.reason.label'));
const isDisabled = (name: string) => button(dialog(), name).disabled;

// ---------- the address, the parts, the permissions ----------

describe('the parts of the page', () => {
  it('reads the part and the kind from the address, and takes what it does not know for the releases', () => {
    expect(validateCatalogueSearch({})).toEqual({});
    expect(validateCatalogueSearch({ part: 'releases' })).toEqual({});
    expect(validateCatalogueSearch({ part: 'prices', kind: 'removal' })).toEqual({});
    expect(validateCatalogueSearch({ part: 'removals', kind: 'removal' })).toEqual({
      part: 'removals',
    });
    expect(validateCatalogueSearch({ part: 'changes', kind: 'removal' })).toEqual({
      part: 'changes',
      kind: 'removal',
    });
    expect(validateCatalogueSearch({ part: 'changes', kind: 'price' })).toEqual({
      part: 'changes',
    });
  });

  it('reads each part only when it is open, and goes there by its link', async () => {
    const { host, staff, router } = await visit('/catalogue?part=nonsense');
    const reads = () => [
      staff.count('finder.catalogue.list'),
      staff.count('finder.changes.list'),
      staff.count('finder.removals.list'),
    ];
    expect(reads()).toEqual([1, 0, 0]);
    const link = (part: string) =>
      [...host.querySelectorAll('nav a')].find(
        (a) => a.textContent === tx(`catalogue.parts.${part}`),
      ) as HTMLElement;
    expect(link('releases').getAttribute('aria-current')).toBe('page');
    await click(link('changes'));
    expect(router.state.location.search).toEqual({ part: 'changes' });
    expect(reads()).toEqual([1, 1, 0]);
    await click(link('removals'));
    expect(router.state.location.search).toEqual({ part: 'removals' });
    expect(reads()).toEqual([1, 1, 1]);
    expect(link('removals').getAttribute('aria-current')).toBe('page');
    expect(link('releases').getAttribute('aria-current')).toBeNull();
  });

  it('says that a part loads, that it could not be loaded, and what an empty one is for', async () => {
    for (const [part, name] of [
      ['releases', 'catalogue'],
      ['changes', 'changes'],
      ['removals', 'removals'],
    ] as const) {
      const call = `finder.${name}.list`;
      const nothing = { releases: [], changes: [], removals: [], next: null };
      const held = gate();
      const { staff, host } = await visit(`/catalogue?part=${part}`, {
        [call]: after(held, refusal('INTERNAL_SERVER_ERROR')),
      });
      expect([...host.querySelectorAll('[role="status"]')].map((el) => el.textContent)).toContain(
        tx(`catalogue.${part}.loading`),
      );
      await held.open();
      expect(text()).toContain(tx(`catalogue.${part}.failed`));
      staff.answers[call] = nothing;
      await click(button(host, tx('pageParts.retry')));
      expect(text()).toContain(tx(`catalogue.${part}.empty`));
      expect(text()).toContain(tx(`catalogue.${part}.emptyText`));
      await page?.unmount();
      page = null;
    }
  });

  it('keeps the old answer when the newest could not be read, and says of when it is', async () => {
    for (const part of ['releases', 'changes', 'removals'] as const) {
      const { staff, client, host } = await visit(`/catalogue?part=${part}`);
      const call = `finder.${part === 'releases' ? 'catalogue' : part}.list`;
      const good = staff.answers[call];
      staff.answers[call] = refusal('INTERNAL_SERVER_ERROR');
      await act(async () => {
        await client.invalidateQueries({ queryKey: ['catalogue'] });
      });
      await settle();
      expect(host.querySelectorAll('main li[tabindex="-1"]').length).toBeGreaterThan(0);
      expect(one('[data-slot="stale"]').getAttribute('role')).toBe('alert');
      // Said once: the shared part does not say it beside it.
      expect(document.querySelector('[data-slot="refresh-failed"]')).toBeNull();
      staff.answers[call] = good;
      await click(button(one('[data-slot="stale"]'), tx('pageParts.retry')));
      expect(document.querySelector('[data-slot="stale"]')).toBeNull();
      await page?.unmount();
      page = null;
    }
  });
});

describe('who may do what', () => {
  /** Every button of the page that would write. */
  const writing = () =>
    [...(page?.host.querySelectorAll('main button') ?? [])]
      .map((b) => b.getAttribute('aria-label') ?? b.textContent ?? '')
      .filter((name) => /put|undo|take/i.test(name));

  it('lets advertising.read alone read all three parts, without a button that writes', async () => {
    // The server says `canUndo: false` to a reader.
    const answers = {
      'finder.changes.list': { changes: [changeOf('c1', { canUndo: false })], next: null },
    };
    for (const [part, row] of [
      ['releases', '[data-release="2026-12-16.0"]'],
      ['changes', '[data-change="c1"]'],
      ['removals', '[data-removal="r1"]'],
    ] as const) {
      await visit(`/catalogue?part=${part}`, answers, READER);
      expect(one(row)).not.toBeNull();
      expect(writing()).toEqual([]);
      expect(one('[data-slot="read-only"]').textContent).toBe(
        tx('catalogue.readOnly', { permission: tx('permissions.advertising.manage.label') }),
      );
      await page?.unmount();
      page = null;
    }
    await visit(
      '/catalogue?part=removals',
      { 'finder.removals.list': { removals: [], next: null } },
      READER,
    );
    expect(text()).toContain(tx('catalogue.removals.empty'));
    expect(writing()).toEqual([]);
  });

  it('asks for nothing without advertising.read, and says which permission is missing', async () => {
    const { staff } = await visit('/catalogue', {}, ['tenants.read', 'advertising.manage']);
    expect(text()).toContain(tx('pageParts.notAllowed'));
    expect(one('[data-slot="needs"]').textContent).toBe(
      tx('catalogue.needs', { permission: tx('permissions.advertising.read.label') }),
    );
    for (const call of ['finder.catalogue.list', 'finder.changes.list', 'finder.removals.list']) {
      expect(staff.count(call), call).toBe(0);
    }
    expect(document.querySelector('[data-slot="sidebar"] a[href="/catalogue"]')).toBeNull();
  });

  it('has its menu entry after "Alerts" for advertising.read', async () => {
    await visit('/catalogue', {}, ['fleet.read', ...READER]);
    const hrefs = [...document.querySelectorAll('[data-slot="sidebar"] a[href]')].map((a) =>
      a.getAttribute('href'),
    );
    expect(hrefs.indexOf('/catalogue')).toBe(hrefs.indexOf('/alerts') + 1);
    expect(one('[data-slot="sidebar"] a[href="/catalogue"]').textContent).toBe(tx('catalogue.nav'));
    expect(document.querySelector('[data-slot="needs"]')).toBeNull();
  });
});

// ---------- the releases ----------

const release = (name: string) => one(`[data-release="${name}"]`);
const useButton = (name: string) =>
  button(release(name), tx('catalogue.releases.useNamed', { release: name }));
const confirmUse = () => button(dialog(), tx('catalogue.use.confirm'));

describe('the releases', () => {
  it('shows each state in words, and offers only those that can be put into use', async () => {
    await visit('/catalogue');
    const expected = [
      [IMPORTING, 'importing', 'importing'],
      [READY, 'ready', null],
      [ACTIVE, 'active', 'active'],
      [OLD, 'old', null],
      [GONE, 'old', 'filesRemoved'],
    ] as const;
    for (const [{ release: name }, state, why] of expected) {
      const row = release(name);
      expect(row.textContent).toContain(tx(`catalogue.releases.state.${state}`));
      expect(row.textContent).toContain('Overture Maps');
      expect(row.querySelectorAll('button')).toHaveLength(why === null ? 1 : 0);
      expect(row.querySelector('[data-slot="why-not"]')?.textContent).toBe(
        why === null ? undefined : tx(`catalogue.releases.why.${why}`),
      );
    }
    expect(one('[data-slot="in-use"]').textContent).toBe(
      tx('catalogue.releases.inUse.one', { release: ACTIVE.release }),
    );
    expect(release(ACTIVE.release).textContent).toContain('Nov 20, 2026, 9:00:00 AM');
    expect(release(READY.release).textContent).toContain('Dec 20, 2026, 8:00:00 AM');
    // Null is not "never": the time of an earlier use is not told after another import.
    expect(release(READY.release).textContent).toContain(
      tx('catalogue.releases.notUsed.sinceImport'),
    );
    expect(document.querySelector('[data-slot="cut"]')).toBeNull();
  });

  it('shows a figure that nobody counted as "Not counted", and a counted 0 as 0', async () => {
    const none = { places: null, withSite: null, withPhone: null, packedBytes: null };
    await visit('/catalogue', {
      'finder.catalogue.list': {
        releases: [
          releaseOf('2026-12-16.0', {
            source: 'another',
            places: null,
            countries: [
              { country: 'DE', ...none },
              { country: 'AT', places: 1234, withSite: 0, withPhone: 5, packedBytes: 41_200_000 },
              { country: 'ZZZ', ...none },
            ],
          }),
        ],
      },
    });
    const row = release('2026-12-16.0');
    const cells = (code: string) =>
      [...one(`[data-country="${code}"]`).querySelectorAll('h3, dd')].map((el) => el.textContent);
    const not = tx('catalogue.notCounted');
    expect(cells('DE')).toEqual(['Germany (DE)', not, not, not, not]);
    expect(cells('AT')).toEqual(['Austria (AT)', '1,234', '0', '5', '41.2 MB']);
    expect(cells('ZZZ')[0]).toBe('ZZZ');
    expect(row.querySelector('dd')?.textContent).toBe(not);
    // A source without words is shown as it came.
    expect(row.textContent).toContain('another');
  });

  it('says when no release is in use, and that at most the newest 60 are shown', async () => {
    const many = Array.from({ length: 60 }, (_, i) => releaseOf(`2026-12-16.${i}`));
    const { staff, client } = await visit('/catalogue', {
      'finder.catalogue.list': { releases: many.slice(0, 59) },
    });
    expect(one('[data-slot="in-use"]').textContent).toBe(tx('catalogue.releases.inUse.none'));
    expect(document.querySelector('[data-slot="cut"]')).toBeNull();
    staff.answers['finder.catalogue.list'] = { releases: many };
    await act(async () => {
      await client.invalidateQueries();
    });
    await settle();
    expect(one('[data-slot="cut"]').textContent).toBe(tx('catalogue.releases.cut', { max: 60 }));
    // The one in use may be older than those that are shown.
    expect(one('[data-slot="in-use"]').textContent).toBe(
      tx('catalogue.releases.inUse.unknown', { max: 60 }),
    );
    await click(useButton('2026-12-16.3'));
    expect(dialog().textContent).toContain(tx('catalogue.use.unknown'));
  });
});

describe('putting a release into use', () => {
  const REASON = 'The December release';

  async function ask(answers: Answers = {}, name = READY.release) {
    const seen = await visit('/catalogue', {
      'finder.catalogue.activate': { release: READY.release, previous: ACTIVE.release },
      ...answers,
    });
    await click(useButton(name));
    return seen;
  }

  it('asks with both releases and their places, for every customer, and wants a reason', async () => {
    const { staff } = await ask();
    const shown = dialog().textContent ?? '';
    expect(shown).toContain(tx('catalogue.use.text'));
    expect(shown).toContain('EVERY customer at once');
    const both = [...one('[data-slot="both-releases"]').querySelectorAll('dd')];
    expect(both.map((dd) => dd.textContent)).toEqual([
      tx('catalogue.use.release', { release: ACTIVE.release, places: '17,900,000' }),
      tx('catalogue.use.release', { release: READY.release, places: '18,600,000' }),
    ]);
    const confirm = tx('catalogue.use.confirm');
    expect(isDisabled(confirm)).toBe(true);
    for (const [typed, disabled] of [
      ['  ab  ', true],
      // Two characters for the server, four halves for JavaScript.
      ['😀😀', true],
      ['abc', false],
      ['x'.repeat(500), false],
      ['x'.repeat(501), true],
    ] as const) {
      await type(reasonField(), typed);
      expect(isDisabled(confirm), typed.slice(0, 8)).toBe(disabled);
    }
    expect(staff.count('finder.catalogue.activate')).toBe(0);
  });

  it('sends the content of the row that was shown, says so, and reads the list again', async () => {
    const { staff } = await ask();
    staff.answers['finder.catalogue.list'] = {
      releases: [
        { ...READY, state: 'active', activatedAt: '2026-12-24T10:00:00.000Z' },
        { ...ACTIVE, state: 'old' },
      ],
    };
    await type(reasonField(), `  ${REASON}  `);
    await click(confirmUse());
    expect(staff.inputs('finder.catalogue.activate')).toEqual([
      { release: READY.release, content: READY.content, reason: REASON },
    ]);
    expect(dialogs()).toBe(0);
    expect(done()).toBe(
      tx('catalogue.use.done', { release: READY.release, previous: ACTIVE.release }),
    );
    expect(warning()).toBe('');
    expect(staff.count('finder.catalogue.list')).toBe(2);
    // The button that asked is gone: its row has the focus, not nothing.
    expect(document.activeElement).toBe(release(READY.release));
  });

  it('sends the content the question opened with, although the list changed behind it', async () => {
    const { staff, client } = await ask({
      'finder.catalogue.activate': refusal('CONFLICT', { reason: 'changed_since' }),
    });
    staff.answers['finder.catalogue.list'] = {
      releases: [{ ...READY, content: 'imported-again', places: 5 }, ACTIVE],
    };
    await act(async () => {
      await client.invalidateQueries({ queryKey: ['catalogue'] });
    });
    await settle();
    expect(release(READY.release).textContent).toContain('5');
    expect(dialog().textContent).toContain('18,600,000');
    await type(reasonField(), REASON);
    await click(confirmUse());
    expect(staff.inputs('finder.catalogue.activate')).toEqual([
      { release: READY.release, content: READY.content, reason: REASON },
    ]);
    // Looked at again and pressed again, the new content goes.
    await click(useButton(READY.release));
    expect(dialog().textContent).not.toContain('18,600,000');
    await type(reasonField(), REASON);
    await click(confirmUse());
    expect(staff.inputs('finder.catalogue.activate').at(-1)).toMatchObject({
      content: 'imported-again',
    });
  });

  it('says that nothing changed when it was in use already, and what was before the first one', async () => {
    const { staff } = await ask({
      'finder.catalogue.activate': { release: READY.release, previous: READY.release },
    });
    await type(reasonField(), REASON);
    await click(confirmUse());
    expect(done()).toBe('It was in use already. Nothing changed.');
    staff.answers['finder.catalogue.activate'] = { release: READY.release, previous: null };
    await click(useButton(READY.release));
    // A new question takes the old words away, so that the same ones are read out again.
    expect(done()).toBe('');
    await type(reasonField(), REASON);
    await click(confirmUse());
    expect(done()).toBe(tx('catalogue.use.doneFirst', { release: READY.release }));
  });

  it.each([
    ['changed_since', refusal('CONFLICT', { reason: 'changed_since' })],
    [
      'files_changed',
      refusal('VALIDATION', { issues: [{ path: 'release', code: 'files_changed' }] }),
    ],
    ['not_ready', refusal('VALIDATION', { issues: [{ path: 'release', code: 'not_ready' }] })],
    [
      'invalid_release',
      refusal('VALIDATION', { issues: [{ path: 'release', code: 'invalid_release' }] }),
    ],
    ['not_found', refusal('NOT_FOUND')],
    ['forbidden', refusal('FORBIDDEN')],
  ])(
    'refused with %s: nothing was changed, the list is read again, nothing is sent twice',
    async (code, error) => {
      const { staff } = await ask({ 'finder.catalogue.activate': error });
      await type(reasonField(), REASON);
      await click(confirmUse());
      expect(dialogs()).toBe(0);
      expect(warning()).toBe(tx(`catalogue.use.refused.${code}`));
      expect(warning()).toContain('Nothing was changed');
      expect(done()).toBe('');
      expect(staff.count('finder.catalogue.list')).toBe(2);
      await settle(20);
      expect(staff.count('finder.catalogue.activate')).toBe(1);
      expect(document.activeElement).toBe(useButton(READY.release));
    },
  );

  it('shows an unknown refusal with its code, and does not claim to know without an answer', async () => {
    const { staff } = await ask({
      'finder.catalogue.activate': refusal('CONFLICT', { reason: 'frozen' }),
    });
    await type(reasonField(), REASON);
    await click(confirmUse());
    expect(warning()).toBe(tx('catalogue.refused', { code: 'frozen' }));
    staff.answers['finder.catalogue.activate'] = new TypeError('Failed to fetch');
    await click(useButton(READY.release));
    await type(reasonField(), REASON);
    await click(confirmUse());
    expect(warning()).toBe(tx('catalogue.use.noAnswer', { release: READY.release }));
    expect(warning()).not.toContain('Nothing was changed');
    expect(staff.count('finder.catalogue.activate')).toBe(2);
    expect(staff.count('finder.catalogue.list')).toBe(3);
  });

  it('keeps the question open for a refused reason, which can be corrected and sent', async () => {
    const { staff } = await ask({
      'finder.catalogue.activate': refusal('VALIDATION', {
        issues: [{ path: 'reason', code: 'too_short' }],
      }),
    });
    await type(reasonField(), REASON);
    await click(confirmUse());
    expect(dialog().textContent).toContain(tx('catalogue.reason.too_short'));
    staff.answers['finder.catalogue.activate'] = { release: READY.release, previous: null };
    await click(confirmUse());
    expect(dialogs()).toBe(0);
    expect(staff.count('finder.catalogue.activate')).toBe(2);
  });

  it('sends once for two fast clicks, also while the question fades out', async () => {
    const spy = fading();
    try {
      const held = gate();
      const { staff } = await ask({
        'finder.catalogue.activate': after(held, { release: READY.release, previous: null }),
      });
      await type(reasonField(), REASON);
      await twice(confirmUse());
      expect(staff.count('finder.catalogue.activate')).toBe(1);
      await held.open();
      expect(dialog().dataset.state).toBe('closed');
      await click(confirmUse());
      expect(staff.count('finder.catalogue.activate')).toBe(1);
    } finally {
      spy.mockRestore();
    }
  });
});

// ---------- the changes ----------

const change = (id: string) => one(`[data-change="${id}"]`);
const undoButtons = (id: string) =>
  [...change(id).querySelectorAll('button')].filter(
    (b) => b.textContent === tx('catalogue.changes.undo'),
  );
const values = (id: string) =>
  [...change(id).querySelectorAll('dd')].slice(0, 2).map((dd) => dd.textContent);
const afterwards = () =>
  [...one('[data-slot="after-undo"]').querySelectorAll('p')].slice(1, -1).map((p) => p.textContent);

const RECORD = { source: 'meta', recordId: '4711' };
const PLACE_WORDS = `Place id ${PLACE}`;
const RECORD_WORDS = 'Record 4711 of meta';

describe('the changes', () => {
  it('shows both kinds in words: the value before and after, the reason, who, when and the undos', async () => {
    await visit(
      '/catalogue?part=changes',
      {
        'finder.changes.list': {
          changes: [
            changeOf('c5', {
              before: { release: 'A', content: 'x' },
              after: null,
              undoOf: 'c1',
              by: 'staff-2',
            }),
            changeOf('c1', { before: null, undone: true, canUndo: false }),
            changeOf('r3', {
              kind: 'removal',
              subject: 'r1',
              before: placed(),
              after: placed(RECORD),
            }),
            changeOf('r2', {
              kind: 'removal',
              subject: 'r1',
              before: placed(),
              after: null,
              by: 'staff-9',
            }),
            changeOf('r1', {
              kind: 'removal',
              subject: 'r1',
              before: null,
              after: placed({ placeId: null, ...RECORD }),
            }),
          ],
          next: null,
        },
      },
      [...OWNER, 'staff.manage'],
    );
    expect(values('c5')).toEqual(['A', tx('catalogue.value.none.catalogue')]);
    expect(values('c1')).toEqual([tx('catalogue.value.none.catalogue'), '2026-11-18.0']);
    expect(values('r3')).toEqual([PLACE_WORDS, `${PLACE_WORDS}; ${RECORD_WORDS}`]);
    expect(values('r2')).toEqual([PLACE_WORDS, tx('catalogue.value.none.removal')]);
    expect(values('r1')).toEqual([tx('catalogue.value.none.removal'), RECORD_WORDS]);
    expect(change('c5').textContent).toContain(tx('catalogue.changes.kind.catalogue'));
    expect(change('r1').textContent).toContain(tx('catalogue.changes.kind.removal'));
    expect(change('c5').textContent).toContain(tx('catalogue.changes.isUndo'));
    expect(change('c5').textContent).not.toContain(tx('catalogue.changes.undone'));
    expect(change('c1').textContent).toContain(tx('catalogue.changes.undone'));
    expect(change('c1').textContent).not.toContain(tx('catalogue.changes.isUndo'));
    expect(change('c1').textContent).toContain('Reason c1');
    const time = 'Dec 23, 2026, 10:00:00 AM';
    for (const [id, who] of [
      ['c1', 'you'],
      ['c5', 'Grace Hopper'],
      ['r2', 'a colleague'],
    ] as const) {
      expect(change(id).textContent).toContain(tx('catalogue.byAt', { who, time }));
    }
  });

  it('shows an unknown kind and a value of another form as they came, as text', async () => {
    await visit('/catalogue?part=changes', {
      'finder.changes.list': {
        changes: [
          changeOf('p1', {
            kind: 'price',
            subject: 'lead',
            before: null,
            after: { minor: 250, note: '<b>x</b>' },
            canUndo: false,
          }),
          changeOf('p2', { kind: 'constructor', before: 'loud', after: 7, canUndo: false }),
          changeOf('c2', { before: { version: 2 }, after: ['x'] }),
          changeOf('r2', { kind: 'removal', before: { placeId: 7 }, after: {} }),
        ],
        next: null,
      },
    });
    expect(change('p1').querySelector('h2')?.textContent).toBe('price');
    expect(values('p1')).toEqual([
      tx('catalogue.value.none.other'),
      '{"minor":250,"note":"<b>x</b>"}',
    ]);
    expect(change('p1').querySelector('b')).toBeNull();
    expect(change('p2').querySelector('h2')?.textContent).toBe('constructor');
    expect(values('p2')).toEqual(['loud', '7']);
    expect(values('c2')).toEqual(['{"version":2}', '["x"]']);
    expect(values('r2')).toEqual(['{"placeId":7}', '{}']);
  });

  it('has a button only where the server says canUndo, whatever the permissions say', async () => {
    await visit('/catalogue?part=changes', {
      'finder.changes.list': {
        changes: [changeOf('c1'), changeOf('c2', { canUndo: false })],
        next: null,
      },
    });
    expect(undoButtons('c1')).toHaveLength(1);
    expect(undoButtons('c2')).toHaveLength(0);
  });

  it('filters by kind, keeps the choice in the address, and shows every kind again', async () => {
    const { staff, router, host } = await visit('/catalogue?part=changes', {
      'finder.changes.list': ({ kind }: { kind?: string }) => ({
        changes: kind === 'removal' ? [] : [changeOf('c1')],
        next: null,
      }),
    });
    const filter = [...host.querySelectorAll('label')].find((label) =>
      label.textContent?.startsWith(tx('catalogue.changes.filter')),
    );
    await choose(filter?.querySelector('select') as HTMLSelectElement, 'removal');
    expect(router.state.location.search).toEqual({ part: 'changes', kind: 'removal' });
    expect(staff.inputs('finder.changes.list')).toEqual([{}, { kind: 'removal' }]);
    expect(text()).toContain(tx('catalogue.changes.emptyKind'));
    await click(button(host, tx('catalogue.changes.showAll')));
    expect(router.state.location.search).toEqual({ part: 'changes' });
    expect(change('c1')).not.toBeNull();
  });

  it('loads more with the focus kept at the first new change, and says when that fails', async () => {
    const all = Array.from({ length: 60 }, (_, i) => changeOf(`m${i}`));
    const pages = ({ cursor }: { cursor?: string }) =>
      cursor === undefined
        ? { changes: all.slice(0, 50), next: 'm49' }
        : { changes: all.slice(49), next: null };
    const { staff, host } = await visit('/catalogue?part=changes', {
      'finder.changes.list': pages,
    });
    const more = () => button(host, tx('catalogue.more'));
    staff.answers['finder.changes.list'] = refusal('INTERNAL_SERVER_ERROR');
    await click(more());
    expect(text()).toContain(tx('catalogue.moreFailed'));
    staff.answers['finder.changes.list'] = pages;
    await tabTo(more());
    await press('Enter');
    // One change stands on both pages: it is drawn once.
    expect(host.querySelectorAll('[data-change]')).toHaveLength(60);
    expect(staff.inputs('finder.changes.list').at(-1)).toEqual({ cursor: 'm49' });
    expect(buttonsIn(host, tx('catalogue.more'))).toHaveLength(0);
    expect(document.activeElement).toBe(undoButtons('m50')[0]);
  });
});

describe('undoing a change', () => {
  const REASON = 'It was the wrong one';
  const confirmUndo = () => button(dialog(), tx('catalogue.undo.confirm'));

  async function askUndo(entry: FinderChangeEntry, answers: Answers = {}) {
    const seen = await visit('/catalogue?part=changes', {
      'finder.changes.list': { changes: [entry], next: null },
      'finder.changes.undo': { id: 'undo-1' },
      ...answers,
    });
    await click(undoButtons(entry.id)[0] as HTMLElement);
    return seen;
  }

  it.each([
    [
      'another release',
      changeOf('x'),
      ['The release 2026-10-21.0 is in use again, for every customer.'],
    ],
    [
      'the first release',
      changeOf('x', { before: null }),
      ['No release is in use, for any customer.'],
    ],
    [
      'a removal',
      changeOf('x', { kind: 'removal', before: null, after: placed() }),
      [tx('catalogue.undo.after.offList')],
    ],
    [
      'putting back by the place id',
      changeOf('x', { kind: 'removal', before: placed(), after: null }),
      [
        tx('catalogue.undo.after.onList', { place: PLACE_WORDS }),
        tx('catalogue.undo.after.withPlace'),
      ],
    ],
    [
      'putting back by the record alone',
      changeOf('x', { kind: 'removal', before: placed({ placeId: null, ...RECORD }), after: null }),
      [
        tx('catalogue.undo.after.onList', { place: RECORD_WORDS }),
        tx('catalogue.undo.after.stillThere'),
      ],
    ],
    [
      'a completion that added the place id',
      changeOf('x', {
        kind: 'removal',
        before: placed({ placeId: null, ...RECORD }),
        after: placed(RECORD),
      }),
      [
        tx('catalogue.undo.after.names', { place: RECORD_WORDS }),
        tx('catalogue.undo.after.stillThere'),
      ],
    ],
    [
      'a kind of a later track',
      changeOf('x', { kind: 'price', before: { minor: 1 }, after: { minor: 2 } }),
      ['This value holds again: {"minor":1}'],
    ],
  ])('asks with what will be true afterwards: %s', async (_, entry, sentences) => {
    const { staff } = await askUndo(entry);
    expect(dialog().textContent).toContain('This holds for every customer at once.');
    expect(afterwards()).toEqual(sentences);
    expect(isDisabled(tx('catalogue.undo.confirm'))).toBe(true);
    expect(staff.count('finder.changes.undo')).toBe(0);
  });

  it('sends the id and the reason once, says so, and reads the list again', async () => {
    const { staff } = await askUndo(changeOf('c1'));
    staff.answers['finder.changes.list'] = {
      changes: [
        changeOf('undo-1', { undoOf: 'c1' }),
        changeOf('c1', { undone: true, canUndo: false }),
      ],
      next: null,
    };
    await type(reasonField(), REASON);
    await twice(confirmUndo());
    expect(staff.inputs('finder.changes.undo')).toEqual([{ id: 'c1', reason: REASON }]);
    expect(dialogs()).toBe(0);
    expect(done()).toBe(tx('catalogue.undo.done'));
    expect(staff.count('finder.changes.list')).toBe(2);
    // Its button is gone with the undo: the change itself has the focus.
    expect(document.activeElement).toBe(change('c1'));
  });

  it.each([
    ['already_undone', refusal('CONFLICT', { reason: 'already_undone' })],
    ['changed_since', refusal('CONFLICT', { reason: 'changed_since' })],
    ['not_undoable', refusal('CONFLICT', { reason: 'not_undoable' })],
    ['forbidden', refusal('FORBIDDEN')],
    ['not_found', refusal('NOT_FOUND')],
  ])('refused with %s: in words, and the list is read again', async (code, error) => {
    const { staff } = await askUndo(changeOf('c1'), { 'finder.changes.undo': error });
    await type(reasonField(), REASON);
    await click(confirmUndo());
    expect(dialogs()).toBe(0);
    expect(warning()).toBe(tx(`catalogue.undo.refused.${code}`));
    expect(warning()).toContain('Nothing was changed');
    expect(staff.count('finder.changes.list')).toBe(2);
    await settle(20);
    expect(staff.count('finder.changes.undo')).toBe(1);
  });

  it('does not claim to know what came of it when no clear answer came', async () => {
    await askUndo(changeOf('c1'), { 'finder.changes.undo': refusal('INTERNAL_SERVER_ERROR') });
    await type(reasonField(), REASON);
    await click(confirmUndo());
    expect(warning()).toBe(tx('catalogue.undo.noAnswer'));
  });
});

// ---------- the removed businesses ----------

const removal = (id: string) => one(`[data-removal="${id}"]`);

describe('the removed businesses', () => {
  it('shows the ids, the reason, who and when, and puts back only where a change is named', async () => {
    await visit('/catalogue?part=removals', {
      'finder.removals.list': {
        removals: [
          removedOf('r1'),
          removedOf('r2', { placeId: null, ...RECORD, change: null, by: 'staff-2' }),
        ],
        next: null,
      },
    });
    const cells = (id: string) => [...removal(id).querySelectorAll('dd')].map((d) => d.textContent);
    const time = 'Dec 23, 2026, 10:00:00 AM';
    expect(cells('r1')).toEqual([
      PLACE,
      tx('catalogue.removals.noRecord'),
      'Reason r1',
      tx('catalogue.byAt', { who: 'you', time }),
    ]);
    expect(cells('r2')).toEqual([
      tx('catalogue.removals.noPlaceId'),
      RECORD_WORDS,
      'Reason r2',
      tx('catalogue.byAt', { who: 'a colleague', time }),
    ]);
    expect(removal('r1').querySelectorAll('button')).toHaveLength(1);
    expect(removal('r2').querySelectorAll('button')).toHaveLength(0);
  });

  it('loads the next page with the cursor of the server', async () => {
    const { staff, host } = await visit('/catalogue?part=removals', {
      'finder.removals.list': ({ cursor }: { cursor?: string }) =>
        cursor
          ? { removals: [removedOf('r2')], next: null }
          : { removals: [removedOf('r1')], next: '17_r1' },
    });
    await click(button(host, tx('catalogue.more')));
    expect(staff.inputs('finder.removals.list')).toEqual([{}, { cursor: '17_r1' }]);
    expect(document.activeElement).toBe(removal('r2').querySelector('button'));
  });

  const putBack = (id: string) => click(removal(id).querySelector('button') as HTMLElement);
  const confirmPutBack = () => button(dialog(), tx('catalogue.removals.putBack'));

  it('puts back with the change of the row, and says what holds for a completed one', async () => {
    const { staff } = await visit('/catalogue?part=removals', {
      'finder.removals.list': {
        removals: [removedOf('r1', { ...RECORD, change: 'completion-1' })],
        next: null,
      },
      'finder.changes.undo': { id: 'undo-1' },
    });
    await putBack('r1');
    const shown = dialog().textContent ?? '';
    expect(shown).toContain(`${PLACE_WORDS}; ${RECORD_WORDS}`);
    expect(shown).toContain('This holds for every customer at once.');
    // It is on the list still: that it is off it is said of afterwards.
    expect(shown).toContain(
      `${tx('catalogue.undo.afterwards')}${tx('catalogue.undo.after.offList')}`,
    );
    expect(shown).toContain('the entry stays on the list and keeps what it named before.');
    // The server took the completion back: the entry names again what it named before.
    staff.answers['finder.removals.list'] = {
      removals: [removedOf('r1', { change: 'first-1' })],
      next: null,
    };
    await type(reasonField(), 'It is the wrong one');
    await twice(confirmPutBack());
    expect(staff.inputs('finder.changes.undo')).toEqual([
      { id: 'completion-1', reason: 'It is the wrong one' },
    ]);
    expect(done()).toBe(tx('catalogue.removals.putBackDone'));
    expect(done()).toContain('is still in the list, with what it named before');
    expect(removal('r1').textContent).toContain(tx('catalogue.removals.noRecord'));
    // Now the first change takes it off.
    await putBack('r1');
    staff.answers['finder.removals.list'] = { removals: [], next: null };
    await type(reasonField(), 'It is the wrong one');
    await click(confirmPutBack());
    expect(staff.inputs('finder.changes.undo').at(-1)).toMatchObject({ id: 'first-1' });
    expect(text()).toContain(tx('catalogue.removals.empty'));
    // The row that had the focus is gone: what stands around it has it, not nothing.
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement?.textContent).toContain(tx('catalogue.removals.emptyText'));
  });

  it('says a refusal of putting back in words', async () => {
    await visit('/catalogue?part=removals', {
      'finder.changes.undo': refusal('CONFLICT', { reason: 'already_undone' }),
    });
    await putBack('r1');
    await type(reasonField(), 'It is the wrong one');
    await click(confirmPutBack());
    expect(warning()).toBe(tx('catalogue.undo.refused.already_undone'));
  });
});

// ---------- the form ----------

const TITLE = 'catalogue.add.title';
const save = () => button(dialog(), 'Save');
const control = (name: string) => field(dialog(), tx(`catalogue.add.field.${name}`));
const reasonOfForm = () => field(dialog(), tx('catalogue.reason.label'));
const confirmAdd = () => button(dialog(), tx('catalogue.add.confirm'));

async function openForm(answers: Answers = {}) {
  const seen = await visit('/catalogue?part=removals', {
    'finder.removals.add': { id: 'r9', change: 'c9', inUse: true },
    ...answers,
  });
  await click(button(seen.host, tx(TITLE)));
  return seen;
}

async function fill(typed: Partial<RemovalValues>) {
  for (const [name, value] of Object.entries(typed)) {
    await type(name === 'reason' ? reasonOfForm() : control(name), value);
  }
}

const POSITION = { country: 'DE', latitude: '52.5163', longitude: '13.3777' };
const REASON = 'The owner asked for it';

describe('taking a business out', () => {
  it('says what each id does and that no name belongs in the reason, and sends nothing untouched', async () => {
    const { staff } = await openForm();
    const shown = dialog().textContent ?? '';
    for (const key of [
      'catalogue.everyCustomer',
      'catalogue.add.withPlace',
      'catalogue.add.recordAlone',
      'catalogue.add.positionHelp',
      'catalogue.reason.kept',
    ]) {
      expect(shown).toContain(tx(key));
    }
    // The place id and where it lies stand before the record.
    const order = [...dialog().querySelectorAll('input, textarea')].map((el) => el.id);
    expect(order).toEqual(
      ['placeId', 'country', 'latitude', 'longitude', 'source', 'recordId', 'reason'].map(
        (name) => `removal-${name}`,
      ),
    );
    await click(save());
    expect(refusalAt(control('placeId'))).toBe(tx('catalogue.add.issue.placeId.required'));
    expect(refusalAt(reasonOfForm())).toBe(tx('catalogue.add.issue.required'));
    expect(document.activeElement).toBe(control('placeId'));
    expect(dialogs()).toBe(1);
    expect(staff.count('finder.removals.add')).toBe(0);
  });

  it.each([
    [
      'the place id with its position',
      { placeId: PLACE, ...POSITION },
      { placeId: PLACE, position: { country: 'DE', latitude: 52.5163, longitude: 13.3777 } },
    ],
    ['the place id alone', { placeId: ` ${PLACE} ` }, { placeId: PLACE }],
    ['the record alone', RECORD, RECORD],
    [
      'all of it',
      { placeId: PLACE, ...POSITION, ...RECORD },
      {
        placeId: PLACE,
        ...RECORD,
        position: { country: 'DE', latitude: 52.5163, longitude: 13.3777 },
      },
    ],
  ])('asks once more and sends %s, and leaves out what was not typed', async (_, typed, sent) => {
    const { staff } = await openForm();
    await fill({ ...typed, reason: ` ${REASON} ` });
    await click(save());
    expect(staff.count('finder.removals.add')).toBe(0);
    expect(dialogs()).toBe(2);
    const shown = one('[data-slot="removal-asked"]').textContent ?? '';
    expect(dialog().textContent).toContain('This holds for every customer at once.');
    expect(shown.includes(tx('catalogue.add.withPlace'))).toBe('placeId' in sent);
    expect(shown.includes(tx('catalogue.add.recordAlone'))).toBe(!('placeId' in sent));
    expect(shown.includes(tx('catalogue.add.askNoPosition'))).toBe(
      'placeId' in sent && !('position' in sent),
    );
    await click(confirmAdd());
    expect(staff.inputs('finder.removals.add')).toEqual([{ ...sent, reason: REASON }]);
    expect(dialogs()).toBe(0);
    expect(staff.count('finder.removals.list')).toBe(2);
  });

  it('asks again after the question was left with Escape, with nothing typed in between', async () => {
    const { staff } = await openForm();
    await fill({ placeId: PLACE, reason: REASON });
    for (let asked = 0; asked < 2; asked += 1) {
      await click(save());
      expect(dialogs()).toBe(2);
      await press('Escape');
      expect(dialogs()).toBe(1);
    }
    await click(save());
    await click(confirmAdd());
    expect(staff.count('finder.removals.add')).toBe(1);
  });

  it('follows inUse alone in what it says afterwards, word for word', async () => {
    const hidden = 'The business is hidden now, no customer gets it any more.';
    const notHidden =
      'On the list, but NOTHING was hidden: the release in use has no place of this id at this position. Look at the id and the position again.';
    const nobody = 'On the list. Nobody looked whether it was hidden';
    const next =
      'It stays visible to every customer until a release that is imported after today is put into use.';
    const cases = [
      [{ placeId: PLACE, ...POSITION }, true, 'done', hidden],
      [{ placeId: PLACE, ...POSITION }, false, 'warning', notHidden],
      [
        { placeId: PLACE, ...POSITION },
        null,
        'done',
        // `isPlaceInUse` answers null for each of the three: a wrong country is no broken catalogue.
        `${nobody}, because the catalogue could not be read: no release is in use, it does not have this country, or its files cannot be read.`,
      ],
      [{ placeId: PLACE }, null, 'done', `${nobody}, because no position was given.`],
      [RECORD, null, 'done', `${nobody}, because no place id was given. ${next}`],
    ] as const;
    const { staff, host } = await openForm();
    for (const [typed, inUse, tone, words] of cases) {
      if (dialogs() === 0) await click(button(host, tx(TITLE)));
      staff.answers['finder.removals.add'] = { id: 'r9', change: 'c9', inUse };
      await fill({ ...typed, reason: REASON });
      await click(save());
      await click(confirmAdd());
      expect(tone === 'done' ? done() : warning()).toBe(words);
      expect(tone === 'done' ? warning() : done()).toBe('');
      expect(document.activeElement).toBe(button(host, tx(TITLE)));
    }
  });

  it('never says "hidden now" for false and null, whatever was given', () => {
    const position = { country: 'DE', latitude: 1, longitude: 2 };
    for (const given of [{}, { placeId: PLACE }, { position }, { placeId: PLACE, position }]) {
      for (const inUse of [false, null]) {
        const words = doneKeys(given, inUse).map((key) => tx(`catalogue.add.done.${key}`));
        expect(words.join(' ')).not.toMatch(/hidden now|no customer gets/i);
        expect(words.join(' ')).toMatch(/^On the list/);
      }
      expect(doneKeys(given, true)).toEqual(['hidden']);
    }
  });

  it('puts the refusal of the server at its field, with the focus, and keeps what was typed', async () => {
    const { staff } = await openForm({
      'finder.removals.add': refusal('VALIDATION', {
        issues: [
          { path: 'position', code: 'invalid_position' },
          { path: 'reason', code: 'too_long' },
        ],
      }),
    });
    await fill({ placeId: PLACE, ...POSITION, reason: REASON });
    await click(save());
    await click(confirmAdd());
    expect(dialogs()).toBe(1);
    for (const name of ['country', 'latitude', 'longitude']) {
      expect(refusalAt(control(name)), name).toBe(
        tx('catalogue.add.issue.position.invalid_position'),
      );
      expect(control(name).getAttribute('aria-invalid')).toBe('true');
    }
    expect(refusalAt(reasonOfForm())).toBe(tx('catalogue.add.issue.reason.too_long', { max: 500 }));
    expect(control('placeId').value).toBe(PLACE);
    await settle(10);
    expect(document.activeElement).toBe(control('country'));
    // Typing at one of the three settles what was said about them together.
    await type(control('longitude'), '13');
    expect(refusalAt(control('country'))).toBeUndefined();
    staff.answers['finder.removals.add'] = { id: 'r9', change: 'c9', inUse: true };
    await click(save());
    await click(confirmAdd());
    expect(staff.count('finder.removals.add')).toBe(2);
    expect(dialogs()).toBe(0);
  });

  it.each([
    ['already_removed', refusal('CONFLICT', { reason: 'already_removed' })],
    ['cannot_join', refusal('CONFLICT', { reason: 'cannot_join' })],
    ['forbidden', refusal('FORBIDDEN')],
  ])('says %s in words in the form, and sends nothing again', async (code, error) => {
    const { staff } = await openForm({ 'finder.removals.add': error });
    await fill({ placeId: PLACE, reason: REASON });
    await click(save());
    await click(confirmAdd());
    expect(dialogs()).toBe(1);
    expect(one('[data-slot="form-problem"]').textContent).toBe(tx(`catalogue.add.refused.${code}`));
    expect(control('placeId').value).toBe(PLACE);
    await settle(20);
    expect(staff.count('finder.removals.add')).toBe(1);
  });

  it('does not claim to know whether it is on the list when no clear answer came', async () => {
    const { staff } = await openForm({ 'finder.removals.add': new TypeError('Failed to fetch') });
    await fill({ placeId: PLACE, reason: REASON });
    await click(save());
    await click(confirmAdd());
    expect(one('[data-slot="form-problem"]').textContent).toBe(tx('catalogue.add.noAnswer'));
    expect(staff.count('finder.removals.list')).toBe(2);
  });

  it('opens empty again, and asks before it throws away what was typed', async () => {
    const { host } = await openForm();
    await click(button(dialog(), 'Cancel'));
    expect(dialogs()).toBe(0);
    await click(button(host, tx(TITLE)));
    await fill({ placeId: 'half' });
    await click(button(dialog(), 'Cancel'));
    expect(dialog().textContent).toContain(tx('pageParts.discardTitle'));
    await click(button(dialog(), tx('pageParts.discard')));
    expect(dialogs()).toBe(0);
    await click(button(host, tx(TITLE)));
    expect(control('placeId').value).toBe('');
  });

  it('leaves the focus on the page when the button of the empty list, which asked, is gone', async () => {
    const { staff, host } = await visit('/catalogue?part=removals', {
      'finder.removals.list': { removals: [], next: null },
      'finder.removals.add': { id: 'r1', change: 'c9', inUse: true },
    });
    const [, ofEmptyList] = buttonsIn(host, tx(TITLE));
    await click(ofEmptyList as HTMLElement);
    await fill({ placeId: PLACE, reason: REASON });
    await click(save());
    staff.answers['finder.removals.list'] = { removals: [removedOf('r1')], next: null };
    await click(confirmAdd());
    expect(ofEmptyList?.isConnected).toBe(false);
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement?.contains(removal('r1'))).toBe(true);
    // Where nothing around it is left, the title of the page takes it: it is a `StaffPage`.
    expect(one('main h1[data-slot="page-title"]').tabIndex).toBe(-1);
  });

  it('sends once for two fast clicks, also while the question and the drawer fade out', async () => {
    const spy = fading();
    try {
      const held = gate();
      const { staff } = await openForm({
        'finder.removals.add': after(held, { id: 'r9', change: 'c9', inUse: true }),
      });
      const drawerSave = save();
      await fill({ placeId: PLACE, reason: REASON });
      await twice(drawerSave);
      expect(dialogs()).toBe(2);
      const answer = confirmAdd();
      await twice(answer);
      expect(staff.count('finder.removals.add')).toBe(1);
      await held.open();
      // Both are still drawn, and both still take a click.
      expect(answer.isConnected && drawerSave.isConnected).toBe(true);
      await twice(answer);
      await twice(drawerSave);
      expect(document.querySelectorAll('[role="dialog"][data-state="open"]')).toHaveLength(0);
      expect(staff.count('finder.removals.add')).toBe(1);
    } finally {
      spy.mockRestore();
    }
  });
});

describe('what the form refuses before anything is sent', () => {
  const GOOD = { ...NOTHING_TYPED, placeId: PLACE, reason: REASON };
  const errorsOf = (typed: Partial<RemovalValues>) => {
    const checked = checkRemoval({ ...GOOD, ...typed });
    return 'errors' in checked ? checked.errors : null;
  };

  it.each<[string, Partial<RemovalValues>, Record<string, string>]>([
    ['no id at all', { placeId: ' ' }, { placeId: 'required' }],
    ['capitals in the place id', { placeId: PLACE.toUpperCase() }, { placeId: 'invalid_id' }],
    ['a place id that is no UUID', { placeId: 'Bakery' }, { placeId: 'invalid_id' }],
    ['a source alone', { placeId: '', source: 'meta' }, { recordId: 'required' }],
    ['a record id alone', { recordId: '4711' }, { source: 'required' }],
    [
      'a space in the record id',
      { source: 'meta', recordId: 'Main St' },
      { recordId: 'invalid_id' },
    ],
    ['a hidden character', { source: 'me\u200bta', recordId: '1' }, { source: 'invalid_id' }],
    ['a long source', { source: 'x'.repeat(101), recordId: '1' }, { source: 'too_long' }],
    ['a long record id', { source: 'x', recordId: '1'.repeat(501) }, { recordId: 'too_long' }],
    [
      'a country alone',
      { country: 'DE' },
      { latitude: 'half_position', longitude: 'half_position' },
    ],
    ['no country', { latitude: '1', longitude: '2' }, { country: 'half_position' }],
    ['a small country', { ...POSITION, country: 'de' }, { country: 'not_a_country' }],
    ['a latitude over 90', { ...POSITION, latitude: '90.01' }, { latitude: 'out_of_range' }],
    ['a longitude under -180', { ...POSITION, longitude: '-180.5' }, { longitude: 'out_of_range' }],
    ['a decimal comma', { ...POSITION, latitude: '52,5' }, { latitude: 'not_degrees' }],
    ['another notation', { ...POSITION, longitude: '0x10' }, { longitude: 'not_degrees' }],
    ['no reason', { reason: '  ' }, { reason: 'required' }],
    ['a short reason', { reason: '😀😀' }, { reason: 'too_short' }],
    ['a long reason', { reason: 'x'.repeat(501) }, { reason: 'too_long' }],
  ])('%s', (_, typed, errors) => {
    expect(errorsOf(typed)).toEqual(errors);
    // Every refusal has words of its own.
    for (const [name, code] of Object.entries(errors)) {
      expect(
        i18n.exists(`admin:catalogue.add.issue.${name}.${code}`) ||
          i18n.exists(`admin:catalogue.add.issue.${code}`),
      ).toBe(true);
    }
  });

  it('takes the edges of the position, and a source with a space', () => {
    for (const [latitude, longitude] of [
      ['90', '-180'],
      ['-90', '180.0'],
      ['0', '-0'],
    ] as const) {
      expect(errorsOf({ country: 'DE', latitude, longitude })).toBeNull();
    }
    expect(errorsOf({ source: 'Open Data', recordId: 'a:1/2' })).toBeNull();
    expect(errorsOf({ reason: '😀'.repeat(500) })).toBeNull();
  });

  it('shows a half-typed position at the fields that are missing, and sends nothing', async () => {
    const { staff } = await openForm();
    await fill({ placeId: PLACE, latitude: '52.5', reason: REASON });
    await click(save());
    expect(dialogs()).toBe(1);
    for (const name of ['country', 'longitude']) {
      expect(refusalAt(control(name))).toBe(tx('catalogue.add.issue.half_position'));
    }
    expect(refusalAt(control('latitude'))).toBeUndefined();
    // Cleared again, there is no position, and nothing is missing.
    await type(control('latitude'), '');
    expect(refusalAt(control('country'))).toBeUndefined();
    await click(save());
    await click(confirmAdd());
    expect(staff.inputs('finder.removals.add')).toEqual([{ placeId: PLACE, reason: REASON }]);
  });
});

describe('the value of a change in words', () => {
  it('takes a removal whose record is only half there for a value it does not know', () => {
    const say = i18n.getFixedT('en', 'admin');
    const half = placed({ source: 'meta' });
    expect(valueWords('removal', half, say)).toBe(JSON.stringify(half));
    expect(valueWords('removal', undefined, say)).toBe(tx('catalogue.value.none.removal'));
  });
});

// ---------- the real client ----------

describe('somebody else signed in since, in another tab', () => {
  const asks = {
    use: async (seen: Awaited<ReturnType<typeof visit>>) => {
      await click(useButton(READY.release));
      await type(reasonField(), REASON);
      return { seen, yes: () => button(dialog(), tx('catalogue.use.confirm')) };
    },
    undo: async (seen: Awaited<ReturnType<typeof visit>>) => {
      await click(undoButtons('c1')[0] as HTMLElement);
      await type(reasonField(), REASON);
      return { seen, yes: () => button(dialog(), tx('catalogue.undo.confirm')) };
    },
    add: async (seen: Awaited<ReturnType<typeof visit>>) => {
      await click(button(seen.host, tx(TITLE)));
      await fill({ placeId: PLACE, reason: REASON });
      await click(save());
      return { seen, yes: confirmAdd };
    },
  };
  const cases = [
    ['use', '/catalogue', 'finder.catalogue.activate'],
    ['undo', '/catalogue?part=changes', 'finder.changes.undo'],
    ['add', '/catalogue?part=removals', 'finder.removals.add'],
  ] as const;

  it.each(cases)('%s is not sent as theirs', async (kind, address, name) => {
    const { seen, yes } = await asks[kind](await visit(address));
    seen.staff.somebodyElse();
    await click(yes());
    await until(() => expect(dialogs()).toBe(0));
    await settle(20);
    expect(seen.staff.count(name)).toBe(0);
  });

  it.each(cases)('%s says that it could not be checked who is', async (kind, address, name) => {
    const { seen, yes } = await asks[kind](await visit(address));
    seen.staff.answers['staff.me'] = new TypeError('Failed to fetch');
    await click(yes());
    await until(() =>
      expect(document.body.textContent).toContain(tx('pageParts.issue.who_unread')),
    );
    expect(seen.staff.count(name)).toBe(0);
  });
});

describe('on the real client', () => {
  async function overFetch(address: string, answers: Answers) {
    fake.real = true;
    const seen = await renderStaffOverFetch(address, answersOf(answers), OWNER);
    page = seen;
    await ready();
    return seen;
  }

  it('sends the release that is put into use', async () => {
    const { sent } = await overFetch('/catalogue', {
      'finder.catalogue.activate': { release: READY.release, previous: ACTIVE.release },
    });
    await until(() => expect(release(READY.release)).not.toBeNull());
    await click(useButton(READY.release));
    await type(reasonField(), 'The December release');
    await twice(confirmUse());
    await until(() =>
      expect(done()).toBe(
        tx('catalogue.use.done', { release: READY.release, previous: ACTIVE.release }),
      ),
    );
    expect(sent('finder/catalogue/activate')).toEqual([
      {
        method: 'POST',
        path: 'finder/catalogue/activate',
        input: { release: READY.release, content: READY.content, reason: 'The December release' },
      },
    ]);
  });

  it('sends the undo of a change', async () => {
    const { sent } = await overFetch('/catalogue?part=changes', {
      'finder.changes.undo': { id: 'undo-1' },
    });
    await until(() => expect(change('c1')).not.toBeNull());
    await click(undoButtons('c1')[0] as HTMLElement);
    await type(reasonField(), 'It was the wrong one');
    await twice(button(dialog(), tx('catalogue.undo.confirm')));
    await until(() => expect(done()).toBe(tx('catalogue.undo.done')));
    expect(sent('finder/changes/undo')).toEqual([
      {
        method: 'POST',
        path: 'finder/changes/undo',
        input: { id: 'c1', reason: 'It was the wrong one' },
      },
    ]);
  });

  it('sends the business that is taken out', async () => {
    const { sent, host } = await overFetch('/catalogue?part=removals', {
      'finder.removals.add': { id: 'r9', change: 'c9', inUse: true },
    });
    await click(button(host, tx(TITLE)));
    await fill({ placeId: PLACE, ...POSITION, ...RECORD, reason: REASON });
    await twice(save());
    await twice(confirmAdd());
    await until(() => expect(done()).toBe(tx('catalogue.add.done.hidden')));
    expect(sent('finder/removals/add')).toEqual([
      {
        method: 'POST',
        path: 'finder/removals/add',
        input: {
          placeId: PLACE,
          ...RECORD,
          position: { country: 'DE', latitude: 52.5163, longitude: 13.3777 },
          reason: REASON,
        },
      },
    ]);
  });

  it('sends the putting back of a business', async () => {
    const { sent } = await overFetch('/catalogue?part=removals', {
      'finder.changes.undo': { id: 'undo-1' },
    });
    await until(() => expect(removal('r1')).not.toBeNull());
    await click(removal('r1').querySelector('button') as HTMLElement);
    await type(reasonField(), 'It is the wrong one');
    await twice(button(dialog(), tx('catalogue.removals.putBack')));
    await until(() => expect(done()).toBe(tx('catalogue.removals.putBackDone')));
    expect(sent('finder/changes/undo')).toEqual([
      {
        method: 'POST',
        path: 'finder/changes/undo',
        input: { id: 'change-of-r1', reason: 'It is the wrong one' },
      },
    ]);
  });
});
