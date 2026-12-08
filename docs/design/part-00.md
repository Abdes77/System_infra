# Design of track T00 (part 0): the checks every later part depends on

The requirements are in `autobuild/SPEC.md` (Q0.1 to Q0.8; after the track closes, in
`autobuild/archive/T00/SPEC.md`). This track adds no product feature. It closes gaps in the
checks, so that a green result can be trusted by every later track. Steps are `P00S01` to
`P00S13`, ordered by what they depend on. Where behaviour can be pinned by tests, a stronger
model writes the tests in a step of their own (P00S01, P00S04); the step that implements
depends on it and cannot change them.

## Q0.1 Frozen contracts are guarded (P00S01 tests, P00S02 code)

**Frozen files:** every file under `packages/<any>/test/contract/` at any depth, and every
`docs/contracts/*.md` (52 files today). Nothing is added under `docs/contracts/`.

**Manifest** `tools/contract-frozen.json`: `{ "version": 1, "hash": "sha256", "files": { "<path>": "<64 hex>" } }`,
paths sorted, the hash taken over the file's bytes. **Baseline** `tools/contract-baseline.json`:
the same shape plus `"run": "T00"`, a copy of the manifest as P00S02 wrote it. It is written
once; the check holds the hash of the baseline file as a constant and fails when the file
differs, so the manifest and the baseline cannot be rewritten together unnoticed.

**Record line**, appended at the end of `docs/DECISIONS.md`, one line per changed file:

```
- CONTRACT 2027-01-14 | file: `packages/db/test/contract/client-role.allow.json` | sha256: <64 hex, or "removed"> | clause: tenancy.md §1.3 | reason: <one sentence> | review: autobuild/reports/T01S04.review.md
```

**Merge line.** Two tracks will change different clauses of one contract document. After
`main` is merged into the second track, the file has a third hash and both sides changed the
same manifest line. The merged file gets a line that needs no clause and no review of its own:

```
- CONTRACT 2027-01-20 | file: `docs/contracts/tenancy.md` | sha256: <merged> | merge of: <hash A>, <hash B>
```

A merge line is no way round the review. It is valid only when the two hashes differ, each
has a complete record line of its own for that file, and neither is already a parent of
another merge line; and `--reviewed` (below) asks git for a merge commit whose two parents
hold the file at exactly these two hashes. Anything else is a change, with its own record
and review.

**Check** `tools/checks/frozen.mjs` (entry `frozen` of `tools/checks/index.json`, so `pnpm check`
and `pnpm verify` run it) fails when: a frozen file's hash differs from the manifest; a listed
file is gone; a file in the frozen folders is not listed (also in a sub-folder or in a new
package); a manifest entry differs from the baseline and the last record line for that file
does not carry exactly the manifest's hash; a record line does not have the form or has an
empty or `TODO` field; a merge line names a hash without a record, the same hash twice, or
a hash that already is a parent of another merge line; the baseline was edited;
the manifest or the baseline is missing or unreadable. Every failure names the HOWTO section
"How to change a frozen contract". Twelve fixtures under `tools/checks/fixtures/frozen/` make
`pnpm check:selftest` prove each failure (KPI KC).

**The review report** is written after the step's own gate, so `pnpm check` cannot ask for it.
`node tools/checks/frozen.mjs --reviewed` does: for every record line the report
`<step id>.review.md` must exist at `autobuild/reports/` or, once the track is closed, at
`autobuild/archive/<track id>/reports/`, and must name the changed file by its full path
(the brief of a step that changes a frozen file tells its reviewer to list each one); for
every merge line the merge commit must exist in git. It runs as suite `frozen:reviewed` at
every track's acceptance and, in the GitHub workflow, on every pull request into `main`,
where the checkout takes the whole history (`fetch-depth: 0`).

**Command** `pnpm contract:record` (`tools/contract/record.mjs`) rebuilds the manifest from the
files on disk, whatever state the manifest is in (missing, conflict markers, not JSON), and
prints a skeleton line only for a path whose last record line does not already carry the new
hash. It prints the merge form only when `HEAD` is a merge commit (or a merge is in progress,
`MERGE_HEAD`) whose two parents hold the file at two different recorded hashes; otherwise the
normal skeleton with clause, reason and review. `docs/HOWTO.md` gains "How to change a frozen contract", including what to do after
merging `main` and for a track that was cut before the guard reached `main`.
`tools/contract-pending.json` keeps its meaning.

## Q0.2 and Q0.3 Accessibility and the whole browser suite (P00S04 tests, P00S05 fix)

**The search box** (`apps/client/src/views/search.tsx`) had `aria-expanded` on an element whose
role (`searchbox`) does not allow it. The element is fixed, not excluded: the input becomes a
combobox (`role="combobox"`, `aria-haspopup="dialog"`, `aria-expanded`, `aria-controls`), and
the results panel becomes a named dialog (`role="dialog"`, `aria-label` from the catalog key
`shell:recordSearch.results`). A dialog is the one popup role of a combobox that may hold links,
so the results stay links, Tab still reaches them, and nothing changes for sighted users. A
screen reader announces a combobox with a popup (typing opens results) and "collapsed" or
"expanded" (whether it is open). Arrow Down moves from the input to the first result; Escape
closes the panel from anywhere inside it and returns to the input.

**Every screen is scanned.** `e2e/a11y/scan.ts` asserts with `expect.soft`, so a test goes on to
its next screen after a finding and fails at its end with the findings of all its screens. A
test that passes has therefore scanned every screen it names. The unused `exclude` argument is
removed. New specs: `e2e/a11y/scan.spec.ts` (the scan finds the old search-box markup, and
finds nothing on clean markup) and `e2e/a11y/search.spec.ts` (the box's states, keys, and a
scan with the panel open). `pnpm test:e2e` includes `e2e/a11y`, so the same fix turns its four
failing tests green.

**A failing test cannot be deleted into a pass.** P00S04 records the number of browser tests
as `minPassed` on the suites `test:e2e` and `test:a11y` of `tools/accept/suites.json`; the
acceptance runner stores Playwright's counts in each entry, and
`node tools/accept/run.mjs --floor` fails below that number or with any failed, skipped, flaky
or not-run test. A later track that adds browser tests raises the numbers with
`node tools/accept/run.mjs --floor --raise`, which sets `minPassed` to the passed count of a
passing entry when that is larger and never lowers it; after merging `main` the larger of
the two numbers is kept, the suite is run and `--floor --raise` follows.

## Q0.4 and Q0.8 GitHub runs the browser suite; the fast gate starts no browser (P00S06, P00S07)

`tools/e2e/browser.mjs` decides which Chromium `playwright.config.ts` launches. With
`E2E_BROWSER` unset (the build machine) it is the pre-installed one, `/opt/pw-browsers/chromium`,
as before; nothing is installed there. With `E2E_BROWSER=bundled` (set only by the GitHub job)
Playwright launches the Chromium that the job installed with
`pnpm exec playwright install --with-deps chromium`, in the same full-browser headless mode
(`channel: 'chromium'`). `.github/workflows/ci.yml` gains job `e2e`: PostgreSQL 16 service,
install, browser install, `pnpm db:setup`, `pnpm test:e2e`; every push and pull request, no
secret, no retry; one run per branch at a time (`concurrency`, a newer push cancels the older
run, except on `main`), because every gate of up to six tracks pushes. Job `verify` checks
out the whole history (`fetch-depth: 0`) and gains, on pull requests into `main`, the steps
that run `node tools/checks/frozen.mjs --reviewed` (P00S06) and
`node tools/checks/e2e-gate.mjs --reviewed` (P00S07). `tools/checks/ci-workflow.mjs` requires
the job, the checkout depth and both steps with their condition, and refuses a browser
command in job `verify`, and in job `e2e` a secret, a retry, `continue-on-error`, a
condition and a missing `concurrency` (eleven fixtures after P00S06, twelve after P00S07).
The workflow runs on every push of the track's branch: P00S07 reads the first run of job `e2e`
through `gh api` and repairs the workflow if it is the cause; P00S11 reads the latest run and
records its id. The pwa and perf configurations and the upgrade rehearsal keep the fixed path:
GitHub does not run them.

A new check `e2e-gate` in `pnpm check` keeps the suite honest without running it: no skipped,
`fixme`, `fail` or `only` test under `e2e/`, `retries: 0` everywhere, no `grep` or changed
`testIgnore`, no retry or filter flag in a script, no axe exclusion. A legitimate exception is
an entry in `tools/e2e-gate-allow.json` (file, test, form, reason, review report); the file
starts empty, and `node tools/checks/e2e-gate.mjs --reviewed` (suite `e2e-gate:reviewed`)
requires the report. Without the allow-list a later track with a real conditional test could
only weaken the check. A test proves that neither `tools/verify.mjs`, nor a registered check,
nor a fast test starts a browser.

## Q0.5 A missed KPI is never a pass (P00S08 rules, P00S09 wiring)

The rule lives in one place, `tools/kpi/lib.mjs`: `kpiVerdict(entry)` is `pass`, `missed` (a
value that does not meet the target) or `none`; `record(kpi, reading, argv)` writes the
reading and returns the exit code, 1 only for a miss under `--gate`. `tools/accept/run.mjs`
gives a suite that names a KPI its result from two facts: a command that fails is `fail`; a
command that exits 0 gets the reading's verdict, **`missed`** being a fifth result beside
`pass`, `fail`, `not built` and `skipped`. `tools/checks/report.mjs` uses the same word, so
`docs/BUILD_REPORT.md` shows K3 as `missed`. Each `pnpm kpi:k<n>` still exits 0 when it
measured; with `--gate` it exits 1 on a miss. `pnpm accept:run --only <ids>` runs the named
suites and merges their entries into `docs/acceptance/suites.json` (each entry gets the time
it was taken, `at`); `--strict` exits 1 when a suite it ran is `fail`, `missed` or `not built`.

## Q0.6 No example among the real online steps (P00S03)

`packages/db/online/0001_example.ts` moves to `packages/db/test/fixtures/online/0001_example.ts`.
**A database on which it already ran** keeps its row in `meta.online_steps`: `pnpm db:online`
only acts on the steps that have a file, and now says so in one line
(`online: 1 recorded step(s) without a file, left as they are: 0001_example`). Nothing is
dropped, renamed or deleted, whether that row is `done` or half-way. A test proves both cases.
A number is never used twice: each part uses its own block `<NN>00` to `<NN>99`
(`autobuild/CHAIN.md`, rule 1); `0001` was the example.

## Q0.7 The build report tells the truth on security (P00S10)

A finding's `step` can be `open` (with a reason that names its checklist item, which must
exist) or a step id of the chain. F-01 and F-02 become `open` in `docs/security/findings.json`
and its lock. Closing a finding is one defined edit: `step` becomes the closing step's id and
`closedBy` names its test; `--closed <step id>` checks it for any step of the chain. A step
id is `/^(P\d{2}|T[A-Z]?\d{1,2}[A-Z]?)S\d{2,3}[a-z]*$/` (`P00S10`, `TS9S03`, `TF14S01`,
`T01AS05a`, `T12BS07`).
`node tools/checks/findings.mjs --report` (entry `findings --report` of `pnpm check`, with
fixtures) fails when a table row's state or the summary line `- Security: …` differs from the
findings file. `--report --write` regenerates that line and the wrong cells from the findings
file, so tracks that both changed a finding do not conflict on a hand-edited line.

## The last steps (P00S11 to P00S13)

P00S11 runs `pnpm accept:run --only verify,test:e2e,test:a11y,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k6 --strict`
and `pnpm accept:run --only kpi:k3`, then `--floor`. K3 is measured because the runner of the
online steps, which K3 calls, changed; it is reported, not judged: its entry reads `missed`,
or `fail` when the run ended without a reading (a statement timeout, as in the MVP's final
run), and the gate only refuses a `pass` that the reading does not carry. K6 is measured
because the search box is part of the shell. K4 and K5 are not measured: the track adds no migration, no
online step and does not touch signup. The step repeats every test an earlier gate flagged as
flaky, and reads job `e2e` on GitHub: its report holds one line `GITHUB_E2E: green <run id>`,
`GITHUB_E2E: red <run id>, repaired: <what>` or `GITHUB_E2E: not seen (<the error>)`, and for
a red run it may repair the workflow, `tools/e2e/browser.mjs` or `playwright.config.ts`.
P00S12 writes the readings into `docs/BUILD_REPORT.md`;
P00S13 brings `docs/ARCHITECTURE.md`, `docs/RUNBOOK.md` and `docs/HOWTO.md` in line with the code.

## Choices made where the spec was open

- The record line carries no commit id: the line is committed with the change, so `git blame`
  on the line names the commit.
- A combobox with a dialog popup was chosen over a listbox, which would turn the result links
  into options and change keyboard use for everyone.
- `--report` is its own check in `pnpm verify`; the larger report check
  (`tools/checks/report.mjs`) stays outside, because a KPI measured by a gate would otherwise
  turn the next step's `pnpm verify` red.
- "K3 not worse" is reported, not gated: no step of this track may repair K3's timing, so a
  slow or missing reading must not stop the track. P00S12 writes into the build report
  whether a reading was recorded and how it compares with 700 ms (the audit measured 570 to
  627 ms on this machine with unchanged code); the 300 ms target is T01's.
- `docs/THREAT_MODEL.md` already says that the owner decided to fix F-01 and F-02; it is not edited.
