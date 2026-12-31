// The Knowledge page (TUI18S11; QU18.14, QU18.16): the facts by category with their origins, what
// the AI always has, add, edit, archive, restore, pin and move, each refusal where it belongs, and
// who may open it. The API is faked at the client's link; everything above it is real.
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  knowledge,
  knowledgeOriginSchema,
} from '../../../../packages/api-contract/src/contract/knowledge.ts';
import {
  CORE_CATEGORIES,
  KNOWLEDGE_CATEGORIES,
} from '../../../../packages/knowledge/src/categories.ts';
import { byDisplayOrder } from '../../../../packages/knowledge/src/rank.ts';
import { MAX_CORE_FACTS } from '../../../../packages/server/src/knowledge/retrieve.ts';
import { queryClient } from '../../src/api';
import type { PageMe } from '../../src/page-chunk';
import {
  BASIC,
  CATEGORIES,
  type Fact,
  MAX_ALWAYS,
} from '../../src/views/settings/inbox-setup/knowledge/FactForm';
import {
  KnowledgePage,
  loadData,
} from '../../src/views/settings/inbox-setup/knowledge/knowledge-page';
import { SETUP_PAGES } from '../../src/views/settings/inbox-setup/routes';
import {
  button,
  callsOf,
  describedBy,
  en,
  fake,
  held,
  i18n,
  invalid,
  meOf,
  mount,
  press,
  refusal,
  settle,
  type,
  unmount,
} from './harness';

vi.mock('@orpc/client/fetch', () => import('./harness'));

const words = en.channels;
const own = words.knowledge;
const ENTRY = SETUP_PAGES[2];

let n = 0;
const fact = (over: Partial<Fact> = {}): Fact => {
  n += 1;
  return {
    id: `f${String(n).padStart(3, '0')}`,
    sourceId: null,
    origin: 'manual',
    category: 'faq',
    title: `Fact ${n}`,
    content: 'What we know.',
    quote: null,
    pageUrl: null,
    pinned: false,
    archived: false,
    edited: false,
    audience: 'public',
    takenAt: null,
    position: n,
    version: 1,
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
    ...over,
  };
};
const web = (over: Partial<Fact> = {}) =>
  fact({ origin: 'website', sourceId: 's1', quote: 'We say so.', ...over });

/** What the server holds. */
let facts: Fact[];

/** A change of one fact as the server makes it: a stale version is a conflict. */
function change(input: unknown, apply: (f: Fact, input: Record<string, unknown>) => Partial<Fact>) {
  const given = input as Record<string, unknown>;
  const current = facts.find((f) => f.id === given.id);
  if (!current) throw refusal('NOT_FOUND');
  if (current.version !== given.expectedVersion) throw refusal('CONFLICT');
  const next = { ...current, ...apply(current, given), version: current.version + 1 };
  facts = facts.map((f) => (f.id === next.id ? next : f));
  return next;
}
function serve() {
  fake.answers = {
    'knowledge.items.list': () => ({ items: facts }),
    'knowledge.items.create': (input) => {
      const given = input as Partial<Fact>;
      const made = fact({ pinned: false, ...given, position: 99, edited: false });
      facts = [...facts, made];
      return made;
    },
    'knowledge.items.update': (input) =>
      change(input, (_, { id: _id, expectedVersion: _v, ...fields }) => ({
        ...(fields as Partial<Fact>),
        edited: true,
      })),
    'knowledge.items.archive': (input) =>
      change(input, (_, given) => ({ archived: given.archived as boolean, edited: true })),
    'knowledge.items.pin': (input) =>
      change(input, (_, given) => ({ pinned: given.pinned as boolean })),
  };
}

beforeEach(() => {
  n = 0;
  facts = [];
  queryClient.clear();
  serve();
});
afterEach(async () => {
  await unmount();
  queryClient.clear();
});

async function open(me: Record<string, unknown> = {}) {
  const who = meOf(me) as unknown as PageMe;
  queryClient.setQueryData(['me'], who);
  await loadData(who, queryClient, ENTRY);
  const { host } = await mount(<KnowledgePage entry={ENTRY} pages={SETUP_PAGES} />);
  return host;
}

const one = <E extends Element = HTMLElement>(selector: string): E => {
  const found = document.querySelector<E>(selector);
  if (!found) throw new Error(`nothing matches ${selector}`);
  return found;
};
const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
const card = (f: Fact) => one(`[data-fact="${f.id}"]`);
const titles = (category: string) =>
  all(`[data-category="${category}"] [data-slot="fact-title"]`).map((e) => e.textContent);
const said = () => one('[data-slot="facts-said"]').textContent;
const factSaid = (f: Fact) => card(f).querySelector('[data-slot="fact-said"]')?.textContent;
const action = (f: Fact, name: string) =>
  one<HTMLButtonElement>(`[data-fact="${f.id}"] [data-action="${name}"]`);
const has = (f: Fact, name: string) => card(f).querySelector(`[data-action="${name}"]`) !== null;
const input = (label: string) => {
  const found = all('[role="dialog"] label').find((l) => l.textContent?.replace('*', '') === label);
  return document.getElementById(found?.getAttribute('for') ?? '') as HTMLInputElement;
};
const dialog = () => document.querySelector('[role="dialog"]');
async function pick(select: HTMLSelectElement, value: string) {
  await act(async () => {
    select.value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
}
const submit = () => press(one<HTMLButtonElement>('[role="dialog"] button[type="submit"]'));
const writes = () => fake.calls.filter((c) => c.name !== 'knowledge.items.list');

describe('the categories and what the AI always has', () => {
  it('lists the server’s categories in its order, the basic ones and the limit', () => {
    expect(CATEGORIES).toEqual([...KNOWLEDGE_CATEGORIES]);
    expect([...BASIC]).toEqual([...CORE_CATEGORIES]);
    expect(MAX_ALWAYS).toBe(MAX_CORE_FACTS);
    for (const category of CATEGORIES) expect(typeof own.category[category]).toBe('string');
  });

  it('says it above the list, and of each category which of the two it is', async () => {
    await open();
    expect(one('[data-slot="always"]').textContent).toBe(
      'With AI replies on, the AI always has the pinned facts and the facts about services, ' +
        'service area, opening hours, licences, warranties, and financing, at most 60 of them, ' +
        'pinned ones first. Every other fact it looks up when a customer’s question matches it. ' +
        'Pinning a fact means the AI always has it.',
    );
    expect(all('[data-category]').map((e) => e.dataset.category)).toEqual([
      ...KNOWLEDGE_CATEGORIES,
    ]);
    for (const category of KNOWLEDGE_CATEGORIES) {
      expect(one(`[data-category="${category}"] [data-slot="use"]`).textContent).toBe(
        CORE_CATEGORIES.includes(category) ? own.basic : own.lookedUp,
      );
    }
    expect(one('[data-slot="no-facts"]').textContent).toBe(own.empty);
    const team = one('[data-category="team"]');
    expect(document.getElementById(team.getAttribute('aria-labelledby') ?? '')?.textContent).toBe(
      own.category.team,
    );
    expect(team.textContent).toContain(own.noneHere);
    expect(document.body.textContent).toContain(own.intro);
  });

  it('is empty with archived facts only, and names the basic categories in the language', async () => {
    facts = [fact({ archived: true })];
    await act(async () => {
      await i18n.changeLanguage('de');
    });
    try {
      await open();
      expect(one('[data-slot="no-facts"]').textContent).toBe(own.empty);
      expect(one('[data-slot="always"]').textContent).toContain('warranties und financing');
    } finally {
      await act(async () => {
        await i18n.changeLanguage('en');
      });
    }
  });

  it('counts pinned and basic active facts, and says the rest are looked up only above 60', async () => {
    const sixty = [
      fact({ pinned: true }),
      ...Array.from({ length: 59 }, () => fact({ category: 'hours' })),
    ];
    // Neither counts: looked up anyway, or archived.
    facts = [...sixty, fact(), fact({ category: 'hours', archived: true })];
    await open();
    expect(document.querySelector('[data-slot="over-limit"]')).toBeNull();
    expect(document.querySelector('[data-slot="no-facts"]')).toBeNull();
    await unmount();
    queryClient.clear();
    facts = [...facts, fact({ pinned: true, category: 'team' })];
    serve();
    await open();
    expect(one('[data-slot="over-limit"]').textContent).toContain('61 facts');
    expect(one('[data-slot="over-limit"]').textContent).toContain('only 60');
  });
});

describe('a fact only the team may know', () => {
  const secret = (over: Partial<Fact> = {}) => fact({ audience: 'internal', ...over });

  it('is marked in the list, and its form does not say that customers may hear it', async () => {
    const [known, hidden] = [fact(), secret()];
    facts = [known, hidden];
    await open();
    expect(one('[data-slot="not-given"]').textContent).toBe(own.notGiven);
    expect(card(hidden).querySelector('[data-slot="internal"]')?.textContent).toBe(own.internal);
    expect(card(known).querySelector('[data-slot="internal"]')).toBeNull();
    await press(card(hidden).querySelector('[data-action="edit"]') as HTMLElement);
    const drawer = one('[role="dialog"]').textContent;
    expect(drawer).toContain(own.form.internalHelp);
    expect(drawer).not.toContain(own.form.help);
  });

  it('takes no place among the facts the AI always has', async () => {
    facts = [
      ...Array.from({ length: 60 }, () => fact({ category: 'hours' })),
      secret({ category: 'hours' }),
      secret({ pinned: true }),
    ];
    await open();
    expect(document.querySelector('[data-slot="over-limit"]')).toBeNull();
  });
});

describe('a fact', () => {
  it('has a word for every origin the server knows', async () => {
    expect(Object.keys(own.origin).sort()).toEqual([...knowledgeOriginSchema.options].sort());
    const answered = fact({ origin: 'answer' });
    facts = [answered];
    await open();
    expect(card(answered).querySelector('[data-slot="origin"]')?.textContent).toBe(
      own.origin.answer,
    );
  });

  it('shows the three origins, "Edited by a person", and a website fact’s quote and page', async () => {
    const manual = fact();
    const imported = fact({ origin: 'import', edited: true });
    const website = web({ pageUrl: 'https://acme.test/faq' });
    facts = [manual, imported, website];
    await open();
    const origin = (f: Fact) => card(f).querySelector('[data-slot="origin"]')?.textContent;
    expect([manual, imported, website].map(origin)).toEqual([
      own.origin.manual,
      own.origin.import,
      own.origin.website,
    ]);
    expect(card(imported).querySelector('[data-slot="edited"]')?.textContent).toBe(own.edited);
    expect(card(manual).querySelector('[data-slot="edited"]')).toBeNull();
    expect(card(website).querySelector('blockquote')?.textContent).toBe('We say so.');
    const link = card(website).querySelector('a') as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe('https://acme.test/faq');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('dir')).toBe('ltr');
    // A fact may be in another direction than the page.
    for (const part of ['[data-slot="fact-title"]', '[data-slot="fact-title"] ~ p', 'blockquote']) {
      expect(card(website).querySelector(part)?.getAttribute('dir'), part).toBe('auto');
    }
  });

  it('gives a page that is not https no link, and shows hostile text as text', async () => {
    const hostile = '<img src=x onerror="alert(1)">';
    const bad = ['javascript:alert(1)', 'http://acme.test/', 'data:text/html,x', 'not an address'];
    const found = bad.map((pageUrl) =>
      web({ pageUrl, title: hostile, content: hostile, quote: hostile }),
    );
    facts = found;
    await open();
    for (const [i, f] of found.entries()) {
      expect(card(f).querySelector('a')).toBeNull();
      expect(card(f).querySelector('[data-slot="page"] [dir="ltr"]')?.textContent).toBe(bad[i]);
      expect(card(f).querySelector('[data-slot="fact-title"]')?.textContent).toBe(hostile);
      expect(card(f).querySelector('blockquote')?.textContent).toBe(hostile);
    }
    expect(document.querySelector('img')).toBeNull();
  });

  it('is shown in the server’s order within its category', async () => {
    facts = [
      web({ position: 0 }),
      fact({ position: 7 }),
      fact({ origin: 'import', position: 3 }),
      fact({ position: 3 }),
      web({ position: 0 }),
    ];
    await open();
    expect(titles('faq')).toEqual([...facts].sort(byDisplayOrder).map((f) => f.title));
  });
});

describe('adding and editing', () => {
  it('adds with nothing but what was entered, as the server’s schema takes it', async () => {
    await open();
    await press(button(own.add));
    expect(dialog()?.textContent).toContain(own.form.help);
    expect(dialog()?.textContent).not.toContain(own.form.websiteHelp);
    for (const label of [own.form.title, own.form.content]) {
      expect(input(label).getAttribute('aria-required')).toBe('true');
      expect(input(label).getAttribute('dir')).toBe('auto');
    }
    await type(input(own.form.title), 'Open late');
    await type(input(own.form.content) as never, 'Until 9 pm.');
    await submit();
    await settle();
    const sent = callsOf('knowledge.items.create')[0]?.input;
    // No position and no pin: the server's own defaults stand.
    expect(sent).toStrictEqual({
      category: 'services',
      title: 'Open late',
      content: 'Until 9 pm.',
    });
    const schema = knowledge.items.create['~orpc'].inputSchema;
    expect(schema?.['~standard'].validate(sent)).toEqual({ value: sent });
    expect(dialog()).toBeNull();
    expect(titles('services')).toEqual(['Open late']);
    expect(said()).toBe(own.addedSaid);
    expect(document.activeElement).toBe(button(own.add));
  });

  it('adds a pinned fact in the chosen category', async () => {
    await open();
    await press(button(own.add));
    await pick(input(own.form.category) as never, 'team');
    await type(input(own.form.title), 'Ann');
    await type(input(own.form.content) as never, 'Leads the crew.');
    await press(input(own.form.pinned) as never);
    await submit();
    await settle();
    expect(callsOf('knowledge.items.create')[0]?.input).toStrictEqual({
      category: 'team',
      title: 'Ann',
      content: 'Leads the crew.',
      pinned: true,
    });
  });

  it('saves nothing when nothing was changed, so a website fact is not marked', async () => {
    const f = web();
    facts = [f];
    await open();
    await press(action(f, 'edit'));
    expect(dialog()?.textContent).toContain(own.form.websiteHelp);
    await submit();
    await settle();
    expect(writes()).toEqual([]);
    expect(dialog()).toBeNull();
  });

  it('sends only what was changed, with the version read, and keeps the focus on the fact', async () => {
    const f = fact({ version: 4, pinned: true });
    facts = [f];
    await open();
    await press(action(f, 'edit'));
    await pick(input(own.form.category) as never, 'team');
    await type(input(own.form.title), 'New title');
    await submit();
    await settle();
    expect(callsOf('knowledge.items.update')[0]?.input).toStrictEqual({
      id: f.id,
      expectedVersion: 4,
      category: 'team',
      title: 'New title',
    });
    expect(titles('team')).toEqual(['New title']);
    expect(said()).toBe(own.savedSaid);
    await vi.waitFor(() => expect(document.activeElement).toBe(action(f, 'edit')));
  });

  it('keeps what was typed after a conflict, takes the rest as read, and names that version', async () => {
    const f = fact();
    facts = [f];
    await open();
    await press(action(f, 'edit'));
    await type(input(own.form.title), 'Mine');
    facts = [{ ...f, content: 'Theirs.', version: 2 }];
    await submit();
    await settle();
    expect(one('[data-slot="conflict-note"]').textContent).toContain(words.conflict.read);
    expect(input(own.form.title).value).toBe('Mine');
    expect(input(own.form.content).value).toBe('Theirs.');
    await submit();
    await settle();
    expect(callsOf('knowledge.items.update')[1]?.input).toStrictEqual({
      id: f.id,
      expectedVersion: 2,
      title: 'Mine',
    });
    expect(dialog()).toBeNull();
  });

  it('takes title and category as read after a conflict on the content alone', async () => {
    const f = fact();
    facts = [f];
    await open();
    await press(action(f, 'edit'));
    await type(input(own.form.content) as never, 'Mine.');
    facts = [{ ...f, title: 'Theirs', category: 'team', version: 2 }];
    await submit();
    await settle();
    expect(input(own.form.title).value).toBe('Theirs');
    expect(input(own.form.category).value).toBe('team');
    await submit();
    await settle();
    expect(callsOf('knowledge.items.update')[1]?.input).toStrictEqual({
      id: f.id,
      expectedVersion: 2,
      content: 'Mine.',
    });
  });

  it('holds the save back while the version after a conflict could not be read', async () => {
    const f = fact();
    facts = [f];
    await open();
    await press(action(f, 'edit'));
    await type(input(own.form.title), 'Mine');
    facts = [{ ...f, version: 2 }];
    fake.answers['knowledge.items.list'] = () => {
      throw refusal();
    };
    await submit();
    await settle();
    expect(one('[data-slot="conflict-note"]').textContent).toContain(words.conflict.failed);
    await submit();
    await settle();
    expect(callsOf('knowledge.items.update')).toHaveLength(1);
    expect(input(own.form.title).value).toBe('Mine');
  });

  it('shows a save on its way, and is off once the workspace is read-only', async () => {
    const f = fact();
    facts = [f];
    await open();
    await press(action(f, 'edit'));
    await type(input(own.form.title), 'Mine');
    const wait = held<never>();
    fake.answers['knowledge.items.update'] = () => wait.promise;
    await submit();
    await settle();
    const save = one<HTMLButtonElement>('[role="dialog"] button[type="submit"]');
    expect(save.textContent).toBe(words.saving);
    expect(save.getAttribute('aria-disabled')).toBe('true');
    await act(async () => wait.fail(refusal('TENANT_READ_ONLY')));
    await act(async () => {
      queryClient.setQueryData(['me'], meOf({ stage: 'restricted' }));
    });
    await settle();
    expect(describedBy(save)).toContain(words.readOnly);
    await submit();
    await settle();
    expect(callsOf('knowledge.items.update')).toHaveLength(1);
  });

  it('reads the list again when the fact of the form is gone', async () => {
    const f = fact();
    facts = [f];
    await open();
    await press(action(f, 'edit'));
    await type(input(own.form.title), 'Mine');
    facts = [];
    await submit();
    await settle();
    expect(document.querySelector('[data-fact]')).toBeNull();
    expect(input(own.form.title).value).toBe('Mine');
  });

  it('refuses each code at its field, keeps what was typed, and sends a double press once', async () => {
    await open();
    await press(button(own.add));
    await type(input(own.form.title), 'T');
    for (const [path, code, label] of [
      ['title', 'knowledge_invalid_title', own.form.title],
      ['content', 'knowledge_invalid_content', own.form.content],
      ['category', 'knowledge_invalid_category', own.form.category],
      ['pinned', 'knowledge_invalid_flag', own.form.pinned],
    ] as const) {
      fake.answers['knowledge.items.create'] = () => {
        throw invalid({ path, code });
      };
      await submit();
      await settle();
      expect(input(label).getAttribute('aria-invalid'), path).toBe('true');
      expect(describedBy(input(label))).toContain(words.errors[code]);
      expect(document.querySelector('[data-slot="failed-call"]'), path).toBeNull();
      expect(document.activeElement).toBe(input(label));
    }
    expect(input(own.form.title).value).toBe('T');
    fake.calls = [];
    await press(one<HTMLButtonElement>('[role="dialog"] button[type="submit"]'), 2);
    await settle();
    expect(callsOf('knowledge.items.create')).toHaveLength(1);
  });

  it('says the limit, the position, a fact that is gone and a lost feature in the form', async () => {
    const f = fact();
    facts = [f];
    await open();
    await press(action(f, 'edit'));
    await type(input(own.form.title), 'T');
    for (const [error, text] of [
      [invalid({ path: 'items', code: 'knowledge_item_limit' }), words.errors.knowledge_item_limit],
      [
        invalid({ path: 'position', code: 'knowledge_invalid_position' }),
        words.errors.knowledge_invalid_position,
      ],
      [refusal('NOT_FOUND'), words.errors.NOT_FOUND],
      [invalid({ path: 'feature', code: 'feature_off' }), words.errorsAt.feature.feature_off],
    ] as const) {
      fake.answers['knowledge.items.update'] = () => {
        throw error;
      };
      await submit();
      await settle();
      expect(one('[data-slot="failed-call"]').textContent).toBe(text);
      expect(dialog()?.textContent).not.toContain('server text');
    }
  });
});

describe('pin, archive and restore', () => {
  it('pins and unpins with the fact’s own version, keeping the focus', async () => {
    const f = fact({ version: 3 });
    facts = [f];
    await open();
    expect(action(f, 'pin').getAttribute('aria-label')).toBe(`Pin ${f.title}`);
    await press(action(f, 'pin'), 2);
    await settle();
    expect(callsOf('knowledge.items.pin').map((c) => c.input)).toEqual([
      { id: f.id, expectedVersion: 3, pinned: true },
    ]);
    expect(card(f).querySelector('[data-slot="pinned"]')?.textContent).toBe(own.pinned);
    expect(said()).toBe(`${f.title} is pinned.`);
    expect(document.activeElement).toBe(action(f, 'pin'));
    expect(action(f, 'pin').getAttribute('aria-label')).toBe(`Unpin ${f.title}`);
    await press(action(f, 'pin'));
    await settle();
    expect(callsOf('knowledge.items.pin')[1]?.input).toEqual({
      id: f.id,
      expectedVersion: 4,
      pinned: false,
    });
    expect(card(f).querySelector('[data-slot="pinned"]')).toBeNull();
  });

  it('archives, shows the archived only when asked, and restores', async () => {
    const f = fact();
    facts = [f];
    await open();
    expect(document.querySelector('[data-slot="show-archived"]')).toBeNull();
    await press(action(f, 'archive'));
    await settle();
    expect(callsOf('knowledge.items.list')[0]?.input).toEqual({ includeArchived: true });
    expect(callsOf('knowledge.items.archive')[0]?.input).toEqual({
      id: f.id,
      expectedVersion: 1,
      archived: true,
    });
    expect(document.querySelector('[data-fact]')).toBeNull();
    expect(said()).toBe(`${f.title} is archived.`);
    expect(document.activeElement).toBe(one('[data-category="faq"] h2'));
    const show = one<HTMLButtonElement>('[data-slot="show-archived"]');
    expect(show.getAttribute('aria-expanded')).toBe('false');
    await press(show);
    expect(show.getAttribute('aria-expanded')).toBe('true');
    expect(card(f).closest('[data-slot="archived"]')).not.toBeNull();
    expect(has(f, 'edit')).toBe(false);
    await press(action(f, 'restore'));
    await settle();
    expect(callsOf('knowledge.items.archive')[1]?.input).toEqual({
      id: f.id,
      expectedVersion: 2,
      archived: false,
    });
    expect(titles('faq')).toEqual([f.title]);
    expect(said()).toBe(`${f.title} is restored.`);
    expect(document.activeElement).toBe(card(f).querySelector('[data-slot="fact-title"]'));
  });

  it('says the limit at a restore, and reads again after a conflict or a gone fact', async () => {
    const f = fact({ archived: true });
    const other = fact();
    facts = [f, other];
    await open();
    await press(one('[data-slot="show-archived"]'));
    fake.answers['knowledge.items.archive'] = () => {
      throw invalid({ path: 'items', code: 'knowledge_item_limit' });
    };
    await press(action(f, 'restore'));
    await settle();
    expect(factSaid(f)).toBe(words.errors.knowledge_item_limit);
    expect(callsOf('knowledge.items.list')).toHaveLength(1);

    fake.answers['knowledge.items.pin'] = () => {
      throw refusal('CONFLICT');
    };
    await press(action(other, 'pin'));
    await settle();
    expect(factSaid(other)).toBe(own.conflictRead);
    expect(factSaid(f)).toBe('');
    expect(callsOf('knowledge.items.list')).toHaveLength(2);

    fake.answers['knowledge.items.pin'] = () => {
      facts = [f];
      throw refusal('NOT_FOUND');
    };
    await press(action(other, 'pin'));
    await settle();
    expect(document.querySelector(`[data-fact="${other.id}"]`)).toBeNull();
    expect(said()).toBe(`${other.title}: ${words.errors.NOT_FOUND}`);
    expect(document.activeElement).toBe(one('[data-category="faq"] h2'));
  });

  it.each(['pin', 'down'])(
    'opens the archive to say at the fact why "%s" failed when someone archived it',
    async (name) => {
      const f = fact({ position: 0 });
      facts = [f, fact({ position: 1 })];
      await open();
      facts = facts.map((x) => (x.id === f.id ? { ...x, archived: true, version: 2 } : x));
      // The move writes the neighbour or the fact: either way it meets a newer list.
      fake.answers['knowledge.items.update'] = () => {
        throw refusal('CONFLICT');
      };
      await press(action(f, name));
      await settle();
      expect(card(f).closest('[data-slot="archived"]')).not.toBeNull();
      const why =
        name === 'pin'
          ? own.conflictRead
          : `Moving ${f.title} did not finish. ${words.errors.CONFLICT} The list was read again.`;
      expect(factSaid(f)).toBe(why);
      expect(said()).toBe(name === 'pin' ? `${f.title}: ${why}` : why);
      expect(document.activeElement).toBe(card(f).querySelector('[data-slot="fact-title"]'));
    },
  );

  it('follows a fact someone put into another category, and says there why', async () => {
    const f = fact();
    facts = [f];
    await open();
    facts = [{ ...f, category: 'team', version: 2 }];
    await press(action(f, 'pin'));
    await settle();
    expect(titles('team')).toEqual([f.title]);
    expect(factSaid(f)).toBe(own.conflictRead);
    expect(said()).toBe(`${f.title}: ${own.conflictRead}`);
    expect(document.activeElement).toBe(card(f).querySelector('[data-slot="fact-title"]'));
  });

  it('takes an old refusal away once the fact is saved in the form', async () => {
    const f = fact();
    facts = [f];
    await open();
    facts = [{ ...f, version: 2 }];
    await press(action(f, 'pin'));
    await settle();
    expect(factSaid(f)).toBe(own.conflictRead);
    expect(said()).toBe('');
    await press(action(f, 'edit'));
    await type(input(own.form.title), 'Mine');
    await submit();
    await settle();
    expect(titles('faq')).toEqual(['Mine']);
    expect(factSaid(f)).toBe('');
  });

  it('lists the archived by category in the server’s order, each with its category', async () => {
    const old = (over: Partial<Fact>) => fact({ archived: true, ...over });
    facts = [
      old({ category: 'team', position: 0 }),
      old({ category: 'hours', position: 5 }),
      old({ category: 'hours', position: 1 }),
    ];
    const [team, late, early] = facts as [Fact, Fact, Fact];
    await open();
    await press(one('[data-slot="show-archived"]'));
    expect(all('[data-slot="archived"] [data-fact]').map((e) => e.dataset.fact)).toEqual([
      early.id,
      late.id,
      team.id,
    ]);
    expect(all('[data-slot="archived"] [data-slot="category"]').map((e) => e.textContent)).toEqual([
      own.category.hours,
      own.category.hours,
      own.category.team,
    ]);
  });

  it('reads again when the feature was lost, and says both kinds of news to a screen reader', async () => {
    const f = fact();
    facts = [f];
    await open();
    await press(action(f, 'pin'));
    await settle();
    expect(said()).toBe(`${f.title} is pinned.`);
    fake.answers['knowledge.items.pin'] = () => {
      throw invalid({ path: 'feature', code: 'feature_off' });
    };
    await press(action(f, 'pin'));
    await settle();
    expect(factSaid(f)).toBe(words.errorsAt.feature.feature_off);
    // "is pinned" does not stand beside the refusal of the next press.
    expect(said()).toBe('');
    expect(callsOf('knowledge.items.list')).toHaveLength(2);
    for (const slot of ['facts-said', 'fact-said']) {
      expect(one(`[data-slot="${slot}"]`).getAttribute('role')).toBe('status');
    }
  });

  it('says a refused flag at the fact', async () => {
    const f = fact();
    facts = [f];
    await open();
    fake.answers['knowledge.items.pin'] = () => {
      throw invalid({ path: 'pinned', code: 'knowledge_invalid_flag' });
    };
    await press(action(f, 'pin'));
    await settle();
    expect(factSaid(f)).toBe(words.errors.knowledge_invalid_flag);
    // The next action takes the old refusal away.
    serve();
    await press(action(f, 'pin'));
    await settle();
    expect(factSaid(f)).toBe('');
  });
});

describe('up and down', () => {
  // Three at one position: moving the second up takes two writes, of the first and the third.
  const three = () => [
    fact({ position: 0 }),
    fact({ position: 0 }),
    fact({ position: 0 }),
    web({ position: 0, edited: true }),
    web({ position: 1, edited: true }),
  ];

  it('has no button at the ends of the fact’s own kind', async () => {
    facts = [...three(), fact({ category: 'team' })];
    await open();
    const moves = (f: Fact) => [has(f, 'up'), has(f, 'down')];
    expect(facts.map(moves)).toEqual([
      [false, true],
      [true, true],
      [true, false],
      [false, true],
      [true, false],
      [false, false],
    ]);
  });

  it('moves with each fact’s own version, keeps the focus and announces the place', async () => {
    // The place is counted in the category, not over all facts.
    facts = [...three(), fact({ category: 'team' })];
    const [a, b, c] = facts as [Fact, Fact, Fact];
    facts = facts.map((f) => (f.id === a.id ? { ...f, version: 5 } : f));
    await open();
    await press(action(b, 'up'));
    await settle();
    expect(callsOf('knowledge.items.update').map((call) => call.input)).toEqual([
      { id: a.id, expectedVersion: 5, position: 1 },
      { id: c.id, expectedVersion: 1, position: 1 },
    ]);
    expect(titles('faq').slice(0, 3)).toEqual([b.title, a.title, c.title]);
    expect(said()).toBe(`${b.title} is now 1 of 5 in Common questions.`);
    // First now, so there is no "Up": the focus is on the fact's "Down".
    expect(document.activeElement).toBe(action(b, 'down'));
    await press(action(b, 'down'));
    await settle();
    expect(said()).toBe(`${b.title} is now 2 of 5 in Common questions.`);
    expect(document.activeElement).toBe(action(b, 'down'));
    await press(action(b, 'down'));
    await settle();
    // Last of the hand-written ones.
    expect(document.activeElement).toBe(action(b, 'up'));
    await press(action(b, 'up'));
    await settle();
    expect(document.activeElement).toBe(action(b, 'up'));
  });

  it('holds every other action while a move is on its way', async () => {
    facts = three();
    const [a, b, c] = facts as [Fact, Fact, Fact];
    await open();
    const wait = held<never>();
    fake.answers['knowledge.items.update'] = () => wait.promise;
    await press(action(b, 'up'), 2);
    expect(action(c, 'pin').getAttribute('aria-disabled')).toBe('true');
    // Only the button pressed says that it works.
    expect(action(b, 'up').textContent).toBe(words.saving);
    expect(action(b, 'down').textContent).toBe(own.down);
    expect(action(a, 'down').disabled).toBe(false);
    await press(action(c, 'pin'));
    await press(action(a, 'down'));
    await settle();
    expect(writes()).toHaveLength(1);
    await act(async () => wait.fail(refusal('SERVICE_UNAVAILABLE')));
    await settle();
    expect(action(c, 'pin').getAttribute('aria-disabled')).toBeNull();
  });

  it.each([0, 1])('stops at a conflict on write %i, reads again and says so', async (at) => {
    facts = three();
    const [a, b] = facts as [Fact, Fact];
    await open();
    const real = fake.answers['knowledge.items.update'] as (input: unknown) => unknown;
    let count = 0;
    fake.answers['knowledge.items.update'] = (given) => {
      if (count++ === at) throw refusal('CONFLICT');
      return real(given);
    };
    await press(action(b, 'up'));
    await settle();
    expect(callsOf('knowledge.items.update')).toHaveLength(at + 1);
    expect(callsOf('knowledge.items.list')).toHaveLength(2);
    // At the fact, where the person looks, and not a second time above the list.
    expect(factSaid(b)).toBe(
      `Moving ${b.title} did not finish. ${words.errors.CONFLICT} The list was read again.`,
    );
    expect(said()).toBe('');
    // What the server holds now is what stands: nothing moved, or only the first write.
    expect(titles('faq').slice(0, 2)).toEqual(
      [...facts]
        .sort(byDisplayOrder)
        .map((f) => f.title)
        .slice(0, 2),
    );
    expect(card(a)).not.toBeNull();
    expect(document.activeElement?.closest('[data-fact]')).toBe(card(b));
  });

  it('does not claim a reading that failed', async () => {
    facts = three();
    const b = facts[1] as Fact;
    await open();
    fake.answers['knowledge.items.update'] = () => {
      throw refusal('CONFLICT');
    };
    fake.answers['knowledge.items.list'] = () => {
      throw refusal();
    };
    await press(action(b, 'up'));
    await settle();
    expect(factSaid(b)).toContain('could not be read again');
    expect(titles('faq')).toHaveLength(5);
  });

  it('says how many website facts a move marks before making it', async () => {
    facts = [web({ position: 0 }), web({ position: 0 }), web({ position: 0 })];
    const b = facts[1] as Fact;
    await open();
    await press(action(b, 'up'));
    await settle();
    expect(dialog()?.textContent).toContain('This move changes 2 facts read from your website.');
    expect(writes()).toEqual([]);
    await press(button(en.common.cancel));
    await settle();
    expect(writes()).toEqual([]);
    expect(document.activeElement).toBe(action(b, 'up'));
    await press(action(b, 'up'));
    await press(one<HTMLButtonElement>('[data-action="confirm-move"]'));
    await settle();
    expect(writes()).toHaveLength(2);
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(action(b, 'down'));
  });

  it('counts only the website facts not marked yet, and asks nothing when there is none', async () => {
    facts = [web({ position: 0 }), web({ position: 0 }), web({ position: 0, edited: true })];
    await open();
    await press(action(facts[1] as Fact, 'up'));
    await settle();
    expect(dialog()?.textContent).toContain('This move changes 1 fact read from your website.');
    await unmount();
    queryClient.clear();
    const marked = () => web({ position: 0, edited: true });
    facts = [marked(), marked(), marked()];
    serve();
    await open();
    await press(action(facts[1] as Fact, 'up'));
    await settle();
    expect(dialog()).toBeNull();
    expect(writes()).toHaveLength(2);
  });
});

describe('the page', () => {
  it('reads the facts once before it shows', async () => {
    facts = [fact()];
    await open();
    expect(callsOf('knowledge.items.list')).toHaveLength(1);
  });

  it('is off with one sentence why in a read-only workspace', async () => {
    facts = [fact({ position: 0 }), fact({ position: 1 }), fact({ archived: true })];
    const [a, b, old] = facts as [Fact, Fact, Fact];
    await open({ stage: 'restricted' });
    await press(one('[data-slot="show-archived"]'));
    const off = [
      button(own.add),
      action(a, 'down'),
      action(b, 'up'),
      action(a, 'edit'),
      action(a, 'pin'),
      action(a, 'archive'),
      action(old, 'restore'),
    ];
    for (const b of off) {
      expect(b.getAttribute('aria-disabled')).toBe('true');
      expect(describedBy(b)).toBe(words.readOnly);
      await press(b);
    }
    await settle();
    expect(writes()).toEqual([]);
    expect(dialog()).toBeNull();
    expect(all('[data-slot="read-only-note"]')).toHaveLength(1);
  });

  it('shows a failed reading with "Try again"', async () => {
    fake.answers['knowledge.items.list'] = () => {
      throw refusal('SERVICE_UNAVAILABLE');
    };
    await open();
    expect(one('[data-slot="failed-call"]').textContent).toContain(
      words.errors.SERVICE_UNAVAILABLE,
    );
    facts = [fact()];
    serve();
    await press(button(words.tryAgain));
    await settle();
    expect(titles('faq')).toEqual([facts[0]?.title]);
  });

  it('is not found without the feature or the grant, and makes no call', async () => {
    for (const me of [{ features: ['core', 'inbox.core'] }, { grants: { customize: false } }]) {
      const host = await open(me);
      expect(host.querySelector('h1')?.textContent).toBe(en.shell.notFoundTitle);
      expect(fake.calls).toEqual([]);
      await unmount();
      queryClient.clear();
      serve();
    }
  });
});
