# Review of TADSS05a: Clock check and due tenants

No changes needed.

No code or test was changed, so the builder's full run still counts (`verified TADSS05a`: ok). The only edit is the
"Fable owed" line at the end of `autobuild/FABLE_OWED.md`, as the brief asks. No frozen contract file changed. Nothing was
copied from elsewhere, so `THIRD_PARTY.md` needs no row.

## What was checked

- **Losing a wake-up, on two connections.** A throw-away test in a scratch database (removed again) ran put, claim, begin and done
  against each other: every ordered pair, the first call in an open transaction and the second started beside it, from five states
  (no row; due or not yet due, each woken or not). That is 80 pairs, 35 of which waited for the lock. 76 ended in a state that one of
  the two orders one after the other gives too. The other 4 are a claim that passes by a row held by put, begin or done: the row
  stays due and the next minute names it. No wake-up was lost.
- **A false time.** `platform.ads_checked_now` is run by its owner only, and `ads_test_clock` has rights for its owner only (read in
  the catalog of `erp_test`, where the table is empty). `erp_dispatch` has no right on either. The check reads `clock_timestamp()`, so
  a long transaction does not move it. The tests cover both infinities, 6 minutes both ways and settings.
- **Definer rules** (`docs/HOWTO.md`): `pg_temp` last, types and tables with their schema, no execute right for `public`, granted by name.
- **What a caller learns of another tenant**: ids from the claim, and whether an id exists (`TENANT_NOT_FOUND`). Both stand in the
  row `CF-8 (TADSS05a)` of `docs/THREAT_MODEL.md`.
- **The claim's SQL**: the limit counts locked rows only, a row another call has just moved is checked again and dropped, and the order
  is that of the time the row had before the move.
- **The time limit** (`withinLimits`): the setting ends with the transaction; a transaction that gets its connection too late throws
  before it asks anything; an answer that comes too late is rolled back.
- **Deletion**: `ads_due` goes before `tenants`. A put that waits for a deletion ends in `TENANT_NOT_FOUND`; both take the locks in
  the same order.
- **The builder's deviations** (`ads_due_done` makes a missing row; 7 lines in `isolation/world.ts`; the exported helper): right, and
  each is written down. Attack cases A7-10 and A7-11 are run as their texts say.

## For later steps (nothing to change here)

- `woken` is one mark per tenant and kind, so the rule holds only while two runs of the same key never overlap. If a run goes on after
  its lease has ended and a second one begins, the first one's `ads_due_done` can move away a wake-up the second took. The comment of
  the typed methods says that runs never overlap; the steps that build the jobs (TADSS14, 20b, 22b, 23) must keep it so.
- When the network goes silent (no answer and no error), the caller is free after 5 s but the connection stays in the pool of 4 until
  the socket ends. The brief asks for no more, and other calls on that pool have the same limit.

## Commands run

- `pnpm test` with the four files of the brief and `packages/db/test/security`: 722 passed.
- `pnpm test packages/db packages/server/test/isolation/client-functions.test.ts packages/server-admin/test/export-delete
  packages/server-admin/test/restore/outside.test.ts`: exit 0, 116 files, 3315 tests passed.
- Before that, `pnpm test packages/db packages/server-admin/test/export-delete` beside my own typecheck, lint and check and a run of the
  second lane: exit 1, one case over its 5 s limit (`packages/db/test/migrate/online.test.ts`, "loads the step files of
  packages/db/online in order", not of this track). It passes alone (8 of 8) and in the run above.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `pnpm db:migrate` and `pnpm db:migrate --target test`: `0 file(s) applied`.
- `tads-checks.mjs` `free`, `scope`, `attacks --step TADSS05a`, `report`, `owed`, `verified`: ok.
- Not run: the full `pnpm verify` (contract section 1: a reviewer never runs it), and `pnpm kpi:k1 --gate`, which the builder ran.
