VERDICT: APPROVED

Merge 8ba608aeb (0b64755ca with main 5067f0a71, base c235e15c7), 3c83717ae and 37a2086c5. Nothing of either side is lost or doubled, no check is weaker, no limit moved. No change to the merge is needed. F1 to F3 are work for later steps and texts.

## How the join was judged
- **Blobs compared by script** (all paths of base, both sides, 37a2086c5): every path that one side changed is that side's blob, except `feature-keys.ts` (+`invoicing.core`, needed), the hand-back (new) and `autobuild/kpi.json`. The track had changed kpi.json (K1 4,358 cases); the merge has main's. That is the rule (`autobuild/CHAIN.md` line 95), and git reported no conflict, so it was done by hand; T15IS10 measures K1 again.
- **33 paths changed by both**: per line, ours + main's - base = result, except the counts and titles of `contract.test.ts` and `tenant-tables.test.ts`, the JSON commas, the heading of OPEN_QUESTIONS and the new DECISIONS line. No JSON key twice in the three catalogs, `client-role.extras.json` or `contract-frozen.json`.
- **Counts:** 66 restore, 72 keep (67 in that case), 9 transient, 8 guard follow from both sides. `KEYS` and `FEATURES` hold the same 108 keys in the same order.
- **Isolation and permissions:** both `index.ts` of contract and procedures, the job list, `VERSIONED` and the export columns have both sides. Main's `field.filled` hides a card for the system fields of an invoice by the registry. The invoicing rows are as in the track; main's rows for intake and finance are whole.
- **Migrations:** ours 1520, 1521; main's 1517, 1518, 3744, 4000 to 4006, 4030 to 4034; none twice. 1519 and 1522 to 1529 are used on no fetched remote branch, so 1522 is free.
- **Frozen files:** only the track changed any since the base (`permissions.md`, `tenancy.md`, `system-importers` list and test). `frozen.mjs`: 54 files match. 525 CONTRACT lines before and after. No new record is needed.
- Not run by me: tests, typecheck, lint, verify. The test results in the hand-back are the author's.

## Findings
- **F1, medium, not of this commit; belongs to T15IS17.** A deletion by staff loses the rows of `tenant.invoicing_payments` (`retained.ts:45` is an empty list), and adding the list entry alone is not enough:
  (a) phase `retain` runs once, before `documents`. When the closing look fails, only `documents` is written anew (`delete.ts:1324-1325`), so payments written since are missing.
  (b) A payment that commits after the payments were read and before its invoice is read is not noticed: the invoice is kept with its new version, the sums agree, the row is lost.
  (c) `retain` counts years from the end of the month (`delete.ts:1130`), not by `counted_from`.
  (d) A second writing needs its own file name (`delete.ts:1126` has no pass); a finished file of the same key ends in `RetainedMismatchError`.
  The brief forbids the changes this takes; corrections 5, 7 and 8 below.
- **F2, low.** `docs/OPEN_QUESTIONS.md:248`: "ask one [accountant or lawyer] before the first invoice abroad" is overtaken for the lawyer by the owner's word of 26 December (`docs/DECISIONS.md:15704`). New end: "was not checked with an accountant; ask one before the first invoice abroad. For the law, the owner decides on a written suggestion."
- **F3, low.** The intake does not list a field of type `legalEntity` (`packages/server/src/intake/targets.ts:44`, null), though the merged `TargetField` has the type and `legal_entity_id` is required on an invoice. A plan for invoices therefore does not say that the company is missing. Harmless while nothing writes records (point 4); for the track that builds the import.

## Point 1: writes after an account is closed
**Stopped; no loop, no posted document lost.**
- **Jobs:** the runner reads the status anew for each job and skips a closed tenant before `account` is asked (`packages/jobs/src/run.ts:321`), so `account: 'records'` of `invoicing.recalc` changes nothing. The job also never touches a document that is not a draft (`recalc.ts:224`).
- **Requests** (posting, credit, later payments): a closed tenant is NOT_FOUND (`middleware/host.ts:97`); a process may believe its cache for 30 s (`middleware/runtime.ts:14`).
- **What is still under way:** `closeTenantUnless` takes the hosting lock whole, waits for open writes, and compares inside that transaction. Later writes are refused by the database (migration 1136).
- **No loop:** three passes at most (`documents.ts:69`), then `failed` `documents_incomplete` with nothing removed and the closing undone. That needs a write in each pass, which the first two points exclude after 30 s and the jobs under way.
- **Every change is seen:** posted rows are written only by `store/documents.ts` (version + 1, lines 228 and 562); a credit raises the credited invoice; formula jobs leave posted rows alone (`store/computed.ts:695`); the guards of 1510 refuse a delete and any change of lines. The sum of versions can only rise.
- Payments: F1. Every payment and void will raise the invoice's version, but that is not sufficient, see F1 (b).

## Point 2: C15I-1
**"Still open" is right.** No `OWNER (26 December 2026)` line names it; the rule "make them settings" covers parts 47 to 57 only, and "C15-1, C15T-1, C53-7: the suggested bookkeeping rules" is not about language. The default is built (`documentLanguage`, `compute.ts:151`). Two things remain: F2, and by COORDINATION section 9 (order 988) the question goes on the board as `QUESTION FOR THE OWNER: ...`; I could not see whether it is there.

## Point 3: `swap.test.ts`
**The cause fits the code, but is incomplete; it stays a likely cause, as nobody saw the page layout of the red run.** `storeFirstLast` (line 1273) writes ten versions in one transaction (`onTenant`), so none is reclaimed; they stay in front when the early page has room. What the author misses is why the third case fails: each case ends by updating the second invoice (`finally`, line 1375 on), which can move that one to a later page. A new version can also go to any earlier page with room. The two other reds follow: the helper runs outside the `try` (line 1357), so its throw leaves the run open. `autobuild/FINDINGS.md` has six lines naming the file, none for this. Line to add:
`- 2026-12-29 (track T15I, merge 8; OPEN, low, a test that is red now and then; main's file): packages/server-admin/test/restore/swap.test.ts, "V: an invoice paid by a transaction that locks a second one while the swap waits refuses the swap, no invoice lost or rewound": "the first invoice is still stored before the second one"; red once in the group restore, lifecycle, export-delete, then green twice alone and once in the group. Likely cause, from the code: storeFirstLast rewrites the first invoice ten times and expects it behind the second; both rows lie where the shared rt_invoice has room, and the cases before move the second one back. Its throw is outside the try, so the run stays open and the next cases fail with run_open. Repair: in the same transaction, rewrite until the row is behind (a high bound such as 1,000), and call it inside the try.`

## Point 4: the intake and invoices
**No.** In this merge the intake only collects, stages and plans: no code of `packages/server/src/intake`, its procedures or jobs calls the record store to write, and nothing inserts into `tenant.intake_writes`; `settle.ts` only reads versions and writes links. When an import comes, the store holds the rules: tax rows are no target (`targets.ts:71`) and refused (`system-fields.ts:50`), system fields are not writable and are dropped, lines need a draft parent, posted documents are refused by store and guards. It could then make drafts, never a posted invoice.

## Point 5: brief corrections (14)
No mismatch in T15IS10, 12, 13 and 15 or their plan entries; every path in every `protect` list exists.
1. **T15IS16:16.** Old: "`main` is merged here again **only** if T15D is in it by then or it holds something this track needs; otherwise the merge happens at closing." New: "T15D came with merge 8 (`main` 5067f0a71). `main` is merged here again **only** if it holds something more this track needs; otherwise the line names 5067f0a71 and the next merge happens at closing." Why: the condition is met.
2. **T15IS16b:17.** Old: "`READ.line` and `COPIED.line` of `post.ts` and `NEEDED.line` of `calculate.ts` name it (T15IS09 may have added the copy)". New: "`READ.line` of `post.ts` and `NEEDED.line` of `calculate.ts` name it; `COPIED.line` of `post.ts` does already (T15IS09)". Why: `post.ts:1160`.
3. **T15IS17:23.** Old: "**S5a is in the tree** (kind `documentfiles` in ... `lifecycle`):" New: "**S5a is in the tree since merge 8** (`lifecycle/documents.ts`, migrations platform 1517 and tenant 1518):".
4. **T15IS17:24.** Old: "that lists every kind the check has by then plus this one". New: "that drops and adds `retained_archives_kind_check` as 1517 does, with `audit`, `documents`, `documentfiles` and `payments`". Why: `checks retention` looks for that name.
5. **T15IS17:25.** Old: "The rows written are compared with the rows in the table before the first removal, as S5a does for documents; a payment recorded between the pass and that moment is in the kept files." New: the same, then "Phase `retain` runs once and before `documents`: a new pass must write the payments anew too, under a name with its pass. Compare the number of payments and of voided ones in the transaction of `endWritesOnceKept`; the invoice's version alone does not show a payment that came between the two readings. `retain` in `delete.ts` sets the expiry from the month today." Why: F1.
6. **T15IS17:27.** Delete the paragraph "**S5a is not in the tree:** build nothing of this. ... `checks retention` turns red then." Why: it cannot apply; `checks retention` is red now for the payments.
7. **T15IS17:30.** Old: "belong to others: the payments' count goes in where S5a compares its own, nothing else there changes." New: "belong to others: only what the payments need changes there (their count where S5a compares its own, their new writing in a new pass, their expiry); the documents' own path stays as it is."
8. **T15IS17:57.** Old: "`packages/server-admin/src/lifecycle/retained.ts` and one platform migration (point 4 only, with S5a in the tree)". New: "`packages/server-admin/src/lifecycle/{retained,delete,documents}.ts` and platform migration 1522 (point 4 only)".
9. **T15IS17:28.** Old: "only when T15D's S5a is in `main`** and released on every server." New: "only when T15D's S5a is in `main`** (it is, since 5067f0a71) and released on every server (not yet shown)." The `Deploy:` label stays word for word: gates of T15IS17 and 19 look for it.
10. **T15IS17:21.** Add: "and the sentence 'No procedure posts a document yet' under 'Posted documents (track T15D)' is corrected". Why: `docs/THREAT_MODEL.md:1739` is untrue since T15IS06, and no step names it (T15IS20 has only ARCHITECTURE).
11. **T15IS18:5 and :9, and its title in plan.json.** Old: "The two migrations of the track", "with the two file names", "migrations 1520 and 1521". New: "The three migrations", "with the three file names", "migrations 1520, 1521 and 1522". Why: T15IS17 now makes 1522, and the rehearsal holds back every added file, platform too. (`k4` of `t15i-checks.mjs` asks for 1520 and 1521 only.)
12. **T15IS19:25 and :60.** Old: "1520 and 1521 applied under load"; "and 1522 when T15IS17 made it". New: "1520, 1521 and 1522 applied under load"; "and 1522".
13. **T15IS20:8.** Old: "the payments by this track (T15IS17 point 4, built or waiting: say which)". New: "the payments by this track (T15IS17 point 4, folder `retained/<tenant>/payments/`; name it also in the RUNBOOK's 'Posted documents of a deleted tenant')".
14. **T15IS20:11.** Add: "'Keep a table after deletion' says `RETAINED_ON_DELETION` is 'empty today' and names the kinds of 1517: correct both." Why: `docs/HOWTO.md:3150-3153`.
Beside the briefs, `autobuild/steps/NEEDS.md`: line 12 "not yet" is now "yes, since merge 8"; line 29 names `dc560ea14` and `3e9fce74e`, now 5067f0a71 for both. The drafts of T15IS10, 13 and 16b no longer apply plainly (`git apply --check`); 12, 15, 16 and 17 do.

Open: F1, payments at a deletion, for T15IS17 with corrections 5, 7 and 8; until then no account with payments is deleted by hand
Open: F2, one sentence in docs/OPEN_QUESTIONS.md, and C15I-1 on the board as a question for the owner
Open: F3, the intake does not name a missing company of an invoice; for the track that builds the import
Open: the line for swap.test.ts in autobuild/FINDINGS.md
Open: full verify, K1 to K7 and the browser suites have not run on this merge
