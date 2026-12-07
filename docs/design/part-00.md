# Design of run `part-00`: the checks every later part depends on

The requirements are in `autobuild/SPEC.md` (Q0.1 to Q0.8; after the run, in
`autobuild/archive/part-00/SPEC.md`). This run adds no product feature. It closes gaps in the
checks, so that a green result can be trusted by every later run. Steps are `P00S01` to `P00S08`.

## Q0.1 Frozen contracts are guarded (P00S01)

**Frozen files:** every file under `packages/<any>/test/contract/` at any depth, and every
`docs/contracts/*.md` (52 files today). Nothing is added under `docs/contracts/`.

**Manifest** `tools/contract-frozen.json`: `{ "version": 1, "hash": "sha256", "files": { "<path>": "<64 hex>" } }`,
paths sorted, the hash taken over the file's bytes. **Baseline** `tools/contract-baseline.json`:
the same shape plus `"run": "part-00"`, a copy of the manifest as P00S01 wrote it. It is never
edited again; the check holds the hash of the baseline file as a constant and fails when the
file differs, so the manifest and the baseline cannot be rewritten together unnoticed.

**Record line**, appended at the end of `docs/DECISIONS.md`, one line per changed file:

```
- CONTRACT 2027-01-14 | file: `packages/db/test/contract/client-role.allow.json` | sha256: <64 hex, or "removed"> | clause: tenancy.md §1.3 | reason: <one sentence> | review: autobuild/reports/P01S04.review.md
```

**Check** `tools/checks/frozen.mjs` (entry `frozen` of `tools/checks/index.json`, so `pnpm check`
and `pnpm verify` run it) fails when: a frozen file's hash differs from the manifest; a listed
file is gone; a file in the frozen folders is not listed; a manifest entry differs from the
baseline (changed, added or removed) and the last record line for that file does not carry
exactly the manifest's hash; a line starting `- CONTRACT ` does not have the form above or has
an empty or `TODO` field; the baseline file was edited. Fixtures under
`tools/checks/fixtures/frozen/` (changed, removed, added, unrecorded, wrong hash, incomplete
line) make `pnpm check:selftest` prove each failure (KPI KC).

**The review report** is written after the step's own gate, so `pnpm check` cannot ask for it.
`node tools/checks/frozen.mjs --reviewed` does: every record line's report must exist at its
path or, once a run is archived, at `autobuild/archive/<run>/reports/<same file name>`. It is
suite `frozen:reviewed` of `tools/accept/suites.json`, run by the acceptance step of every part.

**Command** `pnpm contract:record` (`tools/contract/record.mjs`) rewrites the manifest for every
frozen file that changed, appeared or went, and prints one skeleton record line per file with
`TODO` in clause, reason and review. The check stays red until the lines are filled in and
appended to `docs/DECISIONS.md`. `docs/HOWTO.md` gains "Change a frozen contract".
`tools/contract-pending.json` keeps its meaning.

## Q0.2 and Q0.3 Accessibility and the whole browser suite (P00S03)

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
removed: no element and no rule can be left out. New specs: `e2e/a11y/scan.spec.ts` (the scan
finds the old search-box markup, and finds nothing on clean markup) and
`e2e/a11y/search.spec.ts` (the box's states, keys, and a scan with the panel open).
`pnpm test:e2e` includes `e2e/a11y`, so the same fix turns its four failing tests green.

## Q0.4 and Q0.8 GitHub runs the browser suite; the fast gate starts no browser (P00S04)

`tools/e2e/browser.mjs` decides which Chromium `playwright.config.ts` launches. With
`E2E_BROWSER` unset (the build machine) it is the pre-installed one, `/opt/pw-browsers/chromium`,
as before; nothing is installed there. With `E2E_BROWSER=bundled` (set only by the GitHub job)
Playwright launches the Chromium that the job installed with
`pnpm exec playwright install --with-deps chromium`, in the same full-browser headless mode
(`channel: 'chromium'`). `.github/workflows/ci.yml` gains job `e2e`: PostgreSQL 16 service,
install, browser install, `pnpm db:setup`, `pnpm test:e2e`; every push and pull request, no
secret, no retry. `tools/checks/ci-workflow.mjs` requires that job and refuses a browser command
in job `verify`. A new check `e2e-gate` in `pnpm check` keeps the suite honest without running
it: no skipped, `fixme` or `only` test under `e2e/`, `retries: 0`, no axe exclusion. The pwa and
perf configurations and the upgrade rehearsal keep the fixed path: GitHub does not run them.
The job cannot run during the build; its first run on GitHub is on the launch checklist.

## Q0.5 A missed KPI is never a pass (P00S05)

`tools/accept/run.mjs` gives a suite that names a KPI (`"kpi": "K3"`) its result from two facts:
a command that fails is `fail`; a command that exits 0 is `pass` only when the reading in
`autobuild/kpi.json` has a value and `pass: true`, **`missed`** when it has a value and does not
pass, and `fail` when it has no value. `missed` is a fifth result beside `pass`, `fail`,
`not built` and `skipped`. `tools/checks/report.mjs` uses the same word for a KPI verdict, so
`docs/BUILD_REPORT.md` shows K3 as `missed`. Each `pnpm kpi:k<n>` still exits 0 when it measured;
with `--gate` it exits 1 on a miss. `pnpm accept:run --only <ids>` runs the named suites and
merges their entries into `docs/acceptance/suites.json` (each entry gets the time it was
taken, `at`); `--strict` exits 1 when a suite it ran is `fail`, `missed` or `not built`.

## Q0.6 No example among the real online steps (P00S02)

`packages/db/online/0001_example.ts` moves to `packages/db/test/fixtures/online/0001_example.ts`.
**A database on which it already ran** keeps its row in `meta.online_steps`: `pnpm db:online`
only acts on the steps that have a file, and now says so in one line
(`online: 1 recorded step(s) without a file, left as they are: 0001_example`). Nothing is
dropped, renamed or deleted, whether that row is `done` or half-way. A test proves both cases.
Numbers are not reused: the next step is `0003_…`.

## Q0.7 The build report tells the truth on security (P00S06)

A finding can now be `"step": "open"` with a reason that names its checklist item. F-01 and F-02
become `open` in `docs/security/findings.json` and its lock; the summary, the table and the R30
paragraph of `docs/BUILD_REPORT.md` say the same. `node tools/checks/findings.mjs --report`
(entry `findings --report` of `pnpm check`, with fixtures) fails when the table's state of a
finding, or the counts in the summary line `- Security: …`, differ from the findings file.

## The last two steps

P00S07 runs `pnpm accept:run --only verify,test:e2e,test:a11y,check:selftest,frozen:reviewed,kpi:k1,kpi:k2 --strict`
(K1, K2, KA, KB, KC). K3 to K7 are not measured again: no step touches what they measure, and
the K3 suite row keeps the MVP's reading with its date. P00S08 brings `docs/ARCHITECTURE.md`,
`docs/BUILD_REPORT.md`, `docs/RUNBOOK.md` and `docs/HOWTO.md` in line with the code.

## Choices made where the spec was open

- The record line carries no commit id: the line is committed with the change, so `git blame`
  on the line names the commit.
- A combobox with a dialog popup was chosen over a listbox, which would turn the result links
  into options and change keyboard use for everyone.
- `--report` is its own check in `pnpm verify`; the larger report check
  (`tools/checks/report.mjs`) stays outside, because a KPI measured by a gate would otherwise
  turn the next step's `pnpm verify` red.
- `docs/THREAT_MODEL.md` already says that the owner decided to fix F-01 and F-02; it is not edited.
