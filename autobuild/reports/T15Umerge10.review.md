APPROVED

# T15U: independent review of the merge of main 0a1f28e748 (`04b01a9ecd`) and of the two repairs (`4093c417cb`)

No MUST. One SHOULD, two notes. No code was changed by this review.

## MUST

None.

## SHOULD

1. `tools/checks/personal-tables.mjs:98` (`ACCESS_CODE`) does not list `packages/server/src/invoicing/`. The comment there asks for every folder that decides what a caller gets or copies record data, and `finance` and `intake` were added when a merge brought them. The invoicing folder reads as the system (`post.ts`, `recalc.ts`) and decides who may post and which figures are shown.
   Consequence: a later import of personal code there would not be found. Nothing is wrong today: the folder imports none, and the check is green.
   Repair: `'invoicing'` in the list, and in the test's own list (`tools/checks/test/personal-tables.test.ts:576`, "in the workspace a listed place that is gone fails"). It can go with T15US15.

## Notes, nothing to do in this merge

- **For T12I (erasure of a person).** `forgetPersonalIn` deletes only the `personal_*` rows, and its docs say so. Nothing is owed by this track now:
  - `tenant.invoicing_tax_waits` (1541, 1544) holds the user id of the person who asked (`principal_user_id`), no name. The retry asks the membership anew, so an open wait of somebody who left ends as `not_allowed` (`packages/server/src/jobs/invoicing-tax-retry.ts`, `principalNow`), also one that a restore brought back.
  - `tenant.tax_provider_accounts` (1542, 1543) holds a user id in `updated_by`.
  - The audit rows of this track hold user ids as every audit row does; `hiddenFromTenant` hides none of them, and the count of `invoicing.document.tax_quote` for Settings, Usage does not go through that predicate.
  - When T12I marks its tables with `person` (Q12.104), it has to decide on these two. The app roles hold no DELETE on the waits.
- **An old record line was rewritten.** The line of `docs/contracts/permissions.md` at `04e986f2…` (docs/DECISIONS.md:19155) was a merge line and is a change record now. `frozen.mjs` allows a hash as a merge parent once, and main's line 18698 names `60e3fab8…` too. Both parents stand in the reason, the review it names covers that file, and the same was done before (`ec89630e…`, line 19106). Accepted.

## What was checked, and how

**The merge**
- By script, over every file of either side: 419 files changed by ours, 678 by main, 32 by both. Each file only one side changed is byte for byte that side's.
- In the 32, no line a side added is missing, except lines the resolution had to join: the counts of `tenant-tables.test.ts`, the title in `contract.test.ts`, commas, the two manifest hashes, the head of the test baseline, and the record line above.
- `--remerge-diff` of the code files read whole. Feature keys, features and the contract test have the same order (four `personal.*`, then `invoicing.core`, `finance.tax_provider`). Both plan lists of the tests leave all six out.
- Table counts: 66 of main and our three are 69 `restore`; `guard` is eight with `invoicing_payments`.
- Migrations: 299 files; main's `4700` and `4701` meet none of 1540 to 1544.
- `exceptions.json`, the job registrations and accounts (`personal.sweep` is `records`, `invoicing.tax_retry` is `waits`), the isolation world, the client role's list and the export's columns hold both sides.
- Main's cut of a restore's audit row and of the archive touches names with `personal` only, so no table, event or audit row of this track is lost there.

**`runJobsUntilIdle`** now fetches up to 20 times a pass. The callers of this track assert outcomes and counts of jobs, not passes; `recalc.test.ts` gives `maxPasses: 60`, which only became roomier. No gated job depends on the old single fetch.

**The contracts, word by word**
- The diff of the merge against each side equals the other side's own diff against the base, for both files.
- `permissions.md`: main's 5.10; ours 3.12, half a sentence of 5.9, 6.1 and 6.2. `configuration.md`: main's 5.14 and our bullet of 5.13. No clause number is used twice.
- The hashes on disk are those of the manifest and of the last record lines; the parents of both merge lines are the hashes of the two sides.
- `node tools/checks/frozen.mjs --reviewed`: ok, 54 files.

**The walk's last case**
- It is as strict as before: per person, asked minus given back, and exactly `finance: 2`. A name that cannot be read, a third person or a place given back too often would each show in the result.
- The key names are those of `tax-quotes.ts` (`tax-post-asked-of:`, `tax-post-given-back-of:`).

**`too_many_taxed_lines`**
- `us-tax/plan.ts:207` counts only lines the provider is asked about, against `TAX_MAX_LINES` (100). `compute.ts:472`, `post.ts:847` and `tax-provider-engine.ts:137` mean `MAX_LINES` (1,000) and keep `too_many_lines`. A document over 1,000 gets only the second, since its lines are not read then.
- Both texts are right in `en.json` and `ar-XB.json`. The assistant's rules and texts and the comments of the API contract name neither code nor limit, so nothing is stale there. `docs/ARCHITECTURE.md` names 100 for the adapter, which is right; its other `too_many_lines` is the ledger's own.
- The one place still wrong is the draft `autobuild/wip/T15U/T15US16-draft.patch` (line 185); the merger's report already hands that to T15US16.

**Run here:** `rules/plan.test.ts` (25 passed), the catalog cases of `packages/runtime/test/invoicing/invoicing.test.tsx` (6 passed), `personal-tables.mjs` (ok), `frozen.mjs --reviewed` (ok). The walk and the other suites were not run here; the merger's results for them are taken from the report, and GitHub's run on `4093c417cb` decides.

## Frozen files approved

- `docs/contracts/permissions.md` (`b8e6020002313964404cb30208a4fd4ed164dc6e88bfac3c63ca13038fae3999`)
- `docs/contracts/configuration.md` (`b32559787bf711a4e523deeaead158b2a0cc9e246782e71d61dcc7d08b0e7f12`)

No file under `packages/*/test/contract/` was changed by the resolution or by the repairs.
