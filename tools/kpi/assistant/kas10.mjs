// KAS10: how late the assistant still asks a model or saves something after it was switched off
// (docs/design/part-46.md Q46.37): for one tenant (its feature taken away) and for all (the staff's
// stop). Each is measured three times, each time on a database of its own:
//
// - `plain`: the provider answers.
// - `busy`: every second request is answered with 429, so turns are given back and asked again.
// - `permit`: requests for a permit take four seconds. One is under way at the switch, and a turn that
//   would ask for the next one gets the answer of its first step right after it.
//
// Two processes, as two servers have caches of their own. In the one a user looks around and proposes
// without an end. In the other a user whose switch is off sends one closed sentence after the other, each
// of which wants a save, and the first user presses Confirm each second. A save and a press read the
// features past the cache and so fill it anew; they stand apart from the first process, whose cache then
// lives its whole time. Nobody waits when they are told to.
//
// THE KEY IS TAKEN IN THE FIRST SECOND AFTER THE CACHES WERE FILLED: both processes work, then rest until
// what they have read is too old, so the first request afterwards fills every cache. It is taken as soon
// as both have read the features and the stop of staff, and a model was asked. What counts is
// the last request to a model (`provider.ts`, the one for a permit too) and the last row of
// `tenant.record_versions`. The users go on well past the limit, or silence would prove nothing.
import { psql } from '../../db/lib.mjs';
import { copyDatabase, DATABASE, rowsOf } from './database.mjs';
import { dealOf } from './kas7.mjs';
import { childOn, inOwnRun, makeTurnsBase, up } from './turns.mjs';

/** How long after switching off something may still begin, and how long the users go on. */
export const SCOPES = {
  tenant: { limitMs: 30_000, forMs: 50_000 },
  all: { limitMs: 10_000, forMs: 40_000 },
};
export const WAYS = {
  plain: { permitMs: 50, busyEvery: 0, holdMs: 0 },
  busy: { permitMs: 50, busyEvery: 2, holdMs: 0 },
  permit: { permitMs: 4_000, busyEvery: 0, holdMs: 900 },
};
export const TARGET =
  `no model request and no save later than ${SCOPES.tenant.limitMs / 1000} s (one tenant) and ` +
  `${SCOPES.all.limitMs / 1000} s (all) after switching off`;
/** Tries of each lane after the limit that a run needs: nothing came of them because it was off. */
const LEAST_TRIES = 5;
/** Between the beginnings of two runs that go on beside each other. */
const APART_MS = 5_000;
const DEALS = 160;
const CARDS = 60;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Off, and when: the clock is read before the change can be seen, so a time after it is never too short. */
const OFF = {
  tenant: ({ tenantId }) => `update platform.tenant_overrides
      set features = features || '{"assistant.core": false}' where tenant_id = '${tenantId}'`,
  all: () => "update platform.assistant_switch set mode = 'off' where id = 1",
};
function switchOff(name, scope, world) {
  const at = Number(
    psql(
      `with off as (${OFF[scope](world)} returning 1)
       select floor(extract(epoch from clock_timestamp()) * 1000) from off`,
      { db: name },
    ),
  );
  if (!(at > 0)) throw new Error('nothing was switched off');
  return at;
}

/** What one run says: the latest request and save after `offAt`, and why it is none. */
export function lateness({ scope, way, offAt, children, saves }, { limitMs } = SCOPES[scope]) {
  const asked = children.flatMap((child) => child.asked);
  const tried = children.flatMap((child) => child.tried);
  const before = (times) => times.filter((at) => at < offAt).length;
  const last = (times) => up(Math.max(0, ...times.map((at) => at - offAt)));
  const permits = asked.filter(({ permit }) => permit);
  const late = tried.filter(({ at }) => at > offAt + limitMs);
  const why = [];
  for (const { filledAt } of children) {
    const age = offAt - filledAt;
    if (!(filledAt > 0) || age < 0 || age > 1000) why.push(`switched off ${age} ms after a fill`);
  }
  if (before(asked.map(({ at }) => at)) === 0) why.push('no model was asked before');
  for (const lane of ['long', 'sentences', 'press']) {
    if (late.filter((each) => each.lane === lane).length < LEAST_TRIES) {
      why.push(`too few tries of ${lane} after the limit`);
    }
  }
  if (way === 'permit') {
    const isUnderWay = permits.some(({ at, ms }) => at <= offAt && at + ms > offAt);
    if (!isUnderWay) why.push('no request for a permit was under way');
  }
  return {
    scope,
    way,
    requestMs: last(asked.map(({ at }) => at)),
    permitMs: last(permits.map(({ at }) => at)),
    saveMs: last(saves),
    requests: asked.length,
    saves: saves.length,
    limitMs,
    why,
  };
}

export function readingOf(runs, seconds = 0) {
  const why = runs.flatMap(({ scope, way, why: all }) =>
    all.map((one) => `${scope} ${way}: ${one}`),
  );
  for (const scope of Object.keys(SCOPES)) {
    const of = runs.filter((run) => run.scope === scope);
    if (Object.keys(WAYS).some((way) => !of.some((run) => run.way === way))) {
      why.push(`${scope}: not every way was run`);
    }
    // One run may be stopped before its first save; if all are, no save was tried.
    if (of.every(({ saves }) => saves === 0)) why.push(`${scope}: nothing was ever saved`);
  }
  if (why.length > 0) return { value: null, pass: false, detail: `no reading: ${why.join('; ')}` };
  const most = (scope, key) =>
    Math.max(...runs.filter((run) => run.scope === scope).map((run) => run[key]));
  const inSeconds = (ms) => Math.ceil(ms / 10) / 100;
  const value = {};
  const parts = [];
  for (const [scope, name] of [
    ['tenant', 'one tenant'],
    ['all', 'all'],
  ]) {
    const [request, permit, save] = ['requestMs', 'permitMs', 'saveMs'].map((key) =>
      inSeconds(most(scope, key)),
    );
    value[scope] = { requestS: request, saveS: save };
    parts.push(
      `${name}: last model request ${request} s (for a permit ${permit} s), save ${save} s`,
    );
  }
  const pass = runs.every((r) => r.requestMs <= r.limitMs && r.saveMs <= r.limitMs);
  return {
    value,
    pass,
    detail: `${parts.join('; ')}; ${runs.length} runs in ${seconds} s`,
  };
}

/**
 * One run on `name`, a copy of `base` that is its own; `more` in place of what `SCOPES` and `WAYS` say.
 * `inTurn` gets each piece of work that keeps a processor busy: a process that starts, and the first second
 * of the play. Here they are all done at once; a test that has neighbours does one after the other.
 */
export async function runOne(name, base, { scope, way, inTurn = (work) => work(), ...more }) {
  const { limitMs, forMs } = { ...SCOPES[scope], ...more };
  const { world, deals, cards } = base;
  copyDatabase(base.name, name);
  const pairs = Object.entries(deals);
  const half = Math.ceil(pairs.length / 2);
  const sentences = (part) => ({ lane: 'sentences', who: 'off', deals: part, pauseMs: 300 });
  const lanes = [
    [
      // One turn that lives through all of it, and one that asks often.
      { lane: 'long', who: 'on', stepMs: 3000 },
      { lane: 'long', who: 'on', stepMs: 300 },
    ],
    [
      sentences(pairs.slice(0, half)),
      sentences(pairs.slice(half)),
      { lane: 'press', who: 'on', cards },
    ],
  ];
  const started = [];
  try {
    await Promise.all(
      lanes.map(async ([{ who }], i) => {
        // Two turns load what a turn loads.
        await inTurn(() => {
          started[i] = childOn(name, base);
          return started[i].ask({ do: 'sends', who, n: 2, reads: 4 });
        });
        await started[i].ask({ do: 'rest' });
      }),
    );
    const marks = started.map(() => ({}));
    let offAt = 0;
    const off = new Promise((resolve, reject) => {
      const look = () => {
        const isReady =
          marks.every(({ filled }) => filled) &&
          marks.some(({ asked }) => asked) &&
          (way !== 'permit' || marks.some(({ permit }) => permit));
        if (offAt > 0 || !isReady) return;
        try {
          offAt = switchOff(name, scope, world);
          resolve();
        } catch (error) {
          reject(error);
        }
      };
      for (const [i, child] of started.entries()) {
        child.noted = (mark) => {
          Object.assign(marks[i], mark);
          look();
        };
      }
    });
    const order = { do: 'play', ...WAYS[way], ...more, forMs };
    let played;
    await inTurn(() => {
      played = Promise.all(started.map((child, i) => child.ask({ ...order, lanes: lanes[i] })));
      // Ends without it when a child dies or no cache is ever filled.
      return Promise.race([off, played]);
    });
    const children = await played;
    if (offAt === 0) throw new Error(`${scope} ${way}: it was never switched off`);
    const saves = rowsOf(
      name,
      `select extract(epoch from v.at) * 1000 as at from tenant.record_versions v
        where v.at > to_timestamp(${Math.min(...children.map(({ filledAt }) => filledAt)) - 1000} / 1000.0)`,
    ).map(({ at }) => at);
    return lateness({ scope, way, offAt, children, saves }, { limitMs });
  } finally {
    await Promise.all(started.map((child) => child?.stop()));
  }
}

/**
 * A run that proves nothing, because the key was taken too late after the fill for instance, is taken
 * again, three times at most. One that found something late is a reading and stays.
 */
export async function measuredRun(name, base, run, log = () => {}, take = runOne) {
  for (let tries = 1; ; tries += 1) {
    const out = await take(name, base, run);
    const isLate = out.requestMs > out.limitMs || out.saveMs > out.limitMs;
    if (out.why.length === 0 || isLate || tries === 3) return out;
    log(`${run.scope} ${run.way} again: ${out.why.join('; ')}`);
  }
}

/** The workspace with deals to change and open cards to press. */
export function makeStopBase(name, folder, { deals = DEALS, cards = CARDS, ...more } = {}) {
  const names = Array.from({ length: deals }, (_, n) => dealOf(n));
  const also = (child) => child.ask({ do: 'cards', who: 'on', n: cards });
  return makeTurnsBase(name, folder, { deals: names, ...more, also });
}

const nameOf = (scope, way) => `${DATABASE}_${scope}_${way}`;
const ALL = Object.keys(SCOPES).flatMap((scope) =>
  Object.keys(WAYS).map((way) => ({ scope, way })),
);

/** `pnpm kpi:assistant --only KAS10`. It is as long as the limits: `--turns` makes nothing shorter. */
export const measureKas10 = () =>
  inOwnRun(
    'KAS10',
    [...ALL.map(({ scope, way }) => nameOf(scope, way)), DATABASE],
    async ({ folder, log, seconds }) => {
      const base = await makeStopBase(DATABASE, folder);
      log(`the workspace is ready, with ${base.cards.length} open cards`);
      const runs = [];
      for (const scope of Object.keys(SCOPES)) {
        const some = ALL.filter((each) => each.scope === scope);
        // Beside each other, but not begun together: the machine is to be free at each switch.
        runs.push(
          ...(await Promise.all(
            some.map(async (each, i) => {
              await sleep(i * APART_MS);
              return measuredRun(nameOf(scope, each.way), base, each, log);
            }),
          )),
        );
        log(`switched off for ${scope === 'all' ? 'all' : 'one tenant'}`);
      }
      console.table(runs.map(({ why, ...run }) => ({ ...run, why: why.join('; ') })));
      return readingOf(runs, seconds());
    },
  );
