// The page `/automations/<key>/<number>` with the real English catalog and a stand-in for the staff
// API: its states, a version in use, a kept, a returned and a written one, every kind of part shown
// and edited, a refused part at its field, putting back with a reason, and all of it by keyboard.
import { readFileSync } from 'node:fs';
import type {
  AutomationDetail,
  AutomationPart,
  AutomationPartValue,
  AutomationVersionHead,
} from '@erp/api-contract-admin';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  button,
  buttonsIn,
  click,
  dialog,
  dialogs,
  field,
  i18n,
  mount,
  press,
  refusal,
  refusalAt,
  settle,
  tabTo,
  tx,
  type,
} from './staff-page';

const fake = vi.hoisted(() => ({
  me: vi.fn(),
  get: vi.fn(),
  differences: vi.fn(),
  versions: vi.fn(),
  events: vi.fn(),
  write: vi.fn(),
  putBack: vi.fn(),
}));

vi.mock('../src/api', async (original) => ({
  ...(await original<typeof import('../src/api')>()),
  meQuery: () => ({ queryKey: ['me'], queryFn: fake.me }),
  api: {
    automations: {
      get: fake.get,
      differences: fake.differences,
      versions: fake.versions,
      events: fake.events,
      write: fake.write,
      putBack: fake.putBack,
    },
  },
}));

const { VersionPage } = await import('../src/routes/automations/version');

const KEY = 'knowledge.extract';
const NAME = 'Facts from websites';

const PARTS: AutomationPart[] = [
  { key: 'look_for', purpose: 'server purpose', kind: 'text', maxChars: 3000 },
  { key: 'examples', purpose: 'Examples to follow', kind: 'texts', maxItems: 3, maxChars: 100 },
  { key: 'most', purpose: 'The most facts', kind: 'number', min: 1, max: 20, decimals: 0 },
  { key: 'tone', purpose: 'The tone', kind: 'choice', of: ['plain', 'warm'] },
  { key: 'short', purpose: 'Keep it short', kind: 'switch' },
];

const CONTENT: Record<string, AutomationPartValue> = {
  look_for: 'services\nhours <b>bold</b>',
  examples: ['first', 'second'],
  most: 5,
  tone: 'plain',
  short: true,
};

const head = (
  number: number,
  more: Partial<AutomationVersionHead> = {},
): AutomationVersionHead => ({
  number,
  origin: 'staff',
  state: 'kept',
  setAside: false,
  parent: number > 1 ? number - 1 : null,
  format: 1,
  sha256: 'a'.repeat(64),
  createdBy: 's1',
  createdByName: 'Ada',
  createdAt: '2026-12-01T10:00:00.000Z',
  ...more,
});

/** What the stand-in holds. */
let versions: AutomationVersionHead[];
let contents: Map<number, Record<string, AutomationPartValue>>;
let inUse: number;
let rev: number;
/** "Use the version of the code" is switched on. */
let base: boolean;

const detail = (number: number): AutomationDetail => {
  const found = versions.find((v) => v.number === number);
  if (!found) throw refusal('NOT_FOUND');
  const off = { freeze: false, base: false, rev: 0, setBy: null, setByName: null, at: null };
  return {
    key: KEY,
    inCode: true,
    registered: true,
    inUse: versions.find((v) => v.number === inUse) ?? null,
    previous: null,
    isBase: false,
    freeze: false,
    base,
    switch: off,
    replacedAt: '2026-12-02T10:00:00.000Z',
    rev,
    lastEvent: null,
    unit: 'case',
    parts: PARTS,
    limits: [],
    figures: [],
    acts: [],
    version: { ...found, content: contents.get(number) ?? CONTENT },
    tenantsSwitched: 0,
  };
};

let page: Awaited<ReturnType<typeof mount>> | null = null;
let router: ReturnType<typeof createRouter>;

async function draw(number: number | string = 1) {
  const root = createRootRoute();
  const route = createRoute({
    getParentRoute: () => root,
    path: '/automations/$key/$number',
    component: function Version() {
      const params = route.useParams();
      return (
        <VersionPage
          key={`${params.key}/${params.number}`}
          automationKey={params.key}
          number={params.number}
        />
      );
    },
  });
  router = createRouter({
    routeTree: root.addChildren([route]),
    history: createMemoryHistory({ initialEntries: [`/automations/${KEY}/${number}`] }),
  }) as never;
  page = await mount(<RouterProvider router={router as never} />);
  await settle();
  return page.host;
}

const may = (...permissions: string[]) => fake.me.mockResolvedValue({ staffId: 's1', permissions });
const MANAGER = ['automations.read', 'automations.manage'];

beforeEach(() => {
  versions = [
    head(4, { state: 'written' }),
    head(3, { state: 'returned' }),
    head(2, { state: 'in_use' }),
    head(1, { origin: 'code', createdBy: null, createdByName: null }),
  ];
  contents = new Map();
  inUse = 2;
  rev = 7;
  base = false;
  for (const mock of Object.values(fake)) mock.mockReset();
  may(...MANAGER);
  fake.get.mockImplementation(async ({ number }: { number: number }) => detail(number));
  fake.differences.mockImplementation(async ({ number }: { number: number }) => ({
    number,
    against: inUse,
    comparable: true,
    changes:
      number === inUse ? [] : [{ part: 'look_for', before: 'old words', after: 'new words' }],
  }));
  fake.versions.mockImplementation(async () => ({ items: versions, nextCursor: null }));
  fake.events.mockResolvedValue({ items: [], nextCursor: null });
  fake.putBack.mockImplementation(async (sent: { number: number; rev: number }) => {
    if (sent.rev !== rev) throw refusal('CONFLICT', { reason: 'stale' });
    const previous = inUse;
    inUse = sent.number;
    rev += 1;
    versions = versions.map((v) =>
      v.number === inUse
        ? { ...v, state: 'in_use' }
        : v.number === previous
          ? { ...v, state: 'kept' }
          : v,
    );
    return { key: KEY, inUse, previous, rev };
  });
  fake.write.mockImplementation(async () => {
    const written = head(5, { state: 'written', parent: 1 });
    versions = [written, ...versions];
    return { ...written, existed: false };
  });
});
afterEach(async () => {
  await page?.unmount();
  page = null;
});

const said = (host: HTMLElement) => host.querySelector('[data-slot="page-said"]')?.textContent;
const slot = (host: HTMLElement, name: string) => {
  const found = host.querySelector<HTMLElement>(`[data-slot="${name}"]`);
  if (!found) throw new Error(`no ${name}`);
  return found;
};
const writeName = () => tx('automations.writing.button');
const putName = () => tx('automations.putting.button');
const reasonLabel = () => tx('automations.putting.reason');
const confirmName = () => tx('automations.putting.confirm');
const save = () => i18n.t('common:save');

/** Reaches the button by Tab and presses it with Enter. */
async function byKeys(el: HTMLElement) {
  await tabTo(el);
  await press('Enter');
  await settle();
}

async function choose(control: Element, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
  await act(async () => {
    setter?.call(control, value);
    control.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

const byLabel = (name: string) => {
  const found = dialog().querySelector<HTMLTextAreaElement>(`[aria-label="${name}"]`);
  if (!found) throw new Error(`no control ${name}`);
  return found;
};
const item = (number: number) =>
  byLabel(tx('automations.writing.item', { name: 'examples', number }));
const switchControl = () => {
  const found = dialog().querySelector<HTMLButtonElement>('button[role="switch"]');
  if (!found) throw new Error('no switch');
  return found;
};

describe('the states of the page', () => {
  it('names what is loading', async () => {
    fake.get.mockReturnValue(new Promise(() => {}));
    const host = await draw();
    expect(host.textContent).toContain(tx('automations.detail.loading'));
  });

  it('says that it failed and tries again, by keyboard', async () => {
    fake.get.mockRejectedValueOnce(refusal('INTERNAL_SERVER_ERROR'));
    const host = await draw();
    expect(host.textContent).toContain(tx('automations.detail.failed'));
    await byKeys(button(host, tx('pageParts.retry')));
    expect(slot(host, 'version-about')).toBeTruthy();
  });

  it.each([
    ['a number nobody has', 9],
    ['no number', 'abc'],
    ['number 0', 0],
  ])('says not found for %s, with a way to the list', async (_, number) => {
    const host = await draw(number);
    const box = slot(host, 'version-not-found');
    expect(box.textContent).toContain(tx('automations.detail.notFound'));
    const link = box.querySelector('a');
    expect(link?.getAttribute('href')).toBe('/automations');
    expect(link?.textContent).toBe(tx('automations.detail.toList'));
    expect(buttonsIn(host, writeName())).toHaveLength(0);
  });

  it('says not found for a key the server does not take', async () => {
    fake.get.mockRejectedValue(refusal('VALIDATION', { issues: [] }));
    const host = await draw();
    expect(slot(host, 'version-not-found')).toBeTruthy();
  });

  it('refuses a role without the permission and asks for nothing', async () => {
    may('tenants.read');
    const host = await draw();
    expect(host.textContent).toContain(tx('pageParts.notAllowed'));
    expect(fake.get).not.toHaveBeenCalled();
    expect(fake.versions).not.toHaveBeenCalled();
    expect(fake.differences).not.toHaveBeenCalled();
  });

  it('shows no buttons to who may only read', async () => {
    may('automations.read');
    const host = await draw(1);
    expect(slot(host, 'version-about')).toBeTruthy();
    expect(buttonsIn(host, writeName())).toHaveLength(0);
    expect(buttonsIn(host, putName())).toHaveLength(0);
  });
});

describe('what a version shows', () => {
  it('a version in use: badge, facts, no difference, writing is the main button', async () => {
    const host = await draw(2);
    expect(host.querySelector('h1')?.textContent).toBe(
      tx('automations.detail.title', { name: NAME, number: 2 }),
    );
    const about = slot(host, 'version-about');
    expect(about.textContent).toContain(tx('automations.detail.inUse'));
    expect(about.textContent).toContain(tx('automations.detail.inUseSince'));
    expect(about.textContent).toContain(tx('automations.origin.staff'));
    expect(about.textContent).toContain('Ada');
    const parent = about.querySelector('a');
    expect(parent?.getAttribute('href')).toBe(`/automations/${KEY}/1`);
    expect(slot(host, 'version-differences').textContent).toContain(tx('automations.differ.none'));
    expect(buttonsIn(host, putName())).toHaveLength(0);
    expect(button(host, writeName()).dataset.variant).toBe('default');
  });

  it('a kept version: put back is the main button and writing the plain one', async () => {
    const host = await draw(1);
    const about = slot(host, 'version-about');
    expect(about.textContent).toContain(tx('automations.versionState.kept'));
    expect(about.textContent).toContain(tx('automations.byItself'));
    expect(about.textContent).toContain(tx('automations.detail.noParent'));
    expect(about.textContent).not.toContain(tx('automations.detail.inUseSince'));
    expect(button(host, putName()).dataset.variant).toBe('default');
    expect(button(host, writeName()).dataset.variant).toBe('outline');
  });

  it('a returned version can be put back, a written one cannot', async () => {
    const host = await draw(3);
    expect(button(host, putName())).toBeTruthy();
    await page?.unmount();
    const written = await draw(4);
    expect(buttonsIn(written, putName())).toHaveLength(0);
    expect(button(written, writeName()).dataset.variant).toBe('default');
  });

  it('every kind of part, with names of the catalog and text never as markup', async () => {
    const host = await draw(1);
    const part = (key: string) => {
      const found = host.querySelector<HTMLElement>(`[data-part="${key}"]`);
      if (!found) throw new Error(`no part ${key}`);
      return found;
    };
    expect(part('look_for').textContent).toContain(
      tx('automations.parts.knowledge_extract.look_for.name'),
    );
    expect(part('look_for').textContent).toContain(
      tx('automations.parts.knowledge_extract.look_for.purpose'),
    );
    expect(part('look_for').textContent).toContain('services\nhours <b>bold</b>');
    expect(part('look_for').querySelector('b')).toBeNull();
    expect([...part('examples').querySelectorAll('li')].map((li) => li.textContent)).toEqual([
      'first',
      'second',
    ]);
    // No entry in the catalog: the key and the purpose the server sends.
    expect(part('examples').textContent).toContain('Examples to follow');
    expect(part('most').textContent).toContain('5');
    expect(part('tone').textContent).toContain('plain');
    expect(part('short').textContent).toContain(tx('automations.detail.yes'));
  });

  it('before and after of every part that differs, named in words', async () => {
    const host = await draw(1);
    const change = slot(host, 'version-differences').querySelector('[data-change="look_for"]');
    expect(change?.querySelector('[data-side="before"]')?.textContent).toBe(
      `${tx('automations.differ.before', { number: 2 })}old words`,
    );
    expect(change?.querySelector('[data-side="after"]')?.textContent).toBe(
      `${tx('automations.differ.after', { number: 1 })}new words`,
    );
  });

  it('other parts than today’s', async () => {
    fake.differences.mockResolvedValue({ number: 1, against: 2, comparable: false, changes: [] });
    const host = await draw(1);
    expect(slot(host, 'version-differences').textContent).toContain(
      tx('automations.differ.otherParts'),
    );
  });

  it('lists the versions, marks the open one and shows more by keyboard', async () => {
    fake.versions.mockImplementation(async ({ cursor }: { cursor?: string }) =>
      cursor
        ? { items: versions.slice(2), nextCursor: null }
        : { items: versions.slice(0, 2), nextCursor: 'c1' },
    );
    const host = await draw(3);
    const list = slot(host, 'version-list');
    const current = [...list.querySelectorAll('[aria-current="page"]')];
    expect(current.map((a) => a.textContent)).toEqual([tx('automations.version', { number: 3 })]);
    await byKeys(button(list, tx('automations.versionList.more')));
    expect(fake.versions).toHaveBeenLastCalledWith({ key: KEY, limit: 50, cursor: 'c1' });
    expect(list.querySelectorAll('[data-version]')).toHaveLength(4);
  });
});

describe('writing a version', () => {
  it('edits every kind of part by keyboard and says what was written', async () => {
    const host = await draw(1);
    await byKeys(button(host, writeName()));
    const drawer = dialog();
    const text = field(drawer, tx('automations.parts.knowledge_extract.look_for.name'));
    expect(text.value).toBe(CONTENT.look_for);
    expect(drawer.textContent).toContain(
      tx('automations.writing.count', { count: text.value.length, max: 3000 }),
    );
    await type(text, 'opening hours');
    expect(drawer.textContent).toContain(tx('automations.writing.count', { count: 13, max: 3000 }));
    await byKeys(button(drawer, tx('automations.writing.remove', { name: 'examples', number: 1 })));
    expect(item(1).value).toBe('second');
    await byKeys(button(drawer, tx('automations.writing.add', { name: 'examples' })));
    await type(item(2), 'third');
    expect(drawer.textContent).toContain(
      tx('automations.writing.range', { min: 1, max: 20, decimals: 0 }),
    );
    await type(field(drawer, 'most'), '12');
    const tone = field(drawer, 'tone');
    await tabTo(tone);
    await choose(tone, 'warm');
    await tabTo(switchControl());
    await press(' ');
    await byKeys(button(drawer, save()));
    expect(fake.write).toHaveBeenCalledWith({
      key: KEY,
      basedOn: 1,
      content: {
        look_for: 'opening hours',
        examples: ['second', 'third'],
        most: 12,
        tone: 'warm',
        short: false,
      },
    });
    expect(dialogs()).toBe(0);
    expect(said(host)).toBe(tx('automations.writing.written', { number: 5 }));
    const link = slot(host, 'written').querySelector('a');
    expect(link?.getAttribute('href')).toBe(`/automations/${KEY}/5`);
    expect(host.querySelector('[data-version="5"]')).not.toBeNull();
  });

  it('says so when the parts are a version already', async () => {
    fake.write.mockResolvedValue({ ...head(2), existed: true });
    const host = await draw(1);
    await click(button(host, writeName()));
    await click(button(dialog(), save()));
    expect(said(host)).toBe(tx('automations.writing.existed', { number: 2 }));
  });

  it('shows a refused part at its field and keeps what was typed', async () => {
    fake.write.mockRejectedValue(
      refusal('VALIDATION', {
        issues: [
          { path: 'content.look_for', code: 'link' },
          { path: 'content.look_for', code: 'email' },
          { path: 'content.examples', code: 'too_long' },
          { path: 'content.most', code: 'out_of_range' },
          { path: 'content.short', code: 'wrong_kind' },
          { path: 'content', code: 'too_large' },
        ],
      }),
    );
    const host = await draw(1);
    await click(button(host, writeName()));
    const text = field(dialog(), tx('automations.parts.knowledge_extract.look_for.name'));
    await type(text, 'see www.example.com');
    await click(button(dialog(), save()));
    expect(refusalAt(text)).toBe(
      `${tx('automations.issue.link')} ${tx('automations.issue.email')}`,
    );
    expect(refusalAt(item(1))).toBe(tx('automations.issue.too_long'));
    expect(refusalAt(field(dialog(), 'most'))).toBe(tx('automations.issue.out_of_range'));
    expect(refusalAt(switchControl())).toBe(tx('automations.issue.wrong_kind'));
    expect(dialog().querySelector('[data-slot="form-problem"]')?.textContent).toContain(
      tx('automations.issue.too_large'),
    );
    expect(text.value).toBe('see www.example.com');
    expect(document.activeElement).toBe(text);
  });

  it('asks before typed text is thrown away, not when nothing was typed', async () => {
    const host = await draw(1);
    const opener = button(host, writeName());
    await byKeys(opener);
    await press('Escape');
    expect(dialogs()).toBe(0);
    expect(document.activeElement).toBe(opener);
    await press('Enter');
    await type(field(dialog(), 'most'), '6');
    await press('Escape');
    expect(dialog().textContent).toContain(tx('pageParts.discardTitle'));
    await byKeys(button(dialog(), tx('pageParts.discard')));
    expect(dialogs()).toBe(0);
    expect(fake.write).not.toHaveBeenCalled();
  });

  it('every code checkContent can answer has a sentence', () => {
    const { cases } = JSON.parse(
      readFileSync('packages/automations/test/cases/contents.json', 'utf8'),
    ) as { cases: { out: 'ok' | { code: string }[] }[] };
    const codes = new Set(cases.flatMap((c) => (c.out === 'ok' ? [] : c.out.map((p) => p.code))));
    expect(codes.size).toBeGreaterThanOrEqual(19);
    for (const code of codes) expect(tx(`automations.issue.${code}`).length).toBeGreaterThan(0);
  });
});

describe('putting a version back', () => {
  const open = async (number: number) => {
    const host = await draw(number);
    await byKeys(button(host, putName()));
    return host;
  };
  const reason = () => field(dialog(), reasonLabel());

  it('says from which version to which, and sends the reason with the rev', async () => {
    const host = await open(1);
    expect(dialog().textContent).toContain(tx('automations.putting.text', { number: 1, from: 2 }));
    expect(button(dialog(), confirmName()).disabled).toBe(true);
    await type(reason(), '  It read more  ');
    await byKeys(button(dialog(), confirmName()));
    expect(fake.putBack).toHaveBeenCalledWith({
      key: KEY,
      number: 1,
      rev: 7,
      reason: 'It read more',
    });
    expect(dialogs()).toBe(0);
    expect(said(host)).toBe(tx('automations.putting.done', { number: 1 }));
    expect(buttonsIn(host, putName())).toHaveLength(0);
    expect(host.querySelector('[data-slot="version-switched"]')).toBeNull();
    expect(slot(host, 'version-about').textContent).toContain(tx('automations.detail.inUse'));
  });

  it('does not say that it holds while every run uses the version of the code', async () => {
    base = true;
    const host = await open(1);
    expect(slot(host, 'version-switched').textContent).toBe(tx('automations.detail.switched'));
    expect(dialog().textContent).toContain(
      tx('automations.putting.textSwitched', { number: 1, from: 2 }),
    );
    await type(reason(), 'It read more');
    await click(button(dialog(), confirmName()));
    expect(said(host)).toBe(tx('automations.putting.doneSwitched', { number: 1 }));
  });

  it('sends no reason that is too short', async () => {
    await open(1);
    await type(reason(), 'no');
    await click(button(dialog(), confirmName()));
    expect(dialog().textContent).toContain(tx('automations.putting.tooShort'));
    expect(fake.putBack).not.toHaveBeenCalled();
  });

  it('asks a second question for a returned version, with what sent it back', async () => {
    fake.events.mockResolvedValue({
      items: [
        {
          id: 'e1',
          key: KEY,
          number: 3,
          from: null,
          event: 'written',
          code: null,
          reason: 'too many wrong facts',
          scope: null,
          staffId: null,
          staffName: null,
          at: '2026-12-02T10:00:00.000Z',
        },
      ],
      nextCursor: null,
    });
    const host = await open(3);
    await type(reason(), 'Try it again');
    await byKeys(button(dialog(), confirmName()));
    expect(fake.putBack).not.toHaveBeenCalled();
    expect(fake.events).toHaveBeenCalledWith({ key: KEY, number: 3, limit: 20 });
    expect(dialog().textContent).toContain(tx('automations.putting.againTitle'));
    expect(dialog().querySelector('[data-slot="sent-back"]')?.textContent).toContain(
      'too many wrong facts',
    );
    await byKeys(button(dialog(), tx('automations.putting.again')));
    expect(fake.putBack).toHaveBeenCalledWith({
      key: KEY,
      number: 3,
      rev: 7,
      reason: 'Try it again',
      confirm: true,
    });
    expect(dialogs()).toBe(0);
    expect(said(host)).toBe(tx('automations.putting.done', { number: 3 }));
  });

  it('asks the second question when the server says needs_confirm', async () => {
    fake.putBack.mockRejectedValueOnce(refusal('CONFLICT', { reason: 'needs_confirm' }));
    await open(1);
    await type(reason(), 'It read more');
    await click(button(dialog(), confirmName()));
    expect(dialog().textContent).toContain(tx('automations.putting.againTitle'));
    await click(button(dialog(), tx('automations.putting.again')));
    expect(fake.putBack).toHaveBeenLastCalledWith(expect.objectContaining({ confirm: true }));
    expect(dialogs()).toBe(0);
  });

  it('after stale reads again, keeps the reason and sends the new rev', async () => {
    await open(1);
    await type(reason(), 'It read more');
    rev = 9;
    await click(button(dialog(), confirmName()));
    expect(dialog().textContent).toContain(tx('pageParts.issue.stale'));
    expect(reason().value).toBe('It read more');
    await click(button(dialog(), confirmName()));
    expect(fake.putBack).toHaveBeenLastCalledWith(expect.objectContaining({ rev: 9 }));
    expect(dialogs()).toBe(0);
  });

  it('closes by keyboard with nothing sent and gives the focus back', async () => {
    const host = await draw(1);
    const opener = button(host, putName());
    await byKeys(opener);
    await press('Escape');
    expect(dialogs()).toBe(0);
    expect(document.activeElement).toBe(opener);
    expect(fake.putBack).not.toHaveBeenCalled();
  });
});
