// The process behind KAS6, KAS8 and KAS10: an API process that answers its users, and for KAS8 also the
// worker that cleans up. Unlike `kas7-child.ts` nobody kills it: it is measured. The provider is
// `provider.ts`, the listener at the database `wire.ts`.
import { newId } from '../../../packages/db/src/id.ts';
import { registerPreCommitCheck } from '../../../packages/db/src/index.ts';
import { turnsExpireRun } from '../../../packages/server/src/jobs/assistant-turns-expire.ts';
import { RUNTIME_TTL_MS } from '../../../packages/server/src/middleware/runtime.ts';
import { jobContext, note, requestIn, type Switch, seed, serve, type World } from './child.ts';
import { type Asked, answerModels, asked, type ModelRequest, type Say } from './provider.ts';
import { heard, listen, onStatement } from './wire.ts';

/** One lane of KAS10: what one user does until it is over. */
export type LaneOrder =
  /** Turns that go on reading and proposing, each step `stepMs` long; `continue` until the end. */
  | { lane: 'long'; who: Switch; stepMs: number }
  /** Turn after turn of one closed sentence, each for another deal. */
  | { lane: 'sentences'; who: Switch; deals: [name: string, id: string][]; pauseMs: number }
  /** A press on Confirm each second. */
  | { lane: 'press'; who: Switch; cards: Card[] };
export interface Card {
  proposalId: string;
  cardHash: string;
}

type Order =
  | { do: 'seed'; deals: string[]; limits: Record<string, number> }
  | { do: 'use'; world: World }
  /** `n` turns of the user, one after the other, five to a conversation. */
  | { do: 'sends'; who: Switch; n: number; reads: number }
  /** Loads what a turn loads, and waits until nothing that was read for it is kept any more. */
  | { do: 'warm'; who: Switch }
  /** Turns that propose, and the cards the user is shown of them. */
  | { do: 'cards'; who: Switch; n: number }
  | { do: 'clean'; tenantId: string; poisoned: string }
  /** Plays the lanes until `forMs` have gone by. */
  | {
      do: 'play';
      lanes: LaneOrder[];
      forMs: number;
      permitMs: number;
      busyEvery: number;
      /** The first step of the first sentence is answered this long after the caches were filled. */
      holdMs: number;
    };

interface Part {
  kind: string;
  state?: string;
  proposalId?: string;
  cardHash?: string;
}
interface Turn {
  turnId: string;
  conversationId: string | null;
  state: string;
  message?: { parts: Part[] };
}

listen();

let world: World;
const request = (who: Switch, path: string, input: unknown) => requestIn(world, who, path, input);
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const messageOf = (text: string, conversationId: string | null = null) => ({
  turnId: newId(),
  conversationId,
  text,
  typed: [{ from: 0, to: text.length }],
});

// ---------- what the model says ----------

/** Four ways to read, each in a step of its own. */
const reads = (): [string, unknown][] => [
  ['describe_schema', {}],
  ['list_records', { typeId: world.ids.deal, limit: 20 }],
  ['totals', { typeId: world.ids.company, measures: [{ fn: 'count' }] }],
  ['list_records', { typeId: world.ids.company, limit: 20 }],
];

let made = 0;
const proposal = (): [string, unknown] => {
  made += 1;
  const values = { [world.ids.name]: `Project ${process.pid} ${made}` };
  return ['propose_create', { typeId: world.ids.project, values }];
};

/** The answer to a question that takes so many reads, and to a wish for cards. */
function saysQuiet({ texts, step, tools }: ModelRequest): Say {
  const [, kind, n] = /\b(reads|cards) (\d+)/.exec(texts.at(-1) ?? '') ?? [];
  if (kind === 'cards' && step === 0) {
    return { tools: Array.from({ length: Number(n) }, proposal) };
  }
  const next = kind === 'reads' && tools && step < Number(n) ? reads()[step] : undefined;
  return next ? { tools: [next] } : { text: 'This is what there is.' };
}

// ---------- the measured turns ----------

async function sends({ who, n, reads: count }: Extract<Order, { do: 'sends' }>) {
  answerModels(saysQuiet);
  const out = [];
  let conversationId: string | null = null;
  for (let i = 0; i < n; i += 1) {
    if (i % 5 === 0) conversationId = null;
    const message = messageOf(`What is there (${i})? It takes reads ${count}.`, conversationId);
    asked.length = 0;
    heard();
    const started = performance.now();
    const answer = await requestIn(world, who, 'assistant.send', message);
    const ms = performance.now() - started;
    const { statements, plans } = heard();
    const turn = 'ok' in answer ? (answer.ok as Turn) : undefined;
    if (turn?.state !== 'done') {
      throw new Error(`a turn ended ${'ok' in answer ? turn?.state : answer.refused}`);
    }
    conversationId = turn.conversationId;
    const model = asked.reduce((sum, each) => sum + each.ms, 0);
    const steps = asked.length;
    out.push({
      turnId: turn.turnId,
      ms,
      model,
      steps,
      statements,
      plans,
    });
  }
  return { sends: out };
}

const cardsIn = (turn: Turn): Card[] =>
  (turn.message?.parts ?? []).flatMap(({ kind, state, proposalId, cardHash }) =>
    kind === 'proposal' && state === 'proposed' && proposalId && cardHash
      ? [{ proposalId, cardHash }]
      : [],
  );

async function cards({ who, n }: Extract<Order, { do: 'cards' }>) {
  answerModels(saysQuiet);
  const out: Card[] = [];
  while (out.length < n) {
    const answer = await request(who, 'assistant.send', messageOf('Please make cards 5.'));
    const more = 'ok' in answer ? cardsIn(answer.ok as Turn) : [];
    if (more.length === 0) throw new Error('a turn without a card');
    out.push(...more);
  }
  return { cards: out };
}

// ---------- the clean-up ----------

/** Runs the daily form until it asks for no other run; the poisoned turn finds no conversation. */
async function clean({ tenantId, poisoned }: Extract<Order, { do: 'clean' }>) {
  const { error } = console;
  const said: unknown[] = [];
  console.error = (line: unknown) => said.push(line);
  const stop = registerPreCommitCheck(async ({ action }) => {
    if (action === 'ai.conversation_create') throw new Error('this one cannot be ended');
  });
  try {
    const runs = [];
    for (let again = true; again && runs.length < 100; ) {
      heard();
      const started = performance.now();
      const result = await turnsExpireRun(jobContext(tenantId));
      const ms = performance.now() - started;
      runs.push({ ms, statements: heard().statements });
      again = Boolean(result && 'again' in result && result.again);
    }
    return { runs, kept: said.filter((line) => String(line).includes(poisoned)).length };
  } finally {
    stop();
    console.error = error;
  }
}

// ---------- until it is switched off ----------

interface Tried {
  at: number;
  lane: LaneOrder['lane'];
  /** Refused, or the state it was answered with. */
  got: string;
}

async function play(order: Extract<Order, { do: 'play' }>) {
  const { lanes, forMs, permitMs, busyEvery, holdMs } = order;
  const tried: Tried[] = [];
  asked.length = 0;
  let requests = 0;
  let filledAt = 0;
  const started = Date.now();
  const isOver = () => Date.now() - started >= forMs;
  // The features of the workspace and the stop of staff were read: both caches are full from now on, the
  // first since `filledAt`, and the parent is told once.
  const read = new Map<string, number>();
  onStatement(({ text }) => {
    if (filledAt > 0) return;
    const [cache] = /tenant_runtime|assistant_mode/.exec(text) ?? [];
    if (cache !== undefined && !read.has(cache)) read.set(cache, Date.now());
    if (read.size < 2) return;
    filledAt = Math.min(...read.values());
    note({ filled: true });
  });
  const long = lanes.find((lane) => lane.lane === 'long');
  let held = false;
  answerModels(
    async ({ permit, texts, step, tools }) => {
      requests += 1;
      const text = texts.at(-1) ?? '';
      const [, deal] = /Set deal (\S+) stage to Lost/.exec(text) ?? [];
      if (permit) {
        const values = [{ field: 'Stage', piece: 'Lost' }];
        const change = { kind: 'update', type: 'deal', record: deal, values };
        return { waitMs: permitMs, text: JSON.stringify({ changes: [change] }) };
      }
      if (busyEvery > 0 && requests % busyEvery === 0) return { status: 429 };
      if (deal === undefined) {
        const waitMs = Number(/steps of (\d+)/.exec(text)?.[1] ?? long?.stepMs ?? 300);
        const [read] = reads().slice(step % 4);
        return tools && read ? { waitMs, tools: [read, proposal()] } : { waitMs, text: 'So far.' };
      }
      if (step > 0) return { waitMs: 50, text: 'Done.' };
      const id = new Map(lanes.flatMap((l) => (l.lane === 'sentences' ? l.deals : []))).get(deal);
      const values = { [world.ids.stage]: 'lost' };
      const input = { typeId: world.ids.deal, id, expectedVersion: 1, values };
      const waitMs = holdMs > 0 && !held ? holdMs : 10;
      held = true;
      return { waitMs, tools: [['propose_update', input]] };
    },
    ({ permit }) => note({ asked: true, ...(permit ? { permit: true } : {}) }),
  );
  const tryOnce = async (lane: Tried['lane'], who: Switch, path: string, input: unknown) => {
    const at = Date.now();
    const answer = await request(who, path, input);
    const turn = 'ok' in answer ? (answer.ok as Turn) : undefined;
    tried.push({
      at,
      lane,
      got: turn ? (turn.state ?? 'ok') : (answer as { refused: string }).refused,
    });
    return turn;
  };
  /**
   * One message, and on with its turn while it works, without the pause the client is told of; whether
   * there was a turn.
   */
  const turnOf = async ({ lane, who }: LaneOrder, text: string) => {
    const message = messageOf(text);
    let turn = await tryOnce(lane, who, 'assistant.send', message);
    const isTaken = turn !== undefined;
    while (turn?.state === 'working' && !isOver()) {
      await sleep(300);
      turn = await tryOnce(lane, who, 'assistant.continue', { turnId: message.turnId });
    }
    return isTaken;
  };
  const run = async (lane: LaneOrder) => {
    switch (lane.lane) {
      case 'long':
        while (!isOver()) {
          await turnOf(lane, `Look around and suggest projects, in steps of ${lane.stepMs}`);
          await sleep(200);
        }
        return;
      case 'sentences':
        // A sentence that was refused is sent again, or the deals would be used up before the limit.
        for (let at = 0; at < lane.deals.length && !isOver(); ) {
          if (await turnOf(lane, `Set deal ${lane.deals[at]?.[0]} stage to Lost`)) at += 1;
          await sleep(lane.pauseMs);
        }
        return;
      case 'press':
        for (const card of lane.cards) {
          if (isOver()) return;
          await Promise.all([tryOnce('press', lane.who, 'ai.actionConfirm', card), sleep(1000)]);
        }
    }
  };
  await Promise.all(lanes.map(run));
  onStatement(null);
  const requestsMade: Asked[] = [...asked];
  return { filledAt, asked: requestsMade, tried, endedAt: Date.now() };
}

await serve<Order>(async (order) => {
  switch (order.do) {
    case 'seed':
      return seed(order.deals, order.limits);
    case 'use':
      world = order.world;
      return {};
    case 'sends':
      return sends(order);
    case 'cards':
      return cards(order);
    case 'warm':
      await sends({ do: 'sends', who: order.who, n: 2, reads: 4 });
      await sleep(RUNTIME_TTL_MS + 500);
      return {};
    case 'clean':
      return clean(order);
    case 'play':
      return play(order);
  }
});
