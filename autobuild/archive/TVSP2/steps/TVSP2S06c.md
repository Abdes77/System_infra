# TVSP2S06c · Flaky tests with a known cause, and two slow imports: JSON Schemas nobody reads (`rpc.ts`), `react-email`

## Outcome

Tests that turned other tracks' verify red now and then no longer do, each repaired at its cause, and
a fresh test context loads less (QVSP2.11). Each flaky case is first made to fail on purpose (provoke the
collision named below), then repaired, then shown to pass with the same collision.

**1. The lock on the feed tables.** `feed.expire()` has `lock_timeout = '1s'`
(`packages/db/migrations/tenant/0600_change_feed.sql`, guarded) and truncates parts of `feed_part`, so it answers
`55P03 canceling statement due to lock timeout` when another test file holds these parts longer than a
second in a transaction. Yours: `packages/db/test/feed-roles.test.ts` ("feed.expire() as erp_client keeps
today…", which itself locks every part to the end of its transaction). In the product a run that meets the
lock waits for its next turn (`packages/server/src/feed/expire-job.ts`), so 55P03 is no answer about what
this case proves. Find who holds the parts so long (this file's own transactions included: a shorter
hold here also helps the others that call `feed.expire()`) and shorten that where it is test code you own;
a holder in `packages/server/test/isolation/` goes with its numbers under `For the chain session:`. Where the
case must live with other readers, take the lock wait out of what it compares (that one call again on
55P03 alone, bounded within the case's limit). A 55P03 that stays, any other SQLSTATE and every
assertion still fail the case.

**2. `packages/server-admin/test/plans/billing-policies.test.ts`** "edits default with the values it has…"
compares the whole policy `default`, the plans on it included, before and after a save; another file
(`tools/seed/platform.test.ts` and others) adds a plan in between. Compare every other field whole, and of the
plans those that were there before: none lost, none changed.

**3. `packages/db/test/isolation-probe.test.ts`**: its scratch roles (`isoprobe_…`) could not be dropped
because a restore capture of another file (`erp_rstcap_…_p`, a `pg_dump` copy of the same database made by
`tools/tenant-restore/capture.ts`, guarded) held objects of them. Repair in this test: for example plant the
defects where no capture reads, or clear what the roles own in each database that still names them
(`pg_shdepend`), waiting for a copy that goes away. Never drop the other file's copy. TVSP2S05e changed
this file's connections only. On main the file has changed since (it ends the tenant pools after each case and
has one case more): keep your edit to the scratch roles, so the closing merge stays small.

**4. `packages/server/src/middleware/rpc.ts`, `METAS`** calls `contractToJson(contract)` and so builds the JSON
Schema of every input, output and error to read path and meta: about 0.1 s in each fresh context on an
idle CPU (since TVSP2S06 those are the 108 `node-isolated` and the 228 `node-fresh` files; the others share
their worker's modules). `eachProcedure` gives both without schemas (`packages/server/src/middleware/allowance.ts` does
so). **This is the request path of sign-in and permissions: identical behaviour or no change.** Only the way
`METAS` is filled changes. `contractToJson` also copies the meta, sorts its keys, leaves out keys that are
`undefined` and throws on a value that is not JSON: read every reader of a meta in this file and what it
hands on, and keep what any of them can see. A new test compares the map with the one
`contractToJson` gives, for every procedure (same paths, `toStrictEqual` metas). Main has rewritten about 440
lines of this file since, with the same three lines at `METAS`: change only those and the import, and read
main's readers of a meta too (`git show origin/main:packages/server/src/middleware/rpc.ts`). `contractToJson` itself stays
(`packages/api-contract/src`, guarded). The same call in `packages/server/src/portal/rpc.ts` costs under 1 ms and
the one in `packages/server-admin/src/gate.ts` about 0.05 s: both guarded, the second goes into
`For the chain session:`.

**5. `react-email`** loads all of prismjs (its code block) and more: 0.22 to 0.27 s in every process that
imports `packages/server/src/emails/index.ts`, though most send no mail. Its package offers only one entry. Try to load
the templates when a message is built (`await import('./<template>.tsx')` with fixed text), inside
`packages/server/src/emails/` only: same exports and types, same subject, html and text for every message;
what other files import at once (`SECURITY_NOTICE_KINDS`, `plausibleAddress`, texts) stays at once. Measure a
file that imports only `packages/server/src/testing.ts`, alone, five times before and after. Keep it only when it gains at
least 0.1 s there and `pnpm check:deploy-build` passes (the hosted function is one bundled file: show that
it still builds a message); else drop it with the numbers. No patch of the package, no alias in the vitest configuration, no new dependency.

**Not yours:** `tools/autobuild/coord.test.ts` "two chains on one repository" is repaired on main (bc7d38885)
and comes with the next merge. `packages/server/test/isolation/` (also `definer-temp-types.test.ts`, which
meets the same feed lock) and `tools/kpi/k1*.mjs` belong to chain A's session: change nothing there.

Allowed repairs and "Never": as in `autobuild/steps/TVSP2S05.md`. You may not use git to commit, stash, switch or
merge.

## Owner's rules (verbatim)

Owner's rules for this track (they override anything else): repair by cause only; never drop, skip, merge away or loosen a test or an assertion (no fewer property-test runs, no smaller loops, no raised per-test timeouts); never raise any limit (verify 1,000 s, step gates 1,000 s, acceptance caps 12,600 s / 16,200 s, test timeouts); the test-count baseline (`tools/test/count.mjs --compare`) shows no test lost; reuse TVSP's tools (count.mjs, under-load.mjs, verify-run/verify.mjs) rather than writing new ones; no new browser tests or screens; no product behaviour change, no frozen contract change unless unavoidable (then the record-line step of CHAIN.md); no CI job change beyond what the measurement justifies. Fable is paused: no step and no review on `fable`; `plan.models` without fable; reviews on `opus` at `high`. Any change to tenant isolation, sign-in or permissions sources needs an independent review (a review step by an agent that did not see the work) and K1/K2 gates. Timings and flakes outside the track go to `autobuild/FINDINGS.md`-bound notes in step reports, not repairs.

**How these rules apply in this track.** The frozen-contract files and the sensitive sources
(tenant isolation, sign-in, permissions, migrations, the apps, the K1/K2 measurements) are
guarded for builders and reviewers alike (`autobuild/checks/guards.mjs`). Open for this step alone:
`packages/server/src/middleware/rpc.ts`, for how `METAS` is filled and nothing else; after it, the file is held
to your version. A cause found in
any other guarded path is not repaired in this track: write it under `For the chain session:` in your
report, with its numbers. No package script but `test` and `verify` may change
(`autobuild/checks/scripts.mjs`), and `.github/` is guarded: a CI change the numbers would
justify goes under `For the chain session:` as well.

## Read

- the files named above; `packages/api-contract/src/json.ts`; `packages/server/test/request-path/support.ts` and
  `packages/server/test/feed/rpc-lazy.test.ts` (tests of metas); `packages/server/test/auth/emails.test.ts`
- `autobuild/reports/TVSP2S06.md` (lever 1: what a fresh context imports; `node-fresh`) and `TVSP2S06.review.md`

## Owns

- the three flaky test areas: `packages/db/test/`, `packages/server-admin/test/plans/`, `packages/server/test/` without
  `isolation/` (a test there that holds the feed parts too long; the new test of `METAS`). A test file you
  touch keeps its undo block at the top; a new one shares its worker's modules unless it needs one
- `packages/server/src/middleware/rpc.ts` (`METAS` only), `packages/server/src/emails/`
- `docs/DECISIONS.md`: `- TVSP2S06c: …` lines at the end

## Do not change

The paths under `protect` for this step in `autobuild/plan.json`: every other sensitive product source,
migrations, `tools/tenant-restore/capture.ts`, `packages/server/test/isolation/`, TVSP2S06's layout, `tools/kpi/*.mjs`, frozen contracts,
the count tool and its baseline, `package.json`, `pnpm-lock.yaml`, `.github/`, `autobuild/checks/`.

## Interfaces

- Consumes the layout of TVSP2S06. Provides a suite whose reds mean a defect, for TVSP2S06d's readings and TVSP2S07's whole runs.

## Done when

- `node autobuild/checks/report-lines.mjs TVSP2S06c 'Flaky: ' 'Import rpc.ts: ' 'Import react-email: ' 'For the
  chain session: Fable owed: '` passes: one `Flaky: <file>: <cause> -> <repair>; provoked: <how>, failed before,
  passes now` line per file; `Import <what>: <s> s -> <s> s, kept|dropped`; `Changed product files:`;
  `Changed sensitive files:`.
- The line `For the chain session: Fable owed: | TVSP2 | TVSP2S06c (review) | <what Fable was to review> |
  <files> |` proposes the row for `autobuild/FABLE_OWED.md`: the review of `rpc.ts` is due on Fable
  (`autobuild/COORDINATION.md` section 13), whose usage cannot be read here, so it runs on opus. You do
  not write that file; the track session does. `Fable owed: none` when `rpc.ts` did not change.
- The gate then runs guards, loosening, scripts, layout-frozen, typecheck, lint, check, the changed files
  and the named ones against the baseline, `pnpm check:deploy-build`, K1/K2, and "feed.expire() as erp_client…" 20
  times under load.
- `docs/DECISIONS.md` ends with your `- TVSP2S06c:` lines; you ran `node autobuild/checks/clean-db.mjs` last.

Review focus (for the reviewer, who did not see the work; independent review by `docs/REQUIREMENTS.md`
section 12): `rpc.ts` first: can any request be answered differently, a procedure be missing from the map, or
a check of scope, session, grant, stage, feature, quota or lazy access see another meta than before? Then
each repaired case: does it still fail on the defect it was written for (a part wrongly truncated, a policy or plan changed by the save, a probe that leaves something
behind)? Then the mails: same content, no timing that tells whether an address is known. Fix
correctness only; `rpc.ts` goes back to main's version when in doubt. Do not run the under-load run; the
gate does. Run clean-db last.

## Out of scope

- K1's time and everything in `packages/server/test/isolation/` (chain A's session); KINB9 (TVSP2S06d); workers,
  order, setup (TVSP2S06).
