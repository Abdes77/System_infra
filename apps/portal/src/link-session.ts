// What stands behind the link this tab holds (QU23.20 to QU23.23). Each link has a client of the API, an
// adapter and a query client of its own, which go with it: when another link is opened in the tab, the
// one before asks nothing more and nothing it read is left. The session of a signed-in customer has no
// part in it.
import type { ResolvedConfig } from '@erp/config';
import { createRuntimeQueryClient, type RuntimeApi } from '@erp/runtime';
import { focusManager, type QueryClient, replaceEqualDeep } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import { createPortalClient, errorCode, type PortalClient } from './api';
import { forgetToken, type HeldLink, onToken, readToken, setEnd } from './link-token';
import { portalRuntimeApi } from './runtime-api';

/** How long an answer counts as fresh: a window that comes back sooner asks nothing. */
const FRESH_MS = 60_000;
/** The longest wait a timer of the browser takes; a link may last longer. */
const LONGEST_TIMER_MS = 2 ** 31 - 1;

/**
 * Why nothing is shown: the link does not open (it ended, or is closed for now: the server does not say
 * which); its known end has passed; too many requests; the company's portal is shut; anything else.
 */
export type LinkRefusal = 'closed' | 'ended' | 'busy' | 'locked' | 'unreachable';

type Link = Awaited<ReturnType<PortalClient['portal']['linkOpen']>>['link'];

export interface OpenLink {
  at: 'open';
  /** Another number for each link opened in this tab: what is drawn of one is keyed by it. */
  number: number;
  link: Link;
  config: ResolvedConfig;
  api: RuntimeApi;
  queries: QueryClient;
}

export type LinkState =
  | { at: 'loading' }
  /** The tab holds no link. */
  | { at: 'none' }
  | OpenLink
  /** `asking`: the next try is under way. `end`: when the link ends, if that is known. */
  | { at: 'refused'; why: LinkRefusal; asking: boolean; end: string | null };

let state: LinkState = { at: 'loading' };
const listeners = new Set<() => void>();
function set(next: LinkState): void {
  state = next;
  for (const notify of listeners) notify();
}

const REFUSALS: Readonly<Record<string, LinkRefusal>> = {
  NOT_FOUND: 'closed',
  RATE_LIMITED: 'busy',
  TENANT_BUSY: 'busy',
  TENANT_LOCKED: 'locked',
};

interface LinkSession {
  /** "Try again". */
  again(): void;
  /** Another link took its place, or it ended: it asks and shows nothing from now on. */
  leave(): void;
}

let opened = 0;

function linkSession({ token, expiresAt }: HeldLink): LinkSession {
  opened += 1;
  const number = opened;
  let end = expiresAt;
  let config: ResolvedConfig | undefined;
  let asking: Promise<void> | undefined;
  let askedAt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const gone = new AbortController();
  const { signal } = gone;
  const client = createPortalClient({
    link: () => {
      // Asked before each try of a call, so one that waited for its next try does not leave.
      signal.throwIfAborted();
      return token;
    },
  });

  // All viewers of a link share one allowance, so nothing is asked on a clock (`poll`), and the window
  // that comes back asks anew only for what was asked more than a minute ago, refused reads too.
  const queries = createRuntimeQueryClient({ poll: false });
  const defaults = queries.getDefaultOptions();
  queries.setDefaultOptions({
    ...defaults,
    queries: {
      ...defaults.queries,
      staleTime: FRESH_MS,
      refetchOnReconnect: false,
      refetchOnWindowFocus: ({ state: { dataUpdatedAt, errorUpdatedAt } }) =>
        Date.now() - Math.max(dataUpdatedAt, errorUpdatedAt) > FRESH_MS,
    },
  });

  /**
   * A read of this link, given up with it: nothing waits or is said for a link that has left. One that is
   * refused as not there may mean a record, a file or the link itself, and only the link's own procedure
   * tells: it is asked again, and the block says its own sentence meanwhile.
   */
  const judged =
    <Input, Answer>(read: (input: Input, options: { signal: AbortSignal }) => Promise<Answer>) =>
    async (input: Input): Promise<Answer> => {
      try {
        return await read(input, { signal });
      } catch (error) {
        const code = errorCode(error);
        if (code === 'NOT_FOUND' || code === 'TENANT_LOCKED') void ask();
        throw error;
      }
    };
  const portal = portalRuntimeApi(
    client,
    () => {
      if (!config) throw new Error('portal.config: no link is open');
      return config;
    },
    () => client.portal.me(undefined, { signal }),
  );
  const { records } = portal;
  const files = portal.files as NonNullable<RuntimeApi['files']>;
  const api: RuntimeApi = {
    ...portal,
    records: {
      ...records,
      list: judged(records.list),
      get: judged(records.get),
      totals: judged(records.totals),
      labels: (input) => records.labels(input, { signal }),
      computed: judged(records.computed as NonNullable<typeof records.computed>),
    },
    files: { info: judged(files.info), download: judged(files.download) },
  };

  const isOver = (): boolean => end !== null && Date.now() >= Date.parse(end);

  /** At the end of the link it is asked once more: the clock of this device may be wrong. */
  function waitForEnd(): void {
    clearTimeout(timer);
    if (end === null || isOver()) return;
    const left = Date.parse(end) - Date.now();
    timer = setTimeout(
      () => {
        if (!isOver()) return waitForEnd();
        // Not with a question that is under way: it may have been answered before the end.
        void (asking ?? Promise.resolve()).then(() => ask());
      },
      Math.min(left, LONGEST_TIMER_MS),
    );
  }

  async function openLink(): Promise<Link> {
    askedAt = Date.now();
    const { link } = await client.portal.linkOpen(undefined, { signal });
    signal.throwIfAborted();
    end = link.expiresAt;
    setEnd(link.expiresAt);
    waitForEnd();
    return link;
  }

  /** The page and who asks, for the runtime. */
  async function readPage(homePageId: string): Promise<void> {
    const [next] = await Promise.all([
      client.portal.config(undefined, { signal }),
      queries.fetchQuery({ queryKey: ['me'], queryFn: () => api.me.get() }),
    ]);
    signal.throwIfAborted();
    const before = config;
    // The runtime opens the pages a menu or the home page leads to, and a link has no menu.
    config = replaceEqualDeep(before, { ...(next as ResolvedConfig), homePageId });
    // The runtime keeps the plans of a configuration for good.
    if (before && before !== config) void queries.invalidateQueries({ queryKey: ['formulas'] });
  }

  async function read(anew: boolean): Promise<void> {
    try {
      const link = await openLink();
      if (anew || !config) {
        await readPage(link.pageId).catch(async (error) => {
          if (errorCode(error) !== 'NOT_FOUND') throw error;
          // Closed in between, or the fault is not the link's: then nothing is said of the link.
          await openLink();
          throw new Error('the page of an open link is not there');
        });
      }
      if (config) set({ at: 'open', number, link, config, api, queries });
    } catch (error) {
      if (!signal.aborted) refuse(REFUSALS[errorCode(error) ?? ''] ?? 'unreachable');
    }
  }

  function refuse(refusal: LinkRefusal): void {
    const passing = refusal === 'busy' || refusal === 'unreachable';
    // What is open stays when the question itself failed, unless its time is up.
    if (passing && state.at === 'open' && !isOver()) return;
    const why = refusal === 'closed' && isOver() ? 'ended' : refusal;
    set({ at: 'refused', why, asking: false, end });
    config = undefined;
    queries.clear();
    if (why !== 'ended') return;
    leave();
    forgetToken();
  }

  /** Asks for the link, and `anew` for its page too; a question under way answers this one as well. */
  function ask(anew = false): Promise<void> {
    if (signal.aborted) return Promise.resolve();
    if (!asking) {
      if (state.at === 'refused') set({ ...state, asking: true });
      asking = read(anew).finally(() => {
        asking = undefined;
      });
    }
    return asking;
  }

  const unfocus = focusManager.subscribe((focused) => {
    if (focused && state.at === 'open' && Date.now() - askedAt > FRESH_MS) void ask(true);
  });

  function leave(): void {
    gone.abort();
    clearTimeout(timer);
    unfocus();
    queries.clear();
  }

  waitForEnd();
  void ask(true);
  return { again: () => void ask(true), leave };
}

let session: LinkSession | undefined;

/** Opens the link the tab holds now, in place of the one before. */
function openHeld(): void {
  const before = session;
  const held = readToken();
  // What is on screen of the one before goes first, so that nothing of it asks again.
  set({ at: held ? 'loading' : 'none' });
  before?.leave();
  session = held ? linkSession(held) : undefined;
}

let started = false;

/** The page of a link is there; opens its link once, however often it is called. */
export function startLink(): void {
  if (started) return;
  started = true;
  onToken(openHeld);
  openHeld();
}

/** "Try again". */
export const tryLinkAgain = (): void => session?.again();

const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => void listeners.delete(notify);
};

export const useLinkState = (): LinkState => useSyncExternalStore(subscribe, () => state);
