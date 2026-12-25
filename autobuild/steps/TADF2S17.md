# TADF2S17 · [after TADR] Break it

Brief to be corrected from TADF2S05a. The builder of this step has seen none of the work.

## Outcome

Somebody who did not build it has tried to make Meta spend too much, reach a stranger's account or stay silent about a fault. What got through is a failing case, repaired, and kept.

## Read

- `autobuild/steps/TADF2-common.md`; `docs/DECISIONS.md`, "TADF2: names that differ from the specs"
- `node autobuild/steps/tadf2-checks.mjs req Q41.1509 Q41.1546 Q41.1547 Q41.1548 Q41.1551.1 Q41.1556.2`
- `packages/server/src/advertising/platforms/meta/`; `tools/ads/live-meta.mjs`; the names of the tests in `packages/server/test/advertising/platforms/meta/`

## Owns

- `PT/break.test.ts`, `PT/histories/*.json`
- `P/*.ts`, `tools/ads/live-meta.mjs`, `tools/ads/live/meta/*.mjs`, `packages/ads-wire-meta/src/dsa.ts`, `packages/ads-wire-meta/src/instagram.ts` (repairs)
- `packages/ads-wire-meta/test/dsa.test.ts`, `packages/ads-wire-meta/test/instagram.test.ts`, `tools/test/ads-live-meta.test.ts` (added cases)

## Settled

- Tried at least: a second cap while the first is in doubt; money spent, or taken back, while a cap waits; a count that starts anew after 14 and after 16 minutes; a launch whose first cap fails; a share that is used up while campaigns run under an old, high limit; a circle over a border from every country near Europe; a Page sold to another tenant between plan and start; two apps and one app; a lost answer at every step of every change; an ad set a person adds just before a start;
  names a person changes in the same minute; a month that turns during a cap; a currency with other digits, and one nobody knows; a managed campaign shown outside the United States, by plan, by circle, by a found place, by a start, by a higher budget, by a later end day; a pause or a cut abroad that the shared rule holds up; a key switched off in the middle of a change; the bell switched on while the inbox or the posts change their notices of the same Page.
- A finding in the core or in another track's file is written down with its case and sent to the chain session by the report; it is not repaired here.

## Done when

- **Paper, asked for by the gate word for word.** The full verify is made with the command of `TADF2-common.md`, section 3, and no other: its log is `.tmp/tadf2-verify-TADF2S17.log` and ends `TADF2-EXIT 0`. Before you hand in, `node autobuild/steps/tadf2-checks.mjs paper TADF2S17 <a copy of the report>` says `ok`. Each of these stands at the start of a line of the report, with an answer or "none": `Verify: exit 0` (alone on its line), `For the screens:`, `Rule 14:`, `Findings:`, `For other tracks:`
- at least 25 tests named `break: ...`, each saying what is tried; each finding first failed
- `node tools/kpi/ads-bindings.mjs --platform meta --only KAD26 --gate` and `--only KAD27 --gate` pass after the repairs; `T` passes
- `node autobuild/steps/tadf2-checks.mjs tests` with `break.test.ts`, `tools/test/ads-live-meta.test.ts`, `packages/ads-wire-meta/test/dsa.test.ts` and `packages/ads-wire-meta/test/instagram.test.ts` passes
- `node autobuild/steps/tadf2-checks.mjs needs`, `untouched`, `types`, `scope TADF2S17` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the full `pnpm verify` ended with exit 0

## Out of scope

- The two reviews (S18, S19).
