# TAS5S08r · The daily job: expired shares, old addresses, rows that hang

## Outcome

`screens.share.expire` runs once a day for each tenant. It removes shares past their end, empties the addresses 30 days after
sending, and closes a share whose sending never ended (the feature was switched off, or every attempt died), so that no row
says "waiting" for ever.

## Read

- `packages/server/src/share/store.ts`, `packages/server/src/share/send.ts` (TAS5S04, S07: the states and the claim)
- `packages/server/src/jobs/print-outputs-cleanup.ts` (whole: a daily job in slices with `again`), `packages/server/src/jobs/ai-conversations-expire.ts` (another, of feature `core`), `packages/server/src/jobs/index.ts`
- `docs/HOWTO.md`: "Add a schedule" (line 685); `packages/server/test/isolation-jobs/README.md`, `packages/server/test/isolation-jobs/print.ts` lines 36 to 42
- `packages/server/test/print/cleanup.test.ts` lines 1 to 70

## Owns

- `packages/server/src/jobs/screens-share-expire.ts` (new), its line in `jobs/index.ts`; statements in `packages/server/src/share/store.ts`
- `packages/server/test/share/expire.test.ts` (new), `packages/server/test/isolation-jobs/screens-shared.ts` (new)

## Do not change

- `packages/server/src/share/send.ts` other than an exported helper it shares; the e-mail log and its rows (they have their own life).

## Interfaces

- `export const SCREENS_SHARE_EXPIRE_JOB = 'screens.share.expire'`, `registerScreensShareExpireJob()`, `sharesExpireRun(ctx, { now?: Date })`; queue `bulk`, **feature `core`** (so it also runs for a tenant whose `assistant.share` was switched off), schedule every 86,400 s.
- One slice is at most 1,000 rows over the three rules; a full slice returns `{ again: { afterSeconds: 1 } }`; nothing to do reads once and writes nothing:
  1. `expires_at < now`: the row goes, with its rows of `shared_screen_opens`. A copy ends 30 days after it was asked for, a link 90, taken back or not.
  2. `recipients <> '[]'` and `coalesce(sent_at, created_at)` older than 30 days: `recipients` `[]`, `note` null. The share stays and its link works.
  3. state `queued` and created more than 24 hours ago: each `sending` recipient is settled with the helper of `send.ts` (the row of its key in `tenant.email_messages`: a sent status is `sent`, another that one, no row `unconfirmed`), each `queued` one becomes `cancelled`; state `failed`, code `timeout`, `sent_at`, `note` null; the sender gets `screens.share.not_sent` (none is made while the feature is off: `notify` sees to it).
- Every change is guarded by what the rule read (`state = 'queued'`, `for update`), so a send job working at the same moment either finds its recipient taken away before the claim, or has claimed it, and rule 3 leaves a share alone while any `leaseUntil` lies less than one hour back.
- One `ctx.commit`, action `screen.share_expired`, audit and event with the three counts and nothing else (counts of shares, never of records, so the rule that such a row names its record type, T12GS06b, asks nothing).
- `packages/server/test/isolation-jobs/screens-shared.ts` holds the entry of this job (events: the queued topic with an empty payload), as `print.outputs.cleanup` has. TAS5S12r adds the send job to the same file.
- **This job is what limits how long addresses and notes are kept.** There is no list to add the tables to: both are `keep` in `TENANT_TABLES` (a restore does not bring an emptied address back), the standby copies every table by itself, and the erasure of one person (T12I) is not built.

## Done when

- `pnpm test packages/server/test/share/expire.test.ts` passes: `describe('screens.share.expire')`, at least 11 tests at a given `now`: each rule on both sides of its moment to the second; a link after 31 days still opens (`openableShare`) and lists no address; the opens go with their share; the three lookups of rule 3; a share claimed a moment ago is left; a run beside `shareSendRun` on the same share sends nothing twice and leaves no `queued` recipient; 1,001 rows take two slices; another tenant's rows stay; feature off; a second run changes nothing; no address in audit or event.
- `pnpm test packages/server/test/isolation/jobs.test.ts` and `pnpm kpi:k1 --gate` pass (`tenant jobs covered <n> of <n>`, one more than before this step).
- `pnpm verify` exits 0 (last section).

## Out of scope

- The send job itself, erasing one person (part 12).

## Rules for this step

- Rules 4, 14, 15 and 16 of `autobuild/RULES.md` hold (tests, existing code first, licences, no screen and no browser test). The schedule, the slices and the cleanup of print outputs are the pattern; no package is needed. The report has the lines `Rule 14:`, `Reuse:` and, when a person would see something, `UI deferred:`.
- No change of a frozen file, no migration, no new dependency.
- **Track TAS10 (the shape of a screen, checking and cutting it) is not on this branch**: `packages/server/src/assistant/`, `packages/api-contract/src/schemas/screen.ts` and the feature `assistant.screens` do not exist here; do not import, imitate or create them. A screen is a JSON value `{ format: 1, title, root }` whose `root` is a `BlockNode` of `@erp/config`.
- TAS8 (`packages/server/src/assistant/{rules/**,decide.ts,reactions.ts}`, `middleware/gate.ts`) and TAS9 (all named `assistant-files`) are built at the same time: touch none of it. New files lie in `packages/server/{src,test}/share/` or carry `share` in their name.
- No variable is read at start-up. Never an address, a title, a note or a piece of a screen in a log line, an error text, an audit row or an event.
- Each choice this brief leaves to you: one line `- TAS5S08r: ...` in `docs/DECISIONS.md` under `## Final build, track TAS5` (do not read the rest of that file).
- PostgreSQL: `pg_ctlcluster 16 main start`; stop everything you started. Order: the step's own tests; then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (these three at the same time, never beside a test that uses the database or measures time); then the K commands; last one full `pnpm verify`. It takes 35 to 45 minutes: in the background, output in a file, and do not stop it before 60. If its only failure is `tools/db/prune-test-tenants.test.ts` at its own 120 s, run that file alone more than 5 minutes after the last run (it clears what earlier runs left), then all of it again; neither file nor limit changes. The report has the line `Verify: exit 0 in <s> s`; with another code repair the cause and run it again.
- **Reviewer:** if you change anything under `packages/`, run the step's tests and one full `pnpm verify` in the same way and write **your own** line `Verify: exit 0 in <s> s`: the gate refuses the review without it. If you changed nothing there, say so.
