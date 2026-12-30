# TUI01S17b · The sign-in suite: room for the steps that follow

## Outcome

`pnpm test:second-factor` takes at most 290 s on this machine, start-up included, with every test it has today. It took 340 to 385 s after S17, and S18, S19 and S21 still add tests under the limit of 420 s, which stays.

## Read

- autobuild/steps/TUI01S14c.md, autobuild/reports/TUI01S14c.md and its review: what was done, what two files share, what a spec must keep to
- autobuild/reports/TUI01S17.md and its review (the times); playwright.second-factor.config.ts; e2e/second-factor/*; .github/workflows/ci.yml, job `second-factor`

## Owns

- playwright.second-factor.config.ts, e2e/second-factor/**, lines at the end of docs/DECISIONS.md

## What to build

1. Measure: seconds of each file and test (JSON report into `.tmp/`), and how busy the 4 CPUs are with two workers. The table goes into the report.
2. `a11y.spec.ts` (about 320 s in all) sets the pace, because one file runs in one worker. Divide it by its subject: the sign-in pages, the account page, the sign-in rules (`a11y-account.spec.ts`, `a11y-rules.spec.ts`). Titles, scans, sizes and pictures all stay.
3. Then try three workers. Keep them only if three runs in a row are green and faster and no test comes near its own 30 s; else keep two and say what the readings were. GitHub's machine has 4 CPUs too.
4. Find what is spent without proving anything: signing the same kind of person in by the pages where another test proves those pages already (a session made the way `people.ts` can, by the server's own calls), a wait for a fixed time, a page loaded twice. Change the preparation only, never what a test proves; each such change is one line in the report.

No time-out raised, no retry, no assertion, scan, size, language or picture removed or loosened. No product code, no change of the server's limits.

## Done when (do NOT run `pnpm verify`)

- the same titles run before and after (compare the two JSON records; the report says the count, 88 or more)
- three runs in a row with exit 0, each at most 290 s; the report has the line `Sign-in suite: <a> s, <b> s, <c> s`
- each spec file also passes alone
- `node autobuild/steps/tui01-checks.mjs light` exits 0; the report has the line `Verify: by TUI01S20`

If 290 s cannot be reached without breaking a rule above, keep the best that is green three times, at most 340 s, say where the time goes, and write `STATUS: DONE`.

`NOT FROM BLOCKS`: no screen.

## Out of scope

Product code, `pnpm test:e2e`, new tests of behaviour.
