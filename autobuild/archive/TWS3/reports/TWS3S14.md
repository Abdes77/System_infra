STATUS: DONE

# TWS3S14 · End to end in a browser, and the seams put right

One new browser test, `e2e/site-visits.spec.ts`, sends seven visitors through a real website side by side. One seam from S08 is closed: a yes by hand now holds when only scripts see the browser's signal. One fault was found while reading: an IP address was kept as the referring host.

**The admin's page is not tested**: S12 and S13 are not built, so there is no screen *Website visitors* and no *Forget a visitor* to open (see "Plan changes needed", S13).

## Item 1: the cookies

Chromium 159 takes both `__Host-` cookies with `Secure` on `http://<name>.sites.localhost:3103`. Names and attributes are unchanged, and the test reads each attribute.

## Done when

1. **`pnpm test:e2e e2e/site-visits.spec.ts e2e/sites.spec.ts`, three times in a row**: exit 0 each.

   | Run | Whole command | site-visits | sites |
   | --- | --- | --- | --- |
   | 1 | 158 s | 1.1 min, passed | 42.4 s, passed |
   | 2 | 141 s | 1.1 min, passed | 42.9 s, passed |
   | 3 | 144 s | 1.1 min, passed | 42.5 s, passed |

   Three runs before these were red in `sites.spec.ts`, by my fault: both files used `fjord`, and the site app keeps a feature for 20 s, so the next website still asked `where`. The new test now uses `gallery`. `fjord` would also have failed in the whole suite: its administrator would have asked for a sixth code within the hour, and five are allowed.
2. **`pnpm test packages/server/test/sites packages/server/test/isolation/sites.test.ts packages/site tools/dev`**: exit 0, `Test Files 113 passed (113)`, `Tests 3291 passed (3291)`.
   **`node tools/checks/e2e-gate.mjs`**: exit 0, `the browser suite is whole (0 recorded exceptions)`.
3. **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`**: `verify: ok` each. `site.js` is 6,971 of 15,000 bytes gzip.
4. **Every server is stopped**: none is running.

Also run, because the change reaches them: `pnpm test tools/kpi/test/sites.test.ts tools/accept tools/test packages/server/test/request-path apps/site`: exit 0, 34 files, 602 tests passed. `pnpm verify` was not started (brief). The browser suite as a whole was not run.

**What the test adds to the suite: about 66 s**, most of it the one wait for the worker's fold. With the 2,331 s the brief names that is about 2,397 of 2,400 s, before main's newer tests. No limit was raised and no other test shortened; `minPassed` went from 297 to 298.

## What the browser test holds

Each visitor's requests go through a small proxy of the test, which writes down all that leaves the browser.

- **Sweden**: read to the end before an answer: only `where`, no cookie, no storage of five kinds; the ticket at the first touch; refused, silent on the next page; yes by the footer link. After the fold the sums of two pages equal exactly what left the browser.
- **Two tabs**: question open, link followed, yes there, Back: one view. A yes while a no is on its way: a new visitor and a new view. A no in the other tab: nothing more leaves, nor after Back.
- **United States**: `not_asked`, the view stored after one second; then from Sweden `where` first and no view; refused, every row gone, and still so on the next pages from both countries.
- **No country**: asked. **With the signal**, from Sweden and the United States: nothing at all; then a yes by hand that holds on the next page, once with the header and once for scripts alone.
- **Without script**: yes, no, Back, yes, by the buttons.
- Nothing was refused by the browser, and no other host was asked.

**Broken on purpose, one at a time, each red** (run while the test still used `fjord`; its steps are the same): a beacon before the yes; visits that stay after a no; a tab that tells after the other's no; the country header ignored; the script silent about the signal; the two repairs of S08's review taken out; "not asked" telling before `where`. So both faults S08's review repaired are real in a browser.

## Repairs

Each of the first two has cases that failed on the code before (5 failed, 426 passed).

1. **A yes when only scripts see the signal.** The script sends `signal=1` with a yes by hand, also when the form goes the ordinary way. The server stores `yes_over_signal`, the cookie says `over`. With a refusal or "not asked" the field changes nothing.
2. **An IP address was kept as `site_visitors.referrer_host`.** The visitor and the visit each had their own function; the visitor's let addresses through. Now there is one, `referrerHost`.
3. **Written twice, now once**: the list of database failures and the reading of a single field (both routes), the 365 days of a yes, the section name `consent`.
4. **Exports nobody used** are gone from `sites/index.ts`: `giveAnswer`, `GivenAnswer`, `GivenState`, `refusesBySignal`, `VisitorStanding`, `readMessage`, `BeaconMessage`. Their files still export them.
5. **Comments no longer true** in `sites/visitor.ts` (nobody is a visitor "until TWS3").

Read and found right: every writer's order of locks against the one of the spec, `site_presentation_only`, the keys of the three lists, the texts (all from the catalog). Left as they are: the sentence "Your answer is saved" in the question, which the script never shows (S08); for a visitor only the address's own host counts as "our own", while a visit also knows the site's other names.

Used: Playwright, the example site `consultancy`, `adminOfGallery`, `askerOf`, `sideBySide`, `removeSite`, `setFeatureOverride`. Nothing was searched outside or copied.

Deviations:

- **"Contracts" in `autobuild/SPEC.md` was not edited**, though the brief asks for it: rule 11 lets a builder write only the report there. The words are below.
- `CLIENT_COUNTRY_HEADER` is set in `siteEnv` (lib.mjs), which stack.mjs already spreads, so stack.mjs is unchanged. It holds for the local `dev` stack too.
- `e2e/sites.spec.ts` is outside "Owns": its function `watch` moved to helpers.ts as `watchSite`, unchanged, so that both tests use one.
- The browser's memory of left pages is switched on for this file; Playwright switches it off.
- `words.test.ts` and the render test have one more entry each, for the new names.
- The type check does not cover `e2e/`. I checked the two website tests with a temporary configuration: no error.

Skipped: nothing that needs an account.

## For the chain session:

- **Tracks that keep a visitor's trace**: none of TWS8, TWS2, TWS10, TWS17 is in this branch. Each runs its consent cases against the real visitor itself when it merges, and its job takes the visitor's lock first.
- **Still open**: the page `/_s/c` has no script of ours for the question. Somebody whose signal only scripts see, and who says yes there, gets an ordinary yes, which the next page takes back. The question in the page works.
- **The browser suite is at its limit of 2,400 s** with this test; main's newer tests come on top.
- `autobuild/state.json` was changed before this step began and was not touched.

Plan changes needed:

- **`autobuild/SPEC.md`, "Contracts", "The answer to `POST /_s/c`"**: after "`fresh` (`1` or absent)" add: "`signal` (`1` or absent; only from the script, when it sees the browser's refusal signal; it makes a yes by hand `yes_over_signal`, cookie `over`, and changes nothing else)".
- **S13** (built after this step): add to "Owns" `e2e/site-visits.spec.ts` and `e2e/db.ts`, and to "Done when": the page *Website visitors* shows these visits, passes axe, and *Forget a visitor* works for a lead with an outcome made by a helper in the database. The test's workspace is `gallery`.
- **S15**: add visits whose signal only scripts see, and a planted fault in which the field `signal` turns a refusal into a yes. Import `giveAnswer` and `readMessage` by their files.
- **S16**: none.
- **S17**: question A1 or B3 should also try the field `signal`; decide on the page `/_s/c` named above. "Only statistics" from a page whose version is no longer shown still gets 400: not repaired here.
- **S18**: the time of the browser suite, as above.
- **S19**: one line in `e2e/README.md` on this test (workspace `gallery`, the proxy, the header `x-test-country`).
- **S20, S21**: none.
