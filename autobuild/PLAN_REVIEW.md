# Plan review of track T15U

Three critics read the first plan (15 steps): A completeness and architecture, B step design, C cost and time. The steps
were renumbered: old 01 to 08 kept their number, old 09 is now 09 and 10, old 10 to 15 are now 11 to 16. The step ids
below are the new ones. None of the 45 findings is rejected; where the correction differs from the critic's words, the line says so.

| Finding | Weight | Result |
| --- | --- | --- |
| A1 | MUST | Applied. The write is `setTaxTransactionRef` in the already listed `post.ts`; T15US10 and T15US07's helper file do not import `@erp/records/system`, so no new frozen change. The retry job does not import it either: T15US08 changes only the sentence in permissions.md 6.2. |
| A2 | MUST | Applied in T15US10: feature `invoicing.core`, `{ again }` from 5 minutes to 6 hours by the event's age. Added: it fails for good after 10 days, because outbox rows are kept 14. Tests: 9 hours of outage, the switch-off. |
| A3 | MUST | Applied: `principal_kind`, `principal_user_id`, `principal_role_id` in 1541 (T15US01), `principalOf` and a new rights check at the retry (T15US08), the role in T15US07, 11 and 12. |
| A4 | MUST | Applied in T15US07 point 6; the waiting answer returns `version`. |
| A5 | MUST | Applied in T15US07 point 1, with a test that counts zero calls. |
| A6 | MUST | Applied in T15US07 point 2: both hashes from system reads, computed and autoNumber fields left out. |
| A7 | MUST | Applied in T15US06 point 4: `tax_facts_hidden`, the same for an empty and a filled value. |
| A8 | MUST | Applied in T15US09 point 1, with a test on the older template. |
| A9 | MUST | Applied in T15US02 (`creditLine` rule 1) and T15US09's tests. |
| A10 | SHOULD | Applied in T15US06 point 3 (`shipToOf`), used again by T15US07 for the copy at posting. |
| A11 | SHOULD | Applied in T15US08; `nextDueWait` takes the companies to skip (T15US03). Departure from Q15.134 recorded by the step. |
| A12 | SHOULD | Applied. Different in the order of locks: document first, then wait, everywhere, because the posting transaction locks the document first and the reverse order could deadlock. |
| A13 | SHOULD | Applied: `failed` with `command_used` in T15US08; the manifest comment in T15US01. |
| A14 | SHOULD | Applied: `UsTaxRow.key` (T15US02), used in T15US07; T15US11 removes old rows and line columns; drafts moved between companies tested in both. |
| A15 | SHOULD | Applied in T15US09 point 2: the credit-note branch comes before the engine's first check. |
| B1 | MUST | Applied: `vatNumber` and `vatValid` in T15US02, filled in T15US06, both cases tested. |
| B2 | MUST | Applied: table of codes in T15US02. |
| B3 | MUST | Applied: the mapping, and "met for every provider line", in T15US02. |
| B4 | MUST | Applied: a clone of the `us` pack through `usePackRegistryForTests` in T15US06's `support.ts`. |
| B5 | MUST | Applied: `side_by_side` removed; the `why` of T15US02 allows work ahead in a second worktree. |
| B6 | SHOULD | Applied by B5: no pairs are left. |
| B7 | MUST | Applied: T15US11 writes the line in its report, the orchestrator adds it (PLAN_NOTES.md). The same for UI_DEFERRED in T15US16. |
| B8 | SHOULD | Applied: no brief names the file; PLAN_NOTES.md lists the steps. |
| B9 | MUST | Applied: `waits_for` tests every fact the briefs name; `t15u-checks.mjs waits <id>` runs it. |
| B10 | SHOULD | Applied: the waiting rule in PLAN_NOTES.md. |
| B11 | SHOULD | Applied: T15US09 (credit notes) depends on T15US07; T15US10 (transactions) on T15US09, because a reversal needs posted credit notes. |
| B12 | SHOULD | Applied in T15US03: values for 0, 1, 2, 6 and 7, the 48th attempt stored as 48, the sum pinned. |
| B13 | SHOULD | Applied: T15US05 uses T15D's system write; the `postInvoice` case is in T15US07. |
| B14 | SHOULD | Applied: named folders in T15US05 and T15US08. |
| B15 | SHOULD | Applied: K1 read on the merged base before T15US12 and reported for the keeper of main; the acceptance has a path for a time-out. Not made a wait of T15US15, because that path removes the block. |
| C1 | MUST | Applied: K1 has its own check in T14K's form, with `time-only`. |
| C2 | SHOULD | Applied: `K1 seconds:` in the reports of T15US04, 08, 10, 12, 13 and 14, checked by the gate; setup shared per file; pruned database for the reading of T15US12. |
| C3 | MUST | Applied: T15US05 runs `test:contract:indexed` with three folders as a check of its own; the same files without the index run in `beside`. |
| C4 | MUST | Applied: T15US08 runs `test:contract` for packages/permissions/test/contract only. |
| C5 | MUST | Applied: T15US04 on opus, high. |
| C6 | MUST | Applied: T15US11 on opus, high. |
| C7 | MUST | Applied: review of T15US16 on opus, high. |
| C8 | MUST | Applied: the rounding rules and the shape of what is already credited are in T15US02. |
| C9 | MUST | Applied: the reviewer of T15US13 reads only commits found by `--grep='^T15US'`, against the report's `Files:`. |
| C10 | SHOULD | Applied: K2 as a check of its own, with `time-only`. |
| C11 | SHOULD | Applied: `beside` runs typecheck, lint and check in one lane beside the step's tests. T15US16 (documents) keeps lint and check alone. |
| C12 | SHOULD | Applied: job isolation and the matrix run only in K1 and K2; KU1 and KI2 come from one run. The builder's own full `pnpm verify` still holds every test, as CHAIN_C.md difference 8 asks. |
| C13 | SHOULD | Applied, see B5. |
| C14 | SHOULD | Applied: the outline in SPEC.md points to plan.json. |
| C15 | SHOULD | Applied: T15US02, 05, 06 and 09 are not in the list for Fable, nor are 10, 11 and 14. |

## Steps split off on 23 December 2026: why each is not filler

- **T15US04a** (money rules): T15US06 computes every provider invoice with `providerAmounts`, `balanceProblem` and `shipToOf`, T15US07 reads row keys back with `jurisdictionKeys`, T15US09 computes every credit note with `creditProviderInvoice`. Those briefs no longer hold the rules.
- **T15US04b** (run over due waits): the job of T15US08 is `runDueWaits` with an attempt; the order, limits and `skipWaits` left that brief.
- **T15US04c** (provider transactions): the job of T15US10 is `followTransaction` between a read and a write; the calls, failures and delays left that brief.

## Warnings of the validator that stay

- "the last step should be kind accept": the documents come after the acceptance because they quote its readings; the task asks for this order.
- "T15US04a: brief is over 140 lines": the brief must leave no money decision open, so its rules and worked figures are written out; the code is four small pure files.
- "milestone M1 has 7 steps but no integrate step": its parts first meet in the engine (T15US06); there is nothing to walk through before.
- "milestone M2 has 7 steps but no integrate step": T15US14 is the walk through the whole track, after the isolation cases and hardening, so it runs on the final code.
- "T15US04b: 10 Done when items": they are cases of one loop in one small file; splitting them would put one function in two steps.
