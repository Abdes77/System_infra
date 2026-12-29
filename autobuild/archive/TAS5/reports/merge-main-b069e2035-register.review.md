VERDICT: PASS

# Independent review: the register of `owner_id` after the merge of main b069e2035

Reviewed: the uncommitted change of `packages/records/test/owner/callers.test.ts` (+5 -1) and `packages/server/src/share/store.ts` (+7 -4) on
HEAD f24457f0a. The reviewer did not see it made. The other open work in the tree (TAS5S11r) was not reviewed.

## Findings

No blocking finding.

1. **Red at HEAD, for this reason: yes.** On a plain copy of HEAD 2 of 50 cases fail: "only the files of the list name owner_id" (exactly the
   migration 4640 and `share/store.ts` are extra) and "only store/owner.ts assigns owner_id" (exactly `share/store.ts` is extra). With the test's
   entries alone 1 case still fails; with `store.ts` too all 50 pass. Both halves are needed. The first parent of 6be634635 has no such test, the
   second has no `share/store.ts`: the two met in the merge.
2. **The test only completes its register: yes.** Two list entries and the comment above the list; no scan, assertion or case is touched. dfbd020f7
   and f7390e6b8 extended it the same way (entry plus comment, scans unchanged). The frozen `owner-callers.allow.json` is not concerned.
3. **Not a record's owner, and never changed: yes.** `tenant.shared_screens` holds who shared a screen and has no reference to a record. Outside
   tests only `share/store.ts` queries the table. Its one insert sets the column; its four updates set `revoked_at`, `recipients`, `state`, `code`,
   `sent_at` and `note` only; there is no upsert.
4. **The four comparisons mean the same: yes.** Each parameter keeps its number, cast and place in the argument list. `=(uuid,uuid)` is its own
   commutator; a null on either side gives null, the column is `not null`, and the callers refuse a null or malformed owner before the query. On a
   temporary table with an index of the same columns as `shared_screens_owner_idx`, both spellings give the same plan with
   `tenant_id` and `owner_id` in the index condition. (The real table is empty here, so its own plan says nothing about that index.)
5. **Nothing is clearly better.** A rename needs a change of a migrated column and of schema, store and tests, and takes the column out of the
   register's sight. An exception in the scan would weaken it. The turned spelling is unusual, and the comment at the head of `store.ts` explains it.

## For whoever commits this (process, not code)

- **The test's text is the edit the gate refused.** It is byte-identical to the file in 2fed6c3a4 and bd6111a7d, which the gate saved when it refused
  attempts 1 and 2 of TAS5S11r because `packages/records` is protected for that step. The request for this review did not say so. `autobuild/RUN.md`
  does, and its account fits: the guard of attempt 3 (`autobuild/logs/guard.json`) already holds the edited file as its starting point.
  `autobuild/PLANNING.md` says that `protect` binds the builder. This review judges the change; it does not lift the protection or approve going
  outside the step. The planned route inside the gate is step TAS5S11m (`autobuild/wip/plan-draft-2/install-1`).
- Commit these two files and this report by path, so that no unfinished work of TAS5S11r comes along.
- The TAS5S11r line on `callers.test.ts` in the uncommitted `docs/DECISIONS.md` says the two entries are "open"; it is out of date once this is
  committed. A line for this repair should also say that it was made outside the step.

## Commands

- `pnpm test packages/records/test/owner/callers.test.ts packages/server/test/share/store.test.ts` (working tree, so with the open work of
  TAS5S11r in it): 2 files, 96 passed, 0 failed.
- `pnpm exec biome check` on the two files: 2 files checked, nothing to fix.
- `callers.test.ts` on a `git archive` copy of HEAD in the scratchpad, with a small vitest config without the database setup (the file only reads
  sources): HEAD 2 failed, 48 passed; with the test's change 1 failed, 49 passed; with both changes 50 passed. A first try with the project's own
  config ended in its setup (`zod` not found, a linked `node_modules`) and ran no test.
- `psql` on `erp_test`, rolled back: the operator, nulls and the plans of finding 4.
- Not run: the full `pnpm verify`.
