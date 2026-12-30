Verdict: approved, for the half that needs no database. The merge lost, doubled and changed nothing of either side, T17OS04 stands as it was reviewed, and the line that was red is mended. No must, no should, seven notes. The approval holds for the pull request only once the database half is green.

# T17O, merge 9: T15I at 5b5a65e84d, T17OS04 and the line test on the closing line · Review

Read: da2ac96394 (A; parents 5e03383f38 and 5b5a65e84d, merge base ce3475a2dd) with `git show --remerge-diff`; 16a1e4d793 (B) against db713a19df, ecfc52bf0f and 0cc0412d07; 489fe09a51 (C) against the file of 58446c0316; f531dcdd83 (one line, added during the review); report `T17Omerge9.md`; the review of the older merge, ffd9809003.

Code changed: no

## Found

### Must

None.

### Should

None.

### Notes

1. `docs/DECISIONS.md:19246` names `autobuild/reports/T17OS03.review.md`, which is not there; `frozen.mjs --reviewed` is red on this one line. The file lies in `autobuild/reviews-pending/` of this tree too, not only on the building line as the report says. T17OS04 has neither a report nor a review here, though its lines in `DECISIONS.md` speak of "finding S1" and "S2 of the review". Repair: put the reports and reviews of T17OS03, T17OS04 (with that of its repair) and T17OS06b into `autobuild/reports/` before their gates.
2. `sales` reads `product.purchase_price` in every way a member reads a product (`templates/crm/objects/roles.json`: `read` on `product`, no `fields`). Recorded in `DECISIONS.md` (T17OS04, "sales keeps read on product") and as the design leaves it, so no fault of this merge. It is the one amount of purchasing that is not kept from `sales` by the type, and the tag does not hide it, as no role of the template has a rule on a tag. Worth a word to the owner before the track closes: sellers see what goods cost.
3. `packages/server/test/invoicing/financial-tags.test.ts:34` and `packages/permissions/test/matrix/part-15-invoicing.test.ts:202` still name `unit_price` as the only amount of a product. Both stay green by reading (they ask whether the named ones are among those found, and no product there has a purchase price), but they prove nothing for `purchase_price`. `crm-template.test.ts:1832`, `device/open.test.ts:193` and `crm-financial-tags.test.ts` do. Nothing to do now; T17OS14 can add the word.
4. `tools/checks/personal-tables.mjs:98` (`ACCESS_CODE`): `packages/server/src/purchasing/` is still not in the list, and since B the folder holds a context with policy and store. Right today: it answers no record and imports no personal code. `invoicing`, which does answer records, is not in it either; that is T15I's. Repair: both words at T17OS07a, or now.
5. `tools/test/count-baseline.json`: the total (156,706 tests in 3,467 files) is main's with ours. T15I did not touch the file, so none of its new tests is in it and its renamed titles are still the old ones. Write it anew from the whole green run.
6. `autobuild/kpi.json:6`: K1 says 163 of 163 tables; the tree has 170. K1 has to be measured anew, as the report says.
7. `docs/ARCHITECTURE.md:187-191` still says that no package may import `packages/purchasing` yet; `server` may and does (`.dependency-cruiser.cjs:265`). Repair at the closing of the track.

## The four questions

1. **A: both sides are whole.**
   - Every path was compared over base, both parents and the merge: 76 changed by us alone, 387 by T15I alone, 26 by both. T15I's 387 are byte for byte its own, its run files included. Of our 76 one differs, `count-baseline.json`, by the feature-key title, as the report says. No path that neither side changed was touched.
   - The 26: `plan.json`, `state.json`, `SPEC.md`, `PLAN_REVIEW.md` are ours. The other 22 were counted line by line: 16 are the exact sum, `kpi.json` among them; the other six differ by the joined 6.9, the joined 1.4, two joined test titles, the hashes, and three new lines in `DECISIONS.md`.
   - No conflict marker, no long line doubled beyond main's own. "Final build, track T17O" is the last heading.
   - `autobuild/archive` equals main, and no file of main ce3475a2dd, of T15I or of ours is missing at the end of the line. The deletions of the older merge did not come back.
   - `records.md`: 6.10, 6.11 and 6.17 are T15I's word for word; 6.9 is T15I's with our two sentences at its end and nothing else. They do not contradict "writes nothing, for every caller alike": that speaks of `update`, also under `systemPolicy()`; the counters move by `writeSystemColumns` and `writeSystemRows`. `tenancy.md` 1.4 is the union of both, with the hash of d30908301b.
   - All 54 hashes match. Both merge lines name the right two parents.
   - Counted from the code: 170 tables, 67 restore, 80 keep, 2 counter, 12 guard, 9 transient, as title and test say; 122 feature keys; 313 rights of the client role, none twice.
2. **Isolation and permissions hold.**
   - All six tables (T15I's two, our four) are protected and have their kind, row factory, export columns (compared with the migrations: none missing) and rights. `DELETE` is taken from the four and from the payments; the settings have all four rights, as T15I means it.
   - 1520 and 1521 come before 1700 to 1702 and share no function, trigger or index with them; no `create or replace`. A database that already has 1702 gets the two afterwards without harm. The way to move a row to another tenant by setting `app.tenant_id` in the same statement is shut in both guards: 42501 in `document_line_guard_op`, `PAYMENT_CHANGE` for a payment.
   - Roles: `sales`, and it alone, has no rule on the four types, so they are not there for it. The viewer hides all six amounts of purchasing and both prices of a product field by field. `finance` reads the four types whole, `purchasing` writes only drafts of the headers, `admin` all. No role has a rule on a tag. The tag keeps the amounts off every device.
   - Restore: `versions.ts` rightly names `invoicing_settings` and none of ours. Deletion of an account finds the document tables by the registry, and both of ours have the index on `posted_at`.
   - Erasure of a person: does not exist yet (T12I). T15I notes what it owes for its three types; for ours it stands in `docs/design/part-17.md:1557`.
   - Assistant: a record is written through the same store and rights; `ai/actions.ts` now passes the version on, for our types too. There is no procedure of purchasing, so no rule row is missing (`assistant-actions` green). A change of `company.is_supplier` is asked about first.
3. **B and C are right.**
   - B, compared patch against patch: only the files the report names differ, and 20 files are byte for byte those of 0cc0412d07. The orders 100 and 110 are free (no order twice in any of the 20 types). `device/open.test.ts` loses nothing: the exact comparison with the template stays and our list is asked on top. `grounds.test.ts` names the four tables in a closed list. The upgrade tests count nine fields of a product without purchasing: right.
   - C: `CONFLICT` for a stale removal is exact. `refuseFixed` (`write.ts:551`) tells `document_posted` only to who sent the stored version; `remove` then writes `where version = <sent>` (`write.ts:779`), no row matches, no guard runs, and `ConflictError` follows. A stale save is merged, for the system touched another field, and `allDrafts` (`write.ts:654`) answers `document_posted`. A new line names no version. The versions the test expects after each step fit the steps.
   - Against the older file C drops no case: the three locks on a fixed order now run with both versions, and two cases are new.
   - T17OS02, 03, 06b and 04: every other write on a fixed document names the stored version (`operational-lines.test.ts:657`, `:703` to `:706`; `crm-template.test.ts:2457` on and its `remove`; `purchasing/support.ts:493` and `:500`). The rest ask the store for no such refusal.
4. **The known red: true for 489fe09a51, mended by f531dcdd83.**
   - That commit changes one line of one file, `product: ['unit_price', 'purchase_price']`. The test is as strict as before: it compares the sorted names exactly, and the case beside it still asks every money field for the tag alone. `purchase_price` is the only addition and is right by design D9.
   - No second red was found by reading. Looked at: the tests that read the template, list types, roles, fields or typed tables, or scan the sources (upgrade tests, `crm-roles`, `crm-seed`, `inbox-demo`, `template-intake`, `intake/plan`, `shell/rights`, `callers`, the invoicing suites, the matrix of part 15, `crm-invoice-reach`, `api-keys/tags`). This is reading, not a run.

## Ran

Read-only in the worktree at low priority. I wrote nothing there. It was clean at the start and at the end; in between it held the line of f531dcdd83, not yet committed.

- `tsc --noEmit` of `config`, `db`, `api-contract`, `records`, `server`, `permissions` and `server-admin`: exit 0. `biome check` of the files that differ from T15I: clean.
- Single static checks, all green: `frozen`, `neutral-words`, `migrations`, `contract`, `record-tables`, `log-tables`, `personal-tables`, `automations-registered`, `assistant-actions`, `feature-keys`, `settings-docs`, `layout`, `imports`, `public-api`, `region-sweeps`, `markers`, `literal-text`. `frozen --reviewed`: note 1.
- Small scripts of my own over git, the template, the table list and the export columns.

## Not checked

- Every test: none was started. Everything about a test above is read.
- Everything that needs the database: the migrations in either order, `deploy-build`, and the isolation, restore, export, deletion, purchasing and invoicing suites.
- The browser suites, the KPI runs, a full `pnpm verify`; the checks `db-access` and `pins`; the other checks, the whole typecheck and lint are the builder's word.
- T15I's code by itself and T17OS04's own design; both have their reviews. Of T15I's new code only the record store, the migrations and what touches our types were read.

Open: the database half
