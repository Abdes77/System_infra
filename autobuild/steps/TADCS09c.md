# TADCS09c · The people table filled, and consent taken back

- Mark: **after TADI** (with TADS, TADK, TADH) in `main`, merged here. **Written before that merge**: read docs/DECISIONS.md,
  "TADC: names that differ from the spec", first; the merged code wins over this brief. A behaviour that is missing: `STATUS:
  BLOCKED` with the exact text, never a stand-in.
- Requirements: Q41.1707. Print them: `node autobuild/steps/tadc-checks.mjs req Q41.1707`

## Outcome

Every lead that has any origin is known by the hash of its address and number, a "no" is kept the moment it is said, and neither
a deletion nor a switched-off feature loses it.

## Read

- the rules and types this step needs: `node autobuild/steps/tadc-checks.mjs part 1 3 4.4 4.14 4.24 5.people-table` (of
  `autobuild/steps/TADC-common.md`; "section" and "default" below mean its sections and the points of its section 4)
- with `req`: Q41.1707
- `packages/server/src/advertising/results/{people-table,match,binding,role}.ts`
- `packages/server/src/origins/` (`originsForResults`, `setOriginConsent`, where `origin.consent.changed` is sent) and its table
- `packages/server/src/advertising/jobs.ts`; `packages/jobs/src/registry.ts` lines 160 to 260 (`onEvent`);
  `packages/server/test/isolation-jobs/README.md`

## Owns

- `packages/server/src/advertising/results/people.ts`
- `packages/server/src/advertising/results/origins.ts`
- `packages/server/src/advertising/results/consent-job.ts`
- `packages/server/src/advertising/jobs.ts`
- `packages/server/test/advertising/results/people.test.ts`
- `packages/server/test/advertising/results/consent-job.test.ts`
- `packages/server/test/isolation-jobs/advertising-tadc.ts`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/results/attacks/`: frozen, written before the code; the specification of every later step
- `packages/server/test/advertising/results/oracle.ts`, `oracle/`, `planted.json`: frozen, the second opinion
- what "Never edited" in section 3 lists, unless "Owns" names it; in `autobuild/` only your report, `FINDINGS.md` and what
  "Owns" names

## Interfaces and what is settled

- `origins.ts`: `originsOf(tx)` fills `OriginsOf` from TADI's `originsForResults`; the only file that imports TADI's folder.
  **Nothing in `packages/server/src/origins/` is changed by this track.** TADI sends `origin.consent.changed { typeId, recordId
  }` itself. The gate looks for it in `main`; if it is missing, or not sent in the transaction of the change: `STATUS: BLOCKED`,
  with the case.
- `people.ts`, `fillPeople(env, untilMs)`: from the **oldest** origin of any source on, by id (default 24) with an overlap of
  one hour, in slices of 4 seconds, until it has reached now; then `people_done`. For each lead: read it through the bound
  reader, write its hashes; one of its origins says `denied`: `putDenied` for each address and number. A changed lead in the
  feed that has any origin is written anew, also when it had no row; a deleted one loses its rows in `ads_result_people`,
  **never** those in `ads_result_denied`. `compareDaily`: at most 1,000 leads, oldest `seen_at` first.
- Job `advertising.results-consent` (queue `automation`, **feature `core`**: default 14) on the event: no row in
  `ads_result_settings`: nothing. Else read the lead and its origins; each origin with `denied`: `putDenied` with its id; each
  with `granted`: `liftDenied(originId)`; `unknown` changes nothing. A lead that is gone or unreadable: nothing is lifted.
- The cursor moves in the transaction of the rows it stands for; two runs at once are harmless.
- No hash in a log line, alarm, payload or event. The job's case for tenants B and C goes into
  `packages/server/test/isolation-jobs/advertising-tadc.ts`.
- **Verify again once merged**: names and columns of the origins; whether `onEvent` gets the event with the ids of the record.

## Done when

- `people.test.ts`: 3,000 origins over several slices with a kill between them; an address added later; a changed phone; a lead
  with only a website origin that says no; two runs at once
- `consent-job.test.ts`: `denied` through `recordOrigin` and through `setOriginConsent`, then the lead deleted and
  `origins.clean` run first: the "no" stands; `granted` by the same origin lifts it, by another one does not; the feature off; a
  tenant that never had the feature gets no row
- the job of tenant A with an id of tenant B does nothing
- these pass: `node autobuild/steps/tadc-checks.mjs needs tadi consent-event`, `node autobuild/steps/tadc-checks.mjs tests
  packages/server/test/advertising/results/people.test.ts packages/server/test/advertising/results/consent-job.test.ts`, `pnpm
  kpi:k1 --gate`, `node autobuild/steps/tadc-checks.mjs attacks TADCS09c`, `node autobuild/steps/tadc-checks.mjs scope TADCS09c`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; last, `node autobuild/steps/tadc-checks.mjs
  save TADCS09c` ends with exit 0 (the full `pnpm verify`) and the report has its line `Verify: exit 0 in <s> s`; the report
  also has `Rule 14:`, `Provides:`, `Deviations:`

## Out of scope

- Sales and rows (TADCS09d). The daily call of `compareDaily` (TADCS13a).

## Review

By an agent that did not see the work, on Opus at high effort. Find an order of events (deletion, consent, feature off and on, a
restore) after which the "no" is not in the table when a sale of that person is judged. Do not run the full `pnpm verify`
(section 1).
