# TADCS13a · A person who is erased, and keeping

- Mark: **after TADI** (with TADS, TADK, TADH) in `main`, merged here. **Written before that merge**: first run `node
  autobuild/steps/tadc-checks.mjs names`: it prints what TADCS01 found to differ; the merged code wins over this brief. A
  behaviour that is missing: `STATUS: BLOCKED` with the exact text, never a stand-in.
- Requirements: Q41.1719, Q41.1720. Print them: `node autobuild/steps/tadc-checks.mjs req Q41.1719 Q41.1720`

## Outcome

When a sale, a person or a lead is deleted nothing more of that person leaves, our rows no longer lead to them, it can be said
where their data went, and the sale does not get a second result for it.

## Read

- the rules and types this step needs: `node autobuild/steps/tadc-checks.mjs part 1 3 4.1 4.2 4.3 4.4 4.6 4.23 4.28 4.30 4.34`
  (of `autobuild/steps/TADC-common.md`; "section" and "default" below mean its sections and the points of its section 4)
- with `req`: Q41.1719, Q41.1720, Q41.1707 (what never takes a "no" away)
- `packages/server/src/advertising/results/{claim,look,record,people-table,looks,targets,ties,bidding,settings}.ts`
- `packages/server/src/jobs/record-jobs.ts` lines 55 to 90 (the payload of `record.deleted`); TADI's job `origins.clean`

## Owns

- `packages/server/src/advertising/results/erase.ts`
- `packages/server/src/advertising/results/keep.ts`
- `packages/server/src/advertising/jobs.ts`
- `packages/server/test/advertising/results/erase.test.ts`
- `packages/server/test/advertising/results/keep.test.ts`
- `packages/server/test/isolation-jobs/advertising-tadc.ts`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/results/attacks/`: frozen, written before the code; the specification of every later step
- `packages/server/test/advertising/results/oracle.ts`, `oracle/`, `planted.json`: frozen, the second opinion
- what "Never edited" in section 3 lists, unless "Owns" names it; in `autobuild/` only your report, `FINDINGS.md` and what
  "Owns" names

## Interfaces and what is settled

- `eraseResults(tx, { typeId, recordId })` → `{ platform, accountId, sentAt, hashes }[]`: the rows whose sale it is, and those
  `ads_result_links` names for it as person or lead; both kinds; and its `ads_result_looks`. A lead whose origin another linked
  lead still holds, and **a record linked as `other`**: only the link goes, the result stays as it is.
- **Per row** (defaults 1 and 3): `first_sent_at` set: it stands in the returned list, a correction too; `maybe_taken` set:
  `unsure`, `erased`; `sent` stays; else `skipped`, `erased`. Emptied: `person_ref`, `origin_id`, `denied_by`, the names in
  `sent_with`; `record_id` **only when the sale itself was deleted, and `sale_hash` takes its place**, also in a row erased
  earlier because of a lead; `erased_at` set; links and people rows go, and **`ads_result_denied` stays**. No correction and no
  second try from then on. Kept: platform, account, campaign, ad, `won_at`, amount, state, `counts`.
- Job `advertising.results-clean` on `record.deleted` (queue `bulk`, **feature `core`**). It may run late or twice, and before
  or after TADI's clean: the claim's second look already stops a deleted record. The audit row holds the list without a person.
- `keep.ts`, job `advertising.results-daily` (queue `bulk`, feature `core`, slices of 1,000 rows and 4 seconds), once a day per
  tenant with a settings row (`daily_at`; `daily_cursor` holds how far it is): `copyImports` (default 28); erased rows **with
  `record_id` null** 25 months after the later of `won_at` and `erased_at` (default 1; one whose sale exists stays); looks past
  `until`; people rows whose origin is gone; ties of a target that is `gone`; `tidyTargets`; and, only with the feature:
  `compareDaily`, `noteBidding` per account, `rehint`, the `consent_missing` rows young enough asked again, **and the `denied`
  ones whose `denied_by` origin says `granted` now, by `mayLeave` over all leads** (default 34), `qualified` and `won` of a sale
  together (default 23), the ids of campaign, ad group and ad copied again for 8 days.
- **Verify again once merged**: who calls `eraseOrigins`; that nothing brings a record back but a tenant restore.

- **From the review of TADCS03.** `sale_hash` is set in the same statement that empties `record_id` (the table accepts both null, and a restored
  sale could then get a second result); a test. When only a deleted lead's link goes, `person_ref` is set anew.

- **From the review of TADCS09a.** `phones` of `mayLeave` are those of the sale and of every record in `noLeads`, `others` and `personRecord`, by `addressesOf`. A record that cannot be read any more between the match and this read is not one without a number: the sale is matched again. (The daily slice asks `mayLeave` again.)
- **From the review of TADCS09a.** `putPerson`, `dropPerson`, `putDenied` and `liftDenied` are called before **any** row of an `ads_result*` table is locked or changed, `ads_result_settings` included.

## Done when

- `erase.test.ts`: the sale, the person, a lead, a second lead, each in every state and at each point of the claim; with results
  switched off; both orders with TADI's clean
- **after a person or lead was erased the sale is edited, lost, won again and scanned: no new row, no request**; a deleted sale
  brought back by a restore, also to a day before it was won and then won again by hand: none; a firm that only shared the phone
  deleted: the result goes on
- the returned list names every place that got something, a correction included, and holds no person
- `keep.test.ts`: 25 months and a day, by `won_at` and by `erased_at`; a row whose lead was erased and whose sale exists is
  still there after 26 months, and the sale lost and won again gets nothing; 5,000 rows in slices, killed between two; a day run
  twice; with the feature off imports are still copied; a "no" taken back by its origin, with and without a second lead that
  still says no
- these pass: `node autobuild/steps/tadc-checks.mjs needs tadi`, `node autobuild/steps/tadc-checks.mjs tests
  packages/server/test/advertising/results/erase.test.ts packages/server/test/advertising/results/keep.test.ts
  packages/server/test/isolation/jobs.test.ts`, `node autobuild/steps/tadc-checks.mjs attacks TADCS13a`, `node
  autobuild/steps/tadc-checks.mjs scope TADCS13a`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the report has `Rule 14:`, `Provides:`,
  `Deviations:`, and no line `Verify:`: **the full `pnpm verify` is made after you by the track session (section 1), never by
  you**

## Out of scope

- Erasing a person as a feature (T12I); corrections (TADCS13b).

## Review

By an agent that did not see the work, on Opus at high effort. After an erasure, search every table of this track for something
that leads back to the person. Then look for a path on which the erased sale is told to a platform again. Do not run the full
`pnpm verify` (section 1).
