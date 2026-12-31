// Asking before the page is left (TUI17, QU17.4b), for the inbox and the meetings: closing or
// reloading the tab loses what is kept in memory. The question belongs to the provider: it is there
// while the provider is mounted and something of the signed-in member would be lost (who signs in
// after them is not asked about a text they do not see). The provider's own query `me` tells the
// first and who it is, so nothing of this is in the shell of the app.
import type { InboxDraft, MeetingForm } from '@erp/blocks';
import type { QueryClient } from '@tanstack/react-query';
import { ME_KEY } from '../keys.ts';
import { isKept, onMemory } from './memory.ts';

/** The names in memory of what is kept for a lead, whose id follows. */
export const DRAFT = 'inbox.draft.';
export const ATTEMPTS = 'inbox.attempts.';
/** The name of a booking form, whose key follows. */
export const FORM = 'meetings.form.';

const hasText = (values: readonly string[]): boolean => values.some((v) => v.trim() !== '');

/** What `me` says of who is signed in. */
interface Me {
  tenant: { id: string };
  user: { id: string };
}

/**
 * Typed text (also in a template, an AI draft or a booking form), or a message that is under way or
 * of which nobody knows whether it arrived: its text is in no box any more.
 */
function wouldBeLost(name: string, value: unknown): boolean {
  if (name.startsWith(DRAFT)) {
    const { text, template, edits, editedFrom } = value as InboxDraft;
    // A draft whose "Edit" was pressed holds the AI's text until the member changes it.
    const changed = Object.entries(edits).flatMap(([id, t]) => (t === editedFrom?.[id] ? [] : [t]));
    return hasText([text, ...Object.values(template?.values ?? {}), ...changed]);
  }
  if (name.startsWith(FORM)) {
    // The day and the time are chosen, not typed.
    const { day: _day, slotId: _slotId, given, ...texts } = value as MeetingForm;
    const fields = Object.keys(texts) as (keyof typeof texts)[];
    return hasText(fields.map((field) => (texts[field] === given?.[field] ? '' : texts[field])));
  }
  // Attempts that have ended are taken out.
  return name.startsWith(ATTEMPTS);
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
    const me = client.getQueryData<Me>(ME_KEY);
    const isLosing = isKept(
      client,
      (name, value, { tenantId, userId }) =>
        tenantId === me?.tenant.id && userId === me.user.id && wouldBeLost(name, value),
    );
    if (stop && isLosing) losing.add(client);
    else losing.delete(client);
    // Adding or removing it twice changes nothing.
    if (losing.size > 0) addEventListener('beforeunload', ask);
    else removeEventListener('beforeunload', ask);
  };
  const follow = (): void => {
    const isMounted = (cache.find({ queryKey: ME_KEY })?.getObserversCount() ?? 0) > 0;
    if (isMounted !== (stop !== undefined)) {
      if (stop) {
        stop();
        stop = undefined;
      } else stop = onMemory(check);
    }
    // Also when only `me` changed: another member may be signed in now.
    check();
  };
  cache.subscribe(({ query }) => {
    if (query.queryKey[0] === ME_KEY[0]) follow();
  });
  follow();
}
