// The end of a turn (docs/design/part-46.md D10, Q46.24, Q46.25; track TAS1): the question and its
// answer go into a conversation, the turn is emptied, and its proposals get their place, all in one
// `commitChange`. So a call that is killed leaves either no end or the whole one.
//
// A SAVE IS NEVER UNTOLD. A turn that owes its end (`owesEnd` of `store.ts`) always gets a message, also
// without an answer of the model; when its conversation is full, closed or gone, in a new one. A turn
// that owes nothing and has no answer writes its state alone.
//
// ONE END. The transaction locks conversation, turn and proposals in this order. Of two that end one
// turn the second meets the message id of the first (the id of the turn), or finds the turn ended.
// Then nothing of it is kept.
//
// NO USER IS NEEDED: `EndPort` is no request, because a job ends turns too. Nothing is run here and no
// record is read; of a proposal that was begun the evidence is looked up.
import { type Actor, type TenantDb, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { NotFoundError } from '@erp/records';
import { settle } from '../../ai/actions.ts';
import {
  appendExchange,
  type ConverseAnswer,
  createConversation,
  type Exchange,
  isUniqueViolation,
} from '../../ai/conversations.ts';
import { cutAnswerText, type StoredPart } from '../../ai/parts.ts';
import { isBegun, type ProposalRow, placeProposals } from '../../ai/proposals.ts';
import { storableJson } from '../../storable-text.ts';
import { turnProposals } from './proposals.ts';
import {
  commitTurn,
  EMPTIED,
  hasEnded,
  isOwed,
  joinedTo,
  type LastWrite,
  type Lease,
  type LeftTurn,
  ownTurn,
  readTogether,
  readTurn,
  saveTurn,
  stillOwes,
  TurnLostError,
  type TurnPatch,
  type TurnRow,
  turnEvent,
} from './store.ts';
import type { Said } from './yes.ts';

/** An answer the call has just stored, its parts as stored; given back only with the state `done`. */
export type WrittenAnswer = ConverseAnswer;

/** What the end needs of its surroundings; the clean-up job has no user. */
export interface EndPort {
  db: TenantDb;
  /** Who ends the turn; the writes are in the name of the turn's own user. */
  actor: Actor;
  /** Days a conversation is kept (`conversationDaysOf`). */
  keepDays: number;
  /** The catalog text of an end without an answer; asked for only when it is written. */
  stoppedText: string | (() => Promise<string>);
  /** The access digest a new conversation gets: the caller's of now; a job gives the row's own. */
  digest: string;
  /** The digest differs from the row's, or `resumeTurn` said `access_changed`. */
  accessChanged: boolean;
  /** The sentence a "yes" may confirm, of these proposals (`sentenceAtEnd`); a job gives none. */
  sentence?(proposals: readonly ProposalRow[]): Promise<Said | null>;
}

export interface TurnEnd {
  /** Of the model; used only with the state `done`. */
  text: string;
  stopped: 'done' | 'step_limit' | 'declined';
  state: 'done' | 'stopped' | 'cancelled' | 'failed';
  code?: string;
  model: string;
  /** Of the answer to a "yes": the proposals of earlier turns it speaks of, and the sentence it gives. */
  about?: readonly string[];
  said?: Said;
  /** What no write has stored yet. */
  last?: LastWrite;
}

export interface Ended {
  row: TurnRow;
  written?: WrittenAnswer;
}

/** Why a conversation takes no further message; undefined for any other error. */
function refusalOf(error: unknown): string | undefined {
  if (error instanceof NotFoundError) return 'conversation_closed';
  return error instanceof ValidationError ? error.issues[0]?.code : undefined;
}

/** The turn's proposals (`rows`); one that was begun and carried out, but not marked, is marked first. */
async function settled(
  at: EndPort,
  { id, userId }: TurnRow,
  rows: ProposalRow[],
): Promise<ProposalRow[]> {
  const begun = rows.filter(isBegun);
  for (const row of begun) await settle({ db: at.db, actor: at.actor, user: { id: userId } }, row);
  return begun.length > 0 ? turnProposals(at.db, userId, id) : rows;
}

/**
 * Ends a turn: with its `lease`, or with `null` one that no call holds (`lockLeft`; `freeForMs` as in
 * `LeftTurn`). A cancelled one stays `cancelled`. Answers the row as it is then, also when another
 * call had just written the end. Throws `TurnLostError` when the turn is not the caller's to end;
 * nothing is written then.
 */
export async function endTurn(
  at: EndPort,
  turn: { row: TurnRow; lease: Lease | null; freeForMs?: number },
  end: TurnEnd,
): Promise<Ended> {
  const { id: turnId, userId } = turn.row;
  const { freeForMs } = turn;
  const by: Lease | LeftTurn = turn.lease ?? {
    turnId,
    userId,
    leaseId: null,
    ...(freeForMs === undefined ? {} : { freeForMs }),
  };
  // As last written: the caller's row may be older. While the turn is the caller's it stays so.
  const [row, stored] = await readTogether(at.db, async (db) => [
    by.leaseId === null ? await readTurn(db, userId, turnId) : await ownTurn(db, by),
    await turnProposals(db, userId, turnId),
  ]);
  if (row?.state !== 'working' && row?.state !== 'cancelled') throw new TurnLostError('ended');

  const proposals = await settled(at, row, stored);
  const owes = proposals.some(isOwed);
  const answered = end.state === 'done' && !at.accessChanged;
  const patch: TurnPatch = {
    ...joinedTo(row, end.last ?? {}),
    ...EMPTIED,
    state: end.state,
    code: end.code ?? null,
  };
  // A right on a field can go while every record stays readable: never shown whole again.
  if (at.accessChanged) patch.groundsOverflow = true;
  const said = answered ? (end.said ?? (await at.sentence?.(proposals))) : undefined;
  if (said) {
    patch.yesProposalId = said.proposalId;
    patch.yesStatementHash = said.hash;
  }

  const alone = async (over: TurnPatch = {}): Promise<Ended> => {
    const saved = await commitTurn(at.db, at.actor, 'end', turnId, async (tx) => {
      const now = await saveTurn(tx, by, { ...patch, ...over });
      // A call that took the turn meanwhile and gave it back may have proposed something.
      if (await stillOwes(tx, turnId)) throw new TurnLostError('lease');
      return now;
    });
    return { row: saved ?? row };
  };
  if (!answered && !owes) return alone();

  const stopped = () => (typeof at.stoppedText === 'string' ? at.stoppedText : at.stoppedText());
  const text = cutAnswerText(answered ? end.text : await stopped());
  const shown = answered ? [...row.parts, ...(end.last?.parts ?? [])] : [];
  const told = [...(answered ? (end.about ?? []) : []), ...proposals.map(({ id }) => id)];
  const parts: StoredPart[] = [
    ...(text.trim() === '' ? [] : [{ kind: 'text' as const, text }]),
    ...shown.filter(({ kind }) => kind !== 'proposal'),
    // From the rows, never from the last run: a save of a call that was killed is told too.
    ...told.map((proposalId) => ({ kind: 'proposal' as const, proposalId })),
  ];
  let saved = row;
  const exchange: Exchange & { accessDigest: string } = {
    accessDigest: at.digest,
    messageId: turnId,
    text: row.text,
    answer: {
      parts: JSON.parse(storableJson(JSON.stringify(parts))),
      stopped: answered ? end.stopped : 'step_limit',
      grounds: patch.grounds ?? row.grounds,
      groundsOverflow: patch.groundsOverflow ?? row.groundsOverflow,
      model: end.model,
      tokens: patch.tokens ?? row.tokens,
      proposals: [],
    },
    keepDays: at.keepDays,
    async also(tx, place) {
      // The turn first: a cancelled one whose proposals have their place owes no end any more.
      saved = await saveTurn(tx, by, { ...patch, conversationId: place.conversationId });
      const placed = await placeProposals(tx, { userId, turnId }, place);
      // As in `alone`: the message does not tell of it.
      if (!placed.every((id) => proposals.some((p) => p.id === id))) {
        throw new TurnLostError('lease');
      }
      return [turnEvent(saved)];
    },
  };
  const actor = { ...at.actor, userId };
  let { conversationId } = row;
  for (;;) {
    try {
      const written = await (conversationId === null
        ? createConversation(at.db, actor, exchange)
        : appendExchange(at.db, actor, conversationId, exchange));
      return { row: saved, ...(answered ? { written } : {}) };
    } catch (error) {
      if (isUniqueViolation(error) && exchange.messageId === turnId) {
        if (await hasEnded(at.db, turnId)) {
          return { row: (await readTurn(at.db, userId, turnId)) ?? row };
        }
        // The user asked the chat something under this id meanwhile. The end is told all the same.
        exchange.messageId = newId();
        continue;
      }
      const refused = refusalOf(error);
      if (refused === undefined || conversationId === null) throw error;
      if (!owes) return alone({ state: 'stopped', code: refused });
      conversationId = null;
    }
  }
}
