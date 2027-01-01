// The browser side of the assistant's turns (track TAS1, Q46.40; docs/design/part-46.md). No look
// and no React state: the screen (TAS7) listens through `onTurn`, the voice track (TAS3) calls
// `heard`. The port is the client of the API; TAS1S11b wires it.
//
// A turn has one id for all its tries, so a retry can never make a second one. It is never left
// behind: when the runner gives up, it cancels, and the answer of that names what was saved.
import type { AssistantSend, AssistantTurn, ErrorCode } from '@erp/api-contract';

/**
 * The calls of the runner. A call fails with an error that has the API's `code` (and `data`) when
 * the server refused it; every other error counts as a lost connection.
 */
export interface AssistantPort {
  send(input: AssistantSend): Promise<AssistantTurn>;
  continue(input: { turnId: string }): Promise<AssistantTurn>;
  turn(input: { turnId: string }): Promise<AssistantTurn>;
  cancel(input: { turnId: string }): Promise<AssistantTurn>;
  confirm(input: { proposalId: string; cardHash?: string }): Promise<{ typeId?: string }>;
  dismiss(input: { proposalId: string }): Promise<unknown>;
  /** The queries of these types are read again. */
  changed(typeIds: readonly string[]): Promise<void>;
}

export interface AssistantRunner {
  /**
   * Sends a message and goes on until the turn is over. `lastSeq` is the `seq` of the last answer
   * on the screen; without it a "yes" confirms nothing.
   */
  send(
    q: Omit<AssistantSend, 'turnId' | 'spoken'> & { spokenPart?: boolean },
  ): Promise<AssistantTurn>;
  goOn(turnId: string): Promise<AssistantTurn>;
  cancel(turnId: string): Promise<AssistantTurn>;
  confirm(p: { proposalId: string; cardHash?: string }): Promise<void>;
  /** In the order given; stops at the first refusal and names its proposal. */
  confirmAll(
    list: readonly { proposalId: string; cardHash?: string }[],
  ): Promise<{ failed?: string }>;
  dismiss(proposalId: string): Promise<void>;
  /**
   * The statement of the answer `seq` was played to its end; not at its start, not when stopped. `seq`
   * counts inside one conversation, so say which one: without it, a `seq` that two conversations have
   * answered here counts as heard in neither, and the user presses Confirm.
   */
  heard(seq: number, conversationId?: string): void;
}

/** The most times a turn that is `working` is taken up again. */
const MAX_GO_ONS = 6;
/** The most that all waits of one turn last together. */
const MAX_WAITED_MS = 60_000;
/** The most lost connections of one turn, and the wait after each. */
const MAX_LOST = 6;
const LOST_WAIT_MS = 1_000;

/** Refusals that say "later". */
const BUSY: ReadonlySet<string> = new Set<ErrorCode>([
  'RATE_LIMITED',
  'TENANT_BUSY',
  'TENANT_MOVING',
  'SERVICE_UNAVAILABLE',
]);
/** Refusals that would be the same a second time. */
const FINAL: ReadonlySet<string> = new Set<ErrorCode>([
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'NOT_FOUND',
  'VALIDATION',
  'CONFLICT',
  'TENANT_LOCKED',
  'TENANT_READ_ONLY',
  'REFRESH_REQUIRED',
  'SEAT_LIMIT',
  'QUERY_LIMIT',
  'SIGNIN_REQUIRED',
  'AI_DECLINED',
  'AI_UNAVAILABLE',
  'QUOTA_EXCEEDED',
  'NETWORK_NOT_ALLOWED',
]);

const codeOf = (error: unknown): string => {
  const code = (error as { code?: unknown } | null | undefined)?.code;
  return typeof code === 'string' ? code : '';
};

const busyMs = (error: unknown): number => {
  const seconds = (error as { data?: { retryAfterSeconds?: unknown } }).data?.retryAfterSeconds;
  return typeof seconds === 'number' && seconds > 0 ? seconds * 1000 : 1_000;
};

/** The texts of the answer in order, then the statement, whole and on its own. */
export function speakable(turn: AssistantTurn): string[] {
  const parts = turn.message?.parts ?? [];
  const texts = parts.flatMap((part) => (part.kind === 'text' && part.text ? [part.text] : []));
  return turn.statement ? [...texts, turn.statement] : texts;
}

interface Running {
  /** Set by `cancel`: what the turn's `send` or `goOn` answers instead. */
  cancelled: { answer: Promise<AssistantTurn> } | null;
  stopped: Promise<void>;
  stop(answer: Promise<AssistantTurn>): void;
  /** The port call under way. */
  inFlight: Promise<unknown> | null;
  /** The server has answered for this turn. */
  known: boolean;
  conversationId: string | null;
  result?: Promise<AssistantTurn>;
}

export function createAssistantRunner(
  port: AssistantPort,
  o: { newId(): string; onTurn(turn: AssistantTurn): void; wait?(ms: number): Promise<void> },
): AssistantRunner {
  const wait = o.wait ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)));
  const running = new Map<string, Running>();
  /** Proposals whose types were read again. */
  const refreshed = new Set<string>();
  /** The conversations of each `seq` answered here; `seq` counts inside one conversation only. */
  const conversationsOf = new Map<number, Set<string>>();
  /** The highest `seq` heard, by conversation. */
  const heardIn = new Map<string, number>();

  const changed = (typeIds: readonly string[]): void => {
    // A read that fails must not make a save look like it failed.
    if (typeIds.length) port.changed([...new Set(typeIds)]).catch(() => {});
  };

  const report = (turn: AssistantTurn): void => {
    if (turn.message && turn.conversationId) {
      const { seq } = turn.message;
      const known = conversationsOf.get(seq) ?? new Set();
      conversationsOf.set(seq, known.add(turn.conversationId));
    }
    const touched: string[] = [];
    for (const part of turn.message?.parts ?? []) {
      if (part.kind !== 'proposal' || part.state !== 'confirmed' || !part.typeId) continue;
      if (refreshed.has(part.proposalId)) continue;
      refreshed.add(part.proposalId);
      touched.push(part.typeId);
    }
    changed(touched);
    o.onTurn(turn);
  };

  const newRunning = (conversationId: string | null): Running => {
    let release = () => {};
    const entry: Running = {
      cancelled: null,
      stopped: new Promise<void>((done) => {
        release = done;
      }),
      stop(answer) {
        entry.cancelled = { answer };
        release();
      },
      inFlight: null,
      known: false,
      conversationId,
    };
    return entry;
  };

  const work = async (
    turnId: string,
    entry: Running,
    first: () => Promise<AssistantTurn>,
    input: AssistantSend | undefined,
  ): Promise<AssistantTurn> => {
    let call = first;
    // Without a message this is `goOn`, whose first call is one of the six.
    let goOns = input ? 0 : 1;
    let waited = 0;
    let lost = 0;
    const goOn = () => port.continue({ turnId });
    const ask = () => port.turn({ turnId });

    const stoppedAnswer = () => (entry.cancelled as NonNullable<Running['cancelled']>).answer;
    /** False when the waits of this turn are over. */
    const pause = async (ms: number): Promise<boolean> => {
      if (waited + ms > MAX_WAITED_MS) return false;
      waited += ms;
      await Promise.race([wait(ms), entry.stopped]);
      return true;
    };

    /** Cancels, so that nothing saved stays untold; `error` is thrown when that fails too. */
    const giveUp = async (error?: unknown): Promise<AssistantTurn> => {
      for (;;) {
        let turn: AssistantTurn;
        try {
          turn = await port.cancel({ turnId });
        } catch (cancelError) {
          // A busy server is asked again while there is time left to wait.
          const later =
            !entry.cancelled && BUSY.has(codeOf(cancelError)) && (await pause(busyMs(cancelError)));
          if (entry.cancelled) return stoppedAnswer();
          if (later) continue;
          throw error ?? cancelError;
        }
        if (entry.cancelled) return stoppedAnswer();
        report(turn);
        return turn;
      }
    };

    for (;;) {
      if (entry.cancelled) return stoppedAnswer();
      const isAsk = call === ask;
      const flight = (async () => call())();
      entry.inFlight = flight;
      const got = await Promise.race([
        flight.then(
          (turn) => ({ turn }),
          (error: unknown) => ({ error }),
        ),
        entry.stopped.then(() => null),
      ]);
      // A turn that ends after the cancel is not reported.
      if (!got || entry.cancelled) return stoppedAnswer();
      entry.inFlight = null;

      if ('turn' in got) {
        const { turn } = got;
        entry.known = true;
        report(turn);
        if (turn.state !== 'working') return turn;
        if (turn.retryAfterMs !== undefined) {
          if (!(await pause(turn.retryAfterMs))) return giveUp();
        } else {
          if (goOns >= MAX_GO_ONS) return giveUp();
          goOns += 1;
        }
        call = goOn;
        continue;
      }

      const { error } = got;
      const code = codeOf(error);
      if (BUSY.has(code)) {
        if (!(await pause(busyMs(error)))) return giveUp(error);
      } else if (FINAL.has(code)) {
        // The server does not know the turn: the message never reached it.
        if (!(isAsk && code === 'NOT_FOUND' && !entry.known && input)) throw error;
        call = () => port.send(input);
      } else {
        lost += 1;
        if (lost > MAX_LOST || !(await pause(LOST_WAIT_MS))) return giveUp(error);
        call = ask;
      }
    }
  };

  const start = (
    turnId: string,
    entry: Running,
    first: () => Promise<AssistantTurn>,
    input?: AssistantSend,
  ): Promise<AssistantTurn> => {
    running.set(turnId, entry);
    const result = work(turnId, entry, first, input).finally(() => running.delete(turnId));
    entry.result = result;
    return result;
  };

  const confirmOne = async (p: { proposalId: string; cardHash?: string }) => {
    const { typeId } = await port.confirm(p);
    refreshed.add(p.proposalId);
    return typeId;
  };

  return {
    send({ spokenPart, ...q }) {
      const turnId = o.newId();
      const heardSeq = q.conversationId === null ? null : (heardIn.get(q.conversationId) ?? null);
      const input: AssistantSend = {
        ...q,
        turnId,
        ...(spokenPart ? { spoken: { heardSeq } } : {}),
      };
      const entry = newRunning(q.conversationId);
      // The caller learns the id at once, so that it can cancel before the first answer.
      o.onTurn({ turnId, conversationId: q.conversationId, state: 'working', progress: [] });
      return start(turnId, entry, () => port.send(input), input);
    },

    goOn(turnId) {
      const current = running.get(turnId)?.result;
      if (current) return current;
      const entry = newRunning(null);
      entry.known = true;
      return start(turnId, entry, () => port.continue({ turnId }));
    },

    cancel(turnId) {
      const entry = running.get(turnId);
      const answer = (async () => {
        let turn: AssistantTurn;
        try {
          turn = await port.cancel({ turnId });
        } catch (error) {
          if (!entry) throw error;
          // The message may still be on its way: cancel again once it has arrived or failed.
          await entry.inFlight?.catch(() => {});
          if (BUSY.has(codeOf(error))) await wait(Math.min(busyMs(error), MAX_WAITED_MS));
          try {
            turn = await port.cancel({ turnId });
          } catch (again) {
            // Never stored: there is nothing to cancel and nothing saved.
            if (entry.known || codeOf(again) !== 'NOT_FOUND') throw again;
            const { conversationId } = entry;
            turn = { turnId, conversationId, state: 'cancelled', progress: [] };
          }
        }
        report(turn);
        return turn;
      })();
      entry?.stop(answer);
      return answer;
    },

    async confirm(p) {
      const typeId = await confirmOne(p);
      changed(typeId ? [typeId] : []);
    },

    async confirmAll(list) {
      const touched: string[] = [];
      try {
        for (const p of list) {
          try {
            const typeId = await confirmOne(p);
            if (typeId) touched.push(typeId);
          } catch {
            return { failed: p.proposalId };
          }
        }
        return {};
      } finally {
        changed(touched);
      }
    },

    async dismiss(proposalId) {
      await port.dismiss({ proposalId });
    },

    heard(seq, of) {
      const [only, ...more] = conversationsOf.get(seq) ?? [];
      const conversationId = of ?? (more.length === 0 ? only : undefined);
      if (conversationId === undefined || !conversationsOf.get(seq)?.has(conversationId)) return;
      heardIn.set(conversationId, Math.max(seq, heardIn.get(conversationId) ?? 0));
    },
  };
}
