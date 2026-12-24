// Asking before the page is left (TUI17, QU17.4b): closing or reloading the tab loses what is kept
// in memory. The question belongs to the provider: it is there while the provider is mounted and
// something would be lost. The provider's own query `me` tells the first, so nothing of this is in
// the shell of the app.
import type { InboxAttempt, InboxDraft } from '@erp/blocks';
import type { QueryClient } from '@tanstack/react-query';
import { ME_KEY } from '../keys.ts';
import { isKept, onMemory } from '../live/memory.ts';

/** The names in memory of what is kept for a lead, whose id follows. */
export const DRAFT = 'inbox.draft.';
export const ATTEMPTS = 'inbox.attempts.';

const hasText = (values: readonly string[]): boolean => values.some((v) => v.trim() !== '');

/** Typed text (also in a template or an AI draft), or a message nobody knows the fate of. */
function wouldBeLost(name: string, value: unknown): boolean {
  if (name.startsWith(DRAFT)) {
    const { text, template, edits } = value as InboxDraft;
    return hasText([text, ...Object.values(template?.values ?? {}), ...Object.values(edits)]);
  }
  return name.startsWith(ATTEMPTS) && (value as InboxAttempt[]).some((a) => a.state === 'unknown');
}

function ask(event: BeforeUnloadEvent): void {
  event.preventDefault();
  // Browsers before 2024 ask only with this.
  event.returnValue = true;
}

const watched = new WeakSet<QueryClient>();
/** The clients with something to lose: one listener for all, as a page has one question. */
const losing = new Set<QueryClient>();

/** From now on asks before the page is left, for as long as `client` has something to lose. */
export function askBeforeLeaving(client: QueryClient): void {
  if (watched.has(client)) return;
  watched.add(client);
  const cache = client.getQueryCache();
  let stop: (() => void) | undefined;

  const check = (): void => {
    if (stop && isKept(client, wouldBeLost)) losing.add(client);
    else losing.delete(client);
    // Adding or removing it twice changes nothing.
    if (losing.size > 0) addEventListener('beforeunload', ask);
    else removeEventListener('beforeunload', ask);
  };
  const follow = (): void => {
    const isMounted = (cache.find({ queryKey: ME_KEY })?.getObserversCount() ?? 0) > 0;
    if (isMounted === (stop !== undefined)) return;
    if (stop) {
      stop();
      stop = undefined;
    } else stop = onMemory(check);
    check();
  };
  cache.subscribe(({ query }) => {
    if (query.queryKey[0] === ME_KEY[0]) follow();
  });
  follow();
}
