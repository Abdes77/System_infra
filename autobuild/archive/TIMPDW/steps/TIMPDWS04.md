# TIMPDWS04 · Harden: independent review

## Outcome

An agent that did not see the work has tried to break both changes, every finding is repaired with a test that fails without the repair, and isolation, permissions and speed are measured again. This is the review `docs/REQUIREMENTS.md` section 12 and `CLAUDE.md` require before a change to what is written may ship. It is not optional.

You are that agent: form your own view from the spec and the diff **before** you read any report of S01 to S03.

## Start check (T09F)

T09F (chain B) is being built on `origin/claude/final-build-t09f` and will add its match branch to the same two files. The chain session decided: **TIMPDW lands in `main` second, after T09F.** Never push to, merge, check out or change that branch; no step depends on it being merged. Run first:

```sh
git fetch origin main claude/final-build-t09f; t=origin/claude/final-build-t09f
f="packages/server/src/jobs/records-import.ts packages/server/src/procedures/csv-import.ts"
if git merge-base --is-ancestor $t origin/main; then echo "in main"; git diff HEAD...origin/main -- $f
else git diff $(git merge-base origin/main $t) $t -- $f; fi
```

Report line: `T09F: <commit>, <what it changes in the two files, "changes neither file", or "in main: …">`. At 82fc9a38 it changes `parseCsv` in `csv-import.ts` (an optional `maxRows`) and nothing in `records-import.ts`. Check that our lines stay clear of its lines.

## Read

- `autobuild/SPEC.md`; `docs/design/part-40-changes.md`, D10, D17 and "What the independent reviewer examines"
- `git diff "$(git merge-base origin/main HEAD)" -- packages` and the changed files whole
- `packages/records/src/store/{write,merge,commands}.ts`; `packages/server/src/procedures/csv.ts` (`importStart`, `importCsv`)
- afterwards: `autobuild/reports/TIMPDWS01.md`, `TIMPDWS02a.md` (its first attempt: `TIMPDWS02.md`), `TIMPDWS03.md` and their reviews

## Owns

- repairs in the two import files and in `packages/server/src/connectors/uses.ts`, each with a new case in the track's four test files (it carries an existing id)
- lines `- TIMPDWS04: …` at the end of `docs/DECISIONS.md`; `autobuild/kpi.json` and `docs/KPI_LOG.md` only through the KPI commands

## Do not change

- any line of the track's four test files (add cases; only an import may be rewritten: the gate compares with the commits of S01 and S03)
- any other file of `packages/server/src`: a finding there is reported, not repaired
- What the plan's `protect` and `node autobuild/steps/timpdw-checks.mjs untouched` name: every import test of T06C and pull request 103, `procedures/csv.ts`, `procedures/connections.ts` and its tests, the API contract, the record store, `@erp/config`, `@erp/workflow`, migrations, frozen contracts, `autobuild/steps/`. If one of them seems needed, stop: `STATUS: BLOCKED` with the reason.

## Interfaces

Try each of these and write one line per item under `## Attacks` in your report, `- A1: <what was tried, what came out>`:

- `A1` a line without `version`: walk every changed statement; is the path of today taken to the letter?
- `A2` a line with a version reaching `store.create`: every mode, the dry run, a record deleted or hidden between the read and the write
- `A3` every shape of `version`, also as a stored JSON number such as `1.0` or `1e2`, and a version beside bad cells or a bad command id
- `A4` replays and crashes at each point, with the record edited, deleted or hidden between two runs; the counts of the import
- `A5` importers with fewer rights: read only, own records only, a hidden or read-only field; can a version write or tell more than without one?
- `A6` ids of another workspace in the id cell
- `A7` who can cause a stored line to be written: every insert into `tenant.import_chunks`, the input of `importStart`, the restore; can a caller from outside bring in a `version`?
- `A8` do `not_found`, `conflict` and `out_of_range` tell of a record the importer cannot read?
- `A9` `connectionUses` across workspaces, also on the fallback that reads the stored configuration
- `A10` the answer, errors and log lines of `connectionUses`: kinds and numbers only?
- `A11` a use it misses or doubles: patch entries, both storages, draft against published, open runs of old definitions, a broken body; an error that would read as "no use"
- `A12` `connections.remove` and server start: behaviour unchanged, no import circle, a kind defined twice stops the start

Under `## Findings` list each finding with severity, repair and test, or `none`. A finding outside the track's files is reported, not repaired.

The review runs on Opus at high in place of Fable. The orchestrator copies this line from your report to `autobuild/FABLE_OWED.md`; write it exactly in this form: `| TIMPDW | TIMPDWS04 | second look at the version on an import line and at connectionUses (done on Opus at high) | <where> |`

## Speed

**First of all**, beside reading only: K3's data set does not exist on this machine. Start it in the background and let it finish before any test, KPI or verify starts (about 10 min; later K3 runs take 20 to 40 s):

```sh
mkdir -p .tmp; (pnpm perf:seed && pnpm db:migrate --target perf && pnpm db:online --target perf; echo "Seed: exit $?") > .tmp/seed.log 2>&1 &
timeout 590 bash -c 'until grep -q "^Seed: exit" .tmp/seed.log; do sleep 10; done'; tail -1 .tmp/seed.log   # when the reading is done; repeat until the line is there
```

**K3 is a timing: run it alone**, last. K1, the verify and the test folders also run one at a time; K2 may run beside typecheck or lint.

**Verify.** You changed code or a test: typecheck and lint once, at the same time, as an early warning; then one full verify at the end, in the background with nothing heavy beside it. It contains typecheck, lint and check, so do not run those again. About 1,150 to 1,650 s:

```sh
mkdir -p .tmp; (s=$(date +%s); pnpm verify > .tmp/verify-own.log 2>&1; echo "Verify: exit $? in $(( $(date +%s)-s )) s" >> .tmp/verify-own.log) &
timeout 590 bash -c 'until grep -q "^Verify: exit" .tmp/verify-own.log; do sleep 10; done'; tail -1 .tmp/verify-own.log   # its own call; repeat until the line is there
```

Copy the last line into the report. Known flake, not ours, never edit it: `packages/server/test/isolation/oauth.test.ts`, "TOAU attack 10" (it failed the planner's baseline verify on 22 December 2026 and passed alone). A failure only in a test this track does not touch: run it alone, then verify again, at most three runs, name each in the report. Test folders run one after another: they share the database. No test or check is dropped to save time.

You changed none: S03's line may still stand. Its base is the last commit whose subject starts with `TIMPDWS03: ` if `autobuild/reports/TIMPDWS03.review.md` has a `Verify:` line, else the commit `TIMPDWS03: Who uses a connection`. When `git diff --quiet <base> -- . ':!docs' ':!autobuild'` exits 0, copy that line and name the base; otherwise run the verify.

## Reviewer

You changed no code or test: do not run the full verify, the builder's line stands. You changed one: run it once, as above, and write `Verify: exit 0 in <s> s` into `autobuild/reports/TIMPDWS04.review.md`; the gate asks for it only then. Never run K1, K2 or K3: the gate runs them right after you.

## Done when

- `node autobuild/steps/timpdw-checks.mjs version green` and `uses kept` say ok; `pnpm test packages/server/test/csv packages/server/test/connectors packages/server/test/limits` passes
- `pnpm kpi:k1 --gate`: 0 leaks, all tables, procedures and jobs covered, not fewer than 2,375 cases
- `pnpm kpi:k2 --gate`: 100 %, not fewer than 12,974 cases
- `K3_STEP=TIMPDWS04 pnpm kpi:k3 --gate` at target, and `node tools/kpi/k3-ready.mjs` exits 0 after it; else K3 is "not measured", never a reading. At the start: list p95 47.7 ms, grouped total 553.3 ms. K3 passes when it is at target with a ready index: this track changes no file of the list path, so a difference from the start is noise of the machine. Do not run `kpi:k3:compare` and do not repeat a passing run
- `untouched` and `small` say ok (the cap of S02a holds for the repairs too)
- the report has `## Attacks` with A1 to A12, `## Findings`, the `FABLE_OWED` line, the three readings beside those of the start, and the `Verify: exit 0 in <s> s` line
- the report is written as a draft, `node autobuild/steps/timpdw-checks.mjs report TIMPDWS04` says ok, and only then you write it a last time as your last action

## Out of scope

- New behaviour; the documents (S05); anything of T09F's branch.
