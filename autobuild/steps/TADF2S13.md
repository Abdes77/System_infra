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
- **Figures of a campaign of B inside A's own account** (left open by TADF2S01b): the row came in the answer for A's account, so its money counts for A's account; its id is tied to no object of B, shown to nobody as B's, and the structure of A is read again (Q41.1171). A case proves each of the three.
- What the wire hands on and the core must catch (report of TADF2S01b): another account in `getAccount`, `readFigures` and `createAccount`; an ad set of another campaign in `listObjects`; a lead of another form in `listLeads`. The wire refuses another account in `readSpendByCountry` and `readDsaDefaults` itself.
- `getAccount.account_in_request_through_business` is not stopped by the door: the comparison of `fields` with `fields.json` finds it (review of TADF2S01b). Two ids of A in swapped places are `owned`'s by kind and id (board order 510), as S05a found it.
- **A Page of B in `seen`:** a reading of B's Page handed to a subscription of A's, and the other way round, sends nothing; the id of the app is ours alone and never comes from an answer or a tenant.
- **Places of a managed row, as an attack:** another country, one among many, a circle elsewhere written as US, a circle of 81 km, a found place of another country, one whose label says "United States", a start, a higher budget and a later end day of a campaign from before the rule. All through the registered binding; a gap in the shared rule is `STATUS: BLOCKED` with the case, not a repair in `P`. Nothing leaves; the connected account next to it is not touched.
- Datasets become known only from an answer of `listConversions` or `createConversion` for that account; `P` exports no way to note one.

## Done when

- **Paper, asked for by the gate word for word.** The full verify is made with the command of `TADF2-common.md`, section 3, and no other: its log is `.tmp/tadf2-verify-TADF2S13.log` and ends `TADF2-EXIT 0`. Before you hand in, `node autobuild/steps/tadf2-checks.mjs paper TADF2S13 <a copy of the report>` says `ok`. Each of these stands at the start of a line of the report, with an answer or "none": `Verify: exit 0` (alone on its line), `For the screens:`, `Rule 14:`, `KAD27:`, `Repairs:`
- `node tools/kpi/ads-bindings.mjs --platform meta --only KAD27 --gate` passes, and with `--plant all --gate` finds the three faults
- every id of `attacks.json` is run by a test that names it; a list that is left out fails
- the door's two looks run over every request of every case, managed and connected
- `T` passes, and `node autobuild/steps/tadf2-checks.mjs tests` with the two test files
- `node autobuild/steps/tadf2-checks.mjs needs`, `untouched`, `types`, `scope TADF2S13` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the full `pnpm verify` ended with exit 0

## Out of scope

- An edit of the door: none is expected; a need is `STATUS: BLOCKED`.

## Review

By an agent that did not see the work: write three attacks that no case has, run them, and add what gets through.
