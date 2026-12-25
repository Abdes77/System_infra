# TADRS06d · [after TADS, TADM] The runner: a running plan, spending, figures, errors, leads, results

Brief to be corrected from TADRS04.

## Outcome

The rest of the shared cases is played, with a fate at every request, and the frame is one whole: this step reads TADRS05b, 06b, 06c and itself together (kind `integrate`) and mends the seams.

## Read

- `autobuild/steps/TADR-common.md`; "TADR: names that differ from the specs"; `C req Q41.1507 Q41.1508 Q41.1510 Q41.1513 Q41.2203`
- `PS/run.ts`, `PS/run/`, `PS/connect.ts`, `P/{index,places-guard}.ts`; `PS/cases/{changes,spending,figures,errors,caps}.json`, one file of `PS/cases/leads/` and `PS/cases/results/`; the reports of TADRS05b, 06b, 06c: only `Provides:`, `For other tracks:`, `Shared types changed:`

## Owns

- `PS/run.ts`, `PS/run/*.ts`, `PS/run-changes.test.ts`, `PS/run.test.ts`, `PS/sample/**`, `PS/connect.ts`, `PS/look.ts`, `P/index.ts`, `P/places-guard.ts` (seams only, each named in the report)

## Interfaces and what is settled

- Two rules that today stand only as comments in `PS/cases.ts` are built here: `mayMiss`, and that a result which ends `sent` was counted (review of TADRS01e).

- `eachStep: true` plays a fate at every request of the change, found by one run without a fate; the number of runs is printed.
- **Leads and results** (Q41.1513): the run looks whether `packages/server/src/advertising/leads/` and `results/` exist. There: it plays them for every platform that has the operations. Not there: it prints `leads: waits for TADI`, `results: waits for TADC` and passes. The track that merges later sees the run start by itself in `pnpm test`.
- **Not confirmed, see TADRS02g:** the cases of an account's cap, `caps.json`, are played as the others; the limit heard is compared as the confirmed text says.
- Money is compared to the last minor unit: what is booked against the customer is the figures' amount, never the fee or the tax on top.
- A raise is the last request of its change in every case, also after each fate.
- A case that fails in the merged code of TADS or TADM: not repaired here; the case, the code and the difference go into the report for the chain session.

## Done when

- `run-changes.test.ts`: the sample of Google and of Meta plays every case of `changes`, `spending`, `caps`, `figures`, `errors` it has the operations for; a kit without lead forms lists them; a sample whose binding makes the raise not last, or loses a page of figures, is found
- both lines of Q41.1513 are printed as they apply
- `PS/cases/live.json` is TADRS03's and not played here
- all test files of `PS/` together end in under two minutes, each test under 5 s; what `eachStep` costs is in the report
- `C quick PS/`, `C types`, `C needs`, `C scope TADRS06d` pass; the full verify ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Provides:`, `Left out:`, `For other tracks:`, `Seams:`, `Plan changes needed:` (briefs from TADRS07b on that no longer match; or "none")

## Out of scope

- Random histories (TADRS07b). A case for one platform.
