STATUS: DONE

Sign-in suite: 239.3 s, 237.7 s, 247.8 s
Verify: by TUI01S15
NOT FROM BLOCKS: no screen.

The suite took 332.8 s with one worker. It now runs two files side by side and takes 238 to 248 s, start-up included. The limit, the time-outs and the retries (0) are as they were.

## For the authors of later specs

1. Each test makes its own person (`newMember`, `makeAdmin`) and reads only that person's mail. Never sign in as `admin@acme.test` or another seeded person, and say who comes from Google or Microsoft only through `atProvider(page, provider, email)`.
2. acme, globex and gallery are read by many files: never change their rules. S17 may use the seeded workspace `basic`, which no file of this suite opens, in `policy.spec.ts` alone; it adds `basic` to the list `[GLOBEX, ACME]` that gets `signin.policy` in `playwright.second-factor.config.ts`, and to `LIKE` in `people.ts` (`viewer@basic.test`). `makeAdmin` knows acme only today.

## Measured

Before (one worker) and after (two workers, the first of the three runs). "Busy" is the share of all 4 CPUs.

| File | Tests before | Seconds before | Busy before | Tests after | Seconds after | Busy after |
| --- | --- | --- | --- | --- | --- | --- |
| start-up (reset, migrate, seed, servers) | | 30.2 | 37 % | | 33.7 | 33 % |
| a11y.spec.ts | 18 | 165.1 | 39 % | 14 | 149.8 | 71 % |
| a11y-authenticator.spec.ts (new, out of a11y) | | | | 6 | 60.8 | 73 % |
| again.spec.ts | 3 | 22.3 | 37 % | 3 | 24.9 | 61 % |
| arrival.spec.ts | 9 | 24.0 | 58 % | 9 | 32.8 | 74 % |
| flow.spec.ts | 8 | 22.1 | 54 % | 8 | 26.7 | 70 % |
| passkey.spec.ts | 3 | 10.6 | 57 % | 3 | 13.6 | 83 % |
| password.spec.ts | 3 | 10.4 | 54 % | 3 | 14.9 | 82 % |
| signin.spec.ts | 6 | 12.8 | 49 % | 6 | 18.0 | 83 % |
| social.spec.ts | 8 | 34.5 | 62 % | 8 | 40.2 | 67 % |
| all tests, wall time | 58 | 302.7 | 46 % | 60 | 205.7 | 71 % |

- The scans were more than half of the time, and the CPUs were half idle, so running files side by side was worth the most.
- One test takes about 27 % longer beside another file. The seconds of each test are in `.tmp/s14c-before.json` and `.tmp/s14c-r1.json` to `r4.json`.
- Longest test: 19.3 s of its 30 s before, 17.2 s at most in the three runs.

## What was built

- `playwright.second-factor.config.ts`: `workers: 2`; `fullyParallel` stays `false`.
- **Google and Microsoft.** The stand-in keeps one next person per provider, for whoever comes first, so two files could have taken each other's. `atProvider` now keeps tests of other files from that provider until its own browser has been there or its test is over.
- **Persons.** `invited()` invites through an administrator of its own, not `admin@acme.test`, whose codes three tests in two files read. The network test has its own member of gallery.
- **`a11y.spec.ts` is split.** The states of the second-factor page are in `a11y-authenticator.spec.ts`; the two shared helpers are in `scans.ts`.
- **The one fixed wait** (300 ms in `again.spec.ts`, before "nothing was asked") is gone. The test runs a second of the page's clock and then waits for the answer to a request of each tab; what the tabs had asked before it is noted by then.
- **Limits of the server**: nothing to do. A local run without `x-forwarded-for` is not counted per caller's address nor per address mailed (`rateLimitStorage`, `limitCodeRequests`). The tries that are counted are per person, and each test has its own.
- The line in `docs/HOWTO.md`, three lines in `docs/DECISIONS.md`.

## Done when

1. **The same titles before and after**: the JSON records compared for each of the three runs: `before 58 after 60 missing 0`. The two new titles are `the password set on the platform for a workspace, and a page without passwords (light)` and `(dark)`: the last two pages of the password scan, which took 23.0 s of its 30 s beside another file. The test with the old title keeps its first six pages. No scan, size or assertion was left out.
2. **Three runs in a row, exit 0, at most 270 s** (`pnpm test:second-factor --reporter=list,json`): `r1 exit 0 seconds 239.29`, `r2 exit 0 seconds 237.69`, `r3 exit 0 seconds 247.85`, each 60 passed.
   After these runs and the runs of the single files, one type annotation in `social.spec.ts` was corrected (it has no effect at run time). The suite then ran once more: exit 0, 214.9 s, 60 passed.
3. **Each file alone**, all exit 0: a11y-authenticator 92.2 s, a11y 175.6 s, again 62.8 s, arrival 68.6 s, flow 66.0 s, passkey 49.6 s, password 50.9 s, signin 54.1 s, social 75.1 s (73.5 s after the correction).
4. **`node autobuild/steps/tui01-checks.mjs light`**: exit 0 (`typecheck: exit 0`, `lint: exit 0`, `check: exit 0`), run again after the correction.

## Also tried

- The provider tests of `social.spec.ts` and `a11y.spec.ts` together, three times each, two workers: 27 passed.
- Three workers, once, on part of the tests and with an earlier form of `atProvider`: 1 of 18 failed. `what was shared and the choice to stay arrive` was still on its way after 5 s, with the CPUs 93 % busy. I read that as too little CPU, not as a mix-up of persons, but did not run it again. The suite stays at two workers.

Deviations:
- 60 titles, not 58, for the reason in point 1.
- `atProvider` has a new first argument, `page`. The cause itself, one next person per provider, is in `tools/idp-mock`, which is frozen for this step, so the tests take turns instead.
- `pnpm typecheck` does not read `e2e/`. The wrong annotation was found by a `tsc` of the folder by hand; besides missing declarations of `.mjs` files it has no finding now.

Existing code (rule 14): no search; the step is glue between tests and the installed Playwright.

Skipped: `pnpm verify`, as the brief says. GitHub's machine was not measured: this branch's suite has not run there with two workers.
