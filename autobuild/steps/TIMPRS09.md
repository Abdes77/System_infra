# TIMPRS09: Acceptance and documents

## Gate

The gate runs this step's own checks and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. The full
`pnpm verify` takes 1,150 to 1,370 s, more than one shell call may last (600 s), so you run it once and last, like this:

    pg_ctlcluster 16 main start; mkdir -p .tmp; (pnpm verify > .tmp/timpr-verify.log 2>&1; echo "exit $?" >> .tmp/timpr-verify.log) &
    timeout 540 sh -c 'until tail -1 .tmp/timpr-verify.log | grep -q "^exit "; do sleep 10; done'    # repeat until it returns 0
    cp .tmp/verify/vitest.json .tmp/timpr-verify-TIMPRS09.json    # only after "exit 0"

Start no other `tools/verify.mjs` or `pnpm verify` while it runs (it empties `.tmp/verify`), and change no file outside `docs/` and your report after
it began, else run it again: the gate compares the times. A later attempt needs a run of its own. Report line: `Verify: exit 0 in <s> s`.
Never raise a limit, add a skip, retry, `only`, `todo`, `fails`, nor remove or loosen a test (`docs/HOWTO.md`, "Keep `pnpm verify` under its limit").

Your full `pnpm verify` is the acceptance run of the track. The `verify` suite of `pnpm accept:run` stops at a fixed 1,000 s and cannot pass on this machine, so the spec's `pnpm accept:run --only verify,check:selftest --strict`
is run without `verify` (`autobuild/CHAIN_C.md` differences 5 and 8). Say so in a `docs/DECISIONS.md` line. This step has no reviewer: the checks read what you write.

## Outcome

The track's acceptance commands have run, their readings are in the report, and the documents say what is built.

## Read

- `autobuild/SPEC.md` (Q40.31, KPIs), `autobuild/CHAIN.md` "A track is finished when", `autobuild/CHAIN_C.md` differences 5, 8, 9
- `packages/intake-files/src/` (describe the code, not the design), `autobuild/reports/TIMPRS01.md` to `TIMPRS08.md` with the `.review.md` files
- `docs/ARCHITECTURE.md` sections 1, 2, 6h; `docs/HOWTO.md` "Add a country pack" (form); the last section of `docs/BUILD_REPORT.md`; `docs/KPI_LOG.md` (last rows)

## Owns

`docs/ARCHITECTURE.md`, `docs/HOWTO.md`, `docs/BUILD_REPORT.md`, `docs/KPI_LOG.md`, the TIMPR section of `docs/DECISIONS.md`, `THIRD_PARTY.md` (only if a file was copied), `autobuild/kpi.json` (written by the KPI command).

## Do not change

- `packages/intake-files/**` and `autobuild/steps/timpr-checks.mjs` (protected): a failure there is reported as `STATUS: BLOCKED`, with the command and its output.
- Never: `packages/intake` (another track builds it), `tools/`, `vitest.config.ts`, `package.json` at the
  root, any other package or app, `autobuild/` except your report. In the lists other chains also change
  (`pnpm-workspace.yaml`, `tools/checks/layout.mjs`, `tools/checks/pins.mjs`, `.dependency-cruiser.cjs`) lines are only added.
- Rule 14 of `autobuild/RULES.md` holds here too: no copied text; `THIRD_PARTY.md` gets a row for each file any step copied (none expected).
- Lines of other tracks in the documents.

## The documents

- `docs/ARCHITECTURE.md`: a row of `packages/intake-files` in the components table (server); a rule line beginning ``- `packages/intake-files` `` in section 2, and its line in the import list above it; a section with the next free letter,
  `## 6<letter>. File readers of intake (track TIMPR)`: what `readSource` answers, one line per limit with its member name and default (`maxBytes` 52,428,800 and so on), where each limit is enforced, the packages used and why, the fixed limits G8, G9 and G11 to G13 of `TIMPR-DETAILS.md`, the near-limit readings of TIMPRS07 and TIMPRS08.
- `docs/HOWTO.md`: `## Read a file of a new format in intake`: choose a package (rule 14), the kind, the reader on the budget, fixed and hostile cases, the damage group, the notice and error codes (a new code changes design 14.2), the checks to run.
- `docs/BUILD_REPORT.md`: `## Final build, track TIMPR` in the form of the last track's section.
- `docs/KPI_LOG.md`: one row `| <date> | TIMPRS09 | KIMP10 | ... | ... |`. The rows of K6 are written by its command; write none by hand.

## Done when

- These ran to their end with exit 0, with their times in the report: `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict`, `pnpm test packages/intake-files --reporter=default`, the full `pnpm verify`. `pnpm kpi:k6 --gate` is run by the gate; run it once yourself for the reading.
- `node autobuild/steps/timpr-checks.mjs docs`, `kimp10`, `frozen`, `surface`, `bundle` and `shared` exit 0.
- The report has the three lines `KIMP10 fixed:`, `KIMP10 hostile:`, `KIMP10 damaged:` as printed, and `K6: <reading> (before: <reading>)`; before is `K6` in `git show <merge base with origin/main>:autobuild/kpi.json`. The shell may not be more than 0.5 kB larger.
- `Deploy: nothing` with its reason (no migration, no procedure, no online step, no app imports the package).
- `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'` prints nothing (`git fetch origin main` first).
- Each named line stands at the start of its line with its value on it (a list may follow). `Settled details:` lists every line of `TIMPR-DETAILS.md` that was built differently, or `none`; `Accepted deviations:` its last section, one line each.
- `Near-limit reads:` and `For the chain session:` say in plain words that a full valid workbook at the default limits takes more than 512 MB and 5 s (the readings of TIMPRS04, TIMPRS07 and TIMPRS08; `autobuild/SPEC.md` assumes it does not), so that TIMPS lowers its limits or reads in a child process;
  that TIMPK and TIMPS should know the accepted deviations; that `vcard4` was not used and why; that `packages/server` may not import the package yet; that NUL characters stay in cells of JSON and workbooks, which PostgreSQL text refuses (TIMPP); what the two reports of TIMPRS08 leave open; and that `pnpm test:e2e` runs at the closing.

## Main

`origin/main` has moved on; do not merge it. The closing merges it when the track is at the head of the lane. Commands that compare with main use the merge base.

## Out of scope

`pnpm test:e2e`, K1 and K2 (no tenant data is touched), the pull request: the closing does them.
