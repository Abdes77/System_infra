// KUP8: how long until the personal layer is off (docs/design/part-47.md section 8). Measured: the
// server, by one process that is asked without a pause while another takes a part away in each of
// the three ways, three times each, a different part each time; the other parts stay on, so that an
// answer without any layer is never taken for the change. Proven by test, in fake time: what an open
// browser shows and when (apps/client/test/shell-personal.test.tsx).
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { repoRoot } from '../lib.mjs';
import { onDatabase, until } from './shared.mjs';

export const id = 'KUP8';
export const target =
  "the server refuses and leaves out: ≤ 30 s one tenant, ≤ 10 s all. An open browser shows the role's app after the stop or a feature taken away: ≤ 75 s, with `changes.feed` ≤ 345 s, at once after a refused call; after the tenant's setting ≤ 60 s with `changes.feed`, without it at the next start or refused call";

const TIMES = 3;
const PARTS = ['layout', 'fields', 'pages'];
/** By way: the most milliseconds, and who tells. `me.get` tells nothing of a workspace's setting. */
export const WAYS = {
  switch: { most: 10_000, of: ['config', 'me', 'caller'], name: 'the stop for all' },
  feature: { most: 30_000, of: ['config', 'me', 'caller'], name: 'a feature of one tenant' },
  setting: { most: 30_000, of: ['config', 'caller'], name: "the tenant's setting" },
};
const BROWSER_TEST = 'apps/client/test/shell-personal.test.tsx';
/** The cases of that file which hold the times of the target, by their titles. */
export const BROWSER_CASES = [
  'without the feed the stop is seen within 75 s',
  'with the feed the stop is seen within 345 s',
  'one feature taken away, or given back, reads the configuration again',
  'the subject of the feed reads the configuration again within a minute',
  'a refused call reads the configuration again at once',
];

/**
 * The reading. `tries`: `[{ way, at, seen, before }]`, when the change was done, and by place when
 * it was first seen and how many answers before that still had the part. `cases`: the browser
 * test's, `[{ title, status }]`. Throws when a way was not tried three times on a warm process.
 */
export function kup8Reading({ tries, cases }) {
  const worst = {};
  let pass = true;
  for (const [way, { most, of }] of Object.entries(WAYS)) {
    const mine = tries.filter((t) => t.way === way);
    if (mine.length < TIMES) throw new Error(`${way}: ${mine.length} tries, fewer than ${TIMES}`);
    for (const place of of) {
      if (mine.some((t) => !(t.before[place] > 0))) {
        throw new Error(`${way}: ${place} did not have the part before the change`);
      }
      if (mine.some((t) => !Number.isFinite(t.seen[place]))) {
        throw new Error(`${way}: ${place} never saw the change`);
      }
    }
    // An answer between the commit and the moment the change is known to be done counts as at once.
    const waits = mine.flatMap((t) => of.map((place) => Math.max(0, t.seen[place] - t.at)));
    worst[way] = Math.max(...waits);
    if (worst[way] > most) pass = false;
  }
  for (const wanted of BROWSER_CASES) {
    if (!cases.some(({ title }) => title.includes(wanted))) {
      throw new Error(`${BROWSER_TEST} has no case "${wanted}"`);
    }
  }
  const red = cases.filter(({ status }) => status !== 'passed');
  if (red.length > 0) pass = false;
  const s = (ms) => Math.round(ms / 10) / 100;
  const value = Object.fromEntries(Object.entries(worst).map(([way, ms]) => [way, s(ms)]));
  const said = Object.entries(WAYS).map(
    ([way, { most, name }]) => `${name} ${value[way]} s (at most ${most / 1000})`,
  );
  const detail =
    `measured, the server, the worst of ${TIMES} each until config.resolved, me.get and ` +
    `personalCaller all follow: ${said.join(', ')}, me.get not asked for the setting, which it ` +
    `does not tell; proven by test in fake time, the browser: ${cases.length - red.length} of ` +
    `${cases.length} cases of ${BROWSER_TEST} passed`;
  return { value, pass, detail };
}

/** The cases of the browser test as they end now. */
async function browserCases(run) {
  const out = join('.tmp', `kup8-${process.pid}.json`);
  rmSync(join(repoRoot, out), { force: true });
  await run('pnpm', ['test', BROWSER_TEST, '--reporter=json', `--outputFile=${out}`]);
  if (!existsSync(join(repoRoot, out))) throw new Error(`${BROWSER_TEST} gave no result`);
  const { testResults } = JSON.parse(readFileSync(join(repoRoot, out), 'utf8'));
  rmSync(join(repoRoot, out), { force: true });
  return testResults.flatMap((file) => file.assertionResults);
}

export const measure = () =>
  onDatabase(id, async ({ say, child, run }) => {
    say('a workspace with the four features');
    const [api, staff] = [child('api-child.ts'), child('api-child.ts')];
    const who = await staff.ask('seed');
    /** Asks the one process without a pause and lets the other make the change meanwhile. */
    const seenAfter = async (way, on, given) => {
      const watched = api.notes.length;
      const watching = api.ask('watch', { ...given, on });
      const failed = watching.then(
        () => false,
        () => true,
      );
      await Promise.race([failed, until('the watch', () => api.notes.length > watched, 60_000)]);
      const at = await staff.ask(way, { part: given.part, on });
      return { at, ...(await watching) };
    };
    const tries = [];
    for (const [way, { of }] of Object.entries(WAYS)) {
      say(`${way}: a part taken away ${TIMES} times while another process is asked`);
      for (let i = 0; i < TIMES; i += 1) {
        const part = PARTS[i % PARTS.length];
        const given = { part, witness: PARTS[(i + 1) % PARTS.length], of, ms: 90_000 };
        // The longest wait there is: the change comes right after the process read the state. A
        // new app reads the features at its first call; the stop, one memory for the process, was
        // read when it is seen to be given back.
        await api.ask('open', { ...who, ...given });
        if (way === 'switch') {
          await seenAfter(way, false, given);
          await seenAfter(way, true, given);
        }
        const { at, seen, before } = await seenAfter(way, false, given);
        tries.push({ way, at, seen, before });
        await staff.ask(way, { part, on: true });
        const waits = Object.entries(seen).map(([place, ms]) => `${place} ${ms - at} ms`);
        say(`${way}, ${part}: ${waits.join(', ')}`);
      }
    }
    say(`the browser: ${BROWSER_TEST}`);
    return kup8Reading({ tries, cases: await browserCases(run) });
  });
