STATUS: DONE

`screens.sharedList` and `screens.sharedRevoke`: a member sees the screens they shared, whether each mail went out, and
takes one back. No migration, no new dependency, no screen.

Verify: exit 0 in 1720 s

`Test Files 1583 passed | 26 skipped (1609)`, `Tests 62436 passed | 48 skipped (62484)`. This step adds no skipped test.
Nothing under `packages/` changed after this run began. An earlier full run was broken off by a pause of the whole build;
this is a new one, run to its end.

## Done when

- **`pnpm test packages/server/test/share/procedures.test.ts`**: passes, 18 tests, through `testApp()` as signed-in members of
  `crmWorkspace()`. (Counts from the JSON report of the verify run; run before it with the other share suites:
  `Test Files 5 passed (5)`, `Tests 113 passed (113)`.)
  - `screens.sharedList` 10 (8 asked): own rows only, newest first; the whole answer compared key by key for a link and a
    copy; pages of 2 over 5 rows of one moment; 20 by default and 1 to 50; a foreign cursor; the eleven recipient states as
    four words; each of the eight states of a share; a link whose addresses were removed; the default title; feature off and
    support session.
  - `screens.sharedRevoke` 8 (7 asked): once, with its audit row; twice; `alreadySent` and the cancelled rest; a
    colleague's, another tenant's, an unknown and a malformed id give the same `NOT_FOUND`; an expired one; feature off;
    preview; support session.
- **`pnpm kpi:k1 --gate`**: exit 0, `K1: 0 leaks (2525 cases, 0 failed; tenant tables covered 98 of 98; tenant procedures
  covered 227 of 227; tenant jobs covered 49 of 49)`. Before: 225 of 225. Run again after the pause; its reading is in
  `autobuild/kpi.json`.
- **`pnpm test packages/api-contract/test packages/server/test/billing-stage`**: passes, 82 and 134 tests.
- **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`**: exit 0 each.
- **`pnpm verify`**: exit 0, the line above.

Rows for TAS8: `screens.sharedList` class `read`, `screens.sharedRevoke` class `always`.

UI deferred: own shares (track TAS5, TAS5S05): the list of the screens I shared, with title, link, kind, dates, the state of
the share and of each address, and more on demand; calls `screens.sharedList`. Take back: a button on each share that is not
taken back, with a confirmation, then how many mails had already gone out; calls `screens.sharedRevoke`.

Rule 14: no search; everything here is specific to this product or small glue. No code copied.

Reuse: `listShares` and `revokeShare` of the store, `mapped`, `isPreviewRequest`, `emailText`, `createShare` for the seed of
K1; in the tests `crmWorkspace`, `overrideFeatures`, `redeemedSupportHandoff`, `createSupportSession` and the helpers of
`test/share/support.ts`.

Deviations:

- The three `--only` checks ran one after another, not at the same time.
- Choices the brief leaves open, each a line in `docs/DECISIONS.md` under `## Final build, track TAS5`:
  - Only confirmed mails count for a share's state. A share whose every address is `unconfirmed` is therefore `not_sent`,
    although a mail may have gone out; the address itself says `unconfirmed`.
  - `taken_back` goes before `expired`, and both before every other state.
  - A link whose addresses were removed after 30 days is `open`: whether its mails went out is no longer known.
  - A blank typed title counts as none; the catalog text is in the language of the share's row.
- The accepted conclusion about who is a member (`sent` beside `not_sent`) has its DECISIONS line too.

For later steps: `alreadySent` is the store's count (TAS5S04) of `sent` and `sending`, so an `unconfirmed` mail is not in it.

PostgreSQL is left running for the gate, as it was found; no other process of this step is running.

Skipped: none.
