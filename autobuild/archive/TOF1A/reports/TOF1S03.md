STATUS: DONE

`pnpm seed:platform --start-values` adds the first trial offer once and keeps what staff made, changed
or ended; without the option the seed does what it did. The one failed check of attempt 1 is a calendar
fault of a test this step does not touch (see "Attempt 2").

Whole run: owed until TOF1S03b
Deploy: nothing by the release itself (no migration, no product code); once, by hand, after item 7.1 of `docs/HUMAN_TODO.md`: `pnpm seed:platform --start-values` with the two variables of 6.2 (item 7.TOF1-1).

## Attempt 2

- **What failed:** `node autobuild/steps/tof1-gate.mjs 3/6`, twice, with the same 3 tests, all in
  `packages/server-admin/test/lifecycle/archive.test.ts`. Each run: 1 file failed, 293 passed, 6 skipped
  (300); 8,467 tests passed, 3 failed, 11 skipped (8,481). Started 22:17:48 and 22:27:38 UTC on
  31 December.
- **Cause (found by the track session, not by me):** the test takes `NOW = new Date()` and ticks later
  than `NOW`; from 22:00 UTC on the last day of a month that is the next month, so one more audit month
  is due. On a tree without this step's changes the same 3 tests fail now; with the clock five days back
  all 18 pass. The keeper of main repairs it. The test was not touched.
- **The step read again against its brief:** nothing found that is really wrong, so no code, test or
  text of the step changed in this attempt, and no test was run again. This report was written anew:
  the one of attempt 1 was not in the working tree.
- **The other parts of that gate run:** 1/6 295 files passed, 5 skipped (300), 6,293 tests passed, 14
  skipped; 2/6 291 passed, 9 skipped (300), 7,516 tests passed, 14 skipped. Parts 4/6 to 6/6 are not in
  its log. The track session runs the gate again after midnight UTC.

## Done when

The test figures are of attempt 1 (its logs in `.tmp/` and `autobuild/logs/TOF1S03.build.1.log`); the
five source files of the step were last written before those runs.

| Command | Result |
| --- | --- |
| `pnpm test tools/seed/` | 17 files, 425 tests passed |
| `pnpm test packages/server/test/signup/` | 13 files, 138 tests passed |
| `pnpm test tools/ packages/db/test/module-settings-tables.test.ts` (gate) | 264 files, 5,532 tests passed |
| `node tools/verify.mjs --only typecheck`, `lint`, `check` (gate) | passed; `check ok: layout, ..., selftest` |
| file check and `limits.enforce` / `HUMAN_TODO` check of `autobuild/plan.json` (run again now) | exit 0, no match, the command is there |
| `select datname from pg_database where datname like 'erp_seed_%'` (run again now) | no row: no database is left behind |

- **The stored row, twice, two at once, a save that holds the lock, changed and ended offers, no owner,
  banned owner, first of two owners:** `tools/seed/start-values.test.ts`, on a database of its own.
- **Without the option no offer:** `tools/seed/platform.test.ts`, and again through the command in
  `start-values.test.ts`.
- **Signup without a card to the workspace:** `packages/server/test/signup/start-values.test.ts`, own
  plan: the founder and nine open invitations fit, six asked at once with three seats free give three,
  the 11th is refused with `SEAT_LIMIT`, `used` 10 and `limit` 10, with `LIMITS_ENFORCE` unset; the limit
  of records is 10,000, the mode stays `observe` and no override row exists for the company.
- **The command run twice by the test on its own database:**

  ```
  first run:
  seed:platform 120 features, plan standard, 2 staff roles
  seed:platform start values: trial of plan standard added

  second run:
  seed:platform 120 features, plan standard, 2 staff roles
  seed:platform start values: trial of plan standard kept
  ```

- **`docs/HUMAN_TODO.md`:** item `7.TOF1-1` stands after 7.1.

## Deviations

One line at the end of `docs/DECISIONS.md` (TOF1S03):

- The ordinary seed and the start offers run in one transaction, so "without a staff owner nothing is
  written" holds also when the owner goes away during the run; `seedPlatform` itself is unchanged.
- `seedStartOffers` refuses an offer of another scope than `plan` until the second half says when such
  an offer counts as there.

## Skipped

None. No hosted database was touched; the one live command is item 7.TOF1-1.

Search for existing code (rule 14): none, this is a small seed of the platform's own tables. No screen:
the offer shows on the `/trials` page of the admin app that exists.

## Closing block

`tools/seed/start-values.mjs` (imports only `packages/config/src/trial-defaults.ts`):

- `START_OFFERS`: a list of `{ scope, planKey, code, days, cardRequired, featuresOff, limits }`; one
  entry now: `plan`, `standard`, no code, 14 days, no card, `TRIAL_DEFAULTS.featuresOff`,
  `withTrialGuards({ seats: 10, 'records.count': 10_000 })`.
- `seedStartOffers(tx, offers, newId)`: a list of `'added'` and `'kept'` in the order of the offers, or
  `{ noOwner: true }`; takes the lock `trial_offer_plan:<plan>` until the transaction of `tx` ends.

`tools/seed/platform.mjs`: new export `parseOptions(argv)`, giving `{ startValues }` or `{ unknown }`.
