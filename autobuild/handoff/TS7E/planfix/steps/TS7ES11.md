# TS7ES11 · Isolation cases, and what the reviews left open

## Outcome
The eleven attacks of the design are tried and refused, the findings the reviews of this track left open are repaired, and an order and a request have each been read as a whole (Q31.71; design 5.5).

## Read
- autobuild/SPEC.md "Corrections" C19, C27, C28; docs/design/part-31.md 5.5
- autobuild/reports/TS7ES*.review.md (what they left open); packages/server/test/isolation/regions.test.ts
- docs/THREAT_MODEL.md, the rows of S7; the line `For THREAT_MODEL:` of autobuild/reports/TS7ES01.md

## Owns
- packages/server/test/isolation/regions.test.ts; repairs in the files of TS7ES01 to TS7ES10b by their cause (a migration that is committed is repaired by a new file 3126 to 3129); docs/THREAT_MODEL.md (added lines)

## Do not change
- packages/*/test/contract/**; no assertion is dropped or loosened

## Interfaces
Cases, titles `regions: case 1 …` to `regions: case 15 …`, over two real deployments: the eleven of design 5.5, where
- 3, 4 and 5 run once with the sweep and once at once, and also with an older delivery arriving last
- case 3's "staff removed them" is a member removed by the workspace's administrator in the EU or the region: staff have no such procedure (C13)
- case 6 speaks of `region.apply` with an `only` body: `session_put` does not exist (C11)
and these four more: a region's key cannot sign an order (12); a report cannot touch another region's usage, nor extend or end a session that is not its item's tenant's: an own tenant's id with the session id of an EU tenant, of a Canadian one when `na` does not serve it, and of the platform address (13); a tenant that moved from `na` to `eu` by its row is refused in the region (14); a tenant switched to platform reads is refused exactly as before (15).
Where two or three guards refuse the same attack, one request proves none of them, so each layer is also called alone, one line of the table per layer: `region.session_check`, `session_touch`, `session_ended` and `session_end` by SQL with another tenant's token hash or id (cases 2 and 6: the function's `where`, the forced policy, middleware/session.ts); a forged support copy with an expiry 3 hours ahead refused at 61 minutes, and `session_touch` and a `touches` item for a support session (case 8).

## Rules
- The code wins over this brief in names and paths, the requirement stays; say each difference in the report. Track TS6B is not merged: use nothing of it. Existing code first (autobuild/RULES.md, builder rule 14).
- New lines at the end of docs/DECISIONS.md start `- TS7ES11: ` (choices this brief left open); never open that file whole (`tail -n 20`). Shared documents and lists get added lines only.
- A missing, empty or unfit variable never stops a hosted app from starting. Each new variable goes into .env.example with one sentence. No log line, error or answer holds a key, a token, a sealed value or a URL with a password. No hosted service is touched.
- A contract change follows docs/HOWTO.md "How to change a frozen contract": only the clause named here, `pnpm contract:record`, then its `- CONTRACT` line with `review: autobuild/reports/TS7ES11.review.md`.
- Tests run beside the whole suite: own tenants, own databases (`regionScratch`, `twoRegions`), moved clocks instead of sleeps, no file over 20 seconds unless this brief says so. Long output goes to `.tmp/`. Stop every server you start.
- A migration committed by an earlier step is never edited: a repair is a new file. Your own may be edited inside this step only; then rebuild the local databases (docs/HOWTO.md "Add a migration").
- The report ends with `For docs:`, `For HUMAN_TODO:`, `For THREAT_MODEL:`, each filled or `none`.

## Done when
- The checks of a step inside a batch, each once, nothing heavy beside it, output in `.tmp/`: `pnpm test:contract packages/server/test/regions packages/server/test/auth packages/server/test/request-path packages/db/test packages/server-admin/test packages/jobs/test packages/server/test/contract packages/records/test/contract packages/permissions/test/contract packages/config/test/contract packages/blocks/test/contract`, `pnpm kpi:k1 --gate` (the isolation suite, all of it), `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0. A folder of these that is named again below needs no second run. The full `pnpm verify` is owed by batch F and proven by TS7ESVF: do not run it (this stands in place of builder rule 7). The report has the line `Full verify: owed by batch F` and no line that starts `Verify:`. A failing test your change cannot touch: run its file alone, note it under `Flaky:` with both results, then run the red command once more; when it is red again, stop and report BLOCKED
- the fifteen cases pass, and each layer above; each was seen to fail with its own rule taken out (the report has the table: case, layer, rule removed, result)
- every finding of the reviews has a line in the report: repaired (test) or left (why, and where it is written down)
- `pnpm kpi:k1 --gate` with 0 leaks, the new routes, functions and tables covered (the fingerprint's own check, packages/server/test/isolation/whole.ts, finds tables of the schemas `tenant`, `platform` and `auth` only: for those of schema `region` the report names what covers them); `pnpm kpi:k2 --gate` 100 %
- `node tools/checks/frozen.mjs --reviewed` exits 0
- `pnpm test packages/db/test/regions packages/server/test/regions packages/server-admin/test/tenants packages/jobs/test` and `pnpm kpi:regions --gate --quick` exit 0
- docs/THREAT_MODEL.md: forged and replayed orders, a stolen region key, a stolen control plane key, and what the client role can do with `region.apply` (forge a copy in its own region, a support session among them, until the next round), `state_set`, `template_put`, `push_done`, `region_snapshot`, `region_pending_done` and `region_report`; copies served without a limit of age while the EU is away; a policy tightened, or a single sign-on connection switched off, in the region while the EU is away: stored, but it ends no session until the EU is back (`applied: false`, then the outbox); a person's sessions in other tenants after a password reset end within a minute, not at once; the copies of a Canadian tenant's members and sessions in the region's database in the United States; `erp.region_quiet` (3120) is a plain setting, so any SQL run as `erp_client` or `erp_admin` can set it and change what a region copies without leaving a mark, also end a session without a revocation, until the hourly round: judge whether the round is enough for an ended session, also one with an open touch, which a complete set leaves out (TS7ES03a, rule 2); each with its verdict

## Out of scope
New features; the full measures (TS7ES12).

## For the reviewer
- You did not see the work. Run the step's own test files and those your corrections touch, not the folders of the first "Done when" line, a `kpi:` command or the full `pnpm verify` (the gate runs the first two again after you, the batch's last step the third); instead `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.
- You are the security review of the whole track (docs/REQUIREMENTS.md section 12). Read two routes from end to end: an order, from the trigger through the sender and `verifyEnvelope` to `region.apply`; a request, from the cookie to the copy to the tenant's database. Then the way back: the push. Compare with the EU path for each refusal.
- Write each finding with severity, the way in, and the test that proves it. Repair what is small; say plainly what needs a step of its own.
