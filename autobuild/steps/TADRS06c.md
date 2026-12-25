# TADRS06c · [after TADS, TADM] The runner: accounts, managed accounts, attacks, switching off

Brief to be corrected from TADRS04.

## Outcome

A shared case is played for a platform from its kit alone, or listed as left out. The runner exists, and the sample passes the first four files.

## Read

- `autobuild/steps/TADR-common.md`; "TADR: names that differ from the specs"; `C req Q41.1505 Q41.1506 Q41.1509 Q41.1517 Q41.2203`
- `PS/cases.ts`, one file of `PS/cases/`, `PS/connect.ts`, `PS/sample/`; the merged procedures `advertising.accounts.*` and the jobs `advertising.apply`, `.pause` (`grep -rn "advertising\.\(apply\|pause\)" packages/server/src/advertising`)

## Owns

- `PS/run.ts`, `PS/run/*.ts`, `PS/run.test.ts`, `PS/sample/**`, `PS/connect.ts` (repairs only)
- `PS/speaker.ts`, `PS/kit.ts` (only an optional member that turns out to be missing; `Shared types changed:` in the report)

## Interfaces and what is settled

- An operation that `each` does not meet at a platform is printed; the case alone does not show it (review of TADRS01b).
- Alarms `wrong_account`: the runner counts them against the refused requests, exactly one each (the word TADRS01e gave `times`).

- `runCase(kit, case, origin)`: findings, none when all is right. `describeCases(kit)`: the vitest blocks a binding's test calls with one line; it prints the list of what is left out and why (`needs`), and fails when the kit has an operation whose cases were left out.
- It drives **jobs and procedures**, never `applyChange` (not exported) nor a table by hand, except what a world begins with.
- After each case the mirror, the journal and the figures equal the simulated platform's truth: objects, status, budget, end day, spending to the last minor unit; nothing is there twice; the requests heard are the ones expected, in order where the case has one; `objectIds` equal the ids heard.
- Cases that need TADS's or TADM's behaviour in the merged code and fail there: not repaired here; the case, the code and the difference go into the report for the chain session, and the step is `BLOCKED` only when a requirement of this track hangs on it.

## Done when

- `run.test.ts`: the sample of Google and of Meta plays every case of `connected`, `managed`, `attacks`, `switching-off` it has the operations for; a kit without an operation lists the cases; a sample whose binding sends an id twice or loses a page is found
- the test files together end in under a minute, each test under 5 s
- `C quick PS/`, `C types`, `C needs`, `C scope TADRS06c` pass; the full verify ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Provides:`, `Left out:`, `For other tracks:`

## Out of scope

- `changes`, `spending`, `figures`, `errors`, leads and results (TADRS06d). Random histories (TADRS07b). A case for one platform.
