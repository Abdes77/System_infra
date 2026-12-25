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
  names a person changes in the same minute; a month that turns during a cap; a currency with other digits, and one nobody knows; a managed campaign shown outside the United States, by plan, by circle, by a found place, by a start; a key switched off in the middle of a change.
- A finding in the core or in another track's file is written down with its case and sent to the chain session by the report; it is not repaired here.

## Done when

- at least 25 tests named `break: ...`, each saying what is tried; each finding first failed
- `node tools/kpi/ads-bindings.mjs --platform meta --only KAD26 --gate` and `--only KAD27 --gate` pass after the repairs; `T` passes
- `node autobuild/steps/tadf2-checks.mjs tests` with `break.test.ts`, `tools/test/ads-live-meta.test.ts`, `packages/ads-wire-meta/test/dsa.test.ts` and `packages/ads-wire-meta/test/instagram.test.ts` passes
- `node autobuild/steps/tadf2-checks.mjs needs`, `untouched`, `types`, `scope TADF2S17` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the full `pnpm verify` ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Findings:`, `For other tracks:`

## Out of scope

- The two reviews (S18, S19).
