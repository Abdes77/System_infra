STATUS: DONE

Sign-in suite: 244.1 s, 248.4 s, 237.8 s
Verify: by TUI01S20
NOT FROM BLOCKS: no screen.

The suite runs three files side by side instead of two and takes 238 to 248 s, start-up included. The same suite took 303.1 s today before the change (S17 had read 340 to 385 s on a slower day; I did not see such a day, so there is no reading of the new suite on one). Time-outs, retries (0) and the server's limits are as they were.

## Measured

Before: two workers. After: three workers, the third of the three runs. "Busy" is the share of all 4 CPUs while the file ran, with whatever ran beside it.

| File | Tests | Seconds before | Busy before | Seconds after | Busy after |
| --- | --- | --- | --- | --- | --- |
| start-up (reset, migrate, seed, servers) | | 28.0 | 37 % | 31.1 | 37 % |
| a11y.spec.ts | 26, now 14 | 272.9 | 71 % | 150.4 | 83 % |
| a11y-account.spec.ts (new, out of a11y) | 6 | | | 68.5 | 80 % |
| a11y-rules.spec.ts (new, out of a11y) | 6 | | | 66.6 | 80 % |
| a11y-authenticator.spec.ts | 6 | 56.4 | 71 % | 55.4 | 82 % |
| account.spec.ts | 8 | 37.0 | 69 % | 36.2 | 85 % |
| again.spec.ts | 3 | 23.7 | 61 % | 22.7 | 83 % |
| arrival.spec.ts | 10 | 29.5 | 73 % | 37.9 | 90 % |
| devices.spec.ts | 2 | 7.7 | 78 % | 7.1 | 91 % |
| flow.spec.ts | 8 | 23.6 | 72 % | 29.4 | 90 % |
| passkey.spec.ts | 3 | 10.7 | 76 % | 11.0 | 91 % |
| password.spec.ts | 3 | 10.9 | 70 % | 12.4 | 88 % |
| policy.spec.ts | 5 | 23.8 | 67 % | 23.1 | 88 % |
| signin.spec.ts | 6 | 12.8 | 70 % | 16.8 | 90 % |
| social.spec.ts | 8 | 35.4 | 78 % | 35.4 | 76 % |
| all tests, wall time | 88 | 274.9 | 71 % | 206.6 | 83 % |
| all tests, added up | 88 | 544.3 | | 573.0 | |

The seconds of every test are in the JSON records `.tmp/s17b-before.json` and `.tmp/s17b-try1.json` to `try3.json`.

What each change gave (one run each for the first two rows):

| | Seconds | Busy during the tests |
| --- | --- | --- |
| as it was, two workers | 303.1 | 71 % |
| `a11y.spec.ts` divided, sign-ins by calls, two workers | 291.2 | 66 % |
| the same, three workers | 241.7 | 82 % |
| the same, no second least wait after a picture: the three runs | 244.1, 248.4, 237.8 | 83 % |

- Both workers were busy to the end before the change, so dividing `a11y.spec.ts` gains little by itself. It lets the third worker be used.
- The sign-ins by calls took about 55 s off the tests added up (544 to 489 s).
- The last row shows no gain in the whole; it is within the difference between two runs.

**Three workers stay**: every one of the four full runs with them was green, and all were faster than with two. The longest test took 19.0 s of its 30 s (17.7, 19.0 and 18.9 s in the three runs; 15.7 s before).

## What was built

- `playwright.second-factor.config.ts`: `workers: 3`.
- `a11y.spec.ts` keeps the sign-in pages; `a11y-account.spec.ts` and `a11y-rules.spec.ts` have the other two subjects. `scans.ts` has what they share (`scanOverPage`, `takePicture`).
- `signInThroughApi` in `people.ts`: the emailed code and, where needed, the second step, by the calls the pages make.

Each change of a preparation. The pages left out are proven by `signin.spec.ts`, `flow.spec.ts` and `arrival.spec.ts`:
1. `enrolThroughApi` (`people.ts`): signs in by calls, no longer over the page and the start page.
2. `addPasskey` (`people.ts`): the same, on the platform address.
3. `a11y-account.spec.ts`: the sign-ins with a backup code before the account page opens.
4. `a11y-rules.spec.ts`: the administrator's sign-in; the start page is not loaded before the page that is scanned.
5. `a11y.spec.ts`, the window to sign in again: the sign-in with the authenticator before it.
6. `a11y-authenticator.spec.ts`, "of one's own free will": the two sign-ins before the page that is scanned.
7. `account.spec.ts`: the first sign-in of "new codes and removal" and of the two tests with a sign-in that is too old. The old and the new backup code are still tried on the page.
8. `again.spec.ts`: the first sign-in of the three tests; the form is the first page that opens.
9. `devices.spec.ts`: the three browsers of one person. The second test is unchanged.
10. `policy.spec.ts`: the administrators and the second browsers; a second browser still has its start page open.
11. `a11y-rules.spec.ts`: the page rests for at least 500 ms before its picture. The scan that follows at once no longer waits those 500 ms again; it still asks that nothing moves, loads or changes (`leastMs: 0`, which `e2e/journey.ts` uses too). The scan in the second language is unchanged.

Left on the page on purpose: `social.spec.ts`, `passkey.spec.ts` (its third test) and `arrival.spec.ts`, where a second person comes after the first in one browser and what the page itself leaves behind may matter.

`waitForTimeout(500)` in `account.spec.ts` stays: it gives the page time to do something wrong, so it is part of what the test proves.

## Done when

1. **The same titles**: the JSON records compared for each of the three runs: `before 88 after 88 missing 0 new 0`. The scans that note what windows and switches they read are the same too: 57 before, 57 after, equal names and numbers. The 30 pictures of the account page and the rules were made anew; one was looked at.
2. **Three runs in a row, exit 0, at most 290 s** (`pnpm test:second-factor --reporter=list,json`): `try1 exit 0 seconds 244.129`, `try2 exit 0 seconds 248.350`, `try3 exit 0 seconds 237.808`, each 88 passed. Between the second and the third only `docs/` changed.
3. **Each file alone**, all exit 0: a11y 159.3 s, a11y-account 83.3 s, a11y-authenticator 74.2 s, a11y-rules 84.4 s, account 66.0 s, again 51.6 s, arrival 64.4 s, devices 39.4 s, flow 57.4 s, passkey 44.3 s, password 47.5 s, policy 58.4 s, signin 58.3 s, social 80.5 s.
4. **`node autobuild/steps/tui01-checks.mjs light`**: exit 0 (`typecheck: exit 0`, `lint: exit 0`, `check: exit 0`).

`pnpm typecheck` does not read `e2e/`; a `tsc` of the folder by hand finds only the missing declarations of `.mjs` files.

## For the steps that follow

- Room: about 170 s under the limit of 420 s at today's speed.
- `a11y.spec.ts` (150 to 160 s) starts second and ends with the other two workers. A new scan goes into the file of its subject or a new one, not into `a11y.spec.ts`.
- With three workers the CPUs are 83 % busy and a test takes longer than alone. A new test should stay below about 15 s in the full run.

Deviations:
- One word in `docs/HOWTO.md`, outside "Owns": the line about this suite said that two files run side by side; it says three now.
- S14c had one failure in its single try of three workers (`what was shared and the choice to stay arrive`, still on its way after 5 s). It did not come back in the four full runs here.

Existing code (rule 14): no search; the step is glue between tests and the installed Playwright.

Skipped: `pnpm verify`, as the brief says. GitHub's machine was not measured: three workers have not run there yet.
