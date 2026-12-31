# TAS5S23 · The store reads and deletes in bounds

## Outcome

The daily job clears a workspace however many times its shares were opened: no statement grows with the number of viewers and days. The
rule on old addresses reads only rows that can be old enough. A list of own shares, a lock and a close no longer read the stored screen (up to 64 KB each).

## Read

- `packages/server/src/share/store.ts` from `COLUMNS` on (`readShare`, `listShares`, `openableShare`, `lockShare`, `expireShares`), `packages/server/src/jobs/screens-share-expire.ts`
- `packages/db/migrations/tenant/4640_shared_screens.sql` (the indexes and the key of `shared_screen_opens`); every use of `ShareRow` (`git grep -n ShareRow packages/server/src`)
- `packages/server/test/share/{expire,store,procedures}.test.ts`; a test that reads a query plan (`git grep -ln "explain (" packages/server/test packages/records/test`)

## Owns

- `packages/server/src/share/store.ts`; where the row type changes, the type names in `procedures/screens-shared.ts`, `share/send.ts` and `jobs/screens-share-expire.ts`
- `packages/server/test/share/{expire,store}.test.ts`

## Do not change

- `copy.ts`, `cut.ts`, `open.ts`, `packages/server/src/print/**`, `packages/db/**`; `SHARES_EXPIRE_SLICE`, `SHARES_CLOSE_SLICE`, the three rules and their times; what an answer, an audit row or an event of today holds.

## Interfaces

- **Openings first, in slices.** `SHARE_OPENS_SLICE = 10_000`: in the run's one commit the openings of the shares that are due go first, at most that many, found through the primary key. When the slice was full, those shares stay for the next run and the answer is "more"; when it was not, the shares go as today, with whatever opening was written meanwhile (that small statement stays: a case of today needs it). In a run whose slice of openings was full no share is removed, so the due shares do not count against `SHARES_EXPIRE_SLICE`: the other two rules run in it and have the whole 1,000, so old addresses never wait behind openings.
  A run that removed openings only did something: it is committed, not dropped by `Answered(null)`. Its audit row and event then have one count more, `openings`; a run in which the shares went too says `removed`, `emptied`, `closed` as today, so no count of a case of today changes.
- **The index.** `ADDRESSES_OLD` keeps its rule and gets the bound it implies, `and created_at < $3::timestamptz` (a share is never sent before it is made), which is what `shared_screens_recipients_idx (tenant_id, created_at)` can use. No migration.
- **Without the screen.** Two lists of columns and two types: a row with `screen` for `readShare` and `openableShare`, one without for `listShares`, `lockShare` and the shares `expireShares` closes. The type without it has no member `screen`, so a later use does not compile instead of being undefined.
- Lines for `docs/DECISIONS.md`: "the daily job removes at most 10,000 openings a run and a share only once its openings are gone: 100 links opened by 200 people on 90 days can be 1.8 million rows, and a statement cut off at its time limit would be tried again with the same shares every day."; "the rule on old addresses names `created_at` as well as `sent_at`, so the index of migration 4640 bounds it; no new index."; "a list, a lock and a close read a share without its screen."

## Done when

- `pnpm test packages/server/test/share/expire.test.ts` passes with `describe('openings in slices')`, at least 5 tests: a share with 10,001 openings (inserted with `generate_series`) goes in two runs, with no opening left and no share gone before its openings; the first of them is committed, with `openings: 10000`; with 1,000 shares due, an old address and a stuck share are cleared in the run whose slice was full; openings of a share that stands, and of another tenant, stay; a second call at the same moment removes nothing twice.
- The plan of the rule on old addresses has `created_at` in the condition of `shared_screens_recipients_idx` (one test in the same file, `explain` with the very statement the job uses).
- `store.test.ts`: no statement of `listShares`, `lockShare` or a close names `screen` (one test over what is sent to the database); "lists a person's own shares, newest first, ended ones too" compares each item with `readShare` **less `screen`**: the one case of today that changes, because the list no longer holds what nobody used.
- No other case of today is edited; `pnpm test packages/server/test/share packages/server/test/isolation/jobs.test.ts` passes, and `pnpm kpi:k1 --gate`.
- `pnpm verify` exits 0 (last section).

## Out of scope

- Emptying the screen of a share that has ended (`autobuild/FINDINGS.md`, F-TAS5-5), new indexes, the send job.

## Rules for this step

- Rules 4, 14, 15 and 16 of `autobuild/RULES.md` hold; no screen belongs to this step (`apps` and `e2e` are protected). Everything here is specific to this product or small glue, so no package search is needed. The report has the lines `Rule 14:` and `Reuse:`.
- No change of a frozen file, no migration, no new dependency.
- A test of today is changed only where this brief names it, and the report says why; no limit, count or check is loosened. Where a name differs from this brief, the code wins and the report says so.
- **Other tracks' files** are used, never changed: TAS10 (`packages/server/src/assistant/screen*.ts`, `schemas/screen.ts`, `contract/screens.ts`, `procedures/screens.ts`, `packages/server/test/assistant/**`, `packages/runtime/**`), TAS8 and TAS9 (the rest of `packages/server/src/assistant/`).
- A promise nobody waits for is a lint error in source files too (`noFloatingPromises`): await it, or write `void` with the reason.
- No variable is read at start-up. Never an address, a title, a note or a piece of a screen in a log line, an error text, an audit row or an event.
- Every line for `docs/DECISIONS.md` this brief gives, and each choice it leaves to you: `- TAS5S23: ...` under `## Final build, track TAS5` (do not read the rest of that file).
- PostgreSQL: `pg_ctlcluster 16 main start`; stop everything you started. Order: the step's own tests; then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (these three at the same time, never beside a test that uses the database or measures time); then the K commands; last one full `pnpm verify`. It takes 40 to 50 minutes: in the background, output in a file, and do not stop it before 60. If its only failure is `tools/db/prune-test-tenants.test.ts` at its own 120 s, run that file alone, then all of it again; neither file nor limit changes (since the merge of main b069e2035 it touches only its own tenants, so a failure there is no longer expected: name it in the report). The report has the line `Verify: exit 0 in <s> s`; with another code repair the cause and run it again.
- **Reviewer:** if you change anything under `packages/`, run the step's tests and one full `pnpm verify` in the same way and write **your own** line `Verify: exit 0 in <s> s`: the gate refuses the review without it. If you changed nothing there, say so.
