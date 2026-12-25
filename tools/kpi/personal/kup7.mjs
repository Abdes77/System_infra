// KUP7, first half: the sweep of the personal layer killed at each point and run again, and how long
// a run and a user take (docs/design/part-47.md section 12). The parts of the product are empty
// yet, so a part of the harness has the rows (sweep-child.ts); the second half, access lost and
// returned over the real parts, is track TUP2's.
import { onDatabase, tenth, until } from './shared.mjs';

export const id = 'KUP7';
export const target =
  'killed at each point and run twice: same end; a run ends within 60 s and goes on in the next; time a user measured first, the gate set at twice the reading, at most 100 ms';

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

export const measure = () =>
  onDatabase(id, async (k) => {
    k.say('a small workspace of six users, swept undisturbed');
    const { calm, kills } = await measureKills(k);
    return kup7Reading({ calm, kills, large: await measureLarge(k) });
  });
