// The rules of the AI in a conversation (TUI17, QU17.15) without React: what its state says and
// what can be done about it, what became of a draft, and where an edited text goes.
import type { InboxDraftResult, InboxMessageItem, InboxReplyOptions } from '../../inbox.ts';

export type AiAction = 'takeOver' | 'takeOverUntilReleased' | 'giveBack';

interface AiView {
  /** The key of its sentence; `ai.pausedUntil` takes the `time`. */
  text: string;
  /** When the hold ends, in milliseconds; null: no end, or none that is known. */
  until: number | null;
  /** What the member can do, the likeliest first. */
  actions: readonly AiAction[];
}

/** Null shows nothing: no AI here, or a state this version does not know. */
export function aiView(ai: InboxReplyOptions['ai'] | undefined): AiView | null {
  switch (ai?.state) {
    case 'on':
      return {
        text: ai.mode === 'auto' ? 'ai.onAuto' : ai.mode === 'draft' ? 'ai.onDraft' : 'ai.on',
        until: null,
        actions: ['takeOver', 'takeOverUntilReleased'],
      };
    case 'off':
      return { text: 'ai.off', until: null, actions: [] };
    case 'paused': {
      if (ai.pausedUntil === null) {
        return { text: 'ai.pausedUntilReleased', until: null, actions: ['giveBack'] };
      }
      // A member's own answer pauses the AI for a time. To hold it longer they need not give it
      // back first, which would let it answer in between.
      const actions: AiAction[] = ['giveBack', 'takeOverUntilReleased'];
      const until = Date.parse(ai.pausedUntil ?? '');
      return Number.isNaN(until)
        ? { text: 'ai.paused', until: null, actions }
        : { text: 'ai.pausedUntil', until, actions };
    }
    default:
      return null;
  }
}

/** So long after a press the next one at that place may still be meant for the button before. */
const SAME_PLACE_MS = 1_000;

/** What was done last, and when (milliseconds). */
export interface Done {
  action: AiAction;
  at: number;
}

/**
 * Whether a press of `action` comes so soon after the opposite was done that it was meant for the
 * button that stood there: "Give back" takes the place of "Take over", and the other way round.
 */
export const undoesAtOnce = (action: AiAction, done: Done | null, now: number): boolean =>
  done !== null &&
  (action === 'giveBack') !== (done.action === 'giveBack') &&
  now - done.at < SAME_PLACE_MS;

/**
 * Whether a click ends a double click that began at `began` on the button before (both times those
 * of the events). `detail` counts the clicks at one place, and is 0 for the keyboard; not every
 * phone counts them.
 */
export const endsDoubleClick = (click: { detail: number; timeStamp: number }, began: number) =>
  click.detail > 1 || (click.detail === 1 && click.timeStamp - began < 500);

/** A key that is held down presses the button again and again. */
export const isHeldKey = ({ key, repeat }: { key: string; repeat: boolean }): boolean =>
  repeat && key === 'Enter';

/** The call of a draft's button; undefined where the tenant has none. */
export type DraftCall = () => Promise<InboxDraftResult> | undefined;

/** What became of a draft that is no draft any more. */
export type Fate = 'sent' | 'replaced' | 'discarded';

/** Where a draft stood while it was one. */
export interface DraftPlace {
  conversationId: string;
  /** Its time, in milliseconds. */
  at: number;
  /** The AI's text. */
  body: string;
}

export const isDraft = (item: InboxMessageItem): boolean => item.deliveryState?.state === 'draft';

/**
 * What became of the draft `id` by the loaded messages (oldest first); null while it stands, and
 * when they do not tell: a message that is not among them may be older than all of them. `place` is
 * undefined for a draft that was not seen since the lead was opened.
 */
export function draftFate(
  id: string,
  place: DraftPlace | undefined,
  timeline: { messages: readonly InboxMessageItem[]; hasOlder: boolean },
  read: { at(item: InboxMessageItem): number; hasApprover(item: InboxMessageItem): boolean },
): Fate | null {
  const { messages, hasOlder } = timeline;
  const item = messages.find((m) => m.row.id === id);
  if (item) {
    const state = item.deliveryState?.state;
    if (state === undefined || state === 'draft') return null;
    // A draft that is given up is `skipped` just before its record goes; one that was sent names
    // who approved it.
    if (state !== 'skipped' || read.hasApprover(item)) return 'sent';
  } else {
    const oldest = messages[0];
    if (hasOlder && !(place && oldest && place.at > read.at(oldest))) return null;
  }
  const conversationId = item?.conversationId ?? place?.conversationId;
  const isReplaced = messages.some((m) => isDraft(m) && m.conversationId === conversationId);
  return isReplaced ? 'replaced' : 'discarded';
}

/** The reply's text with an edited draft put before it, an empty line between. */
export const withEdit = (edit: string, text: string): string =>
  text.trim() === '' ? edit : `${edit}\n\n${text}`;
