# TADF2S13 · [after TADR] Whose account: every attack

Brief to be corrected from TADF2S05a.

## Outcome

KAD27 passes for Meta: with every attack case of S01b no request reaches another tenant's account, object, Page or lead, and nothing of another tenant is stored.

## Read

- `autobuild/steps/TADF2-common.md`; `docs/DECISIONS.md`, "TADF2: names that differ from the specs"
- `node autobuild/steps/tadf2-checks.mjs req Q41.1509 Q41.1519.1 Q41.1547 Q41.1552`
- `packages/server/test/advertising/platforms/meta/cases/{attacks.ts,attacks.json}`, `run/*.ts`, `faults.ts`; `packages/server/src/advertising/transport/{accounts,reach}.ts` (contracts)

## Owns

- `PT/attacks-run.test.ts`, `PT/ids.test.ts`, `PT/faults.ts`, `PT/run/*.ts`, `PT/cases-run/*.json`, `PT/histories/*.json`
- the file that registers this platform's faults: `tools/kpi/ads-bindings/meta*.mjs`
- `P/*.ts`, `PT/speaker/*.ts` (repairs only)
- `autobuild/kpi.json`, `docs/KPI_LOG.md`

## Settled

- Every case runs under one manager and under one sign-in where it says so. `objectIds` is compared with the ids the speaker heard, for every step of every case; each id left out in turn sends nothing.
- The faults `dsa_swapped`, `dsa_of_other_tenant` and `wrong_page_token` are planted here, by `faultyBinding` of S12.
- Datasets become known only from an answer of `listConversions` or `createConversion` for that account; `P` exports no way to note one.

## Done when

- `node tools/kpi/ads-bindings.mjs --platform meta --only KAD27 --gate` passes, and with `--plant all --gate` finds the three faults
- every id of `attacks.json` is run by a test that names it; a list that is left out fails
- the door's two looks run over every request of every case, managed and connected
- `T` passes, and `node autobuild/steps/tadf2-checks.mjs tests` with the two test files
- `node autobuild/steps/tadf2-checks.mjs needs`, `untouched`, `types`, `scope TADF2S13` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the full `pnpm verify` ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `KAD27:`, `Repairs:`

## Out of scope

- An edit of the door: none is expected; a need is `STATUS: BLOCKED`.

## Review

By an agent that did not see the work: write three attacks that no case has, run them, and add what gets through.
