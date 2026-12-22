# TIMPAS08 · Harden

Needs from TIMPK: its hardened package with the final public surface (TIMPKS10). It was merged after TIMPAS07 (its report, `Plan changes needed:`).

## Outcome

What the reviews left open is settled, the limits hold at their edges, and the call works with the final `@erp/intake`. (Q40.60 to Q40.66)

## Read

- autobuild/reports/TIMPAS07.md whole; `grep -hE '^(- )?(Left for|Deviations|Case findings|Test findings|Risk|Verify notes):' -A6 autobuild/reports/TIMPAS0*.md`
- packages/server/src/intake/ai-map*.ts; packages/intake/src/index.ts (what it exports now)

## Owns

- packages/server/src/intake/ai-map*.ts, packages/server/test/intake/ai-map-limits.test.ts (new), packages/server/test/ai-eval/intake-map-run.ts, new cases in cases/intake-map/, tools/kpi/intake-map.mjs with its test; docs/DECISIONS.md

## Do not change

- `packages/intake/**` (track TIMPK's; never a stand-in for it either), `packages/server/src/adapters/model.ts`,
  `docs/contracts/**`, `**/test/contract/**`, `apps/**`, `templates/**`. No migration, online step, procedure or screen.
- **Do not open packages/intake/test/fixtures/held-out/** or **fixtures/fresh/**, nor print a cell, header, id or miss of them, and change nothing for a figure of theirs.
- An existing test, case or check: the gate refuses a removed or changed line in them. Your reviewer may correct one that is wrong and names it under `Tests corrected:` in the review report. `packages/server/src/ai/**`, the other tasks' cases, eval.test.ts, builder.test.ts.

## Interfaces

- **First** compare the package's exports with what these files import. A name that is gone or changed: adapt here, say so under `Package changes:`.
- **If ai-map-types.ts still has the mark `TIMPKS09E replaces this`**: replace that function by the call of `proposePlan` with `types`, first of all; its tests pass unchanged.
- Every line under `Left for TIMPAS08:` gets an answer in the report: repaired (with the test) or not, with the reason. Every test finding likewise.
- **Limits at their edge**, each one below, at and above: 12 columns asked, 60,000 characters, names of 200, 20 rows, 5 examples of 80 characters, 50 objects, 200 fields, 2,000 map entries, the plan's byte limit, 50 entries of `stillToAsk`, 500 positions in `done.dates`, `timeLimitMs` of 0, −1, NaN, 19,999, 20,000, 20,001, and 5,000 ms left after the rules.
- **Reliability**: two calls at once for one tenant (usage of both counted, no shared state between them); the reader of the tenant's state fails for one and not for the other; no timer or listener stays behind after a call (100 calls, counted).
- **Time** of `buildMapRequest` and `mergeProposal` for the largest file (50 tables, 500 columns, 50 targets of 200 fields): each under 2 s; the script runs about a minute at most.
- **Small and plain**: no unused export, no second copy of a helper the server has, each file's header says what it is for. Nothing in these files names an object of the CRM template.

## Working on this machine

- Run `pg_ctlcluster 16 main start` and then `pnpm db:setup` before any test or verify.
- **Speed.** Run independent narrow checks at the same time in one shell call (`a & b & wait`, each with its own log and exit
  code), as long as they do not share a database or port: typecheck, lint and one test file without a database go together.
  A new measuring script takes about a minute at most. This never means leaving out a check.
- Print this step's checks (never edit autobuild/plan.json); those that read your report come after the report:
  `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPAS08').checks)console.log(c.cmd||c)"`
- **Full verify**, last and once, after your own checks pass. It takes 20 to 25 minutes and the gate does not run it for this step:
  `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpas08-verify.log 2>&1 &`, then, repeated until it ends,
  `timeout 540 sh -c 'until tail -n 1 .tmp/timpas08-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing meanwhile.
  Keep the log: the gate reads its last line. Only when that is `exit 0`, write `Verify: exit 0` on a line of its own in the report. A failing test of this
  track: repair the code. One elsewhere: run its file alone; if it passes, run the whole again and name it under
  `Verify notes:`; if it fails alone, report `STATUS: BLOCKED`. Never a skip, a retry, a raised limit, a loosened test.
- Under `autobuild/` write only `autobuild/reports/TIMPAS08.md`. Decisions go at the very end of docs/DECISIONS.md under
  `## Final build, track TIMPA` (add the heading if it is missing), one line each, starting `- TIMPAS08:`.
- Reviewer: do **not** run the full `pnpm verify`, whatever your general instructions say; after a change run this step's checks. The next
  builder's full verify covers what you leave.

## Done when

- `pnpm verify` exits 0 (run by you as above; the report has `Verify: exit 0`)
- `pnpm test packages/server/test/intake packages/server/test/ai-eval tools/kpi/test/intake-map.test.ts` passes, with at least 12 new tests titled `limit:` or `reliable:` in `ai-map-limits.test.ts`
- `node tools/kpi/intake-map.mjs --print --gate` exits 0
- the report has `Settled:` (each open line and its answer), `Package changes:`, `Fresh:` (what `intake-map-fresh.test.ts` prints now, beside TIMPAS06B's; a difference with its cause, never repaired for the figure), `Time:` and `Left open:`

## Out of scope

- New abilities, another model or effort, the documents (TIMPAS09).
