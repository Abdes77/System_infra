# TUI01S14c: review

No changes needed.

Sign-in suite: 220.8 s (my run on the step's code: exit 0, 60 passed, start-up included)
Verify: by TUI01S15

Ran: `pnpm test:second-factor` (above); `pnpm test:second-factor again.spec.ts -g "while the authenticator" --repeat-each=3`, twice, each with one deliberate defect in `apps/client/src/session-signal.ts` (taken out again, the file is as committed); `node autobuild/steps/tui01-checks.mjs light` (typecheck, lint, check: exit 0); the builder's comparison of titles on its records. `pnpm verify` was not run, as the brief says. I did not repeat the three runs in a row nor each file alone; for those I read the builder's records, `.tmp/s14c-runs.txt` (all exit 0).

## What was checked

- **Titles.** Before 58, after 60, missing 0, in each of the three records. The three tests per mode that moved to `a11y-authenticator.spec.ts` are the old text to the character. The password scan that was divided keeps all eight pages, with the same assertions.
- **The replaced wait in `again.spec.ts`.** It could have become too short to notice a request. With the rest of the other tab switched off, and then with the rest of the tab itself switched off, the test failed three times of three at `expect(asked).toEqual([])`. It still finds what it is there for.
- **Google and Microsoft.** The stand-in uses the next person up when it answers `authorize` (`tools/idp-mock/server.mjs`), so letting go at that response is late enough. The mark is also let go when the test's browser context closes. `social.spec.ts` and `a11y.spec.ts` are the only callers; the one test that goes to the provider without `atProvider` answers that request itself.
- **Shared mail and names.** The fake inbox writes each message whole and then renames it, so a file read while another test is mailed is never half a message. `unique` is random, so two workers cannot make the same address.
- **Shared persons and workspaces.** No test signs in as a seeded person any more. Ageing sign-ins, passwords, passkeys and unconfirmed addresses all name the test's own person. No test changes a workspace's rules.
- **Limits of the server.** As the report says: a local run without `x-forwarded-for` is not counted per caller nor per address mailed; tries of a password are counted per address.
- **Nothing loosened.** No retry, no longer time-out, no assertion, scan or size removed. No path the builder was not allowed to change is in the diff. Nothing was copied, so `THIRD_PARTY.md` needs no row.
- **The advice for S17.** The seed has the workspace `basic` with the same users as globex, and no file of the suite opens it.

## To know, no change

- A worker that is killed outright while it holds the mark of a provider leaves it for the rest of that run; later tests of that provider then fail after 20 s with "another test holds ...". Playwright empties the folder at the next start. It can only follow a crash, never hide one.
- Two workers were not measured on GitHub's machine; the first pull request shows it.

Changed frozen contract files: none.
