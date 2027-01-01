# TIMPCOS04 · Contracts and callers

## Outcome

The rule is written where every later builder looks: four clauses in the two contract documents, each with its record
line. A test fails as soon as a file outside a list uses `setRecordOwner`. The list is empty now; TIMPCP adds one file.

## Read

- autobuild/SPEC.md; autobuild/reports/TIMPCOS01.md (`Clause number:`, `Unmerged branches:`)
- docs/design/part-40-settings.md section 6a (the text of the clauses), section 10
- packages/records/src/store/owner.ts (what the clauses must describe)
- docs/contracts/records.md §6.8, §6.12, §6.15; docs/contracts/permissions.md §4.3
- docs/HOWTO.md "How to change a frozen contract"; the last ten `- CONTRACT ` lines of docs/DECISIONS.md
- packages/permissions/test/contract/system-importers.test.ts (how a list of importers is pinned)

## Owns

- docs/contracts/records.md, docs/contracts/permissions.md: only the four clauses; tools/contract-frozen.json (written by
  `pnpm contract:record`)
- packages/records/test/owner/callers.test.ts
- docs/DECISIONS.md: `- TIMPCOS04:` lines and the record lines, at its end

## Do not change

- packages/*/src, packages/*/test/contract, the tests of TIMPCOS02. The clauses must
  say what the code does. TIMPCOS05 may not read this report, so nothing is left for it: finish with `Clause against code: none`, or
  with `STATUS: BLOCKED` and the exact mismatch.

## Interfaces

**The number.** The new clause is §6.17: `origin/claude/final-build-t12d` has §6.16 (`allows`). Run `git fetch origin` and look
once more on `origin/main` and every remote branch that changes the file; if §6.17 is taken, use the next free
one. Where the design's text says §6.16, write the chosen number. A gap after §6.15 is right until T12D merges.

**The four clauses,** text of section 6a:

1. records.md §6.8, after "The row gets … the time of the transaction.": only `setRecordOwner` changes `owner_id`
   afterwards, and only the owner who created the row can call it.
2. records.md §6.12, a new row at the end of the table: `setRecordOwner` (§6.17), `record.owner`,
   `{ typeId, version, changes, owner: [old, new] }`, `record.updated`. The columns are Method, `action`,
   `audit_log.detail`, Event.
3. records.md, new §6.17 after §6.15: the whole text of 6a item 3. Write it as the clauses there are
   written, `- **6.17** `setRecordOwner(...)` …`, the name in the first line. But
   not "only the import of another system's data calls it": **nothing calls it yet, and `callers.test.ts` pins the callers**.
   Add what 6a does not say, each checked against the code: the order of refusals (not found, the `update` rule
   and then the maker-and-owner guard, validation, version, the rule on the new row); `ConflictError` carries no `fields`; the first
   answer returns the row also to a giver who has just lost `read` (permissions.md §4.5), a repeat gives `NotFoundError` then; a repeat
   with another `ownerId` answers the record with the **first** new owner and no error, so the caller compares `ownerId` in
   the answer; through a `via` rule a hand-over can open to the new owner, and close to the giver, child
   records that third persons made (permissions.md §3.2); an actor's user id may be a portal user's: it is compared like any
   other and names no member; the store's `effectivePolicy` applies; the history action is `update`; the kept totals are forgotten.
4. permissions.md §4.3, at its end: the sentences of 6a item 4.

T12D, T14E, TINB2 and TS10A change the same documents without being merged. Add sentences and lines, move and
reformat nothing, so that a merge keeps both sides.

**Record lines.** `pnpm contract:record` prints one line for each file. Fill in clause and reason (P13: §6.8 fixed the
owner at the creator, imported records would stay locked for the people who work on them), and as review
`autobuild/reports/TIMPCOS05.review.md`: the independent review of this track is TIMPCOS05, and its report does not
exist yet, so `node tools/checks/frozen.mjs` passes now and `--reviewed` only after TIMPCOS05.

**For TIMPCP.** One `- TIMPCOS04:` line in `docs/DECISIONS.md`: the event stays `record.updated` (Q40.502, §6.12), so a workflow on
`updated` with neither `fields` nor `when` would start on a hand-over; nothing calls the function yet; TIMPCP must settle this (its case 52)
before it calls.

**`callers.test.ts`.** Reads the sources of `packages/*/src`, `apps`, `templates` and `tools` (no `node_modules`, build output or test
files). Every file that names `setRecordOwner`, or imports `store/owner` by any path, must be `packages/records/src/index.ts`,
`packages/records/src/store/owner.ts` or in the list, written on one line as `const CALLERS: readonly string[] = [];` (the gate reads it). A comment
over it says: a new caller needs its own line, a clause and an independent review (design section 10). Prove the scan
itself on small texts: named import, renamed import, `import * as` with a member, dynamic import, re-export,
relative path, and a text that only looks similar. An entry of the list that no longer uses the function fails too.
Two more scans in the same file, proved the same way. **Who writes an owner:** no source assigns `owner_id` (`owner_id =` in SQL text, `ownerId`
in a `.set(…)`) but `store/owner.ts`, and the files that name `owner_id` at all are a pinned list (today `db/src/schema/tenant.ts`,
`db/src/records-split.ts`, in `records/src` `contract.ts`, `testing.ts`, `store/get.ts`, `store/write.ts`, `store/owner.ts`, the
migrations `0004` and `0251`, `tools/rehearse/tenant-restore.ts`, `tools/perf/seed.ts`; look again). **Who may lock a row for a write:** only
`store/owner.ts` imports `locked` from `store/write.ts`.

**Fixed lines.** The gate reads the lines named here. Each starts a line of the report, spelled exactly so, with its
content behind it on that same line (never as a heading with the text below). A list mark, `#` or backticks before it do no harm.

**Running things here.** `pg_ctlcluster 16 main start` first. 4 CPUs: run independent slow commands at the same time in one
call when they share no database and leave CPUs free (typecheck, lint, check beside one test run), otherwise one after
another; two test runs share `erp_test`, so never together. Run every check named here, leave none out. New tests end
well under a minute.
Tests beside the three phases:
  `(node tools/verify.mjs --only typecheck && node tools/verify.mjs --only lint && node tools/verify.mjs --only check) > .tmp/lane.log 2>&1 & p=$!; pnpm test <paths>; t=$?; wait $p; l=$?; echo "tests $t lane $l"; [ $t -eq 0 ] && [ $l -eq 0 ]`
**The full verify** takes 17 to 26 minutes and a call waits ten at most: run it once, last, alone, in the background with
its output in a log file (`pnpm verify > .tmp/verify-run.log 2>&1; echo "exit $?" >> .tmp/verify-run.log`), and wait for it. Never two at once. After exit 0,
`cp -p .tmp/verify/vitest.json .tmp/timpco-verify-TIMPCOS04.json` and write the line `Verify: exit 0` (time and
counts in the next line). Any failing test is a failure; repeat the run after the repair. The gate refuses a copy that is missing (a new
container) or older than any file under packages, apps, tools, templates or docs/contracts: run the verify again then. No limit is raised, no test
removed or loosened. The reviewer runs it too, after the last change, and refreshes the copy.

**For the reviewer of this step:** list both contract files by their full path in the report. If you change one,
run `pnpm contract:record` again and correct the hash in its record line.

## Done when

- the four clauses stand in the two documents, with one number everywhere, and the report says `Clause against code: none`
- `docs/DECISIONS.md` has the line for TIMPCP
- `node tools/checks/frozen.mjs` exits 0; the two record lines name `autobuild/reports/TIMPCOS05.review.md`
- no file under `packages/*/test/contract/` changed
- `callers.test.ts` passes with an empty list; in the report `Scan proven:` a temporary importer in
  `packages/server/src` made it fail and was removed
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0
- one full `pnpm verify` exits 0; the report has `Verify: exit 0` and the copy of its vitest report exists

## Out of scope

- Changes of the function (TIMPCOS05), ARCHITECTURE, HOWTO, BUILD_REPORT (TIMPCOS06), any caller (TIMPCP).
