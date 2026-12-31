// KUP7, first half: the sweep of the personal layer killed at each point and run again, and how long
// a run and a user take (docs/design/part-47.md section 12), with a part of the harness that has the
// rows (sweep-child.ts). Second half (track TUP2): own fields and own values by the parts of the
// product, whose records, type, role or field go and come back over 35 days (fields-world.ts).
import { onDatabase, tenth, until } from './shared.mjs';

export const id = 'KUP7';
const FIRST_TARGET =
  'killed at each point and run twice: same end; a run ends within 60 s and goes on in the next; time a user measured first, the gate set at twice the reading, at most 100 ms';

const OWN_TARGET =
  'own fields and values, access lost and returned, killed after each commit and run twice: 0 values deleted that a sweep of the last 30 days found in reach, 0 left over, same end; one user with values on 20,000 records of 3 to 5 KB done within one run of 12 s';
export const target = `${FIRST_TARGET}; ${OWN_TARGET}`;

const RUN_MAX_MS = 60_000;
export const USERS = 250;
export const GONE = 25;
const LEAST_POINTS = 8;
/** Runs after a kill, at most, until one says it is done. */
const MAX_RUNS = 10;
/** Killed processes at once: each loads the whole server. */
const AT_ONCE = 3;
/**
 * The gate of the time a user: twice the first reading, 8.6 ms on 25 December 2026 on the build
 * machine (4 cores of an Intel Xeon at 2.30 GHz, PostgreSQL 16 beside it); never over 100 ms.
 */
export const USER_MAX_MS = 17;

/** The six users of `six` in sweep-child.ts as a sweep must leave them. */
export const WANTED = {
  back: { gone: null, swept: true, things: ['kept'] },
  leaver: { gone: 'now', swept: true, things: ['kept', 'lost'] },
  member: { gone: null, swept: true, things: ['kept'] },
  'member too': { gone: null, swept: true, things: ['kept'] },
};

/**
 * What a run left, without times and ids: by name the user's things, whether they were stamped less
 * than an hour before `now`, and since when they are gone: null, `now`, or `before` this run.
 */
export function plainState(users, names, now) {
  const lately = (at) => now - Date.parse(at) < 3_600_000;
  const plain = Object.entries(users).map(([user, { goneSince, sweptAt, things }]) => [
    names[user] ?? 'nobody known',
    {
      gone: goneSince === null ? null : lately(goneSince) ? 'now' : 'before',
      swept: sweptAt !== null && lately(sweptAt),
      things,
    },
  ]);
  return Object.fromEntries(plain.sort(([a], [b]) => (a < b ? -1 : 1)));
}

/**
 * The reading. `calm`: the undisturbed run, `{ did, state }`; `kills`: one entry a kill point,
 * `{ point, signal, answered, commits, runs, outcome, state }`; `large`: the runs of the large
 * workspace and what it held after them. Throws when a kill was none or came too late, and when
 * something was not looked at at all.
 */
export function kup7Reading({ calm, kills, large }) {
  const points = calm.did.length;
  if (points < LEAST_POINTS) throw new Error(`${points} kill points, fewer than ${LEAST_POINTS}`);
  for (const [kind, least] of Object.entries({ mark: 2, delete: 1, forget: 1, stamp: 1 })) {
    const n = calm.did.filter((did) => did === kind).length;
    if (n < least) throw new Error(`the undisturbed run made ${n} commits of the kind ${kind}`);
  }
  for (let point = 1; point <= points; point += 1) {
    const kill = kills.find((k) => k.point === point);
    if (!kill) throw new Error(`nobody was killed after commit ${point}`);
    if (kill.signal !== 'SIGKILL' || kill.answered || kill.commits !== point) {
      throw new Error(`the kill after commit ${point} is none: ${JSON.stringify(kill)}`);
    }
  }
  const users = large.runs.reduce((sum, run) => sum + run.users, 0);
  if (large.runs.length === 0 || users < USERS) {
    throw new Error(`the large workspace: ${users} users swept, fewer than ${USERS}`);
  }
  const text = JSON.stringify;
  const calmRight = text(calm.state) === text(WANTED);
  const other = kills.filter((k) => k.outcome !== 'done' || text(k.state) !== text(calm.state));
  const longest = Math.max(...large.runs.map((run) => run.ms));
  const aUser = large.runs.reduce((sum, run) => sum + run.ms, 0) / users;
  const wentOn = large.runs.length > 1 && large.left === 0;
  const pass =
    calmRight && other.length === 0 && longest <= RUN_MAX_MS && wentOn && aUser <= USER_MAX_MS;
  const twice = Math.max(...kills.map((k) => k.runs));
  const detail =
    `${points} kill points (${calm.did.join(', ')}), SIGKILL right after each commit, then at most ` +
    `${twice} more run(s): ${kills.length - other.length} of ${kills.length} end as the undisturbed ` +
    `one${other.length ? ` (not after commit ${other.map((k) => k.point).join(', ')})` : ''}` +
    `${calmRight ? '' : ', which itself ends wrong'}; ${USERS} users, ${GONE} of them gone for 40 ` +
    `days, on the queue bulk: ${large.runs.length} runs, the longest ${tenth(longest / 1000)} s ` +
    `(at most 60), ${large.left} users left over, ${tenth(aUser)} ms a user (gate ${USER_MAX_MS})`;
  return { value: tenth(aUser), pass, detail };
}

/** A killed run of its own process for each point, `AT_ONCE` at a time; then runs until done. */
async function measureKills({ say, child }) {
  const main = child('sweep-child.ts');
  const [first] = await main.ask('six', { count: 1 });
  const plain = async ({ tenantId, names }) => {
    const { users, commits } = await main.ask('state', { tenantId });
    return { state: plainState(users, names, Date.now()), commits };
  };
  const { outcome, did } = await main.ask('once', { tenantId: first.tenantId });
  if (outcome !== 'done') throw new Error(`the undisturbed run ended "${outcome}"`);
  const calm = { did, state: (await plain(first)).state };
  say(`${did.length} commits in an undisturbed run, so many kill points: ${did.join(', ')}`);

  const tenants = await main.ask('six', { count: did.length });
  const kills = [];
  const next = tenants.map((tenant, i) => ({ ...tenant, point: i + 1 }));
  const killer = async () => {
    for (let one = next.shift(); one; one = next.shift()) {
      const { point, tenantId } = one;
      const doomed = child('sweep-child.ts');
      const answered = await doomed.ask('once', { tenantId, killAfter: point }).then(
        () => true,
        () => false,
      );
      const { signal } = answered ? await doomed.end() : await doomed.ended;
      kills.push({ ...one, signal, answered, commits: (await plain(one)).commits });
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, killer));
  say(`${kills.length} runs killed; each workspace is swept again until a run is done`);
  for (const kill of kills.sort((a, b) => a.point - b.point)) {
    kill.runs = 0;
    do {
      kill.runs += 1;
      ({ outcome: kill.outcome } = await main.ask('once', { tenantId: kill.tenantId }));
    } while (kill.outcome !== 'done' && kill.runs < MAX_RUNS);
    ({ state: kill.state } = await plain(kill));
  }
  await main.end();
  return { calm, kills };
}

/** One worker on the queue `bulk` and one large workspace, sent as a schedule sends it. */
async function measureLarge({ say, child, sql }) {
  const seeder = child('sweep-child.ts');
  const tenantId = await seeder.ask('many', { users: USERS, gone: GONE });
  await seeder.ask('queues');
  await seeder.ask('send', { tenantId });
  await seeder.end();
  say(`${USERS} users in one workspace, ${GONE} of them gone for 40 days; the worker starts`);
  const untouched = () =>
    Number(
      sql(`select count(*) from tenant.personal_users
            where tenant_id = '${tenantId}' and (swept_at is null or gone_since is not null)`),
    );
  const before = untouched();
  const worker = child('sweep-child.ts');
  await worker.ask('work', { of: ['bulk'], schedule: false });
  const runs = () => worker.notes.filter((n) => n.kind === 'run');
  await until(
    'the sweep of the large workspace',
    () => runs().some((run) => run.outcome !== 'again'),
    180_000,
  );
  await worker.ask('stop');
  const left = untouched();
  // Who was swept is counted in the database, not by the runs themselves.
  const each = (before - left) / runs().length;
  return { runs: runs().map(({ ms }) => ({ ms, users: each })), left };
}

// ---- the second half

/** The records one user may have values on, and how many of them are out of reach for 40 days. */
export const RECORDS = 20_000;
export const RECORDS_LOST = RECORDS / 10;
/** The JSON of a record, in bytes: of real width, or it is no reading. */
export const JSON_MIN = 3 * 1024;
export const JSON_MAX = 5 * 1024;
const OWN_LEAST_POINTS = 12;
const DAY = 86_400_000;

/** The sweeps, by the day of the workspace, and what is changed before each. */
const STEPS = [
  { day: 0 },
  { day: 10, change: { back: ['back', 'again'] } },
  { day: 15, change: { lost: ['again'] } },
  { day: 35, change: { back: ['returned'], role: 'role back' } },
];
/** The second time, 21 hours later: everybody is due again, and nothing is 30 days old since. */
const TWICE = 35 + 21 / 24;

/**
 * The users of fields-world.ts as the sweeps must leave them. `again` was in reach on day 10, so
 * it stays although it was first lost 35 days ago; `lost`, what stood on the type taken out, all of
 * the emptied role and the field removed for 40 days are gone.
 */
export const OWN_WANTED = {
  partly: {
    values: ['again: bare, lost on day 15', 'back: bare', 'kept: bare', 'returned: bare'],
    fields: [],
    mark: true,
  },
  'type taken': { values: ['beside it: bare'], fields: ['on the type taken'], mark: true },
  'role taken': { values: [], fields: [], mark: false },
  'role back': { values: ['role back 1: bare', 'role back 2: bare'], fields: [], mark: true },
  fields: {
    values: ['old and live: live', 'young alone: removed for 10 days'],
    fields: ['live', 'removed for 10 days'],
    mark: true,
  },
};

/** Values and fields that must be there and are not, and those that are there and must not be. */
export function ownWrong(state) {
  const all = (of) =>
    Object.entries(of).flatMap(([user, { values, fields }]) => [
      // By the record alone: a wrong note or a wrong member is a wrong end, not a lost value.
      ...values.map((value) => `${user}/${value.split(':')[0]}`),
      ...fields.map((field) => `${user}/field ${field}`),
    ]);
  const [wanted, there] = [all(OWN_WANTED), all(state)];
  return {
    deleted: wanted.filter((one) => !there.includes(one)).length,
    left: there.filter((one) => !wanted.includes(one)).length,
  };
}

/**
 * The reading of the second half. `calm`: the undisturbed workspace, `{ did, twice, state }`, `did`
 * by sweep; `kills`: one entry a commit of it, `{ step, point, signal, answered, commits, runs,
 * outcome, twice, state }`; `full`: the workspace that has the large user too, `{ width, outcome,
 * ms, state, held }`. Throws when a kill was none, or something was not looked at at all.
 */
export function kup7OwnReading({ calm, kills, full }) {
  const points = calm.did.flatMap((did, step) => did.map((_, i) => ({ step, point: i + 1 })));
  if (points.length < OWN_LEAST_POINTS || calm.did.some((did) => did.length === 0)) {
    throw new Error(`${points.length} kill points, fewer than ${OWN_LEAST_POINTS}`);
  }
  for (const { step, point } of points) {
    const kill = kills.find((k) => k.step === step && k.point === point);
    const where = `sweep ${step + 1}, commit ${point}`;
    if (!kill) throw new Error(`nobody was killed after ${where}`);
    if (kill.signal !== 'SIGKILL' || kill.answered || kill.commits !== point) {
      throw new Error(`the kill after ${where} is none: ${JSON.stringify(kill)}`);
    }
  }
  const { width, held } = full;
  if (width.records !== RECORDS) throw new Error(`${width.records} records, not ${RECORDS}`);
  if (!(width.json >= JSON_MIN && width.json <= JSON_MAX)) {
    throw new Error(`the records have ${width.json} bytes of JSON, not ${JSON_MIN} to ${JSON_MAX}`);
  }
  const text = JSON.stringify;
  // The second time only stamps: whatever else it wrote was left undone before.
  const ended = (one) => one.outcome === 'done' && text(one.twice) === text(['stamp']);
  const all = [calm, ...kills, full];
  const wrong = all.map(({ state }) => ownWrong(state));
  const sum = (of) => wrong.reduce((n, one) => n + one[of], 0);
  const deleted = sum('deleted') + Math.max(0, RECORDS - RECORDS_LOST - held.kept);
  const left = sum('left') + held.lost;
  const calmRight = text(calm.state) === text(OWN_WANTED);
  const other = kills.filter((k) => !ended(k) || text(k.state) !== text(calm.state));
  const pass =
    deleted === 0 &&
    left === 0 &&
    calmRight &&
    ended({ ...calm, outcome: 'done' }) &&
    other.length === 0 &&
    text(full.state) === text(OWN_WANTED) &&
    held.kept === RECORDS - RECORDS_LOST &&
    full.outcome === 'done';
  const s = tenth(full.ms / 1000);
  const detail =
    `own values: ${points.length} kill points over ${calm.did.length} sweeps ` +
    `(${calm.did.map((did) => did.join(', ')).join(' | ')}), SIGKILL right after each commit, then ` +
    `at most ${Math.max(...kills.map((k) => k.runs))} more run(s) and the sweep a second time: ` +
    `${kills.length - other.length} of ${kills.length} end as the undisturbed one` +
    `${other.length ? ` (not ${other.map((k) => `${k.step + 1}/${k.point}`).join(', ')})` : ''}` +
    `${calmRight ? '' : ', which itself ends wrong'}; ${deleted} values deleted that a sweep of ` +
    `the last 30 days found in reach, ${left} left over; one user with values on ${width.records} ` +
    `records of ${Math.round(width.json)} bytes of JSON (row ${Math.round(width.stored)} bytes), ` +
    `${RECORDS_LOST} lost for 40 days: ` +
    `${full.outcome === 'done' ? 'done within one run' : `one run ended "${full.outcome}"`} of ` +
    `${s} s, ${held.kept} values kept, ${held.lost} lost ones left`;
  return { value: s, pass, detail };
}

/** The workspaces of `kills`, each killed at its commit and swept to the end; one undisturbed. */
async function measureOwn({ say, child }) {
  const main = child('sweep-child.ts');
  const atOf = (world, day) => world.base + day * DAY;
  /** Sweeps until a run says it is done; how many runs that took. */
  const sweep = async (world, day) => {
    const did = [];
    for (let runs = 1; ; runs += 1) {
      const input = { tenantId: world.tenantId, at: atOf(world, day) };
      const ran = await main.ask('once', input);
      did.push(...ran.did);
      if (ran.outcome === 'done' || runs === MAX_RUNS) return { ...ran, did, runs };
    }
  };
  const step = async (world, { day, change }) => {
    if (change) await main.ask('ownReach', { ...world, ...change });
    return sweep(world, day);
  };
  const end = async (world) => {
    const { did } = await sweep(world, TWICE);
    return { twice: did, state: (await main.ask('ownState', world)).state };
  };

  const [first, whole] = await main.ask('own', { count: 2 });
  const did = [];
  for (const one of STEPS) {
    const ran = await step(first, one);
    if (ran.outcome !== 'done') throw new Error(`an undisturbed sweep ended "${ran.outcome}"`);
    did.push(ran.did);
  }
  const calm = { did, ...(await end(first)) };
  const points = did.flatMap((of, at) => of.map((_, i) => ({ step: at, point: i + 1 })));
  say(`own values: ${points.length} commits in ${STEPS.length} undisturbed sweeps`);

  const worlds = await main.ask('own', { count: points.length });
  const kills = points.map((point, i) => ({ ...point, world: worlds[i] }));
  // One after another: a process makes one run at a time.
  for (const { step: at, world } of kills) {
    for (const one of STEPS.slice(0, at)) await step(world, one);
    const { change } = STEPS[at];
    if (change) await main.ask('ownReach', { ...world, ...change });
  }
  const next = [...kills];
  const killer = async () => {
    for (let one = next.shift(); one; one = next.shift()) {
      const { world, point } = one;
      const before = (await main.ask('ownState', world)).commits;
      const doomed = child('sweep-child.ts');
      const input = { tenantId: world.tenantId, at: atOf(world, STEPS[one.step].day) };
      one.answered = await doomed.ask('once', { ...input, killAfter: point }).then(
        () => true,
        () => false,
      );
      ({ signal: one.signal } = one.answered ? await doomed.end() : await doomed.ended);
      one.commits = (await main.ask('ownState', world)).commits - before;
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, killer));
  say(`${kills.length} sweeps killed; each workspace is swept to its end, and once more`);
  for (const kill of kills) {
    const { world, step: at } = kill;
    let last = await sweep(world, STEPS[at].day);
    kill.runs = last.runs;
    for (const one of STEPS.slice(at + 1)) last = await step(world, one);
    kill.outcome = last.outcome;
    Object.assign(kill, await end(world));
    delete kill.world;
  }

  const [last] = STEPS.slice(-1);
  for (const one of STEPS.slice(0, -1)) await step(whole, one);
  const width = await main.ask('ownFull', { ...whole, records: RECORDS });
  say(`${width.records} records of ${Math.round(width.json)} bytes, a value on each; one run`);
  await main.ask('ownReach', { ...whole, ...last.change });
  // One run and no other, whatever it says of itself.
  const input = { tenantId: whole.tenantId, at: atOf(whole, last.day) };
  const { outcome, ms } = await main.ask('once', input);
  const { state } = await main.ask('ownState', whole);
  const held = await main.ask('ownFullState', whole);
  await main.end();
  return { calm, kills, full: { width, outcome, ms, state, held } };
}

/** Both halves in one reading: it passes when both do. */
export const bothHalves = (first, second) => ({
  value: { msAUser: first.value, sLargestUser: second.value },
  pass: first.pass && second.pass,
  detail: `${first.detail}; ${second.detail}`,
});

export const measure = () =>
  onDatabase(id, async (k) => {
    k.say('a small workspace of six users, swept undisturbed');
    const { calm, kills } = await measureKills(k);
    const first = kup7Reading({ calm, kills, large: await measureLarge(k) });
    return bothHalves(first, kup7OwnReading(await measureOwn(k)));
  });
