// KAS7: no save of the assistant is lost or made twice when the process that works on a turn dies
// (docs/design/part-46.md Q46.37). 200 turns with 60 saves; each turn is killed with SIGKILL, paused
// past its lease with SIGSTOP or cancelled at a named point (`packages/server/src/assistant/turns/
// points.ts`), then sent again. After each of these the stand-in says other words and uses its tools in
// another order.
//
// THE PLAN IS MADE FIRST (`planOf`, from a seed): which turn is hit where and how, and which record gets
// which value. Every point is hit in all three ways with the user's switch on and off; the rest of the
// turns are killed at points the seed chooses. The driver (`Lane`) then only plays the user: it sends,
// sends again, goes on while the turn works, presses the cards it is shown, says "yes" and cancels.
//
// WHAT IS COUNTED IS READ FROM THE DATABASE, never from what the product answered (`judge`): each row
// of `tenant.record_versions` that was not there before the first turn must be a planned save, once by
// its record and value and once by its command id. Lost is a planned save that is not there, one that no
// conversation tells of, one whose card does not say `confirmed`, and a turn that is still `working`
// or owes its end when all is done.
//
// Each lane has a copy of one migrated database with one workspace, a process that works and one that
// waits beside it: it takes the place of a killed one at once, and is the other call when the first is
// paused. Nobody waits for a lease: it is moved back in the database.
import { randomUUID } from 'node:crypto';
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { repoRoot } from '../lib.mjs';
import {
  bundleChild,
  Child,
  copyDatabase,
  DATABASE,
  databaseEnv,
  dropDatabase,
  makeDatabase,
  rowsOf,
  stopAll,
} from './database.mjs';

export const TURNS = 200;
export const SAVES = 60;
export const UNASKED = 20;
export const LANES = 4;
export const SEED = 7;
export const TARGET = `0 lost, 0 double: ${TURNS} turns with ${SAVES} saves, killed and sent twice`;

/** In the order of the brief: point n is `POINTS[n - 1]`. */
export const POINTS = [
  'inserted',
  'leased',
  'model',
  'read',
  'proposed',
  'running',
  'saved',
  'confirmed',
  'answered',
  'ended',
  'yes',
  'cleanup',
  'cancelled',
];
export const WAYS = ['kill', 'pause', 'cancel'];
const SWITCHES = ['on', 'off'];
const CHILD = 'tools/kpi/assistant/kas7-child.ts';

// ---------- the plan ----------

/** Numbers from 0 to 1, always the same for one seed (mulberry32). */
export function numbersOf(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The deal of turn `n`: one word with a capital that nobody else has. */
export const dealOf = (n) =>
  `Zed${[...String(n).padStart(3, '0')].map((digit) => 'bcdfghklmn'[Number(digit)]).join('')}`;

/** The names the model may give the project of a `note`, each in its own words. */
const namesOf = (deal) => [`Offer for ${deal}`, `${deal} wants an offer`, `Talk to ${deal}`];

/**
 * One turn. `order` says what its message is: `question`; `sentence`, which the switch may save unasked
 * (one that changes a deal, or, for every third turn, one that makes a project); `wish`, which is no closed
 * sentence; `note`, a new project that the model names itself, so that two calls would make two of it;
 * `yes`. `by` is who saves it, null for nobody.
 */
const turnOf = (who, order, by, hits = []) => ({ who, order, by, hits });
const hit = (point, way, more = {}) => ({ point, way, ...more });

/** One job for a lane: turns that belong together, and what is done with them. */
const FIXED = {
  /** Hit while the turn is worked on. */
  turn: (who, point, way) => {
    const early = ['inserted', 'leased', 'model', 'read'].includes(point);
    // Cancelled before anything is proposed, it saves nothing: a save after that would be one too many.
    if (early && way === 'cancel') {
      return { do: 'turn', turns: [turnOf(who, 'sentence', null, [hit(point, way)])] };
    }
    if (who === 'on' && early && way === 'pause') {
      // The first call wakes up while the next one is in the middle of the same work.
      return {
        do: 'turn',
        turns: [turnOf(who, 'note', 'press', [hit(point, way, { during: 'proposed' })])],
      };
    }
    const saving = way === 'kill' ? ['model', 'read', 'answered', 'ended'] : ['read', 'answered'];
    const saves = who === 'off' && saving.includes(point);
    if (saves) return { do: 'turn', turns: [turnOf(who, 'sentence', 'switch', [hit(point, way)])] };
    return { do: 'turn', turns: [turnOf(who, 'question', null, [hit(point, way)])] };
  },
  /** Hit at a proposal or a save: of the switch, or of a press. */
  save: (who, point, way) => {
    if (who === 'off') {
      // Cancelled before the save the change is a card, and the user presses it.
      const by = way === 'cancel' && point !== 'saved' && point !== 'confirmed' ? 'any' : 'switch';
      return { do: 'turn', turns: [turnOf(who, 'sentence', by, [hit(point, way)])] };
    }
    if (point === 'proposed') {
      return { do: 'turn', turns: [turnOf(who, 'sentence', 'press', [hit(point, way)])] };
    }
    // The turn itself is killed too, before the user presses.
    const turn = turnOf(who, 'sentence', 'press', [hit('answered', 'kill')]);
    return { do: 'turn', turns: [turn], press: hit(point, way) };
  },
  yes: (who, point, way) => ({
    do: 'yes',
    turns: [
      turnOf(who, who === 'on' ? 'sentence' : 'wish', 'words', [hit('proposed', 'kill')]),
      turnOf(who, 'yes', null, [hit(point, way)]),
    ],
  }),
  /** Three turns that were left alone, and the clean-up that ends them. */
  job: (who, point, way) => ({
    do: 'job',
    job: hit(point, way),
    turns:
      who === 'off'
        ? [
            turnOf(who, 'sentence', 'switch', [hit('saved', 'kill')]),
            turnOf(who, 'sentence', 'press', [hit('proposed', 'kill')]),
            turnOf(who, 'sentence', 'switch', [hit('confirmed', 'kill')]),
          ]
        : [
            turnOf(who, 'sentence', 'press', [hit('proposed', 'kill')]),
            turnOf(who, 'sentence', null, [hit('proposed', 'kill')]),
            turnOf(who, 'note', null, [hit('answered', 'kill')]),
          ],
  }),
  /** A turn that was left by a kill, and is cancelled. */
  cancel: (who, point, way) => ({
    do: 'cancel',
    cancel: hit(point, way),
    turns: [
      who === 'off'
        ? turnOf(who, 'sentence', 'switch', [hit('saved', 'kill')])
        : turnOf(who, 'sentence', 'press', [hit('proposed', 'kill')]),
    ],
  }),
};
const KIND_OF = (point) =>
  ({ yes: 'yes', cleanup: 'job', cancelled: 'cancel' })[point] ??
  (['proposed', 'running', 'saved', 'confirmed'].includes(point) ? 'save' : 'turn');

/** The piece of work that hits one point in one way with the switch on or off. */
export const fixed = (who, point, way) => FIXED[KIND_OF(point)](who, point, way);

const saveCount = (jobs) =>
  jobs.flatMap(({ turns }) => turns).filter(({ by }) => by !== null).length;
const turnCount = (jobs) => jobs.reduce((sum, { turns }) => sum + turns.length, 0);

/**
 * The plan of a seed: the 78 fixed pieces (13 points, 3 ways, switch on and off) and as many turns more
 * as there are left, of which those that save fill up `SAVES`. In an order of the seed; `turns` below
 * `TURNS` takes the first ones only, for development.
 */
export function planOf(seed = SEED, turns = TURNS) {
  const number = numbersOf(seed);
  const pick = (list) => list[Math.floor(number() * list.length)];
  const jobs = WAYS.flatMap((way) =>
    SWITCHES.flatMap((who) => POINTS.map((point) => fixed(who, point, way))),
  );
  let saves = SAVES - saveCount(jobs);
  if (saves < 0) throw new Error(`the fixed part of the plan has ${-saves} saves too many`);
  for (let left = TURNS - turnCount(jobs); left > 0; left -= 1) {
    const who = pick(SWITCHES);
    const early = ['inserted', 'leased', 'model', 'read'];
    if (saves > 0) {
      const points = [...early, 'proposed', 'running', 'saved', 'confirmed', 'answered', 'ended'];
      jobs.push({
        do: 'turn',
        turns: [turnOf('off', 'sentence', 'switch', [hit(pick(points), 'kill')])],
      });
      saves -= 1;
      continue;
    }
    // A card that nobody presses: a save of it would be one too many.
    const order = pick(['question', 'note', who === 'on' ? 'sentence' : 'wish']);
    const points = [...early, 'answered', 'ended', ...(order === 'question' ? [] : ['proposed'])];
    const hits = [hit(pick(points), 'kill')];
    // Some die once more in the call after.
    if (number() < 0.25 && hits[0].point !== 'ended')
      hits.push(hit(pick(['leased', 'model']), 'kill'));
    jobs.push({ do: 'turn', turns: [turnOf(who, order, null, hits)] });
  }
  for (let i = jobs.length - 1; i > 0; i -= 1) {
    const j = Math.floor(number() * (i + 1));
    [jobs[i], jobs[j]] = [jobs[j], jobs[i]];
  }
  let count = 0;
  const taken = jobs.filter((job) => {
    const isIn = count < turns;
    count += job.turns.length;
    return isIn;
  });
  return numbered(taken, number);
}

/** Gives every turn its number, its deal, what the model says first, and the values that are right. */
export function numbered(jobs, number = numbersOf(SEED)) {
  let n = 0;
  return jobs.map((job) => ({
    ...job,
    turns: job.turns.map((turn) => {
      n += 1;
      const deal = dealOf(n);
      const makes = turn.order === 'note' || (turn.order === 'sentence' && n % 3 === 0);
      return {
        ...turn,
        n,
        deal,
        makes,
        first: Math.floor(number() * 6),
        field: makes ? 'name' : 'stage',
        values: turn.order === 'note' ? namesOf(deal) : [makes ? deal : 'lost'],
      };
    }),
  }));
}

// ---------- the judgement ----------

/** A row that nobody marked yet; what it says to the user is on its card. */
const isUnmarked = ({ state }) => state === 'running' || state === 'unknown';
const saysOf = (proposal, cards) =>
  isUnmarked(proposal) ? (cards.get(proposal.id) ?? 'nothing') : proposal.state;
const versionOf = (row) => `${row.record_id} v${row.version}`;

/**
 * What was lost and what was saved twice. `turns`: the planned ones with their `turnId` and `recordId`;
 * the rest are rows of the database as they are when all is done:
 * `versions` every version of a record that was not there before the first turn, `proposals` every
 * proposal and whether a message tells of it (`told`), `rows` every turn that is left and what it owes,
 * and those that were not over when they had to be (`Lane.left`).
 * `cards` is what the user is shown of a saved proposal whose row is still `running` or `unknown`,
 * because its call died between the save and the mark: the card looks the save up. Shown as anything but
 * `confirmed`, or not at all, the save is lost.
 */
export function judge({ turns, fields, versions, proposals, rows, cards = new Map() }) {
  const double = new Map();
  const lost = new Map();
  const note = (map, key, why) => map.set(key, map.get(key) ?? why);
  const byRecord = new Map(turns.map((turn) => [turn.recordId, turn]));
  const byId = new Map(turns.map((turn) => [turn.turnId, turn]));
  const byCommand = new Map(proposals.map((p) => [p.command_id, p]));
  /** The planned turn whose change this is: of its own deal, or a new project it proposed. */
  const orderOf = (v, proposal) => {
    const own = v.action === 'create' ? byId.get(proposal?.turn_id) : byRecord.get(v.record_id);
    return own?.makes === (v.action === 'create') ? own : byRecord.get(v.record_id);
  };
  const seen = { turn: new Map(), command: new Map() };
  const again = (map, key) => {
    map.set(key, (map.get(key) ?? 0) + 1);
    return map.get(key);
  };
  const saved = new Set();
  const unasked = new Set();
  for (const v of versions) {
    const key = versionOf(v);
    const proposal = byCommand.get(v.command_id);
    const turn = orderOf(v, proposal);
    const change = turn && v.changes[fields[turn.field]];
    const isOrdered = turn && turn.by !== null && turn.makes === (v.action === 'create');
    if (!isOrdered) note(double, key, `turn ${turn?.n ?? '?'}: nobody ordered it`);
    else if (again(seen.turn, turn.n) > 1) note(double, key, `turn ${turn.n}: saved again`);
    if (again(seen.command, v.command_id) > 1) note(double, key, 'one command saved twice');
    if (!isOrdered) continue;
    if (Object.keys(v.changes).length !== 1 || !change || !turn.values.includes(change[1])) {
      note(lost, turn.n, `turn ${turn.n}: another value was saved`);
      continue;
    }
    saved.add(turn.n);
    if (proposal?.decided_by === 'switch') unasked.add(turn.n);
    if (proposal?.turn_id !== turn.turnId)
      note(lost, turn.n, `turn ${turn.n}: its save is not its own`);
    else if (!proposal.told)
      note(lost, turn.n, `turn ${turn.n}: no conversation tells of its save`);
    else if (saysOf(proposal, cards) !== 'confirmed') {
      note(lost, turn.n, `turn ${turn.n}: saved, and its card says ${saysOf(proposal, cards)}`);
    }
  }
  for (const turn of turns) {
    if (turn.by !== null && !saved.has(turn.n)) note(lost, turn.n, `turn ${turn.n}: not saved`);
  }
  for (const row of rows) {
    const n = byId.get(row.id)?.n ?? row.id;
    if (row.state === 'working') note(lost, n, `turn ${n}: still working`);
    else if (row.owes) note(lost, n, `turn ${n}: owes its end`);
  }
  return {
    lost: [...lost.values()],
    double: [...double.values()],
    saves: saved.size,
    unasked: unasked.size,
  };
}

/** What `hits` of a run say of the plan: `<point> <way> <switch>` with how often it was hit. */
export function tableOf(hits) {
  return POINTS.map((point) =>
    Object.fromEntries([
      ['point', point],
      ...WAYS.flatMap((way) =>
        SWITCHES.map((who) => [`${way} ${who}`, hits.get(`${point} ${way} ${who}`) ?? 0]),
      ),
    ]),
  );
}

/** The reading of a whole run; `value` null when it was too small to judge. */
export function readingOf({ turns, planned, missed, notes = [], hits, result, seconds }) {
  const never = tableOf(hits).flatMap(({ point, ...ways }) =>
    Object.entries(ways).flatMap(([way, count]) => (count > 0 ? [] : [`${point} (${way})`])),
  );
  const { lost, double, saves, unasked } = result;
  const total = (way) =>
    [...hits].reduce((sum, [key, count]) => sum + (key.split(' ')[1] === way ? count : 0), 0);
  const detail =
    `${lost.length} lost, ${double.length} double; ${turns} turns, ${saves} of ${planned} saves ` +
    `(${unasked} unasked), ${total('kill')} times killed, ${total('pause')} paused past the lease, ` +
    `${total('cancel')} cancelled at ${POINTS.length} points in ${Math.round(seconds)} s`;
  const why = [
    ...(turns < TURNS ? [`${turns} turns, fewer than ${TURNS}`] : []),
    ...(planned < SAVES ? [`${planned} saves planned, fewer than ${SAVES}`] : []),
    ...(unasked < UNASKED ? [`${unasked} saves unasked, fewer than ${UNASKED}`] : []),
    ...(never.length > 0 ? [`never hit: ${never.join(', ')}`] : []),
    ...(missed.length > 0 ? [`not hit as planned: ${missed.join(', ')}`] : []),
    ...notes,
  ];
  if (why.length > 0) return { value: null, pass: false, detail: `no reading: ${why.join('; ')}` };
  return {
    value: { lost: lost.length, double: double.length },
    pass: lost.length === 0 && double.length === 0,
    detail,
  };
}

// ---------- the user ----------

/** What the model does in one call; each begins with a read, but for the last two. */
const SCRIPTS = [
  { steps: [{ read: ['schema'] }, { propose: true }], text: 'I have looked at it. Here it is.' },
  {
    steps: [{ read: ['list'] }, { propose: true }, { read: ['totals'] }],
    text: 'Ready: see below.',
  },
  {
    steps: [{ read: ['totals', 'list'] }, { propose: true }],
    text: 'That is the change you asked for.',
  },
  { steps: [{ propose: true, read: ['schema'] }], text: 'All set, as you wanted.' },
  { steps: [{ propose: true }, { read: ['list'] }], text: 'Done with that; anything else?' },
];

const MESSAGES = {
  question: (deal) => `How many deals are there beside ${deal}?`,
  sentence: (deal, makes) =>
    makes ? `Create a project called "${deal}"` : `Set deal ${deal} stage to Lost`,
  wish: (deal) => `I think ${deal} will not come back, so its stage could be Lost`,
  note: (deal) => `We need something to keep the talks about the offer with ${deal} in`,
  yes: () => 'yes',
};

/** More calls than a turn has. */
const CALLS_AT_MOST = 12;
const SETTLED = ['confirmed', 'failed', 'expired', 'dismissed'];

class Lane {
  hits = new Map();
  /** Hits of the plan that did not come. */
  missed = [];
  /** What a user would not have been answered: the run was not the planned one then. */
  notes = [];
  /** Turns that nobody had ended when their user came back, though the clean-up or a cancel was to. */
  left = [];

  /**
   * `oneByOne`: a process starts only while no other one works, for a test that has neighbours (see
   * `play`). Else both start at once, and a new one while the other goes on.
   */
  constructor(name, bundle, { world, deals, known }, oneByOne = false) {
    this.name = name;
    this.world = world;
    this.deals = deals;
    this.known = known;
    this.start = () => new Child(bundle, databaseEnv(name), { do: 'use', world });
    this.oneByOne = oneByOne;
    this.main = this.start();
    if (!oneByOne) this.other = this.start();
  }

  /** With `oneByOne`: starts the second process after the first. */
  async begin() {
    await this.main.ready;
    this.other = this.start();
    await this.other.ready;
  }

  /** The killed process is gone; the one beside it takes its place. */
  async replace() {
    this.main = this.other;
    this.other = this.start();
    if (this.oneByOne) await this.other.ready;
  }

  counted(at, { who }, { way }) {
    const key = `${at} ${way} ${who}`;
    this.hits.set(key, (this.hits.get(key) ?? 0) + 1);
  }

  // ---------- what is asked ----------

  scriptOf(turn, call) {
    const { order, first, deal, makes, values } = turn;
    // The first call reads before it proposes, so that a cancel there leaves nothing behind.
    const at = call === 0 ? first % 3 : (first + call) % SCRIPTS.length;
    const script = { ...SCRIPTS[at], text: `${SCRIPTS[at].text} (${call + 1})` };
    if (order === 'yes') return { ...script, steps: [] };
    if (order === 'question') return script;
    const { ids } = this.world;
    const value = { [ids[turn.field]]: values[(first + call) % values.length] };
    const input = makes
      ? { typeId: ids.project, values: value }
      : { typeId: ids.deal, id: turn.recordId, expectedVersion: 1, values: value };
    const change = { name: makes ? 'propose_create' : 'propose_update', input };
    // Told of its own change it does not make another one in other words.
    if (order !== 'sentence') return { ...script, change, once: order === 'note' };
    const permit = makes
      ? { kind: 'create', type: 'project', values: [{ field: 'Name', piece: deal }] }
      : { kind: 'update', type: 'deal', record: deal, values: [{ field: 'Stage', piece: 'Lost' }] };
    return { ...script, change, permit };
  }

  sendOf(turn, at) {
    const { turnId, conversationId = null, lastSeq, text, who } = turn;
    const message = {
      turnId,
      conversationId,
      text,
      typed: [{ from: 0, to: text.length }],
      ...(lastSeq === undefined ? {} : { lastSeq }),
    };
    turn.calls += 1;
    return { do: 'send', who, message, script: this.scriptOf(turn, turn.calls - 1), at };
  }

  continueOf(turn, at) {
    const { turnId, who } = turn;
    turn.calls += 1;
    return { do: 'continue', who, turnId, script: this.scriptOf(turn, turn.calls - 1), at };
  }

  begun(turn) {
    turn.turnId = randomUUID();
    turn.recordId = this.deals[turn.deal];
    turn.text = MESSAGES[turn.order](turn.deal, turn.makes);
    turn.calls = 0;
    return turn;
  }

  // ---------- a turn ----------

  /** The turn as its user is shown it when they send the message once more. */
  async shown(turn) {
    const { turn: now, refused } = await this.main.ask(this.sendOf(turn));
    if (!now) this.notes.push(`turn ${turn.n}: sent again, refused as ${refused}`);
    return now ?? null;
  }

  /** `child` goes on with the turn until it is no longer working; else nobody took it over. */
  async toItsEnd(child, turn) {
    let out = {};
    for (let i = 0; out.turn?.state === 'working' || i === 0; i += 1) {
      if (i >= CALLS_AT_MOST) break;
      await child.ask({ do: 'later', turnId: turn.turnId });
      out = await child.ask(this.continueOf(turn));
    }
    const said = out.refused ?? out.turn?.state;
    if (out.refused || said === 'working') this.missed.push(`turn ${turn.n}: taken over, ${said}`);
  }

  /** The first call is paused past its lease; the next one works, and then the first wakes up. */
  async paused(turn, { during }) {
    const { main, other } = this;
    if (!during) {
      await this.toItsEnd(other, turn);
      return main.goOn();
    }
    await other.ask({ do: 'later', turnId: turn.turnId });
    const next = await other.ask(this.continueOf(turn, { point: during, how: 'stop' }));
    const late = await main.goOn();
    if (!next.at) {
      this.missed.push(`turn ${turn.n}: the second call at ${during}`);
      return late;
    }
    return other.goOn();
  }

  /** What the other process does while the first one sleeps; refused, it was not beside anything. */
  async beside(turn, order) {
    const { refused } = await this.other.ask(order);
    if (refused) this.missed.push(`turn ${turn.n}: the ${order.do} beside it, ${refused}`);
  }

  /** Another tab cancels while the call is at its point, or in the very moment it goes on. */
  async cancelled(turn, { point }) {
    const cancel = this.other.ask({ do: 'cancel', who: turn.who, turnId: turn.turnId });
    const isEarly = POINTS.indexOf(point) < POINTS.indexOf('proposed');
    const isFirst = isEarly || turn.n % 2 === 0;
    if (isFirst) await cancel;
    const out = await this.main.goOn();
    const { turn: now, refused } = await cancel;
    // The turn was worked on until `ended`: a cancel that was there first has cancelled it.
    if (refused || (isFirst && point !== 'ended' && now?.state !== 'cancelled')) {
      this.missed.push(`turn ${turn.n}: the cancel at ${point}, ${refused ?? now?.state}`);
    }
    return out;
  }

  /**
   * Sends the message and plays the hits of the turn; answers it as it is shown when it is over. With
   * `leave` nobody comes back to it after the last hit.
   */
  async work(turn, leave = false) {
    const queue = [...turn.hits];
    const armed = () => {
      const [next] = queue;
      return next && { point: next.point, how: next.way === 'kill' ? 'kill' : 'stop' };
    };
    let out = await this.main.ask(this.sendOf(turn, armed()));
    for (let i = 0; i < CALLS_AT_MOST; i += 1) {
      if (out.at) {
        const now = queue.shift();
        this.counted(out.at, turn, now);
        if (now.way === 'kill') {
          await this.replace();
          if (leave && queue.length === 0) return null;
          // The client had no answer, so it sends the message again.
          out = await this.main.ask(this.sendOf(turn, armed()));
        } else
          out = await (now.way === 'pause' ? this.paused(turn, now) : this.cancelled(turn, now));
        continue;
      }
      if (out.turn?.state !== 'working') break;
      await this.main.ask({ do: 'later', turnId: turn.turnId });
      out = await this.main.ask(this.continueOf(turn, armed()));
    }
    const said = out.refused ?? `${out.turn?.state} ${out.turn?.code ?? ''}`.trim();
    for (const { point, way } of queue) {
      this.missed.push(`turn ${turn.n}: ${point} (${way}), the turn is ${said}`);
    }
    return this.shown(turn);
  }

  // ---------- the cards ----------

  /** The user presses Confirm on every card they are shown of a turn that is to save. */
  async press(turn, shown, first) {
    let now = shown;
    let next = first;
    for (let i = 0; i < 4 && turn.by !== null; i += 1) {
      const cards = (now?.message?.parts ?? []).filter(
        ({ kind, state }) => kind === 'proposal' && !SETTLED.includes(state),
      );
      if (cards.length === 0) break;
      for (const { proposalId, cardHash } of cards) {
        const { who } = turn;
        const order = { do: 'press', who, proposalId, cardHash };
        const how = next?.way === 'kill' ? 'kill' : 'stop';
        const out = await this.main.ask({ ...order, at: next && { point: next.point, how } });
        if (!out.at) continue;
        const { way } = next;
        next = undefined;
        this.counted(out.at, turn, { way });
        if (way === 'kill') await this.replace();
        else {
          const { turnId } = turn;
          await this.beside(turn, way === 'pause' ? order : { do: 'cancel', who, turnId });
          await this.main.goOn();
        }
      }
      now = await this.shown(turn);
    }
    if (next) this.missed.push(`turn ${turn.n}: ${next.point} (${next.way}) at the press`);
  }

  // ---------- the pieces of the plan ----------

  async play(job) {
    const [turn, second] = job.turns.map((each) => this.begun(each));
    // The cancelled turns before take no place any more.
    await this.main.ask({ do: 'later', turnId: turn.turnId });
    switch (job.do) {
      case 'turn':
        return this.press(turn, await this.work(turn), job.press);
      case 'yes': {
        const answer = await this.work(turn);
        if (!answer?.statement) this.notes.push(`turn ${turn.n}: no sentence for a "yes"`);
        second.conversationId = answer?.conversationId ?? null;
        second.lastSeq = answer?.message?.seq;
        await this.work(second);
        // Where the "yes" was not taken the user presses the card.
        return this.press(turn, await this.shown(turn));
      }
      case 'cancel': {
        await this.work(turn, true);
        const { who, turnId } = turn;
        const { point, way } = job.cancel;
        const cancel = { do: 'cancel', who, turnId };
        const how = way === 'kill' ? 'kill' : 'stop';
        const out = await this.main.ask({ ...cancel, at: { point, how } });
        if (!out.at) this.missed.push(`turn ${turn.n}: ${point} (${way})`);
        else {
          this.counted(out.at, turn, job.cancel);
          if (way === 'kill') await this.replace();
          else {
            // Paused: the clean-up ends it meanwhile. Cancelled: the user cancels once more.
            await this.other.ask({ do: 'later', turnId });
            await this.beside(turn, way === 'pause' ? { do: 'job', turnId } : cancel);
            await this.main.goOn();
          }
        }
        // After a kill the user cancels again, or never comes back and the clean-up ends the turn.
        await this.main.ask({ do: 'later', turnId });
        await this.main.ask(who === 'on' ? cancel : { do: 'job', turnId });
        this.seeLeft([turn]);
        return this.press(turn, await this.shown(turn));
      }
      case 'job': {
        const { point, way } = job.job;
        for (const each of job.turns) await this.work(each, true);
        // Only now: the user's next message would end one that was left for long, and no batch be there.
        for (const { turnId } of job.turns) await this.main.ask({ do: 'later', turnId, day: true });
        if (this.unended(job.turns).length !== job.turns.length) {
          this.missed.push(`turn ${turn.n}: ${point} (${way}) in the middle of a batch`);
        }
        const at = { point, how: way === 'kill' ? 'kill' : 'stop' };
        const out = await this.main.ask({ do: 'job', at });
        if (!out.at) this.missed.push(`turn ${turn.n}: ${point} (${way})`);
        else {
          this.counted(out.at, turn, job.job);
          if (way === 'kill') await this.replace();
          else {
            const { who, turnId } = job.turns[2];
            const cancel = { do: 'cancel', who, turnId };
            await this.beside(turn, way === 'pause' ? { do: 'job' } : cancel);
            await this.main.goOn();
          }
        }
        await this.main.ask({ do: 'job' });
        this.seeLeft(job.turns);
        for (const each of job.turns) await this.press(each, await this.shown(each));
      }
    }
  }

  /** Those of `turns` that are not over: working, or owing their end. */
  unended(turns) {
    const isOne = ({ id }) => turns.some(({ turnId }) => turnId === id);
    return this.read().rows.filter((row) => isOne(row) && (row.state === 'working' || row.owes));
  }

  /** Keeps those that are not over for `judge`: their user, coming back now, would end them too. */
  seeLeft(turns) {
    this.left.push(...this.unended(turns));
  }

  /**
   * What the product does by itself for whoever never came back: the clean-up that was queued with
   * the first proposal of a turn runs for each turn that is not over.
   */
  async sweep() {
    const left = this.read().rows.filter((r) => r.queued && (r.state === 'working' || r.owes));
    for (const { id: turnId } of left) {
      await this.main.ask({ do: 'later', turnId });
      await this.main.ask({ do: 'job', turnId });
    }
    return left.length;
  }

  /** What the user is shown of the saves whose row nobody has marked, by the id of the proposal. */
  async cardsOf(turns) {
    const { versions, proposals } = this.read();
    const saved = new Set(versions.map((row) => row.command_id));
    const cards = new Map();
    for (const { id, turn_id } of proposals.filter(
      (p) => saved.has(p.command_id) && isUnmarked(p),
    )) {
      const turn = turns.find(({ turnId }) => turnId === turn_id);
      const now = turn && (await this.shown(turn));
      const card = now?.message?.parts.find(({ proposalId }) => proposalId === id);
      if (card) cards.set(id, card.state);
    }
    return cards;
  }

  /** What `judge` needs, from the database of the lane. */
  read() {
    const told = `exists (select from tenant.ai_messages m
      where m.tenant_id = p.tenant_id and m.conversation_id = p.conversation_id
        and m.parts @> jsonb_build_array(jsonb_build_object('kind', 'proposal', 'proposalId', p.id)))`;
    return {
      versions: rowsOf(
        this.name,
        `select record_id, version, action, command_id, changes from tenant.record_versions
          order by record_id, version`,
      ).filter((row) => !this.known.has(versionOf(row))),
      proposals: rowsOf(
        this.name,
        `select p.id, p.turn_id, p.command_id, p.state, p.decided_by, ${told} as told
           from tenant.ai_proposals p`,
      ),
      rows: rowsOf(
        this.name,
        `select t.id, t.state,
                exists (select from tenant.outbox o where o.tenant_id = t.tenant_id
                          and o.topic = 'job.assistant.turns.expire'
                          and o.payload->>'turnId' = t.id::text) as queued,
                exists (select from tenant.ai_proposals p where p.tenant_id = t.tenant_id
                          and p.turn_id = t.id and not ${told}
                          and p.state in ('proposed', 'running', 'unknown', 'confirmed')) as owes
           from tenant.assistant_turns t`,
      ),
    };
  }

  stop() {
    return Promise.all([this.main.stop(), this.other?.stop()]);
  }
}

// ---------- the run ----------

/**
 * The database that every lane copies: migrated (`make`), with one workspace and the deals; `faults` as
 * `bundleChild` takes them.
 */
export async function makeBase(name, folder, jobs, { make = makeDatabase, faults } = {}) {
  await make(name);
  const bundle = join(folder, 'child.mjs');
  await bundleChild(CHILD, bundle, faults);
  const child = new Child(bundle, databaseEnv(name));
  try {
    const deals = jobs.flatMap(({ turns }) => turns.map(({ deal }) => deal));
    const made = await child.ask({ do: 'seed', deals });
    const before = rowsOf(name, 'select record_id, version from tenant.record_versions');
    return { name, bundle, ...made, known: new Set(before.map(versionOf)) };
  } finally {
    await child.stop();
  }
}

/**
 * Plays the plan in `lanes` lanes, each with a copy of `base`, and judges what is in the databases. With
 * `oneByOne` the lanes take turns: one of them works, or starts a process, at a time.
 */
export async function play(
  base,
  jobs,
  { lanes: count = LANES, bundle = base.bundle, tag = '', log = () => {}, oneByOne } = {},
) {
  const started = Date.now();
  const lanes = [];
  let last = Promise.resolve();
  const inTurn = (work) => {
    if (!oneByOne) return work();
    const mine = last.then(work);
    last = mine.catch(() => {});
    return mine;
  };
  const names = Array.from(
    { length: Math.min(count, jobs.length) },
    (_, i) => `${base.name}_${tag}${i + 1}`,
  );
  try {
    for (const name of names) {
      copyDatabase(base.name, name);
      const lane = new Lane(name, bundle, base, oneByOne);
      lanes.push(lane);
      if (oneByOne) await lane.begin();
    }
    const left = jobs.entries();
    let done = 0;
    await Promise.all(
      lanes.map(async (lane) => {
        // One iterator: a lane that is free takes the next piece.
        for (const [, job] of left) {
          lane.jobs ??= [];
          lane.jobs.push(job);
          await inTurn(() => lane.play(job));
          done += 1;
          if (done % 20 === 0) log(`${done} of ${jobs.length} pieces`);
        }
        await inTurn(async () => {
          lane.swept = await lane.sweep();
          lane.turns = (lane.jobs ?? []).flatMap((job) => job.turns);
          // Before the cards are asked for: that sends the message again, which goes on with its turn.
          lane.left.push(...lane.read().rows);
          lane.cards = await lane.cardsOf(lane.turns);
        });
      }),
    );
    const result = { lost: [], double: [], saves: 0, unasked: 0 };
    const hits = new Map();
    for (const lane of lanes) {
      const { turns, cards, left } = lane;
      const { versions, proposals, rows } = lane.read();
      const all = [...left, ...rows];
      const own = judge({ turns, fields: base.world.ids, cards, versions, proposals, rows: all });
      result.lost.push(...own.lost);
      result.double.push(...own.double);
      result.saves += own.saves;
      result.unasked += own.unasked;
      for (const [key, n] of lane.hits) hits.set(key, (hits.get(key) ?? 0) + n);
    }
    return {
      turns: turnCount(jobs),
      planned: saveCount(jobs),
      hits,
      result,
      missed: lanes.flatMap(({ missed }) => missed),
      notes: lanes.flatMap(({ notes }) => notes),
      swept: lanes.reduce((sum, { swept = 0 }) => sum + swept, 0),
      seconds: (Date.now() - started) / 1000,
    };
  } finally {
    await Promise.all(lanes.map((lane) => lane.stop()));
    for (const name of names) dropDatabase(name);
  }
}

/** `pnpm kpi:assistant --only KAS7`: the reading of the whole run. */
export async function measureKas7({ turns = TURNS, seed = SEED } = {}) {
  const started = Date.now();
  const seconds = () => (Date.now() - started) / 1000;
  const log = (line) => console.log(`KAS7: ${line} (${seconds().toFixed(0)} s)`);
  const folder = join(repoRoot, '.tmp', 'kpi-assistant', 'kas7');
  mkdirSync(folder, { recursive: true });
  const end = () => {
    void stopAll().finally(() => process.exit(1));
  };
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, end);
  try {
    const jobs = planOf(seed, turns);
    log(`seed ${seed}: ${turnCount(jobs)} turns, ${saveCount(jobs)} saves; making ${DATABASE}`);
    const base = await makeBase(DATABASE, folder, jobs);
    log('the workspace is ready');
    const run = await play(base, jobs, { log });
    console.table(tableOf(run.hits));
    for (const line of [...run.notes, ...run.result.lost, ...run.result.double]) log(line);
    if (run.swept > 0) log(`${run.swept} turns were ended by the clean-up at the end`);
    return readingOf({ ...run, seconds: seconds() });
  } finally {
    for (const signal of ['SIGINT', 'SIGTERM']) process.off(signal, end);
    await stopAll();
    dropDatabase(DATABASE);
    rmSync(folder, { recursive: true, force: true });
  }
}
