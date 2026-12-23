# Screens of T15I after board order 79: little changes, no new step

Base: origin/claude/final-build-t15i 045cb51c1 + plan-corrections-merge1.patch. main: 507155d4f. "Rows" are lines of autobuild/UI_DEFERRED.md in main (on our branch the same rows are lines 112 to 115; our branch changed none).

## 1. Who builds what
| Screen (docs/design/part-15.md 4.6) | Our plan today | Row | Builder |
| --- | --- | --- | --- |
| `/settings/invoicing` (line 903) | deferred, SPEC Q15.68 | 115 | TUI12 step 1 |
| `invoicing.lines` (893) | deferred, SPEC Q15.69, T15IS13 | 116 | TUI12 step 2 |
| `invoicing.summary`: totals, post, credit note | same | 116 | TUI12 step 3 |
| `invoicing.payments` | same | 116 | TUI12 step 4 |
| Pages Invoices, Invoice, Products, Product, navigation (812 to 815) | deferred, SPEC Q15.60, T15IS01b | 117 | TUI12 step 5 |
| `e2e/invoicing.spec.ts`, accessibility scans | deferred | 118 | TUI12 step 5 |
| Hook member `invoicing`, catalog texts | T15IS13, stays | none | T15I |
| The company's seven invoicing fields on the company page and its forms | nobody | **none** | gap: TUI12, see below |
| Switches for `post` and `pay` in the role editor | not ours | 89 (T12D) | TUI02 step 6 |

Evidence: docs/design/part-59-screens-first-cut.md in main, lines 499 to 527 (steps, and rows 115 to 118 placed in TUI12); autobuild/tracks/part-59.json line 158. Order 80 gives TUI11 to TUI15 to chain C "with its money tracks".

**Gap.** templates/crm/objects/pages.json lists the fields of the company page and its create and edit forms one by one (objects 4, 5, 6: only fields ...11101 to ...11108), so the fields of T15IS01a are shown nowhere. Row 207 (T15U) names only ship-to fields. T15I does not add them itself: the pages are protected, and in a shared form they would show to every CRM user without `invoicing.core`. Default: T15IS20 completes the text of the existing row 117 (no new row).

## 2. Correction
No new step, no bigger step, 26 steps stay. No earlier merge of main: 507155d4f changes documents only over 4f3f199ba (33 files), nothing T15I builds needs the design; merging origin/main directly before T15K is in it would mean the 17 conflicts NEEDS.md counts for that instead of 8 by way of T15K.
Building the screens in T15I instead (5 steps after merge 3) was rejected: order 79 leaves existing rows to part 59, TUI12 would lose half its steps, and T15I would reach main later, which T15S, T15W, T15Q and T15U wait for.

## 3. Checks that refuse UI
- plan.json, T15IS13: the check on `standard.ts`, `blocks` and `apps` stays (it keeps the step in its scope); only its message "no new UI" changes. T15IS13 runs before merge 3.
- plan.json KPI KA, SPEC KA row, T15IS19 table: "no new screen" would be untrue once merged main carries screens of other tracks; reworded.
- T15IS20: fixed line numbers 112 to 115 replaced by a grep (they are 115 to 118 in main); "screens are deferred" becomes "built by TUI12".
- SPEC "Screens for later" and "What changes for people": reworded. t15i-checks.mjs: nothing refuses UI or asks for a row.
- `protect` lists of apps, e2e, templates: unchanged and right.

`node autobuild/ab.mjs validate`: valid, 26 steps, 0 errors, the one old warning (last step is not "accept").

## Open, for the chain session
1. TUI12's `needs` hold T15S, T15W, T15Q, T15U, TUI04 and TUI09, but its steps 1 to 5 wait for T15I only. Claim it with `--early` when T15I is in main, or invoices have no screen for a long time.
2. Order 79 point 5: builder rule 16 (autobuild/RULES.md 114 to 121), autobuild/CHAIN.md 245 to 250, autobuild/COORDINATION.md 315 to 317 and autobuild/kit/designer-prompt.md 77 still say the old rule, in main too. Not touched (not allowed here). docs/design/part-15.md has no "no screens yet" line. Until rule 16 is corrected a builder may still write a row in its report: do not carry it over.
3. The confirmation of "Post" names the number series and the period (design 4.6), which the hook of T15IS13 does not offer (nor does the design's member list). TUI12 adds a read when it builds it.
4. The first cut of part 59 will be corrected by its design; if that moves rows 115 to 118 out of TUI12, the lines here change with it.

The planner's uncommitted work found in the worktree: t15i-plan-uncommitted-before-screens.patch (its old head: t15i-plan-oldhead.txt). The worktree now stands at 045cb51c1 with both patches applied, uncommitted.
