# TADF2S20 · [after TADR] Repairs of both reviews

Brief to be corrected from TADF2S05a.

## Outcome

Every finding of S18 and S19 is repaired with a test that failed before, or answered with the reason why it is none.

## Read

- `autobuild/steps/TADF2-common.md`; `autobuild/reports/TADF2S18.md`, `autobuild/reports/TADF2S19.md`
- the files the findings name

## Owns

- `P/**`, `PT/**`, `packages/ads-wire-meta/src/{dsa,instagram,by-country,money,tables,accounts,objects,figures,results,manager}.ts`, `packages/ads-wire-meta/test/**`
- `packages/server/src/advertising/changes/order.ts`, `packages/server/src/advertising/changes/claim.ts`, `packages/server/src/advertising/plans/launch.ts`, `packages/server/src/advertising/plans/end-days.ts`, `packages/server/src/advertising/plans/share-used.ts`,
  `packages/server/src/advertising/changes/verdict.ts`, `packages/server/src/advertising/watch/resume.ts`,
  `packages/server/src/advertising/core/facts.ts` (only lines this track added), `packages/server/test/advertising/**`
- `tools/ads/live-meta.mjs`, `tools/ads/live/meta/*.mjs`, `tools/test/ads-live-meta.test.ts`
- `autobuild/kpi.json`, `docs/KPI_LOG.md`, `autobuild/FABLE_OWED.md`

## Settled

- The frozen cases (`PT/cases/**`) change only when a finding says that a case is wrong; then the report names it under `Cases changed:` with the clause of the spec.
- A finding in another track's code, the shared rule of the places among it: its case is written down for the chain session, not repaired, and no second check is put into `P` in its place.

## Done when

- **Paper, asked for by the gate word for word.** The full verify is made with the command of `TADF2-common.md`, section 3, and no other: its log is `.tmp/tadf2-verify-TADF2S20.log` and ends `TADF2-EXIT 0`. Before you hand in, `node autobuild/steps/tadf2-checks.mjs paper TADF2S20 <a copy of the report>` says `ok`. Each of these stands at the start of a line of the report, with an answer or "none": `Verify: exit 0` (alone on its line), `Findings:`, `Cases changed:`, `For other tracks:`
- each finding by its number: repaired (the test and that it failed before) or answered
- `node tools/kpi/ads-bindings.mjs --platform meta` with `--only KAD26 --gate`, `--only KAD27 --gate`, `--only KAD28 --gate`, `--only KAD29 --gate` pass; `T` and `pnpm test packages/ads-wire-meta` pass
- when a file of the core changed (anything of `advertising/` outside `P`): `node tools/kpi/ads-server.mjs --only KAD2 --gate` and `--only KAD3 --gate` in full, once, by the builder, with rows of this step in `docs/KPI_LOG.md` (the gate compares them: `node autobuild/steps/tadf2-checks.mjs kpis TADF2S20 --if-core KAD2 KAD3`)
- `node autobuild/steps/tadf2-checks.mjs needs`, `untouched`, `types`, `scope TADF2S20` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the full `pnpm verify` ended with exit 0

## Out of scope

- Anything no finding names.

## Review

By an agent that did not see the work. It reads this step's own diff and the two reports of S18 and S19, nothing more: is each finding repaired, and did a repair open something new? On Fable at high effort; on Opus at high effort when this step changed none of the files S18 and S19 name under "Read", or while Fable's
weekly usage is 70 % or more (then with a line in `autobuild/FABLE_OWED.md`).
