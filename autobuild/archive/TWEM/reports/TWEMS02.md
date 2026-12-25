STATUS: DONE

# TWEMS02: Fake server and the contract as runnable cases

`@erp/inbox-widget-client/testing` (`packages/inbox-widget-client/src/testing/{browser-fetch,fake-server,contract-cases,index}.ts`)
holds `browserFetch`, `createFakeWidgetServer`, `CONTRACT_CASES` (W01 to W19) and `INPUT_SAMPLES`. No other `src` file was changed,
and the exemption of `src/testing` in the TWEMS01 tests needed no change.

## Done when

- `pnpm test packages/inbox-widget-client`: `Test Files 6 passed (6)`, `Tests 268 passed (268)`. `test/contract.test.ts` runs
  the 19 cases against one fake, titled `fake W01: ...` to `fake W19: ...`.
- `samples:`: the same file, one test per sample, `src/input.ts` agrees with `ok`; passed in the run above.
- `bite:`: the same file, 12 changed fakes (member renamed, member added, 12-hour tokens, text limit 1,000, another name for `after`,
  CORS headers on the `401`, `403`, no `retry-after`, 50 items, limiter of 5, limiter of 100, joined conversations), each fails its
  named case with an `expected ...` error; the unchanged fake behind a wrapper passes those cases; passed in the run above.
- `browser:`: `test/browser-fetch.test.ts`; passed in the run above.
- `node autobuild/steps/twem-checks.mjs code TWEMS02`: `268 tests in 6 files`, `code TWEMS02 ok`.
  `node tools/checks/egress-only.mjs`: `egress-only ok`.

Rule 14: nothing generic in this step
Copied files: none
Verify: exit 0

(`node autobuild/steps/twem-checks.mjs verify TWEMS02`: exit 0 after 1500 s, 1529 test files, 57889 tests; typecheck, lint and check ok.)

Deviations:
- The fake has no 60 ms floor on a `401` and counts an IPv6 address whole, not by its `/64` (DECISIONS, TWEMS02).
- `ContractTarget` has exactly the members of the brief, so it has no clock to read: `W01` and `W02` compare `expiresAt` with this
  process's `Date.now()`, with or without the time the cases moved the target, 5 minutes of slack. TWEMS05's target must keep the
  server's clock at the real one plus its `advance` (an offset or a fake `Date` both work).
- `W14`, `W15` and `W18` try a second time with a new address or session, so a window turning over does not fail a correct server.
- `W15` asks for `retry-after` of at most 60 s, tighter than the 3,600 of `W14`.
- What the cases assume of the real server beyond the wire page's letter, for TWEMS05 to check: a POST with `{ text: 5 }` is
  refused; a closed conversation is listed while no newer one exists; `after` of 200 unreadable characters starts from the beginning.

Skipped: none
