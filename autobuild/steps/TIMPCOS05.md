# TIMPCOS05 · Harden: independent review of the permissions change

## Outcome

Somebody who had no part in the work has examined it, tried to break it, and repaired what was wrong, each repair with
a test. `docs/REQUIREMENTS.md` section 12 wants this before the track may merge. You are that somebody. The rule of this
track is opus at high in place of fable; the line in `autobuild/FABLE_OWED.md` records it.

**Stay independent.** Start from the design and the code, and form your own judgment first. Do **not** open
`autobuild/reports/TIMPCOS0*.md` or `*.review.md`, the commit messages of the track or the other briefs. Read the
`TIMPCO` lines of `docs/DECISIONS.md` last, after your findings are written down. A claim in a comment, a
test title or a clause is something to check, never a proof.

## Read, in this order

- docs/design/part-40-settings.md P13, P15, 4.2 (first shape), section 6 ("Owner", "K2", "What the
  independent reviewer examines", cases 40 to 43 and 71 to 74), 6a (its §6.16 is §6.17 here)
- docs/contracts/records.md §6.8 to §6.17, permissions.md §1.5, §3.10, §4.2 to §4.5
- `git diff $(git merge-base origin/main HEAD) -- packages apps templates e2e docs/contracts tools` (the whole change)
- packages/records/src/store/{write,index,access,rights,after-write,commands,computed}.ts as they are now
- autobuild/SPEC.md, for the limits of the track only

## Owns

- packages/records/src/store/owner.ts, and the exports of write.ts, for repairs
- new tests in packages/records/test/owner, packages/server/test/isolation/record-owner-review.test.ts
- the four clauses, when they are wrong (then `pnpm contract:record` and the hash in the record line)
- docs/DECISIONS.md: `- TIMPCOS05:` lines; `autobuild/FABLE_OWED.md`: one added line. This is the one
  exception to builder rule 11 in this step.

## Do not change

- `rights.test.ts`, `record-owner.test.ts`, `part-40-settings.test.ts`, its oracle: add tests, never loosen one. If
  one is wrong, prove it in the report and say `STATUS: BLOCKED`.
- packages/*/test/contract; the body of `update`; anything that would widen who may hand over a record.

## Interfaces

Answer each question in the report, `Question <n>:`, with the code line and a test or an experiment of your own as proof.

1. Can the giver, or anyone other than the new owner through their own role, gain a right on a record by a hand-over? A `via` rule may
   open child records to the new owner; does the clause say so? Try every actor: a member with every right, own records only,
   link rules, read-only preview, support session, staff without a user, system, a portal user's id, a workflow run as a role
   and as a person, a row whose owner or creator is null. Is the guard evaluated on the locked row, or can a second transaction change owner between?
2. Is the `update` rule tested on the stored row **and** on the row with the new owner, link rules too?
3. Do the answers leak? Order of the errors, a hidden field or a computed value of one in the answer, in
   `ConflictError.current`, in a rule's message, audit and history; does a refusal differ between "not there" and
   "not readable"? Compare with `update` on the same record, side by side.
4. Does a repeat with the same `commandId` answer anybody but the first caller, show a record they lost, one deleted since, or a field
   hidden since? What does it say when `ownerId` differs?
5. Do kept totals, list, `save` values, rules, history, audit and event see the new owner? A later `update` with an
   older version?
6. Who can reach the function? Look for any path, not only imports. Is `callers.test.ts` easy to get round?
7. Do the tests prove it? Is the model of `rights.test.ts` and the K2 oracle truly independent of the code, and is
   each class of cases there in number?
8. Do the four clauses say what the code does, no more and no less? Does each record line name the clause and a reason?

**Widen the guard yourself** in `owner.ts`, one at a time, and run the track's tests. Report one line each,
`Mutant <id>: killed by <title>`, the exact title of one test of the track right behind `killed by ` (no describe name, no quotes; more may follow): G1 only `owner_id` = actor; G2 only `created_by` = actor; G3 no guard;
G4 one of the two is enough; G5 null equals null; G6 no test on the new row; G7 no `update` rule on the stored row; and at
least three of your own, X1 to X3. Restore after each; at the end `git diff` of `owner.ts` holds only your
repairs. A survivor is a finding: add the test.

Report `Findings:` each with severity, repair and test, or "none".

**Fixed lines.** The gate reads the lines named here. Each starts a line of the report, spelled exactly so, with its
content behind it on that same line (never as a heading with the text below). A list mark, `#` or backticks before it do no harm.

**FABLE_OWED line** (append, in the form of the last lines there): `- TIMPCO TIMPCOS05: independent review of the
permissions change setRecordOwner (was fable, ran on opus high) — commits: TIMPCOS02 to TIMPCOS05`.

**Running things here.** `pg_ctlcluster 16 main start` first. 4 CPUs: run independent slow commands at the same time in one
call when they share no database and leave CPUs free (typecheck, lint, check beside one test run), otherwise one after
another; test runs, `test:legacy`, `kpi:k1` and `kpi:k2` share `erp_test`, so never together. Run every check named here, leave none out.
New tests end well under a minute unless a reliable result needs longer.
Tests beside the three phases:
  `(node tools/verify.mjs --only typecheck && node tools/verify.mjs --only lint && node tools/verify.mjs --only check) > .tmp/lane.log 2>&1 & p=$!; pnpm test <paths>; t=$?; wait $p; l=$?; echo "tests $t lane $l"; [ $t -eq 0 ] && [ $l -eq 0 ]`
**The full verify** takes 17 to 26 minutes and a call waits ten at most: run it once, last, alone, in the background with
its output in a log file (`pnpm verify > .tmp/verify-run.log 2>&1; echo "exit $?" >> .tmp/verify-run.log`), and wait for it. Never two at once. After exit 0,
`cp -p .tmp/verify/vitest.json .tmp/timpco-verify-TIMPCOS05.json` and write the line `Verify: exit 0` (time and
counts in the next line). Any failing test is a failure; repeat the run after the repair. The gate refuses a copy that is missing (a new
container) or older than any file under packages, apps, tools, templates or docs/contracts: run the verify again then. No limit is raised, no test
removed or loosened.

**For the reviewer of this step.** You are the second independent examiner, and your report is the one the record lines in
`docs/DECISIONS.md` name. Your prompt shows only this step's diff; review the whole change of the track with
`git diff $(git merge-base origin/main HEAD) -- packages apps templates e2e docs/contracts tools`. Answer questions 1, 2, 3 and 8 yourself
before you open `TIMPCOS05.md`, and do not open the reports of TIMPCOS01 to TIMPCOS04. Your report
`autobuild/reports/TIMPCOS05.review.md` lists `docs/contracts/records.md` and `docs/contracts/permissions.md` by these full paths and
has these lines, spelled exactly so (the gate reads them). Write `approved` only when you would let it merge; otherwise repair
it first, or write `rejected` and why:
- `Verdict function: approved`
- `Verdict records.md 6.8: approved`, `Verdict records.md 6.12: approved`, `Verdict records.md new clause: approved`,
  `Verdict permissions.md 4.3: approved`
- `Repairs by the reviewer: none`, or the list of files and why. A repair of yours gets one more fresh look, by the reviewer of TIMPCOS06.

If you change a contract file, run `pnpm contract:record` and correct the hash in its record line. You run the full verify too and
refresh the copy, whether you changed something or not. Until your report exists `frozen.mjs --reviewed` fails; that is right.

## Done when

- the report has `Question 1:` to `Question 8:`, `Findings:`, and `Mutant G1:` to `Mutant G7:`, `Mutant X1:` to `Mutant X3:`
- every finding is repaired with a test, and no test of TIMPCOS02 changed
- `pnpm test packages/records/test/owner packages/permissions/test/matrix packages/server/test/isolation/record-owner.test.ts` passes
- `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` and `pnpm test:legacy` exit 0
- `node tools/checks/frozen.mjs` exits 0; `CALLERS` is empty and no line of `callers.test.ts` was removed; no product file but
  `owner.ts`, `write.ts` and `index.ts` of `packages/records/src` differs from `main`
- `autobuild/FABLE_OWED.md` has the line with TIMPCOS05
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0
- one full `pnpm verify` exits 0; the report has `Verify: exit 0` and the copy of its vitest report exists

## Out of scope

- A wider hand-over, a caller, a membership check: the design excludes them. Defects outside the track go into the
  report under `For the chain session:`.
