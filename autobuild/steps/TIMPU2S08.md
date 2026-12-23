# TIMPU2S08 · Harden

## Outcome

What the reviews left open is settled, the limits hold at their edges, and two readings at once do not disturb each other. (Q40.430 to Q40.439)

## Read

- autobuild/reports/TIMPU2S07.md whole; `grep -hE '^(- )?(Left for|Deviations|Case findings|Test findings|Risk|Verify notes):' -A6 autobuild/reports/TIMPU2S0*.md`
- packages/server/src/intake/documents/*.ts

## Owns

- packages/server/src/intake/documents/*.ts, packages/server/test/intake/documents/limits.test.ts (new), packages/server/test/ai-eval/intake-extract-run.ts and intake-extract-sizes.ts, new cases in cases/intake-extract/, tools/kpi/intake-extract.mjs with its test; docs/DECISIONS.md

## Do not change

- `packages/intake/**` and `packages/intake-docs/**` (finished tracks: a fault there goes into the report, under `For TIMPK:` or `For TIMPU1:`), `packages/server/src/adapters/model.ts`, `tools/checks/**`, `docs/contracts/**`, `**/test/contract/**`, `apps/**`, `templates/**`. No migration, online step, procedure, job or screen.
- A test or check is never weakened, skipped or special-cased to get a pass.
- An existing test, case or check: the gate refuses a removed or changed line in them. Your reviewer may correct one that is wrong and names it under `Tests corrected:` in the review report.

## Interfaces

- Every line under `Left for TIMPU2S08:` gets an answer in the report: repaired (with the test) or not, with the reason. Every test finding likewise.
- **Limits at their edge**, each at one below, at and above: 1,500 characters and 20 lines a piece; halving at 9 and 10 lines; 60 lines and 6,000 characters of the opening; 300 characters of context; 50 pages; 200,000 characters; 50 columns, 50 tables, 8,000 characters of names; 80 characters of a name; 8 lines a row; 20,000 rows; 400 turns; the budget; 256,000 bytes of state with the longest names in a three-byte script; `deadline` 9,999, 10,000 and 10,001 ms away, in the past, `NaN`.
- **Reliability**: two readings of one tenant and of two tenants at once (usage of each counted, no shared state); the tenant's state cannot be read (ends with a code, sends nothing); usage cannot be written (the rows are kept); the clock jumps back.
- **The documents again**: packages/intake-docs may have been merged anew since the evaluation was written (its steps S10 to S12 repair readers). Run the evaluation on what is there now: the ceiling per half beside TIMPU2S06's, each difference with its cause. If its step S14 is merged, the package has an entry `./process` with `processRunner`: say under `For TIMPU:` what the caller must use; the tests here may stay on read-many.ts.
- **Small and plain**: no unused export, no second copy of a helper the server has, each file's header says what it is for; nothing in these files names an object of the CRM template.

## Working on this machine

- **A session may be cut off about every hour.** Begin with `git status --short`: what an earlier one left under "Owns" is yours, go on from it. Write every file as soon as it is thought through, the source first, then its tests group by group; keep nothing finished only in your head.
- `pg_ctlcluster 16 main start && pnpm db:setup` before any test. Run narrow checks at the same time in one call (`a & b & wait`, each with its own log and exit code) when they share no database or port.
- This step's checks (never edit autobuild/plan.json); those that read your report come after it:
  `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPU2S08').checks)console.log(c.cmd||c)"`
- **Full verify**, last and once, after your own checks pass; it takes 17 to 25 minutes and the gate does not run it:
  `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpu2s08-verify.log 2>&1 &`, then, repeated until it ends,
  `timeout 540 sh -c 'until tail -n 1 .tmp/timpu2s08-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing meanwhile. Not again when that log ends with `exit 0` already and no file you own is newer.
  Only then write `Verify: exit 0` on a line of its own in the report; the gate reads the log too. A failing test of this track: repair the code. One elsewhere: run its file alone; if it passes, run the whole again and name it under `Verify notes:`; if it fails alone, report `STATUS: BLOCKED`. Never a skip, a retry, a raised limit, a loosened test.
- Under `autobuild/` write only `autobuild/reports/TIMPU2S08.md`. Decisions, also every place where you leave this brief, go at the very end of docs/DECISIONS.md (over 2 MB: never open it whole), under `## Final build, track TIMPU2`, one line each, starting `- TIMPU2S08:`.
- Reviewer: do **not** run the full `pnpm verify`; after a change run this step's checks. The next builder's full verify covers what you leave.

## Done when

- `pnpm verify` exits 0 (run by you as above; the report has `Verify: exit 0`)
- `limits.test.ts` passes with at least 14 tests titled `limit:` and at least 4 titled `reliable:`
- `pnpm test packages/server/test/intake packages/server/test/ai-eval tools/kpi/test/intake-extract.test.ts` passes
- `node tools/kpi/intake-extract.mjs --print --gate` exits 0
- the report has `Settled:` (each open line and its answer), `Ceiling:`, `Time:` (the slowest pure function on the largest input) and `Left open:`

## Out of scope

- New abilities, another model or effort, the documents (TIMPU2S09), the two edits in the packages (TIMPU2S08B).
