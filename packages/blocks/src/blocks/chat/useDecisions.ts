// The presses on the cards of proposed changes: each is sent once, its answer is shown at once and
// the conversation is read again after it, because only the server knows how a proposal stands. The
// browser sends the proposal's id and nothing else. What was decided is kept here by proposal id,
// for as long as the block is mounted, so that it outlives a card that goes with its answer.
import { useTranslation } from '@erp/i18n';
import { useEffect, useRef, useState } from 'react';
import {
  type AskRunner,
  type BlockDataError,
  type ProposalOutcome,
  useAsk,
  useRecordTypes,
} from '../../hooks.ts';
import { NOT_STORED, proposalErrorKey } from './conversation.ts';
import {
  type Decision,
  type Decisions,
  isRefusal,
  isUnsure,
  refusalCode,
  UNDECIDED,
  UNKNOWN_KEY,
} from './decisions.ts';
import { isOpen, type ProposalPart } from './proposal.ts';
import type { ShownMessage } from './shown.ts';
import type { ConversationView } from './useConversation.ts';

interface Entry extends Decision {
  conversationId: string;
  seq: number | null;
}
type Entries = ReadonlyMap<string, Entry>;

/** What the live region says of a decision, for as long as its answer is on screen. */
interface Told {
  conversationId: string | null;
  seq: number | null;
  text: string;
  /** Names nothing, so it may stand beside an answer that is withheld. */
  plain: boolean;
}

/** What the calls share between renders. */
interface Now {
  view: ConversationView;
  runner: AskRunner | null;
  types: ReturnType<typeof useRecordTypes>;
  entries: Entries;
  /** The proposals with a press on its way: two clicks in one frame are one press. */
  onItsWay: Set<string>;
  mounted: boolean;
}

interface Tell {
  entries(next: Entries): void;
  told(next: Told | null): void;
}

/** A proposal has an hour; a clock that is far off does not make the block wait longer. */
const LONGEST_WAIT_MS = 65 * 60_000;
/** The server is asked a moment after the hour, so that it has passed there too. */
const AFTER_THE_HOUR_MS = 1_000;

const isShown = ({ id, state }: ConversationView, conversationId: string): boolean =>
  id === conversationId && (state === 'open' || state === 'full');

function decisionActions(now: Now, out: Tell) {
  const setEntries = (change: (entries: Map<string, Entry>) => void) => {
    const next = new Map(now.entries);
    change(next);
    now.entries = next;
    out.entries(next);
  };
  const put = (id: string, patch: Partial<Entry>) =>
    setEntries((entries) => {
      const entry = entries.get(id);
      if (entry) entries.set(id, { ...entry, ...patch });
    });
  const shows = (conversationId: string) => isShown(now.view, conversationId);

  /** Nothing is kept any more, and a sentence stands in the place of the card. */
  const standsGone = (id: string) =>
    !now.view.kept && proposalsIn(now.view.messages).some((p) => p.proposalId === id);

  /** Whether the answer the card stands in is there and not withheld. */
  const hasCard = (conversationId: string, seq: number | null) =>
    shows(conversationId) && now.view.messages.some((m) => m.seq === seq && !m.withheld);

  const readAgain = async (id: string, conversationId: string) => {
    // Another conversation is open: this one is read when it is opened again.
    if (!shows(conversationId)) return put(id, { reread: 'done' });
    put(id, { reread: 'going' });
    try {
      await now.view.reread();
      put(id, { reread: 'done', unread: false });
    } catch {
      put(id, { reread: 'failed', unread: true });
    }
  };

  /** The fields of a conflict that this person has; any other is dropped here. */
  const seenFields = (part: ProposalPart, error: unknown): string[] => {
    const fields = now.types.find((type) => type.id === part.typeId)?.fields ?? [];
    const named = (error as Partial<BlockDataError> | null)?.fields ?? [];
    return named.filter((id) => fields.some((field) => field.id === id));
  };

  const refused = (part: ProposalPart, seq: number | null, from: string, error: unknown) => {
    const id = part.proposalId;
    const code = refusalCode(error);
    const tell = hasCard(from, seq) || standsGone(id);
    if (code === NOT_STORED) {
      // The cards go; in the place of this one stands that it can no longer be decided.
      put(id, { busy: null, code, errorKey: proposalErrorKey('PROPOSAL_NOT_OPEN'), tell });
      now.view.notKept();
      return;
    }
    put(id, {
      busy: null,
      tell,
      ...(isRefusal(code)
        ? { code, errorKey: proposalErrorKey(code), changedFields: seenFields(part, error) }
        : { unknown: true, ...(isUnsure(code) ? { code } : {}) }),
    });
    void readAgain(id, from);
  };

  const decide = async (kind: 'confirm' | 'dismiss', part: ProposalPart, seq: number | null) => {
    const id = part.proposalId;
    const { runner, view, onItsWay } = now;
    const before = now.entries.get(id);
    if (view.id === null || !view.kept || !runner?.confirm || !runner.dismiss) return;
    if (onItsWay.has(id) || before?.settled || before?.reread === 'going') return;
    const from = view.id;
    onItsWay.add(id);
    out.told(null);
    setEntries((entries) =>
      entries.set(id, { ...UNDECIDED, conversationId: from, seq, busy: kind }),
    );
    let outcome: ProposalOutcome | null = null;
    try {
      if (kind === 'confirm') outcome = await runner.confirm(id);
      else await runner.dismiss(id);
    } catch (error) {
      onItsWay.delete(id);
      if (now.mounted) refused(part, seq, from, error);
      return;
    }
    onItsWay.delete(id);
    if (!now.mounted) return;
    const settled = kind === 'confirm' ? 'confirmed' : 'dismissed';
    put(id, { busy: null, settled, outcome, tell: shows(from) || standsGone(id) });
    void readAgain(id, from);
  };

  return {
    confirm: (part: ProposalPart, seq: number | null) => void decide('confirm', part, seq),
    dismiss: (part: ProposalPart, seq: number | null) => void decide('dismiss', part, seq),
    checkAgain(part: ProposalPart, seq: number | null) {
      const id = part.proposalId;
      const conversationId = now.view.id;
      const before = now.entries.get(id);
      if (conversationId === null || now.onItsWay.has(id) || before?.reread === 'going') return;
      out.told(null);
      setEntries((entries) =>
        entries.set(id, { ...(before ?? UNDECIDED), conversationId, seq, tell: true }),
      );
      void readAgain(id, conversationId);
    },
    say(id: string, text: string, plain = false) {
      const entry = now.entries.get(id);
      if (!entry?.tell) return;
      put(id, { tell: false });
      out.told({ conversationId: now.view.id, seq: entry.seq, text, plain });
    },
    /** Another conversation, or a new one: what was said of a decision is not said again. */
    left() {
      out.told(null);
    },
    /** The conversation is opened again: what it brings was read after every answer before. */
    opened(conversationId: string) {
      for (const [id, entry] of now.entries) {
        if (entry.conversationId === conversationId && entry.reread === 'failed') {
          put(id, { reread: 'done', unread: false });
        }
      }
    },
    /** What a reading said of a proposal nobody had an answer for. */
    learn(parts: readonly ProposalPart[]) {
      for (const { proposalId: id, state } of parts) {
        const entry = now.entries.get(id);
        if (!entry || entry.settled || entry.busy) continue;
        if (state === 'confirmed' || state === 'dismissed') {
          put(id, { settled: state, unknown: false });
        } else if (state !== 'proposed' && entry.unknown) put(id, { unknown: false });
      }
    },
  };
}

const proposalsIn = (messages: readonly ShownMessage[]): ProposalPart[] =>
  messages.flatMap((m) => m.parts.flatMap((p) => (p.kind === 'proposal' ? [p] : [])));

/** Reads the conversation again when the hour of a proposal has passed, once for each hour. */
function useHours(view: ConversationView, entries: Entries) {
  const { id, kept, reread } = view;
  const read = useRef(new Set<string>());
  const hours = proposalsIn(view.messages)
    .filter((p) => isOpen(p) && !entries.get(p.proposalId)?.settled)
    .map((p) => p.expiresAt);
  const waiting = kept && id !== null ? [...new Set(hours)].sort().join(' ') : '';

  useEffect(() => {
    const timers = waiting.split(' ').flatMap((hour) => {
      const key = `${id} ${hour}`;
      if (hour === '' || read.current.has(key)) return [];
      const left = Date.parse(hour) - Date.now();
      const wait = Number.isNaN(left) ? LONGEST_WAIT_MS : Math.min(left, LONGEST_WAIT_MS);
      return [
        setTimeout(() => {
          read.current.add(key);
          // What it brings is shown; when it fails the card stays, and a press is answered.
          reread().catch(() => {});
        }, Math.max(wait, 0) + AFTER_THE_HOUR_MS),
      ];
    });
    return () => timers.forEach(clearTimeout);
  }, [waiting, id, reread]);
}

export interface DecisionsView {
  /** Null while the app gives no way to decide. */
  decisions: Decisions | null;
  /** What the live region says of the last decision; empty when there is nothing to say. */
  told: string;
  /** Whether a press on a card of this conversation still waits for its answer. */
  waitsIn(conversationId: string): boolean;
}

export function useDecisions(view: ConversationView): DecisionsView {
  const runner = useAsk();
  const types = useRecordTypes();
  const { t } = useTranslation('records');
  const [entries, setEntries] = useState<Entries>(new Map());
  const [told, setTold] = useState<Told | null>(null);
  const now = useRef<Now>({
    view,
    runner,
    types,
    entries,
    onItsWay: new Set(),
    mounted: false,
  });
  Object.assign(now.current, { view, runner, types });
  // One set for as long as the block is mounted, as in `useConversation`.
  const [actions] = useState(() =>
    decisionActions(now.current, { entries: setEntries, told: setTold }),
  );
  useEffect(() => {
    const at = now.current;
    at.mounted = true;
    return () => {
      at.mounted = false;
    };
  }, []);
  useHours(view, entries);

  const { id, kept, messages, pending, send, state, status } = view;
  useEffect(() => {
    if (status === 'loading' && id !== null) {
      actions.left();
      actions.opened(id);
    } else if (kept && id === null) actions.left();
  }, [status, id, kept, actions]);
  useEffect(() => {
    actions.learn(proposalsIn(messages));
  }, [messages, actions]);

  // A card that went with its answer says nothing any more: its result is said here, without names.
  useEffect(() => {
    for (const [proposalId, entry] of entries) {
      if (!entry.tell || entry.busy || (!entry.settled && entry.reread === 'going')) continue;
      const here = kept ? isShown(view, entry.conversationId) : id === null;
      const message = messages.find((m) => m.seq === entry.seq);
      if (!here || !message || (kept && !message.withheld)) continue;
      const key = entry.settled ? `proposal.state.${entry.settled}` : entry.errorKey;
      actions.say(proposalId, t(`chat.${key ?? UNKNOWN_KEY}`), true);
    }
  }, [entries, messages, view, id, kept, actions, t]);

  const stands =
    told !== null &&
    told.conversationId === id &&
    (state === 'open' || state === 'full') &&
    messages.some((m) => m.seq === told.seq && (told.plain || !m.withheld));
  const asks = kept && state === 'open' && status === 'ready' && !pending;
  return {
    // Where nothing is kept any more, no card is drawn, but what was decided is still said.
    decisions:
      !kept || (runner?.confirm && runner.dismiss)
        ? {
            of: (proposalId) => entries.get(proposalId),
            confirm: actions.confirm,
            dismiss: actions.dismiss,
            checkAgain: actions.checkAgain,
            askAgain: asks ? send : null,
            settledIn: (seq) =>
              [...entries.values()].flatMap((e) =>
                e.conversationId !== id || e.seq !== seq || e.busy
                  ? []
                  : (e.settled ?? (e.unknown ? ['unknown' as const] : [])),
              ),
            say: actions.say,
          }
        : null,
    told: stands ? told.text : '',
    waitsIn: (conversationId) =>
      [...entries.values()].some((e) => e.conversationId === conversationId && e.busy !== null),
  };
}
