# Track TAB7: the rules in one place

Every brief of this track names the sections it needs. This file quotes `docs/design/part-43.md` (sections 4 and 5) and
`autobuild/SPEC.md` and settles what they leave open. A line marked **[S]** is such a settlement; S08 writes each of
them as one line to `docs/DECISIONS.md`. If this file and the spec disagree in a point not marked [S], the spec wins.

## 1. The contract

The types and functions are the code block of `docs/design/part-43.md` lines 425 to 511 (section 7.2), copied word for
word, with these additions and meanings:

- **[S1]** `VerdictInput` gets one more member, required: `watching: boolean` ("the winner is in use and watched: the
  winner goal is judged with half the error"). Q43.703 needs it and 7.2 has no place for it. Required, so nobody forgets it. Its comment
  says what the caller passes while `watching`: `challengers` is only the winner; `stages`, `uncut`, `guards[].stages` and `drawnCounts` hold only
  stages begun since the winner came into use; `days` counts from then. Older figures would hide a worse one.
- **[S2]** The input of `forecast` gets one optional member `hitShare?: number` ("measure `amount`: share of the values
  that are not zero, above 0 and at most 1"). Without it the minimum of 100 such values cannot be known (section 6). And one more,
  `challengers?: number` ("how many challengers the test has", a whole number from 1, default 1): more of them need more units **[S29]**.
- **[S3]** `MoveInput`, written here (7.2 leaves it to this track). `off`, `offMs`, `dropped` and the winner's key are needed by
  Q43.709 ("while switched off time stands still"; a dropped version is never applied) although its list of members does not name them:

```ts
export interface MoveInput {
  state: 'running' | 'waits' | 'watching';
  /** The newest verdict; null before the first one. */
  verdict: Verdict | null;
  /** The mode of the kind now. */
  mode: 'staff_first' | 'ai_applies';
  /** `limitsComplete` of the kind now. */
  limitsComplete: boolean;
  /** Which version was put into use, and by whom. Null unless `watching`. */
  applied: { by: 'ai' | 'kind' | 'staff'; winner: Key } | null;
  /** Versions dropped already. The stored verdict may be older than a drop. */
  dropped: readonly Key[];
  /** Set when a return is wanted: a `never` limit touched while `watching`, or an undo by staff. A `never` limit touched
   *  while `running` is not reported here: the call that reports the touch drops the version and the test goes on. */
  returnCode: string | null;
  /** Refusals of `most` limits. `acts`: how often that version acted or tried to; where acts are not counted, its units.
   *  Every code named here needs a row for `a` too, also when `a` was never refused (`refused: 0`). */
  refusals: readonly { code: string; key: Key; refused: number; acts: number }[];
  /** All tests, the kind or the tenant are switched off. */
  off: boolean;
  /** ISO times. `since`: when the present state began. */
  now: string; since: string;
  /** How long it was switched off since `since`, in milliseconds. That time does not count. */
  offMs: number;
}
```

- **[S4]** `VerdictInput.challengers` are the versions **not dropped yet** (its comment says so). `c`, the number at the start, is the larger of
  `challengers.length` and the number of keys other than `a` with a share above 0 in any of `stages`. In `watching`
  `stages` holds only the time since the winner came into use, so `c` is 1 there.
- **[S5]** `shares` are weights in any unit (0.5 or 5000): only their proportion counts, everywhere.
- **[S6]** `Verdict.drop[].goal`: 0 is the winner goal, `i + 1` is `guards[i]`. A challenger is listed once, with the first
  goal that shows it worse.
- All inputs are read only: no function changes one. Every refusal of a contradictory input is a `TypeError` that
  names the function and the member, never a value.

## 2. The lead (Q43.702)

For a unit with value `y` in a stage: `q` = share of the challenger / (share of the challenger + share of `a`),
`m` = `goal.baseline`, `w = 4q(1−q)`:

    g =  w · (y − m) / q        for a unit of the challenger
    g = −w · (y − m) / (1 − q)  for a unit of a

From a `Total` with factor `f` (`w/q` or `−w/(1−q)`): sum of g = `f · (sum − n·m)`; sum of g² = `f² · (squares − 2·m·sum + n·m²)`.
Over all stages where **both** shares are above 0 (the others are left out, also of `units` and `enough`):
`t` = units of both versions, `G` = sum of g / t, `s²` = sum of g² / t − G² (not below 0), `W` = sum of w over the units / t:

    r² = (−2·ln(2e) + ln(1 − 2·ln(2e))) / 500          e = the argument `error`, 0 < e < 0.5
    R  = s · sqrt( 2(t·r² + 1) / (t²·r²) · ln(1 + sqrt(t·r² + 1) / (2e)) )

`lead = G / W`, `low = (G − R) / W`, `high = (G + R) / W`; for `better: 'less'` the sign turns: `lead = −G / W`,
`low = −(G + R) / W`, `high = −(G − R) / W`. `units` = t.

- `s²` divides by `t`, not `t − 1` **[S7]**. With t = 0: `lead`, `low` and `high` are 0 and `enough` is false **[S7]**.
- `enough`: in each of the two versions at least 50 units; measure `share`: `n · min(m, 1 − m)` at least 15 in each;
  measure `amount`: `hits` at least 100 in each.
- `uncutLead` (measure `amount`): the same `G / W` with its sign, from the argument `uncut` and `goal.uncutBaseline`.
  Null for another measure, without `uncut`, without `uncutBaseline`, and when a version's units in `uncut` differ from
  those in `stages` **[S8]** (the two were not read together; null names no winner, which is safe).
- `TypeError`: a number that is not finite or is negative; `n` or `hits` not whole; `hits` above `n`; something in a total
  with `n` 0; `n · squares` below `sum²` by more than one part in 10⁹; for `share` a `sum` above `n`; `error` outside 0 to
  0.5; `key` `a`; measure `rate` (it has no draw: `verdictOfRates`) **[S9]**.

## 3. The verdict (Q43.703)

In this order:

1. `splitIsBroken` for any entry of `drawnCounts`: `broken`, with `drop` and `leads` empty **[S10]**.
2. Worse: `enough` and `high < 0`. For the winner goal with `e = 0.025 / c`, in `watching` `0.0125 / c`; for guard goal `i`
   on its own stages with `e = 0.0125 / (c · number of guard goals)`, also in `watching`. These go into `drop`. **Without
   `enough` for that goal nothing is worse.** `minDays` is not asked.
3. No challenger left: `no_better`.
4. Ahead: a challenger left with `enough` and `low > 0`. The one with the largest `lead` (equal ones: `b` before `c` before
   `d`) is the winner when `days ≥ minDays` and, for measure `amount`, its `uncutLead` is a number not below 0. Else the
   answer is `too_early`, and `undecided` when `complete`. The largest is chosen first and then checked, a second one
   does not take its place; while one is ahead the answer is never `no_difference` **[S11]**.
5. Every challenger left has `enough`, `low > −tolerance · m` and `high < tolerance · m`: `no_difference` (`enough` is
   settled here **[S12]**: without it a test in which nothing happened yet would be called equal).
6. `complete`: `undecided`. Else `too_early`.

`leads` holds the lead by the winner goal of every challenger given. `winner` is null unless the state is `winner`.
`leadsDiffer`, only for a winner of measure `amount`: `|lead / baseline − uncutLead / uncutBaseline| > tolerance`; also
true when that is not a finite number.

## 4. Rates (Q43.704)

`verdictOfRates(a, b, days, maxDays)` calls `compareRates({ tries: a.n, hits: a.hits }, { tries: b.n, hits: b.hits },
Math.floor(days), p)` of `@erp/ads-signals` with `p` = `DEFAULTS.compareRates` and `maxDays` in it (`p` is always the whole set).
`b_better`: `winner` b. `a_better`: `no_better`, `drop` `[{ key: 'b', goal: 0 }]`. `no_difference`: the same.
`insufficient_data`, `inconclusive`: `too_early` while `days < maxDays`, `undecided` from then on. `leads` is empty: 5.2 does
not hold for rates **[S13]**; `leadsDiffer` false.

## 5. Broken split (Q43.705)

Chi-square over the versions with a share above 0: expected = units of these versions · share / sum of the shares;
x = Σ (count − expected)² / expected; degrees of freedom = versions − 1. True when P(X ≥ x) < 0.0001. Fewer than two versions or no
units: false. A missing count is 0; a negative or not whole one throws. Printed values:

| df | p = 0.05 | p = 0.001 | p = 0.0001 |
| --- | --- | --- | --- |
| 1 | 3.841 | 10.828 | 15.137 |
| 2 | 5.991 | 13.816 | 18.421 |
| 3 | 7.815 | 16.266 | 21.108 |

`verdictOf` asks it for every entry it is given and never makes entries itself: which moments (200, 400, 800, … units of
a stage) are kept is the caller's work.

## 6. Forecast (Q43.706)

`share` is the challenger's share of the units of the two versions compared (the `q` of section 2), and `unitsPerDay` the
units per day that get one of these two **[S14]**. For a lead `L` = 0.2 · m and 0.5 · m, `e = 0.025 / challengers`, `sd` = `spread`:

    G = w · L        s² = w² · ( (sd² + L²)/q + sd²/(1−q) − L² )

The smallest `t` with `G ≥ R(t)` (R of section 2; bisection), but never below the minimum numbers: with `u = min(q, 1−q)`,
`t ≥ 50/u`; measure `share`: `t ≥ 15 / (u · min(m, 1−m))`; measure `amount`: `t ≥ 100 / (u · h)` with `h` = `hitShare`, else
`h = m² / (m² + sd²)`, the least share that this mean and spread allow, so that without it the forecast is never too
short **[S2]**. Days = ceil(t / unitsPerDay + afterHours / 24). Null: above 3,650 days, `unitsPerDay` 0, a baseline of 0. Measure `rate`
throws.

Checked by the plan with the formula as written (units; medians of design 5.2 in brackets): 5 → 7.5 %: 3,087 (3,070) at 50/50, 5,043 (6,170)
at 80/20. Revenue, 10 → 15 % paying with `hitShare` 0.1: sigma 1 2,439 (2,620) and 5,000 (4,980); sigma 2 4,652 (4,550) and 7,595 (9,420). All
within 25 %. For 5 → 7.5 % with 2 and 3 challengers: 3,597 and 3,890 at 50/50 (q = 0.5), with 3 6,312 at 80/20. Without `hitShare` the revenue rows are outside (up to 8,138 instead of 4,980): on the long side, as intended.

## 7. Limits (Q43.707)

`op` says what **must hold**, for `never` and `most` alike; when it does not hold the act is refused.

| `op` | Holds when | Fact |
| --- | --- | --- |
| `is` | same type and equal | text, number, boolean |
| `in` | the fact, or every member of it, is in the value list | text or list |
| `none_of` | no member of the fact is in the value list | text or list |
| `all_of` | every member of the value list is in the fact | list |
| `below`, `at_least`, `at_most` | fact `<`, `≥`, `≤` value | whole number (minor units) |

- `checkFacts` looks at every spec with this `act`. No spec names the act: refused, `{ code: 'unknown_act', kind: 'fact_missing' }` **[S15]**.
- A fact is missing when it is not an own member of `facts`, has a type the `op` cannot take, or is a number that is not a safe integer: `fact_missing`,
  code = the spec's code. This binds the version in use too. **The fact, and the currency for `per`, are looked at first and refuse also under `'skip'`;
  only then is a missing value left out** (7.2: "a fact that is missing always refuses") **[S25]**.
- A limit of the code (`fixed`) is always checked. A limit of the staff takes its value from `limits.values` (own members only) under the key
  `code`, or with `per: 'currency'` under `<code>:<facts.currency>` (no text there: `fact_missing`). A value of another type than the
  spec's `type` (`number`: safe integer; `switch`: boolean; `list`: list of texts) counts as no value.
- No value: `'skip'` leaves that limit out; with `{ waived }` it is `limit_missing` unless the key is in `waived`. A value that is there but of the wrong type is `limit_missing`
  for a challenger **also when waived** (staff wrote a limit; nobody knows which) **[S28]**.
- The code in the answer, in `waived` and in `missingCodes` is that key (`price_floor:EUR`), so all three speak of the same thing **[S16]**.
- Several refusals: a broken `never`, then a broken `most`, then `fact_missing`, then `limit_missing`; within one sort the first in the order of the specs **[S17]**.
- Lists are sets of exact strings: order and repeats do not count; no case folding, no trimming.
- `missingCodes`: the keys of all staff specs without a value (or with one of the wrong type), `per: 'currency'` once for each of `currencies`, in the order of the specs, no key twice. With an empty
  `currencies` such a spec counts as missing under its bare code **[S26]**: a price without any floor is not a complete list.
  `limitsComplete` = `confirmed` and nothing missing (design 5.5: also a kind without staff codes needs the one confirmation).

## 8. The guard (Q43.708)

`current` is `a`, or in `watching` the winner. The first line that fits decides:

| Line | When | Gives | `why` | `counts` |
| --- | --- | --- | --- | --- |
| 1 | `open` is null | `a` | `no_test` | null |
| 2 | `off` | `a` | `off` | null |
| 3 | `open.returnWanted` | `a` | `returning` | null |
| 4 | `now ≥ watchedUntil`; `limitsRev` differs from `open.limitsRev`; `readAt` more than 10,000 ms before or after `now`; a time that cannot be read | `a` | `paused` | null |
| 5 | not `takesPart`; or `draw()` answers null (intake is over, the unit has no row) | `current` | `not_taking_part` | null |
| 6 | the drawn version is in `dropped` | `a` | `dropped` | the drawn one |
| 7 | `check` refuses the drawn version | `a`, with a touch | `refused` | the drawn one |
| – | else | the drawn one | `drawn` | the drawn one |

- `draw` is not called in lines 1 to 4 nor when `takesPart` is false; otherwise exactly once.
- Then, in **every** line, `check` is asked for the version that would be given; refused and not `a`: `a` is checked and given; `a` refused:
  `give: 'none'`, `why: 'none_allowed'`, `counts` as the line says. At most two calls of `check`. **It is never skipped, also for the version in use.**
- `touch` is the first refusal: `{ key, code }`. If the challenger and then `a` are refused it names the challenger **[S18]**. A refused `current` (the winner, line 5) is a touch too, with `why: 'refused'` and `counts` null when `a` is given instead.
- A `limitsRev` that is lower pauses as well: what was read does not belong together **[S19]**. Line 4 for a time that cannot be read: written so that `NaN` pauses.
  A `readAt` up to 10,000 ms after `now` is the difference of two clocks and counts as fresh; more is `paused` **[S27]**.
- If `current` is in `dropped` or `winner` is null in `watching`, `current` is `a` **[S20]** (rule 2 of section 10).

## 9. The next move (Q43.709)

The first line that fits:

1. `returnCode`: `{ do: 'return', code: returnCode }`, in every state, also switched off. Answered before any other member is checked, so that a bad figure never holds up an undo **[S30]**.
2. `off`: `stay`.
3. `waits`: `now − since − offMs ≥ 30 days`: `end` as `declined`; else `stay`. Nothing else moves it, also not a changed mode.
4. `watching` (without `applied`: `TypeError`), `w` = `applied.winner`:
   a. refusals of `w` that count as a touch: `return` with the limit's code, whoever applied it;
   b. the verdict drops `w` or is `broken`, and `applied.by` is not `staff`: `return` with code `worse:<goal>` or `broken_split` **[S21]** (a fault in giving out makes the watch blind, so the old version comes back);
   c. 14 days are over (`now − since − offMs`): `end` as `applied`;
   d. as b, applied by `staff`: `warn` with the same code. c stands before d, else a warning would keep the test open for ever **[S21]**;
   e. `stay`.
5. `running` (with verdict null only b is looked at, else `stay`):
   a. verdict `broken`: `end` as `broken`; verdict `no_better`: `end` as `no_better`;
   b. refusals of a challenger not in `dropped` that count as a touch: `drop` with the limit's code (keys in the order b, c, d);
   c. the first of `verdict.drop` not in `dropped`: `drop` with code `worse:<goal>`. One drop per call; the next call, with `dropped` grown, gets the next;
   d. `winner`: `stay` when it is in `dropped` (the verdict is older than the drop) **[S23]**; `apply` when the mode is `ai_applies` **and** `limitsComplete` **and** not `leadsDiffer`; else `wait_for_staff`;
   e. `no_difference`, `undecided`: `end` as that; `too_early`: `stay`.

Times that cannot be read, a negative `offMs`: `TypeError`; the tick then fails, the watch is not confirmed and `a` is given out.

**Refusals that count as a touch**, for a version `v` against `a`, per code: `refused(v) ≥ 3`; `refused(v) · acts(a) ≥ 3 · refused(a) · acts(v)`; and with
`N = refused(v) + refused(a)`, `p = acts(v) / (acts(v) + acts(a))`: P(Binomial(N, p) ≥ refused(v)) ≤ 0.001. Where `refused` is above `acts` (units counted, one unit refused often) `acts`
is taken as `refused` **[S24]**. No row for a version other than `a`: not refused. A row for one and none for `a` under the same code: `TypeError`, else a store that keeps only refusals would switch
this off unseen **[S24]**. A negative or not whole number throws. Examples: at 50/50 nobody refused of `a`: 9 refusals give 0.00195 (no), 10 give 0.000977 (yes); at 90/10: 65 give
0.00106 (no), 66 give 0.000955 (yes).

## 10. What always holds (design 5.7, the pure ones)

1. No act of a version passes a limit. 2. A dropped, returned or unchecked version is never given out.
4. Nobody but a staff member applies a winner in the mode *show staff first*, or while the limits are not complete: not the AI, not a kind
that watches itself. 5. A test never writes a limit, a mode, a goal or a version after its start. 7. Every version in use goes on working with
an empty list, an incomplete one, a new currency, a silent watcher and a return that is not finished. 8. After an undo, what is in use is what
was in use before, or the undo is refused because somebody changed it since.

## 11. How the package is written

- As `packages/ads-signals`: relative imports with the `.ts` ending, only erasable TypeScript (plain `node` loads the files), `index.ts` names every export, no star export,
  `sideEffects` false. `src` imports its own files and, only in `rates.ts`, `@erp/ads-signals`. No clock, random number, network, `process`, database or changing module state. `Date.parse` is allowed.
- The numbers 50, 15, 100, 500, 0.025, 0.0125, 0.0001, 0.001, 14 days, 30 days, 10 seconds, 3 and 3,650 are constants in `src/constants.ts`, not exported from the package.
- Builder rule 14: `simple-statistics` 8 (ISC) is installed for tests; `src` may not import it (7.2: "uses only `@erp/ads-signals`"). So the chi-square and the binomial function
  are own code, written from the formula and tested against the printed values above and against `simple-statistics` where it has the figure. Copy nothing.
- Property tests: `fast-check` with a fixed `seed`, so a run is repeatable.

## 12. What every step runs

    pg_ctlcluster 16 main start          (says "already running" when it is; that is fine)
    pnpm test packages/experiment-rules
    node tools/verify.mjs --only typecheck
    node tools/verify.mjs --only lint     (repair with: pnpm exec biome check --write packages/experiment-rules)
    node tools/verify.mjs --only check

**No full `pnpm verify` in steps S01 to S06b and in the reviews**, although `autobuild/RULES.md` rule 7 and the review prompt name it: this list stands in its place (spec: "one full
`pnpm verify` ends the track"). It takes 16 to 23 minutes here; S07 runs it once at its end, so that a break elsewhere shows where it can be repaired, and S08 on the final tree.

**Never open `docs/DECISIONS.md`** (2.5 MB). Add lines with `cat >> docs/DECISIONS.md`; see this track's with `grep -n '^- TAB7S' docs/DECISIONS.md`. One unwrapped line per decision.

## 13. When a frozen case is wrong

The files of S02a and S02b under `packages/experiment-rules/test` are frozen for S03 to S06b: `cases/`, `reference.ts`, `cases-run.ts`, `run-cases.mjs`, `cases.test.ts`. A case that contradicts this file is
not worked around and not edited. Enter it in `packages/experiment-rules/test/disputed.json`, a list of `{ "group", "name", "rulesLine", "why", "expect" }` with the answer this file gives, list it under
`Wrong cases:` in the report and report DONE. The runner then compares with that `expect`, prints every entry, and refuses unknown names and more than 3 entries per group. Only a case that is wrong **by a line of this file** may be entered:
a hard case, or code that is not ready, is no reason. An independent reviewer decides: the reviewer of S03 on the entries of S03, step S07 on all others. Accepted: the case is corrected, with the reason
in the review report. Rejected: the code is repaired. Either way the entry goes, and the file is deleted when it is empty; the gates of S07 and S08 fail while it exists.
