# TADRS06c · [after TADS, TADM] The runner of the shared cases

Brief to be corrected from TADRS04.

## Outcome

Every shared case is played for a platform from its kit alone, or listed as left out. The sample passes all of them. This step reads TADRS05b, 06b and itself as one thing (kind `integrate`): seams between them are mended here.

## Read

- `autobuild/steps/TADR-common.md`; "TADR: names that differ from the specs"; `C req Q41.1507 Q41.1513 Q41.2203`
- `PS/cases.ts`, one file of `PS/cases/`, `PS/connect.ts`, `PS/sample/`; the merged procedures `advertising.accounts.*` and the jobs `advertising.apply`, `.pause` (`grep -rn "advertising\.\(apply\|pause\)" packages/server/src/advertising`)

## Owns

- `PS/run.ts`, `PS/run/*.ts`, `PS/run.test.ts`, `PS/sample/**`, `PS/connect.ts` (repairs only)
- `PS/cases/**` only for a case TADRS04 named under `Cases to correct:`
- `PS/speaker.ts`, `PS/kit.ts` (only an optional member that turns out to be missing; `Shared types changed:` in the report)

## Interfaces and what is settled

- `runCase(kit, case, origin)`: findings, none when all is right. `describeCases(kit)`: the vitest blocks a binding's test calls with one line; it prints the list of what is left out and why (`needs`), and fails when the kit has an operation whose cases were left out.
- It drives **jobs and procedures**, never `applyChange` (not exported) nor a table by hand, except what a world begins with.
- After each case the mirror, the journal and the figures equal the simulated platform's truth: objects, status, budget, end day, spending to the last minor unit; nothing is there twice; the requests heard are the ones expected, in order where the case has one; `objectIds` equal the ids heard.
- **Leads and results** (Q41.1513): the run looks whether `packages/server/src/advertising/leads/` and `results/` exist. There: it plays them for every platform that has the operations. Not there: it prints `leads: waits for TADI`, `results: waits for TADC` and passes. The track that merges later sees the run start by itself in `pnpm test`.
- `eachStep: true` plays a fate at every request of the change, found by one run without a fate; the number of runs is printed.
- Cases that need TADS's or TADM's behaviour in the merged code and fail there: not repaired here; the case, the code and the difference go into the report for the chain session, and the step is `BLOCKED` only when a requirement of this track hangs on it.

## Done when

- `run.test.ts`: the sample of Google and of Meta plays every case of `connected`, `managed`, `attacks`, `switching-off`, `changes`, `spending`, `figures`, `errors` it has the operations for; a kit without lead forms lists them; a sample whose binding makes the raise not last, sends an id twice, or loses a page is found
- `PS/cases/live.json` is TADRS03's and not played here
- the test files together end in under two minutes, each test under 5 s; what `eachStep` costs is in the report
- `C quick PS/`, `C types`, `C needs`, `C scope TADRS06c` pass; the full verify ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Provides:`, `Left out:`, `For other tracks:`, `Plan changes needed:` (briefs from TADRS07b on that no longer match; or "none")

## Out of scope

- Random histories (TADRS07b). A case for one platform.
