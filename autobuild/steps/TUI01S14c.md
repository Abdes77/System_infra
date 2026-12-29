# TUI01S14c · The sign-in suite runs its files side by side

## Outcome

`pnpm test:second-factor` takes at most 270 s on this machine, start-up included, with every test it has today, so that the later steps (S15, S17, S18, S19, S21) have room under its limit of 420 s. The limit stays 420 s.

## Read

- autobuild/steps/TUI01B-DESIGN.md, sections 6 and 7
- playwright.second-factor.config.ts, all of e2e/second-factor/ (`people.ts` first), tools/e2e/reset.mjs, tools/e2e/browser.mjs, .env.e2e
- .github/workflows/ci.yml, the job `second-factor`; docs/HOWTO.md line 655
- how the server counts sign-in attempts and sent codes (per address of the caller, per person): search packages/server/src/auth and packages/server/src/routes/signin.ts for the limits; read only

## Owns

- playwright.second-factor.config.ts, e2e/second-factor/**, one line in docs/HOWTO.md, lines at the end of docs/DECISIONS.md

## What to build

1. Measure first: seconds of each test and file, of the start-up, and the use of the CPUs while it runs (`--reporter=json` into `.tmp/`). The report has the table.
2. Two workers, files side by side, tests inside a file in their order (`fullyParallel: false`), unless the measurement shows another cause that is worth more. This machine and GitHub's have 4 CPUs, and the stack itself needs some of them: try 2, and 3 only when 2 is not enough.
3. What makes two files disturb each other is removed at its cause: each test has a person, and where it changes something shared a workspace, of its own; a mail or a code is looked up by its own address; no test depends on the order of the files. A limit of the server that two files share (attempts per caller's address) is met by giving the tests callers of their own where the suite can, never by changing or loosening the server.
4. A file that takes much longer than the others (`a11y.spec.ts`) may be split into two files; every title stays.
5. Waits for a fixed time are replaced by waits for what they wait for. No time-out is raised, no retry added, no assertion removed or loosened, no scan or size left out.

## Done when (do NOT run `pnpm verify`)

- the same titles run before and after (compare the two JSON records; the report says so with the count, 58 or more)
- three runs in a row with exit 0, each at most 270 s; the report has the line `Sign-in suite: <a> s, <b> s, <c> s`
- each spec file also passes alone
- `node autobuild/steps/tui01-checks.mjs light` exits 0; the report has the line `Verify: by TUI01S15`
- the report says in two lines what the authors of later specs must keep to (S17 changes a workspace's rules: which workspace may it use)

If 270 s cannot be reached this way, say what the time is spent on, keep the best reading that is green three times and write `STATUS: DONE` with the numbers: below 330 s the later steps can still work.

`NOT FROM BLOCKS`: no screen.

## Out of scope

Product code, `pnpm test:e2e` and its configuration, new tests of behaviour.
