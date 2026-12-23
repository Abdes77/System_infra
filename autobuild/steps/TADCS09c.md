# TADCS09c · The people table filled, and consent taken back

- Mark: **after TADI** (with TADS, TADK, TADH) in `main`, merged here. It may be built beside TADCS08; they own no file in
  common but `docs/DECISIONS.md`. **Written before that merge**: first run `node autobuild/steps/tadc-checks.mjs names`: it
  prints what TADCS01 found to differ; the merged code wins over this brief. A behaviour that is missing: `STATUS: BLOCKED` with
  the exact text, never a stand-in.
- Requirements: Q41.1707. Print them: `node autobuild/steps/tadc-checks.mjs req Q41.1707`

## Outcome

Every lead that has any origin is known by the hash of its address and number, a "no" is kept the moment it is said, and neither
a deletion nor a switched-off feature loses it.

## Read

- the rules and types this step needs: `node autobuild/steps/tadc-checks.mjs part 1 3 4.4 4.5 4.14 4.24 4.30 4.33
  5.people-table` (of `autobuild/steps/TADC-common.md`; "section" and "default" below mean its sections and the points of its
  section 4)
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
  `adGroupUnknown`: the origin's `external_ids` name an ad group and our id is null. **Nothing in `packages/server/src/origins/`
  is changed by this track.** TADI sends `origin.consent.changed { typeId, recordId }` itself. The gate looks for it in `main`;
  if it is missing, or not sent in the transaction of the change: `STATUS: BLOCKED`, with the case.
- `people.ts`, `fillPeople(env, untilMs)`: from the **oldest** origin of any source on, by id (default 24) with an overlap of
  one hour, in slices of 4 seconds, until it has reached now; then `people_done`. A null cursor begins at the oldest again: that
  is how a gap (default 5) and a new lead type (35) are filled, and rows no longer true go by `compareDaily`. For each **record
  of a bound type (lead, person, sale: default 30)** that has an origin: read it through the bound reader, write its hashes; one
  of its origins says `denied`: `putDenied` for each address and number. A changed lead in the feed that has any origin is
  written anew, also when it had no row; a deleted one loses its rows in `ads_result_people`, **never** those in
  `ads_result_denied`. `compareDaily`: at most 1,000 leads, oldest `seen_at` first.
- Job `advertising.results-consent` (queue `automation`, **feature `core`**: default 14) on the event: no row in
  `ads_result_settings`: nothing. Else find binding and role itself (`roleFor` with the lead shape). **No role that fits: `{
  again: { afterSeconds: 3600 } }` and alarm `results_unbound`, never done**; with one, "not found" means the record is gone. A
  type that is not bound: nothing to do (the gap default 30 names). Read the record and its origins; each origin with `denied`:
  `putDenied` with its id; each with `granted`: `liftDenied(originId)`; `unknown` changes nothing. A record that is gone:
  nothing is lifted.
- The cursor moves in the transaction of the rows it stands for; two runs at once are harmless.
- No hash in a log line, alarm, payload or event. The job's case for tenants B and C goes into
  `packages/server/test/isolation-jobs/advertising-tadc.ts`.
- **Verify again once merged**: names and columns of the origins; whether `onEvent` gets the event with the ids of the record.

- **From the review of TADCS06.** `resultReader` trusts the binding it is given: call `bindingFits` and `roleFits` on the same published
  configuration before a reader is built, and pass the store of the bound role from `principalOf`.

- **From the review of TADCS09a.** Keys come by `personKeys(addressesOf(…))`; `seenAt` is the instant before the record was read.
- **From the review of TADCS09a.** `originsOf` exists over a `TenantDb` (for `personAround`, a short read of its own for each call) and over a transaction (for the claim).
- **From the review of TADCS09a.** `putPerson`, `dropPerson`, `putDenied` and `liftDenied` are called before **any** row of an `ads_result*` table is locked or changed, `ads_result_settings` included.

## Done when

- `people.test.ts`: 3,000 origins over several slices with a kill between them; an address added later; a changed phone; a lead
  with only a website origin that says no; two runs at once; the cursor emptied by a gap: a lead that got an address meanwhile
  is there
- `consent-job.test.ts`: `denied` through `recordOrigin` and through `setOriginConsent`, then the lead deleted and
  `origins.clean` run first: the "no" stands; `granted` by the same origin lifts it, by another one does not; the feature off; a
  tenant that never had the feature gets no row; **no role fits for three hours: asked again, then the "no" stands**; a "no" on
  the person record; a type that is not bound
- the job of tenant A with an id of tenant B does nothing
- these pass: `node autobuild/steps/tadc-checks.mjs needs tadi consent-event`, `node autobuild/steps/tadc-checks.mjs tests
  packages/server/test/advertising/results/people.test.ts packages/server/test/advertising/results/consent-job.test.ts
  packages/server/test/isolation/jobs.test.ts`, `node autobuild/steps/tadc-checks.mjs attacks TADCS09c`, `node
  autobuild/steps/tadc-checks.mjs scope TADCS09c`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the report has `Rule 14:`, `Provides:`,
  `Deviations:`, and no line `Verify:`: **the full `pnpm verify` is made after you by the track session (section 1), never by
  you**

## Out of scope

- Sales and rows (TADCS09d). The daily call of `compareDaily` (TADCS13a).

## Review

By an agent that did not see the work, on Opus at high effort. Find an order of events (deletion, consent, feature off and on, a
restore) after which the "no" is not in the table when a sale of that person is judged. Do not run the full `pnpm verify`
(section 1).
