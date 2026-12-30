// The website source and "Try a question" on the Knowledge page (TUI18S12): each state and code in
// words, when the page asks again while a site is read and when it stops, one reading per press
// also when the answer is lost, and the question with its limit, its late answers and its empty
// result. The API is faked at the client's link; everything above it is real.
import { readFileSync } from 'node:fs';
import { onlineManager } from '@tanstack/react-query';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  KNOWLEDGE_SEARCH_QUERY_MAX,
  knowledge,
  knowledgeSourceSchema,
} from '../../../../packages/api-contract/src/contract/knowledge.ts';
import { siteOf } from '../../../../packages/server/src/knowledge/site.ts';
import { queryClient } from '../../src/api';
import type { PageMe } from '../../src/page-chunk';
import {
  KnowledgePage,
  loadData,
} from '../../src/views/settings/inbox-setup/knowledge/knowledge-page';
import { QUESTION_MAX } from '../../src/views/settings/inbox-setup/knowledge/TryQuestion';
import {
  CRAWL_EVERY_MS,
  CRAWL_WAIT_MS,
  type Source,
} from '../../src/views/settings/inbox-setup/knowledge/use-source';
import { SETUP_PAGES } from '../../src/views/settings/inbox-setup/routes';
import {
  button,
  callsOf,
  describedBy,
  en,
  FEATURES,
  fake,
  hasButton,
  held,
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
const site = words.website_source;
const ask = words.question;
const ENTRY = SETUP_PAGES[2];
const HOUR = 3_600_000;
const MINUTE = 60_000;

/** What the server holds, and how far its clock is ahead of the visitor's. */
let server: Source | null;
let skew: number;
let visibility: DocumentVisibilityState;

const serverTime = (ago = 0) => new Date(Date.now() + skew - ago).toISOString();
const source = (over: Partial<Source> = {}): Source => ({
  id: 's1',
  kind: 'website',
  url: 'https://www.example.com/',
  confirmedAt: null,
  host: 'www.example.com',
  status: 'ready',
  lastCrawlAt: '2026-12-01T10:00:00.000Z',
  lastErrorCode: null,
  pagesFound: 12,
  version: 3,
  createdAt: '2026-12-01T09:00:00.000Z',
  updatedAt: serverTime(),
  ...over,
});
const running = (over: Partial<Source> = {}) =>
  source({ status: 'crawling', lastCrawlAt: null, pagesFound: 0, ...over });

const queued = () =>
  running({ status: 'queued', version: (server?.version ?? 0) + 1, updatedAt: serverTime() });

function serve() {
  fake.answers = {
    'knowledge.items.list': () => ({ items: [] }),
    'knowledge.sources.list': () => ({ sources: server === null ? [] : [server] }),
    'knowledge.sources.add': (input) => {
      // The server's own reading of an address: a bare name and `http:` become `https:`.
      const read = siteOf((input as { url: string }).url);
      if (read === null) throw invalid({ path: 'url', code: 'knowledge_url_refused' });
      server = { ...queued(), url: read.url, host: read.host };
      return server;
    },
    'knowledge.sources.crawl': () => {
      server = queued();
      return server;
    },
    'knowledge.sources.remove': () => {
      server = null;
      return { removed: true };
    },
  };
}

beforeEach(() => {
  server = null;
  skew = 0;
  visibility = 'visible';
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => visibility,
  });
  queryClient.clear();
  serve();
});
afterEach(async () => {
  vi.useRealTimers();
  await unmount();
  queryClient.clear();
});

const meWith = (over: Record<string, unknown> = {}) =>
  meOf({ features: [...FEATURES, 'knowledge.crawl'], ...over });

async function open(over: Record<string, unknown> = {}) {
  const who = meWith(over) as unknown as PageMe;
  queryClient.setQueryData(['me'], who);
  await loadData(who, queryClient, ENTRY);
  const { host } = await mount(<KnowledgePage entry={ENTRY} pages={SETUP_PAGES} />);
  return host;
}
/** Opens the page on the fake clock, so that its own timers are fake from the start. */
async function openFake(prepare: () => void) {
  vi.useFakeTimers({ now: new Date('2026-12-24T12:00:00Z') });
  prepare();
  let done = false;
  const opening = open().then(() => {
    done = true;
  });
  while (!done) await vi.advanceTimersByTimeAsync(1);
  await opening;
}

const wait = async (ms: number) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
};
const answered = async () => {
  await wait(10);
  await wait(10);
};
const show = async (state: DocumentVisibilityState) => {
  visibility = state;
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
};

const one = <E extends Element = HTMLElement>(selector: string): E => {
  const found = document.querySelector<E>(selector);
  if (!found) throw new Error(`nothing matches ${selector}`);
  return found;
};
const slot = (name: string) => document.querySelector(`[data-slot="${name}"]`);
const text = (name: string) => slot(name)?.textContent ?? '';
const part = () => one('[data-slot="website-source"]');
const reads = () => callsOf('knowledge.sources.list').length;
const sent = (name: string) => callsOf(name).map((c) => c.input);
const address = () => one<HTMLInputElement>('[data-slot="website-source"] input');
const pressAndSettle = async (target: HTMLButtonElement, times = 1) => {
  await press(target, times);
  await settle();
};
const removeNow = async () => {
  await pressAndSettle(button(site.remove));
  await pressAndSettle(one<HTMLButtonElement>('[data-action="confirm-remove"]'));
};

describe('the website source', () => {
  it('asks for an address when there is none and sends what was typed, once', async () => {
    await open();
    expect(part().textContent).toContain(site.none);
    await type(address(), 'example.com');
    await pressAndSettle(button(site.add), 2);
    expect(sent('knowledge.sources.add')).toStrictEqual([{ url: 'example.com' }]);
    expect(text('source-address')).toBe('https://example.com/');
    expect(slot('source-address')?.querySelector('[dir="ltr"]')?.textContent).toBe(
      'https://example.com/',
    );
    expect(text('source-state')).toBe(site.state.queued);
    expect(text('source-last-run')).toBe(site.never);
    expect(slot('source-pages')).toBeNull();
    expect(slot('source-empty')).toBeNull();
    expect(hasButton(site.readNow)).toBe(false);
    expect(document.activeElement?.textContent).toBe(site.title);
  });

  it('shows an http address as the server answers it, with https', async () => {
    await open();
    await type(address(), 'http://www.example.com/about');
    await pressAndSettle(button(site.add));
    expect(text('source-address')).toBe('https://www.example.com/about');
  });

  it('sends an untouched form as it is, and says in words why it is refused', async () => {
    await open();
    await pressAndSettle(button(site.add));
    expect(sent('knowledge.sources.add')).toStrictEqual([{ url: '' }]);
    expect(text('source-problem')).toBe(site.refused.knowledge_url_refused);
    expect(server).toBeNull();
  });

  it('sends on Enter, and what the contract takes', async () => {
    await open();
    await type(address(), 'example.com');
    await act(async () => address().form?.requestSubmit());
    await settle();
    expect(callsOf('knowledge.sources.add')).toHaveLength(1);
    const schema = knowledge.sources.add['~orpc'].inputSchema as { parse: (v: unknown) => unknown };
    const [input] = sent('knowledge.sources.add');
    expect(schema.parse(input)).toStrictEqual(input);
  });

  it('uses fixtures the contract accepts', () => {
    expect(knowledgeSourceSchema.parse(source())).toStrictEqual(
      source({ updatedAt: expect.any(String) }),
    );
  });

  it.each(['idle', 'queued', 'crawling', 'ready', 'failed'] as const)(
    'names the state %s in words, announced',
    async (status) => {
      server = source({ status });
      await open();
      const state = one('[data-slot="source-state"]');
      expect(state.textContent).toBe(site.state[status]);
      expect(state.getAttribute('role')).toBe('status');
    },
  );

  it('shows the last run and the pages read, the only number', async () => {
    server = source();
    await open();
    expect(text('source-pages')).toBe('12 pages read');
    expect(text('source-last-run')).toContain('12/1/26');
    const rest = part().cloneNode(true) as HTMLElement;
    rest.querySelector('[data-slot="source-last-run"]')?.remove();
    expect(rest.textContent?.match(/\d+/g)).toEqual(['12']);
  });

  it('says one page in the singular', async () => {
    server = source({ pagesFound: 1 });
    await open();
    expect(text('source-pages')).toBe('1 page read');
  });

  it('says why a reading may have found no page, as no error', async () => {
    server = source({ pagesFound: 0 });
    await open();
    expect(text('source-empty')).toBe(site.noPages);
    expect(slot('source-pages')).toBeNull();
    expect(slot('source-failure')).toBeNull();
  });

  it('says that no facts were made because nothing may go to the AI, as no error', async () => {
    server = source({ lastErrorCode: 'ai_off' });
    await open();
    expect(text('source-ai-off')).toBe(site.aiOff);
    expect(slot('source-failure')).toBeNull();
    await unmount();
    queryClient.clear();
    server = source();
    await open();
    expect(slot('source-ai-off')).toBeNull();
  });

  const codes = [
    'knowledge_crawl_failed',
    'robots_unavailable',
    'knowledge_url_refused',
    'timeout',
    'connect_failed',
    'dns_failed',
    'tls',
    'response_too_large',
    'address_not_public',
    'host_not_allowed',
    'host_blocked',
    'self_host',
  ] as const;

  it('has a text of its own for each code a source gets, and no other', () => {
    expect(Object.keys(site.failure).sort()).toEqual([...codes, 'unknown'].sort());
    expect(new Set(Object.values(site.failure)).size).toBe(codes.length + 1);
  });

  it.each(codes)('says the failure %s in words', async (code) => {
    server = source({ status: 'failed', lastErrorCode: code, pagesFound: 0 });
    await open();
    expect(text('source-failure')).toBe(site.failure[code]);
    expect(hasButton(site.readNow)).toBe(true);
  });

  it.each(['too_many_redirects', 'brand_new'])('names the unknown code %s', async (code) => {
    server = source({ status: 'failed', lastErrorCode: code });
    await open();
    expect(text('source-failure')).toBe(`The site could not be read (${code}).`);
  });

  it.each(['knowledge_url_refused', 'knowledge_one_source', 'knowledge_crawl_limit'] as const)(
    'refuses an address with %s in words and keeps what was typed',
    async (code) => {
      fake.answers['knowledge.sources.add'] = () => {
        throw invalid({ path: 'url', code });
      };
      await open();
      await type(address(), 'intranet');
      await pressAndSettle(button(site.add));
      expect(text('source-problem')).toBe(site.refused[code]);
      expect(address().value).toBe('intranet');
      expect(address().getAttribute('aria-invalid')).toBe('true');
      expect(describedBy(address())).toContain(site.refused[code]);
      expect(document.body.textContent).not.toContain('server text');
    },
  );

  it.each([
    ['knowledge_crawl_limit', invalid({ path: 'id', code: 'knowledge_crawl_limit' })],
    ['feature_off', invalid({ path: 'feature', code: 'feature_off' })],
  ] as const)('refuses a new reading with %s in words', async (code, error) => {
    server = source();
    fake.answers['knowledge.sources.crawl'] = () => {
      throw error;
    };
    await open();
    await pressAndSettle(button(site.readNow));
    expect(text('source-problem')).toBe(site.refused[code]);
    expect(hasButton(site.readNow)).toBe(true);
  });

  it.each(['CONFLICT', 'NOT_FOUND'] as const)('says %s and reads the list again', async (code) => {
    server = source();
    fake.answers['knowledge.sources.crawl'] = () => {
      throw refusal(code);
    };
    await open();
    const before = reads();
    await pressAndSettle(button(site.readNow));
    expect(text('source-problem')).toBe(words.errors[code]);
    expect(reads()).toBe(before + 1);
  });

  it('takes "already running" for a reading under way, not for an error', async () => {
    server = source();
    fake.answers['knowledge.sources.crawl'] = () => {
      server = running();
      throw invalid({ path: 'id', code: 'knowledge_crawl_running' });
    };
    await open();
    await pressAndSettle(button(site.readNow));
    expect(text('source-said')).toBe(site.stillReading);
    expect(text('source-problem')).toBe('');
    expect(hasButton(site.readNow)).toBe(false);
  });

  it('names what Remove archives, and removes only when confirmed', async () => {
    server = source();
    await open();
    await pressAndSettle(button(site.remove));
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain(site.confirm.text);
    await pressAndSettle(button(en.common.cancel));
    expect(callsOf('knowledge.sources.remove')).toHaveLength(0);
    expect(document.activeElement).toBe(button(site.remove));

    const facts = callsOf('knowledge.items.list').length;
    await removeNow();
    expect(sent('knowledge.sources.remove')).toStrictEqual([{ id: 's1', expectedVersion: 3 }]);
    expect(text('source-said')).toBe(site.removedSaid);
    expect(address().value).toBe('');
    expect(callsOf('knowledge.items.list').length).toBe(facts + 1);
    expect(document.activeElement?.textContent).toBe(site.title);
  });

  it('after a conflict on Remove reads again and names the new version', async () => {
    server = source();
    fake.answers['knowledge.sources.remove'] = (input) => {
      if ((input as { expectedVersion: number }).expectedVersion === 3) {
        server = source({ version: 4 });
        throw refusal('CONFLICT');
      }
      server = null;
      return { removed: true };
    };
    await open();
    await removeNow();
    expect(text('source-problem')).toBe(words.errors.CONFLICT);
    await removeNow();
    expect(sent('knowledge.sources.remove')).toStrictEqual([
      { id: 's1', expectedVersion: 3 },
      { id: 's1', expectedVersion: 4 },
    ]);
    expect(text('source-problem')).toBe('');
  });

  it('shows loading, then an error with "Try again" that reads once more', async () => {
    const list = held<{ sources: Source[] }>();
    fake.answers['knowledge.sources.list'] = () => list.promise;
    const who = meWith() as unknown as PageMe;
    queryClient.setQueryData(['me'], who);
    await mount(<KnowledgePage entry={ENTRY} pages={SETUP_PAGES} />);
    expect(part().querySelector('[data-slot="setup-loading"]')).not.toBeNull();
    await act(async () => list.fail(refusal('SERVICE_UNAVAILABLE')));
    await settle();
    expect(part().textContent).toContain(words.errors.SERVICE_UNAVAILABLE);
    serve();
    await pressAndSettle(button(words.tryAgain));
    expect(part().textContent).toContain(site.none);
  });

  it('is off with one sentence in a read-only workspace', async () => {
    server = source();
    await open({ stage: 'restricted' });
    expect(text('website-source')).toContain(words.readOnly);
    for (const name of [site.readNow, site.remove]) {
      expect(button(name).getAttribute('aria-disabled')).toBe('true');
      expect(describedBy(button(name))).toContain(words.readOnly);
      await pressAndSettle(button(name));
    }
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(callsOf('knowledge.sources.crawl')).toHaveLength(0);
  });

  it('adds nothing in a read-only workspace, not even on Enter', async () => {
    await open({ stage: 'restricted' });
    await type(address(), 'example.com');
    await pressAndSettle(button(site.add));
    await act(async () => address().form?.requestSubmit());
    await settle();
    expect(callsOf('knowledge.sources.add')).toHaveLength(0);
  });

  it('makes no call and shows no text without knowledge.crawl', async () => {
    server = source();
    await open({ features: FEATURES });
    expect(slot('website-source')).toBeNull();
    expect(fake.calls.filter((c) => c.name.startsWith('knowledge.sources'))).toEqual([]);
    for (const value of [site.title, site.address, site.add, site.readNow, site.remove]) {
      expect(document.body.textContent).not.toContain(value);
    }
    expect(slot('try-question')).not.toBeNull();
  });
});

describe('a press that costs', () => {
  it('reads once on a double press', async () => {
    server = source();
    await open();
    await pressAndSettle(button(site.readNow), 2);
    expect(sent('knowledge.sources.crawl')).toStrictEqual([{ id: 's1' }]);
  });

  it('after a lost answer of add reads the list and shows what went through', async () => {
    const add = fake.answers['knowledge.sources.add'] as (input: unknown) => unknown;
    fake.answers['knowledge.sources.add'] = (input) => {
      add(input);
      throw refusal();
    };
    await open();
    await type(address(), 'example.com');
    const before = reads();
    await pressAndSettle(button(site.add), 2);
    expect(reads()).toBe(before + 1);
    expect(callsOf('knowledge.sources.add')).toHaveLength(1);
    expect(text('source-state')).toBe(site.state.queued);
    expect(text('source-problem')).toBe('');
  });

  it('after a lost answer that did nothing says so and offers it again', async () => {
    fake.answers['knowledge.sources.add'] = () => {
      throw refusal();
    };
    await open();
    await type(address(), 'example.com');
    await pressAndSettle(button(site.add));
    expect(text('source-problem')).toBe(words.noAnswer);
    expect(button(site.add).getAttribute('aria-disabled')).toBeNull();
    expect(address().value).toBe('example.com');
  });

  it('offers add again only once the list was read', async () => {
    fake.answers['knowledge.sources.add'] = () => {
      throw refusal();
    };
    await open();
    await type(address(), 'example.com');
    fake.answers['knowledge.sources.list'] = () => {
      throw refusal();
    };
    await pressAndSettle(button(site.add));
    expect(button(site.add).getAttribute('aria-disabled')).toBe('true');
    expect(describedBy(button(site.add))).toContain(site.unread);
    await pressAndSettle(button(site.add));
    await act(async () => address().form?.requestSubmit());
    await settle();
    expect(callsOf('knowledge.sources.add')).toHaveLength(1);
    serve();
    await pressAndSettle(button(words.tryAgain));
    expect(button(site.add).getAttribute('aria-disabled')).toBeNull();
    expect(slot('source-unread')).toBeNull();
  });

  it('after a lost answer of crawl waits for the reading it started', async () => {
    server = source();
    fake.answers['knowledge.sources.crawl'] = () => {
      server = queued();
      throw refusal();
    };
    await open();
    await pressAndSettle(button(site.readNow), 2);
    expect(callsOf('knowledge.sources.crawl')).toHaveLength(1);
    expect(text('source-state')).toBe(site.state.queued);
    expect(text('source-problem')).toBe('');
    expect(hasButton(site.readNow)).toBe(false);
  });

  it('after a lost answer of a reading that is done already says no error', async () => {
    server = source();
    fake.answers['knowledge.sources.crawl'] = () => {
      server = source({ lastCrawlAt: '2026-12-02T10:00:00.000Z', version: 6 });
      throw refusal();
    };
    await open();
    await pressAndSettle(button(site.readNow));
    expect(text('source-problem')).toBe('');
  });

  it('after a lost answer of a reading that broke off already shows why, and no error of the press', async () => {
    server = source();
    fake.answers['knowledge.sources.crawl'] = () => {
      // A reading that breaks off for good leaves the time of the last finished one as it was.
      server = source({ status: 'failed', lastErrorCode: 'knowledge_crawl_failed', version: 6 });
      throw refusal();
    };
    await open();
    await pressAndSettle(button(site.readNow));
    expect(text('source-failure')).toBe(site.failure.knowledge_crawl_failed);
    expect(text('source-problem')).toBe('');
  });

  /** What the client makes of a gateway that gave up on a call the server may still have done. */
  const gatewayTimeout = () => Object.assign(refusal('GATEWAY_TIMEOUT'), { status: 504 });
  const timeout = () => Object.assign(refusal('TIMEOUT'), { status: 408 });

  it.each([
    ['of a gateway', gatewayTimeout],
    ['of a request', timeout],
  ])('takes the time limit %s for a lost answer: add went through', async (_of, limit) => {
    const add = fake.answers['knowledge.sources.add'] as (input: unknown) => unknown;
    fake.answers['knowledge.sources.add'] = (input) => {
      add(input);
      throw limit();
    };
    await open();
    await type(address(), 'example.com');
    await pressAndSettle(button(site.add));
    expect(text('source-state')).toBe(site.state.queued);
    expect(text('source-problem')).toBe('');
  });

  it('takes the time limit of a gateway for a lost answer: crawl waits for the list', async () => {
    server = source();
    fake.answers['knowledge.sources.crawl'] = () => {
      throw gatewayTimeout();
    };
    await open();
    fake.answers['knowledge.sources.list'] = () => {
      throw refusal();
    };
    await pressAndSettle(button(site.readNow));
    expect(text('source-problem')).toContain('GATEWAY_TIMEOUT');
    expect(button(site.readNow).getAttribute('aria-disabled')).toBe('true');
    expect(describedBy(button(site.readNow))).toContain(site.unread);
    await pressAndSettle(button(site.readNow));
    expect(callsOf('knowledge.sources.crawl')).toHaveLength(1);
  });

  it('without a connection offers crawl again only once the list was read', async () => {
    server = source();
    fake.answers['knowledge.sources.crawl'] = () => {
      onlineManager.setOnline(false);
      throw refusal();
    };
    queryClient.mount();
    try {
      await open();
      const before = reads();
      await pressAndSettle(button(site.readNow));
      expect(reads()).toBe(before);
      expect(button(site.readNow).getAttribute('aria-disabled')).toBe('true');
      await pressAndSettle(button(site.readNow));
      server = queued();
      await act(async () => onlineManager.setOnline(true));
      await settle();
      expect(callsOf('knowledge.sources.crawl')).toHaveLength(1);
      expect(text('source-state')).toBe(site.state.queued);
      expect(text('source-problem')).toBe('');
      expect(hasButton(site.readNow)).toBe(false);
    } finally {
      onlineManager.setOnline(true);
      queryClient.unmount();
    }
  });

  it('says "still reading" also while the list cannot be read, and waits once it can', async () => {
    server = source();
    fake.answers['knowledge.sources.crawl'] = () => {
      server = running();
      throw invalid({ path: 'id', code: 'knowledge_crawl_running' });
    };
    await open();
    fake.answers['knowledge.sources.list'] = () => {
      throw refusal();
    };
    await pressAndSettle(button(site.readNow));
    expect(text('source-said')).toBe(site.stillReading);
    serve();
    await pressAndSettle(button(words.tryAgain));
    expect(text('source-said')).toBe(site.stillReading);
    expect(hasButton(site.readNow)).toBe(false);
  });

  it('reads the facts again when the website turns out to be removed', async () => {
    server = source();
    fake.answers['knowledge.sources.crawl'] = () => {
      server = null;
      throw refusal('NOT_FOUND');
    };
    await open();
    const facts = callsOf('knowledge.items.list').length;
    await pressAndSettle(button(site.readNow));
    expect(text('source-problem')).toBe(words.errors.NOT_FOUND);
    expect(part().textContent).toContain(site.none);
    expect(callsOf('knowledge.items.list').length).toBe(facts + 1);
  });

  it('offers crawl again only once the list was read', async () => {
    server = source();
    fake.answers['knowledge.sources.crawl'] = () => {
      throw refusal();
    };
    await open();
    fake.answers['knowledge.sources.list'] = () => {
      throw refusal();
    };
    await pressAndSettle(button(site.readNow));
    expect(button(site.readNow).getAttribute('aria-disabled')).toBe('true');
    await pressAndSettle(button(site.readNow));
    expect(callsOf('knowledge.sources.crawl')).toHaveLength(1);
    fake.answers['knowledge.sources.list'] = () => ({ sources: [server] });
    await pressAndSettle(button(words.tryAgain));
    expect(button(site.readNow).getAttribute('aria-disabled')).toBeNull();
    expect(text('source-problem')).toBe(words.noAnswer);
  });
});

describe('asking again while a site is read', () => {
  /** A server that keeps touching the source: only the page's own wait can end this. */
  const fresh = () => {
    fake.answers['knowledge.sources.list'] = () => ({
      sources: [{ ...(server as Source), updatedAt: serverTime() }],
    });
  };
  const PER_WAIT = CRAWL_WAIT_MS / CRAWL_EVERY_MS;

  it('keeps the server\u2019s times: every 5 seconds, for 30 minutes', () => {
    expect(CRAWL_EVERY_MS).toBe(5_000);
    const stale = /CRAWL_STALE_MINUTES = (\d+);/.exec(
      readFileSync('packages/server/src/knowledge/sources.ts', 'utf8'),
    )?.[1];
    expect(CRAWL_WAIT_MS).toBe(Number(stale) * MINUTE);
  });

  it.each(['queued', 'crawling'] as const)('asks every 5 seconds while %s', async (status) => {
    await openFake(() => {
      server = running({ status });
    });
    const at = reads();
    await wait(4_900);
    expect(reads()).toBe(at);
    await wait(200);
    expect(reads()).toBe(at + 1);
    await wait(30_000);
    expect(reads()).toBe(at + 7);
  });

  it('does not ask in a hidden page, and at once when it is shown', async () => {
    await openFake(() => {
      server = running();
    });
    const at = reads();
    await show('hidden');
    await wait(5 * MINUTE);
    expect(reads()).toBe(at);
    await show('visible');
    await wait(10);
    expect(reads()).toBe(at + 1);
    await wait(10_100);
    expect(reads()).toBe(at + 3);
  });

  it('sees a reading that finished while the page was hidden for an hour', async () => {
    await openFake(() => {
      server = running();
    });
    await show('hidden');
    await wait(HOUR);
    server = source();
    await show('visible');
    await answered();
    expect(text('source-state')).toBe(site.state.ready);
    expect(text('source-said')).toBe('');
  });

  it.each(['ready', 'failed'] as const)('stops at %s and reads the facts again', async (status) => {
    await openFake(() => {
      server = running();
    });
    const facts = callsOf('knowledge.items.list').length;
    await wait(11_000);
    expect(callsOf('knowledge.items.list').length).toBe(facts);
    server = source({ status, lastErrorCode: status === 'failed' ? 'timeout' : null });
    await wait(5_000);
    await answered();
    const at = reads();
    expect(text('source-state')).toBe(site.state[status]);
    expect(callsOf('knowledge.items.list').length).toBe(facts + 1);
    await wait(HOUR);
    expect(reads()).toBe(at);
    expect(hasButton(site.readNow)).toBe(true);
    expect(text('source-said')).toBe('');
  });

  it('gives up after 30 minutes of its own waiting, with the button back', async () => {
    await openFake(() => {
      server = running();
      fresh();
    });
    const at = reads();
    await wait(CRAWL_WAIT_MS - MINUTE);
    expect(hasButton(site.readNow)).toBe(false);
    await wait(2 * MINUTE);
    // The answers take a moment each, so the last wait may hold one ask fewer.
    expect(reads() - at).toBeGreaterThanOrEqual(PER_WAIT - 1);
    expect(reads() - at).toBeLessThanOrEqual(PER_WAIT);
    const end = reads();
    await wait(HOUR);
    expect(reads()).toBe(end);
    expect(text('source-said')).toBe(site.stalled);
    expect(hasButton(site.readNow)).toBe(true);
  });

  it('waits anew for 30 minutes after "Read the site now"', async () => {
    await openFake(() => {
      server = running();
      fresh();
    });
    await wait(CRAWL_WAIT_MS + MINUTE);
    await press(button(site.readNow));
    await answered();
    expect(text('source-said')).toBe('');
    const at = reads();
    await wait(MINUTE);
    expect(reads() - at).toBeGreaterThanOrEqual(11);
    expect(hasButton(site.readNow)).toBe(false);
  });

  it('gives up when the source was last touched 30 minutes ago', async () => {
    await openFake(() => {
      server = running({ updatedAt: serverTime(29 * MINUTE) });
    });
    const at = reads();
    await wait(10 * MINUTE);
    expect(reads() - at).toBeGreaterThanOrEqual(11);
    expect(reads() - at).toBeLessThanOrEqual(12);
    expect(text('source-said')).toBe(site.stalled);
    expect(hasButton(site.readNow)).toBe(true);
  });

  it('does not ask at all about a source that is that old already', async () => {
    await openFake(() => {
      server = running({ updatedAt: serverTime(31 * MINUTE) });
    });
    const at = reads();
    await wait(HOUR);
    expect(reads()).toBe(at);
    expect(text('source-said')).toBe(site.stalled);
    expect(hasButton(site.readNow)).toBe(true);
  });

  it('with a clock an hour behind, ends an old reading by its own wait', async () => {
    await openFake(() => {
      skew = HOUR;
      server = running({ updatedAt: serverTime(40 * MINUTE) });
    });
    const at = reads();
    await wait(HOUR);
    expect(reads() - at).toBeGreaterThanOrEqual(PER_WAIT - 1);
    expect(reads() - at).toBeLessThanOrEqual(PER_WAIT);
    expect(text('source-said')).toBe(site.stalled);
    expect(hasButton(site.readNow)).toBe(true);
  });

  it('with a clock an hour ahead, lets the server say that it is still reading', async () => {
    await openFake(() => {
      skew = -HOUR;
      server = running();
      fake.answers['knowledge.sources.crawl'] = () => {
        throw invalid({ path: 'id', code: 'knowledge_crawl_running' });
      };
    });
    const at = reads();
    await wait(MINUTE);
    expect(reads()).toBe(at);
    expect(text('source-said')).toBe(site.stalled);
    await press(button(site.readNow));
    await answered();
    expect(text('source-said')).toBe(site.stillReading);
    expect(hasButton(site.readNow)).toBe(false);
    const after = reads();
    await wait(MINUTE);
    expect(reads() - after).toBeGreaterThanOrEqual(11);
    expect(text('source-said')).toBe(site.stillReading);
  });

  it('with a clock an hour ahead, waits for a reading it just asked for', async () => {
    await openFake(() => {
      skew = -HOUR;
      server = source();
    });
    await press(button(site.readNow));
    await answered();
    const at = reads();
    server = running();
    await wait(MINUTE);
    expect(reads() - at).toBeGreaterThanOrEqual(11);
    expect(hasButton(site.readNow)).toBe(false);
    server = source();
    await wait(5_000);
    await answered();
    // The next wait trusts the clock again until the server says otherwise.
    expect(hasButton(site.readNow)).toBe(true);
    expect(text('source-said')).toBe('');
  });

  it('waits for a new reading whose answer got lost after it gave up on one', async () => {
    await openFake(() => {
      server = running();
      fresh();
    });
    await wait(CRAWL_WAIT_MS + MINUTE);
    expect(text('source-said')).toBe(site.stalled);
    fake.answers['knowledge.sources.crawl'] = () => {
      server = queued();
      throw refusal();
    };
    await press(button(site.readNow));
    await answered();
    expect(text('source-problem')).toBe('');
    expect(text('source-said')).toBe('');
    expect(hasButton(site.readNow)).toBe(false);
    const at = reads();
    await wait(MINUTE);
    expect(reads() - at).toBeGreaterThanOrEqual(11);
    // This wait ends as any other: it is not begun again and again.
    await wait(CRAWL_WAIT_MS);
    expect(text('source-said')).toBe(site.stalled);
    const end = reads();
    await wait(HOUR);
    expect(reads()).toBe(end);
    // The next press whose answer gets lost is waited for as the first was.
    await press(button(site.readNow));
    await answered();
    expect(text('source-said')).toBe('');
    expect(hasButton(site.readNow)).toBe(false);
  });

  it('with a clock an hour ahead, waits for an added website whose answer got lost', async () => {
    await openFake(() => {
      skew = -HOUR;
    });
    const add = fake.answers['knowledge.sources.add'] as (input: unknown) => unknown;
    fake.answers['knowledge.sources.add'] = (input) => {
      add(input);
      throw refusal();
    };
    await type(address(), 'example.com');
    await press(button(site.add));
    await answered();
    const at = reads();
    await wait(MINUTE);
    expect(reads() - at).toBeGreaterThanOrEqual(11);
    expect(text('source-said')).toBe('');
    expect(callsOf('knowledge.sources.add')).toHaveLength(1);
  });

  it('does not bring a removed website back with a list asked for before', async () => {
    await openFake(() => {
      server = running();
    });
    const list = held<{ sources: Source[] }>();
    const old = { sources: [server as unknown as Source] };
    fake.answers['knowledge.sources.list'] = () => list.promise;
    await wait(CRAWL_EVERY_MS);
    await press(button(site.remove));
    await answered();
    await press(one<HTMLButtonElement>('[data-action="confirm-remove"]'));
    await answered();
    await act(async () => list.release(old));
    await answered();
    expect(part().textContent).toContain(site.none);
    expect(text('source-said')).toBe(site.removedSaid);
  });

  /** A reading the page learns of only from the list it reads after a refused "Remove". */
  const learnFromRemove = async (next: () => Source) => {
    fake.answers['knowledge.sources.remove'] = () => {
      server = next();
      throw refusal('CONFLICT');
    };
    await press(button(site.remove));
    await answered();
    await press(one<HTMLButtonElement>('[data-action="confirm-remove"]'));
    await answered();
  };

  it('asks about a later reading again after it gave up on one', async () => {
    await openFake(() => {
      server = running();
      fresh();
    });
    await wait(CRAWL_WAIT_MS + MINUTE);
    expect(text('source-said')).toBe(site.stalled);
    serve();
    await learnFromRemove(() => source());
    expect(text('source-state')).toBe(site.state.ready);
    await learnFromRemove(() => running());
    const at = reads();
    await wait(MINUTE);
    expect(reads() - at).toBeGreaterThanOrEqual(11);
    expect(text('source-said')).toBe('');
  });

  it('judges a later reading by its age again once the one it asked for ended', async () => {
    await openFake(() => {
      server = source();
    });
    await press(button(site.readNow));
    await answered();
    server = source();
    await wait(CRAWL_EVERY_MS);
    await answered();
    await learnFromRemove(() => running({ updatedAt: serverTime(31 * MINUTE) }));
    const at = reads();
    await wait(MINUTE);
    expect(reads()).toBe(at);
    expect(text('source-said')).toBe(site.stalled);
  });

  it('with a clock an hour ahead, waits for the reading a new website starts', async () => {
    await openFake(() => {
      skew = -HOUR;
    });
    await type(address(), 'example.com');
    await press(button(site.add));
    await answered();
    const at = reads();
    await wait(MINUTE);
    expect(reads() - at).toBeGreaterThanOrEqual(11);
    expect(text('source-said')).toBe('');
  });

  it('asks no more once the page is gone', async () => {
    await openFake(() => {
      server = running();
    });
    // Unmounting forgets the calls made so far: any counted from here on is a new one.
    await unmount();
    await wait(HOUR);
    expect(reads()).toBe(0);
  });
});

describe('try a question', () => {
  const input = () => one<HTMLInputElement>('[data-slot="try-question"] input');
  const said = () => text('question-said');
  const fact = (id: string, title: string) => ({
    id,
    category: 'pricing' as const,
    title,
    content: `About ${title}`,
  });
  const enter = async () => {
    await act(async () => input().form?.requestSubmit());
    await settle();
  };
  const titles = () => [...document.querySelectorAll('[data-found] h4')].map((h) => h.textContent);

  beforeEach(() => {
    fake.answers['knowledge.search'] = () => ({ facts: [fact('a', 'Prices')] });
  });

  it('asks on the button or Enter, never while typing', async () => {
    await open();
    await type(input(), 'What does it cost?');
    await settle();
    expect(callsOf('knowledge.search')).toHaveLength(0);
    await enter();
    await pressAndSettle(button(ask.ask));
    expect(sent('knowledge.search')).toStrictEqual([
      { query: 'What does it cost?' },
      { query: 'What does it cost?' },
    ]);
    const schema = knowledge.search['~orpc'].inputSchema as { parse: (v: unknown) => unknown };
    expect(schema.parse(sent('knowledge.search')[0])).toStrictEqual(sent('knowledge.search')[0]);
  });

  it('shows the facts in their order and announces how many', async () => {
    fake.answers['knowledge.search'] = () => ({
      facts: [fact('b', 'Second best'), fact('a', 'Also')],
    });
    await open();
    await type(input(), 'cost');
    await enter();
    expect(titles()).toEqual(['Second best', 'Also']);
    expect(said()).toBe('2 facts found.');
    expect(one('[data-slot="question-said"]').getAttribute('role')).toBe('status');
    expect(text('try-question')).toContain(ask.factsTitle);
    expect(text('question-always')).toBe(ask.always.replace('{{max}}', '60'));
    expect(text('try-question')).toContain(words.knowledge.category.pricing);
  });

  it('marks a fact the AI for customers does not get', async () => {
    fake.answers['knowledge.items.list'] = () => ({
      items: [
        { ...fact('a', 'Prices'), audience: 'internal' },
        { ...fact('b', 'Second'), audience: 'public' },
      ],
    });
    fake.answers['knowledge.search'] = () => ({
      facts: [fact('a', 'Prices'), fact('b', 'Second')],
    });
    await open();
    await type(input(), 'cost');
    await enter();
    const mark = (id: string) =>
      document.querySelector(`[data-found="${id}"] [data-slot="internal"]`)?.textContent;
    expect([mark('a'), mark('b')]).toEqual([words.knowledge.internal, undefined]);
    // Nor does the sentence under them say that the AI looks every fact up as this field does.
    expect(text('question-always')).toContain(words.knowledge.internal);
  });

  it('words "nothing found" so that pinned and basic facts are still given', async () => {
    fake.answers['knowledge.search'] = () => ({ facts: [] });
    await open();
    await type(input(), 'cost');
    await enter();
    expect(said()).toBe(
      'No fact matches this question. Pinned and basic facts are still given to the AI.',
    );
    expect(text('try-question')).not.toContain(ask.factsTitle);
  });

  it('takes 500 characters and refuses 501 without a call', async () => {
    expect(QUESTION_MAX).toBe(KNOWLEDGE_SEARCH_QUERY_MAX);
    await open();
    await type(input(), 'q'.repeat(500));
    await enter();
    expect(sent('knowledge.search')).toStrictEqual([{ query: 'q'.repeat(500) }]);
    await type(input(), 'q'.repeat(501));
    await enter();
    expect(callsOf('knowledge.search')).toHaveLength(1);
    expect(said()).toBe(ask.long.replace('{{max}}', '500'));
    expect(input().getAttribute('aria-invalid')).toBe('true');
    expect(describedBy(input())).toContain(said());
    expect(input().value).toHaveLength(501);
    expect(titles()).toEqual([]);
  });

  it('sends no empty question', async () => {
    await open();
    await type(input(), '   ');
    await enter();
    expect(callsOf('knowledge.search')).toHaveLength(0);
    expect(said()).toBe(ask.empty);
  });

  it('asks one question once on a double press', async () => {
    const answer = held<unknown>();
    fake.answers['knowledge.search'] = () => answer.promise;
    await open();
    await type(input(), 'cost');
    await pressAndSettle(button(ask.ask), 2);
    await enter();
    expect(callsOf('knowledge.search')).toHaveLength(1);
    expect(said()).toBe(ask.asking);
    expect(document.querySelector('[data-action="ask"]')?.getAttribute('aria-disabled')).toBe(
      'true',
    );
    await act(async () => answer.release({ facts: [] }));
    await settle();
    await pressAndSettle(button(ask.ask));
    expect(callsOf('knowledge.search')).toHaveLength(2);
  });

  it('drops the late answer of an older question', async () => {
    const answers = [held<unknown>(), held<unknown>()];
    let n = 0;
    fake.answers['knowledge.search'] = () => answers[n++]?.promise;
    await open();
    await type(input(), 'first');
    await enter();
    await type(input(), 'second');
    await enter();
    await act(async () => answers[1]?.release({ facts: [fact('b', 'Newer')] }));
    await settle();
    await act(async () => answers[0]?.release({ facts: [fact('a', 'Older')] }));
    await settle();
    expect(titles()).toEqual(['Newer']);
    expect(said()).toBe('1 fact found.');
  });

  it('says a failure with "Try again", which asks the same question', async () => {
    fake.answers['knowledge.search'] = () => {
      throw refusal('RATE_LIMITED');
    };
    await open();
    await type(input(), 'cost');
    await enter();
    expect(text('try-question')).toContain(words.errors.RATE_LIMITED);
    expect(input().value).toBe('cost');
    fake.answers['knowledge.search'] = () => ({ facts: [] });
    await type(input(), 'other');
    await pressAndSettle(button(words.tryAgain));
    expect(sent('knowledge.search')).toStrictEqual([{ query: 'cost' }, { query: 'cost' }]);
    expect(text('try-question')).not.toContain(words.errors.RATE_LIMITED);
  });

  it('keeps the focus while it tries again, and goes on from the heading', async () => {
    fake.answers['knowledge.search'] = () => {
      throw refusal();
    };
    await open();
    await type(input(), 'cost');
    await enter();
    const answer = held<unknown>();
    fake.answers['knowledge.search'] = () => answer.promise;
    const again = button(words.tryAgain);
    await pressAndSettle(again, 2);
    expect(document.activeElement).toBe(again);
    expect(again.getAttribute('aria-disabled')).toBe('true');
    expect(callsOf('knowledge.search')).toHaveLength(2);
    await act(async () => answer.release({ facts: [fact('a', 'Prices')] }));
    await settle();
    expect(titles()).toEqual(['Prices']);
    expect(text('try-question')).not.toContain(words.noAnswer);
    expect(document.activeElement?.textContent).toBe(ask.title);
  });

  it('stays on in a read-only workspace', async () => {
    await open({ stage: 'restricted' });
    await type(input(), 'cost');
    await pressAndSettle(button(ask.ask));
    expect(callsOf('knowledge.search')).toHaveLength(1);
  });
});
