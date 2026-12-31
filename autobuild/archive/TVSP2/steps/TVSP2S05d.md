# TVSP2S05d · The frozen isolation contract sql-isolation.test.ts away from its 5 s limit, with its record line and independent review

## Outcome

`packages/db/test/contract/sql-isolation.test.ts` proves by plain SQL, on every table of schema
`tenant`, that no row is reached without a tenant and none of another tenant's (R28, R29 of
`docs/contracts/tenancy.md` section 2.4). Its four `it.each` cases took 5.0 to 5.5 s on a slow runner
(limit 5 s; 2.3 to 2.6 s on a good one, 1.5 to 1.8 s here), although the file already runs alone after the rest. It
grows with every tenant table: each case opens a fresh connection per table and role and does its
round trips one after another. After this step each case takes at most 1.3 s alone here (split
mode, with two tenant databases: 2.6 s), and it proves exactly what it proves today.

The file is **frozen**. The owner's standing consent (`CLAUDE.md`, `docs/DECISIONS.md`) lets it change
when the work needs it, with the clause and the reason recorded and an independent review. So:

**May change:** only how the case waits. First candidate: several tables at once (a few connections,
not one per table: the server has 100), each still on its own connection. Also: statements of one
table sent without a round trip each where their answers stay separate; catalog text built once.
**Must stay:** every table of the catalog, both roles, all tenant databases, all four contexts and
their names; a **fresh** connection for "on a fresh connection" and one that has just served a
tenant for the second; every `say(…)` finding with the same condition and text; the exact answers
asked of the owner role; `begin … rollback` around each; `expect(found).toEqual([])` and every other
assertion; the order of findings must not matter to a reader (sort them if they can now arrive in
another order). No timeout argument, no hook that does a case's work. A connection never serves
two tables at the same time.

**Prove it still bites:** in a scratch copy (never committed) make one table leak (row level
security off on a scratch database, or the tenant setting swapped in one statement) and show that
every case names that table, before and after your change, with the same findings. Put both outputs
in the report under `Kept:`.

**Record** (`docs/HOWTO.md`, "How to change a frozen contract"): `pnpm contract:record`, then append the
printed line at the end of `docs/DECISIONS.md` with `clause: tenancy.md §2.4 (R28, R29), unchanged: …`,
`reason: …` (the seconds, the cause) and `review: autobuild/reports/TVSP2S05d.review.md`. Only this
file's hash may change in `tools/contract-frozen.json`. `docs/contracts/` itself does not change.

## Owner's rules (verbatim)

Owner's rules for this track (they override anything else): repair by cause only; never drop, skip, merge away or loosen a test or an assertion (no fewer property-test runs, no smaller loops, no raised per-test timeouts); never raise any limit (verify 1,000 s, step gates 1,000 s, acceptance caps 12,600 s / 16,200 s, test timeouts); the test-count baseline (`tools/test/count.mjs --compare`) shows no test lost; reuse TVSP's tools (count.mjs, under-load.mjs, verify-run/verify.mjs) rather than writing new ones; no new browser tests or screens; no product behaviour change, no frozen contract change unless unavoidable (then the record-line step of CHAIN.md); no CI job change beyond what the measurement justifies. Fable is paused: no step and no review on `fable`; `plan.models` without fable; reviews on `opus` at `high`. Any change to tenant isolation, sign-in or permissions sources needs an independent review (a review step by an agent that did not see the work) and K1/K2 gates. Timings and flakes outside the track go to `autobuild/FINDINGS.md`-bound notes in step reports, not repairs.

**How these rules apply in this track.** The frozen-contract files and the sensitive sources
(tenant isolation, sign-in, permissions, migrations, the apps, the K1/K2 measurements) are
guarded for builders and reviewers alike (`autobuild/checks/guards.mjs`). A cause found in
a guarded path is not repaired in this track: write it under `For the chain session:` in your
report, with its numbers. No package script but `test` and `verify` may change
(`autobuild/checks/scripts.mjs`), and `.github/` is guarded: a CI change the numbers would
justify goes under `For the chain session:` as well.

**In this step** the guards open exactly `packages/db/test/contract/sql-isolation.test.ts` and its
hash in `tools/contract-frozen.json`, nothing else, and close them again when the step is done.

## Read

- the test, `packages/db/test/contract/support.ts`, `packages/db/test/tenant-rows.ts` (both unchanged),
  `withConn` and `tenantDatabases` in `packages/db/src/testing.ts`
- `docs/contracts/tenancy.md` section 2.4; `docs/HOWTO.md`, the section named above
- `vitest.config.ts`: the `ALONE_FILES` entry of this file (it stays)

## Owns

- `packages/db/test/contract/sql-isolation.test.ts`, `tools/contract-frozen.json` (by the command)
- `docs/DECISIONS.md`: the record line and a `- TVSP2S05d: …` line; `autobuild/reports/TVSP2S05d.md`

## Do not change

The paths under `protect` for this step in `autobuild/plan.json`: every other frozen file, the
helpers the test uses, all product source, `vitest.config.ts`.

## Interfaces

- Part of what the chain session may land first (with TVSP2S05 to TVSP2S05c).

## Done when

- `node autobuild/checks/report-lines.mjs TVSP2S05d 'Cause:' 'Kept:' 'For the chain session:'` passes; the
  report gives each case's seconds before and after, in both modes.
- `node autobuild/checks/step-files.mjs TVSP2S05d --max-ms 1300 packages/db/test/contract/sql-isolation.test.ts`
  passes, and with `--split --max-ms 2600`; `pnpm test:contract` on the file passes.
- `docs/DECISIONS.md` has the record line with the file's present hash; `node tools/verify.mjs --only
  check` passes (it holds the frozen check), and `--only typecheck`, `--only lint`.
- `node autobuild/checks/sensitive-k.mjs --always` passes (K1/K2; the gate runs it).
- You ran `node autobuild/checks/clean-db.mjs` last.

Review focus (for the reviewer; this is the independent review the frozen check asks for, so your
report `autobuild/reports/TVSP2S05d.review.md` must name the full path
`packages/db/test/contract/sql-isolation.test.ts`): from the test and `docs/contracts/tenancy.md`
section 2.4 alone, before the builder's report, decide whether the changed test can miss a leak the
old one would find: a table, role, database or context left out; a connection that is no longer
fresh; a finding lost in the concurrency; an error swallowed. Break isolation yourself on a scratch
database and see every case fail. If you change the file, run `pnpm contract:record` again and put
the new hash in the record line. Say plainly `Verdict: proves the same` or what does not hold.

## Out of scope

- Any other contract test; the layout (`ALONE_FILES` stays).
