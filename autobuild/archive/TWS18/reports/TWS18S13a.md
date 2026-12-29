STATUS: BLOCKED

The one counted run is **not measured**: the interval of "code entered" reaches 0.031 to one side, and 0.03 is the most. Its ratio, 1.060, is also over 1.05. The run recorded nothing and was not repeated. The method, the three verdicts, the tests and all proofs of point 5 are done.

Verify: exit 0 in 1142 s

**What is missing:** a counted run that is met. For that somebody must choose one of these, and none is this step's to choose:

1. More time. The reach falls with the root of the time in turns: 32 minutes gave 0.031, so 0.025 needs about 50 minutes, and the whole run about 67. The brief allows 50. In the code: `PAIRS_PER_MINUTE` in `kws9-load-plan.mjs` and `RUN_MAX_MS` in `kws9.mjs`.
2. A machine whose speed wanders less, or with more cores.
3. A look at the door. If the true ratio of "code entered" is near 1.06, a surer reading ends as *missed*. This run does not settle that: its interval holds 1.05.

## Done when

| Item | Result |
| --- | --- |
| `KWS_STEP=TWS18S13a node tools/kpi/sites.mjs --only KWS9 --gate` | **exit 1**, once, whole, 2,911 s: not measured. (a) to (d), the rate, the marks and the rows left all met |
| `tws18-checks load`, `tws18-checks kpi KWS9` | both exit 0 (`tws18-checks load: ok`, `tws18-checks kpi: ok`), **but only on an old reading**: `autobuild/kpi.json` holds the last one of the first method (0.887 / 0.951, step TWS18S13). They prove nothing about this step |
| `tws18-checks tests tools/kpi/test/kws9.test.ts kws9.test.ts` | `Tests 78 passed (78)`, `tws18-checks tests: ok`; cases for the three verdicts, an interval too wide, and a one-minute trial that exits 0 |
| Table of all runs | below |
| `verify.mjs --only typecheck`, `--only lint`, `--only check` | each `verify: ok`, exit 0 |
| Full verify | `Verify: exit 0 in 1142 s`, `tws18-checks verify: ok`, 63,939 passed, run after the counted run on the same files |
| docs/DECISIONS.md | eight lines `- TWS18S13a:`; the first five (rule, method, causes, equal work, old readings) were written at 02:34 UTC, before the proofs and the counted run; the last three after it. Afterwards one forgotten old reading (0.887 / 0.951) was added to the fifth line; the rule and the method were not touched |

## Where the spread came from (point 2)

Found with times kept per sign-in and, in x2 to y1, z1 and z2, per statement of the API.

| Cause | Seen | What was done |
| --- | --- | --- |
| Cores that sleep without load | `select 1` takes 0.4 to 0.6 ms on the idle machine and 0.13 to 0.16 ms with the cores awake. Sign-ins with the cores asleep had a p95 10 to 13 % longer (x1). The load woke the cores, so it hid what it cost | `kws9-awake.mjs`: a process of the lowest class on every core, in both states |
| The API on one core | V8's own threads held its main thread up for 40 to 100 ms at a time (x3); gone with a second core (x4) | API on cores 0 and 1 |
| The door's own process | Work of the door that reaches no table: 1.029 / 1.033 (v1) | The same work in both states, without a table in the turns without load |
| Speed of the machine itself | One fixed piece of work takes 14 to 30 ms from one moment to the next, with next to no steal reported | Cannot be removed: turns of 1.5 s, order drawn |
| Few slow requests | Slow ones come in groups of some 0.1 to 0.2 s, so more sign-ins a second do not help | Interval over groups of ten pairs of turns |
| Checkpoint and tidying after the seeding | not told apart | Both done before the first sign-in; the product's own stay in |

## All runs, in order of time

Ratios are code asked for / code entered, with the 95 % interval. All times UTC, 23 and 24 December. No run at full size was left out. Rows x to w are explorations with a copy of the measurement outside the tree, 6 to 9 minutes of turns or blocks each. None recorded anything.

| End | Run | Code asked for | Code entered | Verdict |
| --- | --- | --- | --- | --- |
| before | first method, six readings of TWS18S13, its review and its gates; the control is one of them | 0.974, 0.973, 1.029, 0.887, 0.960, control 0.927 | 1.031, 1.0498, 1.116, 0.951, 0.985, control 0.955 | no interval; do not count |
| 23:23 | t0, does it start, 30 s | not read | not read | |
| 23:32 | x1, no load, cores awake every second minute | p95 awake 13.4 to 16.0 ms, asleep 15.7 to 17.2 | awake 12.1 to 14.4, asleep 14.5 to 15.7 | |
| 23:42 | x2, load in every second minute | p95 of a minute from 14.0 to 104 ms | 16.3 to 71 ms | no ratio made |
| 23:53 | x3, no load, API on one core | p95 14.1 to 18.5 ms | 14.0 to 18.4 ms | |
| 00:03 | x4, no load, API on two cores | p95 15.4 to 17.5 ms | 14.8 to 17.1 ms | |
| 00:13 | y1, turns of 1.5 s, the door | 1.095 (1.041 to 1.157) | 1.102 (1.033 to 1.154) | too wide |
| 00:22 | y2, the door on core 3 alone | 1.081 (1.036 to 1.141) | 1.105 (1.051 to 1.162) | too wide |
| 00:32 | y3, control | 1.019 (0.972 to 1.072) | 1.042 (0.986 to 1.107) | too wide |
| 00:41 | y4, no load | 1.015 (0.984 to 1.052) | 1.000 (0.975 to 1.030) | too wide |
| 00:50 | y5, the door | 1.104 (1.050 to 1.159) | 1.121 (1.031 to 1.282) | too wide |
| 00:59 | z1, the door, database held to core 2 | 1.063 (0.991 to 1.168) | 1.152 (1.062 to 1.242) | too wide |
| 01:08 | z2, control, database on core 2 | 1.066 (1.011 to 1.131) | 1.084 (1.018 to 1.137) | too wide |
| 01:17 | z3, the door, database on cores 1 and 2 | 1.042 (0.982 to 1.130) | 1.034 (0.966 to 1.108) | too wide |
| 01:27 | z4, control, database on cores 1 and 2 | 1.053 (1.012 to 1.105) | 1.066 (1.011 to 1.148) | too wide |
| 01:36 | w1, the door, 40 sign-ins a second | 1.061 (1.023 to 1.104) | 1.093 (1.041 to 1.148) | too wide |
| 01:45 | w2, control, 40 a second | 1.137 (1.028 to 1.493) | 1.162 (1.045 to 1.376) | too wide |
| 01:47 | v0, does it start, 12 s | 1.096 | 1.038 | too short to say |
| 01:56 | v1, only the door's own work, no table | 1.029 (0.974 to 1.065) | 1.033 (0.989 to 1.058) | too wide |
| 02:06 | v2, the door, its own work equal | 1.042 (0.982 to 1.104) | 1.064 (0.999 to 1.115) | too wide |
| 02:15 | v3, control, its own work equal | 1.061 (1.023 to 1.104) | 1.109 (1.060 to 1.184) | too wide |
| about 02:26 | the code of this step, `--load-minutes 1` | 0.994 (0.937 to 1.086) | 1.071 (0.987 to 1.166) | trial passed, exit 0 |
| about 02:34 | the same, slowed | 1.150 (1.061 to 1.245) | 1.204 (1.131 to 1.265) | trial passed on what its size can tell |
| 02:34 | *the rule and the method are written in docs/DECISIONS.md* | | | |
| 03:19 | quiet1, full size, no load | 0.992 (0.965 to 1.014) | 0.991 (0.978 to 1.006) | within 0.03 of 1, exit 0 |
| 04:06 | slow, full size | 1.125 (1.106 to 1.142) | 1.153 (1.134 to 1.181) | **missed**, exit 1 |
| 04:51 | quiet2, full size, no load | 0.998 (0.980 to 1.017) | 0.997 (0.982 to 1.009) | within 0.03 of 1, exit 0 |
| 05:38 | control, full size | 1.013 (0.994 to 1.031) | 1.023 (1.003 to 1.050) | ratios within 1.05; exit 1 for the missing marks, as it must |
| 06:23 | quiet3, full size, no load | 1.006 (0.991 to 1.019) | 0.997 (0.981 to 1.015) | within 0.03 of 1, exit 0 |
| 07:14 | **counted run** | **1.025 (0.996 to 1.051)** | **1.060 (1.032 to 1.091)** | **not measured**, exit 1 |

## What the counted run says and does not say

- The machine was quiet: load 0.65 before the start (left from `--only check`), the second half of the turns without load 1.007 of the first.
- Its halves read 1.003 / 1.054 and 1.045 / 1.067. The middle sign-in was not slower: 0.991 / 1.003. What there is, is in the slow tail.
- The control at full size read 1.023 for "code entered" and the counted run 1.060. The intervals overlap, so a cost of the door's own statements is likely and not proven.
- The cause was not followed further. In y1, with times per statement, every statement of the sign-in had a longer tail under load, the ones that only read as well (`tenant_runtime`, 99th percentile 1.1 ms to 2.4 ms), and the commits hardly (2.31 ms to 2.34 ms). That speaks for time on the processor and not for the disk. The door was not changed.

Deviations:

- **For the reviewer to judge:** in the turns without load the door still works through as many sendings, with a table that says yes and asks no database. The ratio is then what the door's statements cost. It lowers the ratio by about 0.03. With the cores awake and without this step, the trials y1, y2, y5 and w1 read 1.06 to 1.10 and 1.09 to 1.12, over the target.
- The ratios come from the turns only. The unbroken ten minutes carry the rate, the addresses, the marks and the rows left; their p95 over that of the turns without load is printed and not gated (1.192 / 1.192 in the counted run, but also 1.103 / 1.171 in the control).
- What this can miss: work of the load that comes later than 0.25 s (autovacuum, checkpoints) falls on turns of both kinds.
- "Not measured" throws, so the runner prints the numbers, records nothing and ends with 1. The runner's own message for `value: null` would have lost the numbers.
- Two gates beside the brief: a run whose cores were not kept awake, or whose sendings strayed out of their turns by more than 1 %, is not measured either. The first was added after the control and before the counted run; it changes no number.
- Its own limit is 55 minutes. The load's rule allows 5,000 sendings a site in place of 2,000, because there are 317,200 in all; the door writes the same for each.
- Trials have a new argument, `--quiet`: (e) without any load.
- Times of every sign-in of the last run stay in `.tmp/kws9-signins.json`.

Rule 14: no search was made; this is specific to the measurement. The bootstrap is a few lines over `randomOf`, which was there. Rule 16: no screen.

Skipped: none.

## The counted run

```text
06:26:09
KWS9: no reading, nothing recorded: not measured: (e) a code entered, its interval reaches over 0.03; missed: (e) a code entered; 200 people (20 without script): refused 0 (target 0), suspect 1 (at most 2; without script 1), same words twice 0 (0); the number of suspect people holds for this rule only, 400 an hour on the site without a check; with the 30 of TWS8's form (Q45.811) 20 of the 20 without script were suspect beside the robots and 15 without any (docs/DECISIONS.md, TWS18S13); (a) 0 of 10000 stored (0); answers: bad_request 1818, confirm 3188, refused 4994; (b) from 50 addresses 95 of 10000 stored and not suspect (at most 100), 774 stored as suspect; answers: confirm 5069, proof_needed 8464, repeated 112, stored 869, too_many 5436; (c) real Chromium from 25 addresses: 500 of 1000 stored (at most 500), held: too_many 500; 475 sums, middle 147 ms, 95th percentile 224 ms; a program that solves from 10 addresses: 200 of 500 stored (at most 200), held: too_many 300; 190 sums, middle 178 ms, 95th percentile 319 ms; office of 10 behind a robot's address: refused 1, suspect 0; met by no robot here, held by the unit tests of the door: the 2 seconds, the limits of a site and over all sites; (d) at sample-door and sample-caller 500 each of the same ticket twice, twice at once, a double press by the page's script, a ticket of another endpoint, a crash behind the door: done or noted twice 0 (0), never got through 0 (0) of 5000, let through without a mark 0 (0), answered with a repeat ticket 2000; (e) 122000 sendings unbroken in 600.0 s, 203.3 a second (at least 200), from 100000 addresses to 100 sites, marks 122000; with those of the turns 317200, let through 317200, marks 317200, no answer of the table in time 0, latest 43.1 ms, outside their turn 0, in the turns without load 195200 that asked no table, the door's 95th percentile 2.4 ms; 95th percentile of the sign-in under load over without, in turns (at most 1.05, 95 % interval at most 0.03 to either side): code asked for 1.0251142035429324 (interval 0.996 to 1.051; 13.4 ms over 13.1 ms; the middle one 0.991), code entered 1.0596762037758813 (interval 1.032 to 1.091; 13.3 ms over 12.6 ms; the middle one 1.003); without load the second half of the turns over the first 1.007; sign-ins in each state at least 19200, 64 groups of turns; the unbroken load over the turns without load, minutes apart and not gated: code asked for 1.192, code entered 1.192; rows of the door in auth.verification 0 (0); 543044 rows expired by moving the clock 25 hours, left after the first run of door-clean 0, after two minutes 0 (under 1000); cores: API 0-1, the people who sign in 1, load and door 3, database free; every core kept awake; busy by core before, under and after the unbroken load: 26/20/9/17 %, 29/24/15/23 %, 24/19/10/16 %; 2911 s, load of the machine before the start 0.65
exit 1
07:14:40
```

## The texts of the proofs

quiet1, `--parts e --quiet`, start and end in UTC:

```text
02:34
KWS9, a trial, nothing recorded: passed; (e) without any load, both ratios at most 0.03 from 1: code asked for 0.9919314012021414 (interval 0.965 to 1.014; 12.0 ms over 12.1 ms; the middle one 1.000), code entered 0.9908232247212703 (interval 0.978 to 1.006; 11.0 ms over 11.1 ms; the middle one 0.999); the second half of the turns over the first 0.952; sign-ins in each state at least 19200, 64 groups of turns; cores: API 0-1, the people who sign in 1, load and door 3, database free; every core kept awake; busy by core before, under and after the unbroken load: 25/16/5/12 %, 24/17/7/11 %, 23/15/6/11 %; 2688 s, load of the machine before the start 3.69
exit 0
03:19
```

slow, `--parts e`, every 11th request slowed 4 ms under load, start and end in UTC:

```text
03:19
slowed: loaded /packages/db/src/platform-api.ts
slowed: loaded /tools/kpi/sites/kws9-flood.ts
slowed: loaded /packages/db/src/platform-api.ts
slowed 6974 of 76718 under load
KWS9, a trial, nothing recorded: missed; missed: (e) a code asked for, (e) a code entered; (e) 122000 sendings unbroken in 600.0 s, 203.3 a second (at least 200), from 100000 addresses to 100 sites, marks 122000; with those of the turns 317200, let through 317200, marks 317200, no answer of the table in time 0, latest 38.5 ms, outside their turn 0, in the turns without load 195200 that asked no table, the door's 95th percentile 2.1 ms; 95th percentile of the sign-in under load over without, in turns (at most 1.05, 95 % interval at most 0.03 to either side): code asked for 1.1249923506201016 (interval 1.106 to 1.142; 14.1 ms over 12.5 ms; the middle one 1.012), code entered 1.152557361794715 (interval 1.134 to 1.181; 13.2 ms over 11.5 ms; the middle one 1.024); without load the second half of the turns over the first 0.988; sign-ins in each state at least 19200, 64 groups of turns; the unbroken load over the turns without load, minutes apart and not gated: code asked for 1.140, code entered 1.199; rows of the door in auth.verification 0 (0); 517300 rows expired by moving the clock 25 hours, left after the first run of door-clean 0, after two minutes 0 (under 1000); cores: API 0-1, the people who sign in 1, load and door 3, database free; every core kept awake; busy by core before, under and after the unbroken load: 24/18/8/16 %, 26/22/12/21 %, 24/18/9/16 %; 2809 s, load of the machine before the start 3.32
exit 1
04:06
```

quiet2, `--parts e --quiet`, start and end in UTC:

```text
04:06
KWS9, a trial, nothing recorded: passed; (e) without any load, both ratios at most 0.03 from 1: code asked for 0.9982667793733534 (interval 0.980 to 1.017; 12.3 ms over 12.4 ms; the middle one 0.999), code entered 0.9965192113270925 (interval 0.982 to 1.009; 11.7 ms over 11.8 ms; the middle one 0.999); the second half of the turns over the first 0.979; sign-ins in each state at least 19200, 64 groups of turns; cores: API 0-1, the people who sign in 1, load and door 3, database free; every core kept awake; busy by core before, under and after the unbroken load: 24/15/8/11 %, 24/16/7/11 %, 22/14/8/11 %; 2691 s, load of the machine before the start 3.00
exit 0
04:51
```

control, `--parts e`, statements that touch nothing of the door, start and end in UTC:

```text
04:51
control loaded
KWS9, a trial, nothing recorded: missed; missed: (e) not every sending left its mark; (e) 122000 sendings unbroken in 600.0 s, 203.3 a second (at least 200), from 100000 addresses to 100 sites, marks 0; with those of the turns 317200, let through 317200, marks 0, no answer of the table in time 0, latest 32.9 ms, outside their turn 0, in the turns without load 195200 that asked no table, the door's 95th percentile 2.0 ms; 95th percentile of the sign-in under load over without, in turns (at most 1.05, 95 % interval at most 0.03 to either side): code asked for 1.0132268067107468 (interval 0.994 to 1.031; 12.1 ms over 11.9 ms; the middle one 1.010), code entered 1.0233490758446333 (interval 1.003 to 1.050; 11.5 ms over 11.2 ms; the middle one 1.013); without load the second half of the turns over the first 1.003; sign-ins in each state at least 19200, 64 groups of turns; the unbroken load over the turns without load, minutes apart and not gated: code asked for 1.103, code entered 1.171; rows of the door in auth.verification 0 (0); 0 rows expired by moving the clock 25 hours, left after the first run of door-clean 0, after two minutes 0 (under 1000); cores: API 0-1, the people who sign in 1, load and door 3, database free; every core kept awake; busy by core before, under and after the unbroken load: 24/16/9/16 %, 26/18/11/23 %, 23/16/10/16 %; 2809 s, load of the machine before the start 3.17
exit 1
05:38
```

quiet3, `--parts e --quiet`, start and end in UTC:

```text
05:38
KWS9, a trial, nothing recorded: passed; (e) without any load, both ratios at most 0.03 from 1: code asked for 1.0056351388553773 (interval 0.991 to 1.019; 13.3 ms over 13.2 ms; the middle one 1.002), code entered 0.9971612989005438 (interval 0.981 to 1.015; 12.7 ms over 12.7 ms; the middle one 1.005); the second half of the turns over the first 0.902; sign-ins in each state at least 19200, 64 groups of turns; cores: API 0-1, the people who sign in 1, load and door 3, database free; every core kept awake; busy by core before, under and after the unbroken load: 26/17/8/10 %, 25/18/7/10 %, 23/16/8/11 %; 2688 s, load of the machine before the start 2.93
exit 0
06:23
```


## The loader of the slowed run

Used as `NODE_OPTIONS="--import <folder>/register.mjs"`. `register.mjs`:

```js
// Proof that KWS9 (e) can tell: under load every 11th request of the sign-in waits 4 ms longer in the database.
import { register } from 'node:module';
import { closeSync, openSync, statSync, utimesSync, writeFileSync } from 'node:fs';
const me = process.argv[1] ?? ''; const ON = '/dev/shm/kws9-load-on';
if (me.includes('kws9-flood')) { writeFileSync(ON, ''); globalThis.__tick = () => { const t = Date.now() / 1000; utimesSync(ON, t, t); }; register('./hooks.mjs', import.meta.url); }
if (me.includes('apps/client/server/index')) { let n = 0; let slow = 0;
  globalThis.__slow = () => { let on = false; try { on = Date.now() - statSync(ON).mtimeMs < 50; } catch {} if (!on) return false; n += 1; if (n % 11) return false; slow += 1; return true; };
  process.on('exit', () => console.error(`slowed ${slow} of ${n} under load`)); register('./hooks.mjs', import.meta.url); }
```

`hooks.mjs`:

```js
const swaps = [
  ['/packages/db/src/platform-api.ts', "first('select * from platform_api.resolve_host($1::text)', [host])", "first((globalThis as any).__slow?.() ? 'select r.* from (select pg_sleep(0.004) as s) z, lateral platform_api.resolve_host($1::text) r' : 'select * from platform_api.resolve_host($1::text)', [host])"],
  ['/tools/kpi/sites/kws9-flood.ts', 'const began = performance.now();', 'const began = performance.now(); if (load) (globalThis as any).__tick?.();'],
];
export async function load(url, context, next) {
  const out = await next(url, context); const s = swaps.find(([f]) => url.split('?')[0].endsWith(f)); if (!s || !out.source) return out;
  const text = typeof out.source === 'string' ? out.source : Buffer.from(out.source).toString('utf8'); if (!text.includes(s[1])) throw new Error('text not found');
  console.error('slowed: loaded ' + s[0]); return { ...out, source: text.replace(s[1], s[2]) };
}
```

## The loader of the control

With `CONTROL=1 RAW_FILE=/dev/null`. `register.mjs`:

```js
import { register } from 'node:module';
import { writeFileSync } from 'node:fs';
const me = process.argv[1] ?? '';
if (process.env.CONTROL === '1' && me.includes('kws9-flood')) register('./hooks.mjs', import.meta.url);
if (me.includes('kws9-signins') && process.send) {
  const send = process.send;
  process.send = (m, ...rest) => {
    if (m.result) writeFileSync(process.env.RAW_FILE, JSON.stringify(m.result));
    return send.call(process, m, ...rest);
  };
}
```

`hooks.mjs`:

```js
const swaps = [
  ['select d.count, d.expires_at from platform_api.door_count($1::text, $2::int) d',
   'select 1 as count, now() + make_interval(secs => $2::int) as expires_at, $1::text as k'],
  ['select platform_api.door_use($1::uuid, $2::timestamptz) as first',
   'select true as first, $1::uuid as a, $2::timestamptz as b'],
];
export async function load(url, context, next) {
  const out = await next(url, context);
  if (!url.includes('/packages/db/src/') || !out.source) return out;
  let text = typeof out.source === 'string' ? out.source : Buffer.from(out.source).toString('utf8');
  if (!text.includes(swaps[0][0])) return out;
  for (const [from, to] of swaps) { if (!text.includes(from)) throw new Error('text not found'); text = text.replace(from, to); }
  console.error('control loaded');
  return { ...out, source: text };
}
```
