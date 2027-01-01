# TUI01S17b: review

One problem found and repaired.

Sign-in suite: 234.1 s, 232.4 s, 233.8 s (after my change: three runs in a row, exit 0, 88 passed each, start-up included)
Verify: by TUI01S20

Ran: `pnpm test:second-factor` three times in a row (above); `arrival.spec.ts` alone (exit 0, 68.3 s) and `a11y-authenticator.spec.ts` alone (exit 0, 81.0 s), the two files my change touches most; `node autobuild/steps/tui01-checks.mjs light` (typecheck, lint, check: exit 0). `pnpm verify` was not run, as the brief says. The other files I did not run alone again; for those I read the builder's records (`.tmp/s17b-times.txt`, all exit 0).

## Found

1. **Low: the sign-in by calls could run from a live page of the app** (`signInThroughApi` in `e2e/second-factor/people.ts`). The sign-ins on the page began by opening `/login`; the new helper opened nothing when the page already stood on that host. Its comment says the page stands "on an address of `host` that is no page of the app", which was not so in `arrival.spec.ts` (the enrolment after the expired cookie) and `a11y-authenticator.spec.ts` ("of one's own free will"). There the app saw the missing cookie and went to `/login` by itself while the calls were being made.
   - Seen with a throw-away spec: in 6 of 6 tries the app moved to `/login` and sent its own requests between the calls. No test failed from it, in the builder's runs or in mine; it was a possible cause of a rare red run.
   - Changed: the helper first opens `/api/health` of the host, then clears the cookies. The same spec then saw no move and no request of the app, 6 of 6. That spec is deleted: the brief keeps the titles as they are, so there is no new test for this.

## Checked, no change

- **Titles and scans.** Before 88, after 88, missing 0, new 0, in the builder's three records and in my three; the 57 records of windows and switches are equal. The scans and assertions of `a11y.spec.ts` are all in the three files; only the checks of the address right after a prepared sign-in went with the pages.
- **What the pages still prove.** The emailed code, the code of the app and a backup code are still entered on the pages, on acme and on the platform (`signin`, `flow`, `arrival`, `account`).
- **`leastMs: 0` in `a11y-rules.spec.ts`.** The 500 ms pass right before it, for the picture, and the scan still waits for 100 ms without movement, change or a sign of loading. Not a loosened scan.
- **Three workers.** Google and Microsoft are still held by one test at a time, persons are each test's own, and acme's rules are changed by nobody. The longest test took 18.0 s of its 30 s in my runs.
- **Nothing loosened.** No time-out raised, no retry, no product code, no path the builder was not allowed to change. The word in `docs/HOWTO.md` outside "Owns" is right. Nothing was copied, so `THIRD_PARTY.md` needs no row.

## To know

- Three workers have not run on GitHub's machine yet; the first pull request shows it.

Changed frozen contract files: none.
