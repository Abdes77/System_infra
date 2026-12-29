STATUS: DONE

`screens.sharedGet` opens a link for any signed-in member of the workspace, cut to what they may see; the rule is clause 5.7 of
`docs/contracts/permissions.md`; `screens.sharedRevoke` works in a read-only and a shut workspace and without `assistant.share`.
No migration, no new dependency, no screen.

Verify: exit 0 in 2923 s

`Test Files 2385 passed | 34 skipped (2419)`, `Tests 97235 passed | 63 skipped (97298)`. This step adds no skipped test. Nothing under
`packages`, `docs` or `tools` changed after this run started (05:46:47 UTC, checked by file times); only this report is newer.

## Done when

- **`pnpm test packages/server/test/share/shared-get.test.ts`** passes through `testApp()`: 44 tests, all run again after the machine was
  restarted, together with `shared-get-between.test.ts` (2) and `procedures.test.ts` (21): `Test Files 3 passed (3)`, `Tests 67 passed (67)`.
  - `describe('screens.sharedGet')`: 31 (26 asked).
    - Who may open: a good API key gets the 404 of an unknown path on `/api/v1` and 401 on `/api/rpc`; company sign-on gets what
      any sign-in gets; the owner taken out by the directory; the owner made a member again, with the same `expiresAt`; a
      customer portal session (shown to be good on its own host) gets 401.
    - The seven ways to `NOT_FOUND`: one body, and for none an opening, an audit row `screen.share_open` or an event.
    - A support session: `actor_staff_id` is the staff member; one of the owner is `mine` and notes nothing.
    - Previews: `1` and `live`, each with a role that has `config.publish` and one that has `config.edit.pages`, and as the roles of an admin. Each
      time `screens.share` first answers `share_preview`; for the roles header `config.resolved` answers as the admin's role with it and not
      without it. Same parts and number as without the header, and the opening is noted, read before the request without the header.
  - `describe('TAS5 case 4')`: 3 (3 asked). `describe('TAS5 case 12')`: 4 (4 asked). `describe('TAS5 case 18')`: 6 (5 asked).
  - `shared-get-between.test.ts`, 2 tests, `openShared` wrapped around the real one: an error of the record store through the handler is a
    500 without a word of it, nothing noted; a link taken back between row and answer: that answer stands and is noted, the next is `NOT_FOUND`.
  - The tests were tried against four broken versions, each put back afterwards: staff id dropped (1 test fails), a preview not
    noted (5), the store's error turned into an empty screen (2), the sender's text kept (6).
- **`describe('screens.sharedRevoke')`**: 11 tests (11 asked). `shut`: 200 while `sharedGet` and `sharedList` answer `TENANT_LOCKED`. `restricted`:
  200, the link opens no more, `screens.share` is refused with `TENANT_READ_ONLY`. A colleague's id is `NOT_FOUND` in both. Taken back without
  the feature. `LOCK_EXEMPT_FEATURES` does not hold `assistant.share`.
- **`node tools/checks/frozen.mjs`**: `frozen ok: 54 frozen files match the manifest`, exit 0.
- **`pnpm test packages/api-contract/test packages/server/test/billing-stage packages/server/test/api-keys`** (with
  `packages/server/test/share` added): exit 0, `Test Files 42 passed (42)`, `Tests 791 passed | 1 skipped (792)`.
- **`pnpm kpi:k1 --gate`**: exit 0, `K1: 0 leaks (3856 cases, 0 failed; tenant tables covered 132 of 132; tenant procedures covered 310 of 310;
  tenant jobs covered 70 of 70)`. Before this step: 309 of 309. The run wrote `autobuild/kpi.json`.
- **`pnpm kpi:k2 --gate`**: exit 0, `K2: 100% (23830 of 23830 matrix cases pass, 0 fail ...)`.
- **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`**: typecheck and check exit 0 at once. Lint failed the first time
  on the formatting of `shared-get.test.ts`; formatted, then exit 0. K1, K2 and the full verify ran after that.

## For the reviewer

- The frozen file changed is `docs/contracts/permissions.md`: clause 5.7 is new, word for word as in the brief. No other clause and no file under
  `test/contract` changed. Record line: the last line of `docs/DECISIONS.md`; `tools/contract-frozen.json` is written by `pnpm contract:record`.
- A test now states the opposite of before: "is NOT_FOUND without the feature, and the share stays" is "takes a share back without the feature
  too, and never a colleague's", because the brief frees taking back from `assistant.share` (finding S1).
- The start was `autobuild/failed/TAS5S11r.patch`, applied without `callers.test.ts`, `store.ts` and `kpi.json`, and then checked against the
  brief. New against it: the wording of clause 5.7 and of the three places that promised more (the comment of `sharedGet` in the contract, the
  comment in `share/open.ts`, the row in `docs/ARCHITECTURE.md`), the comment of `rights_changed`, the tests of "After the reading", the `shut` stage,
  the typed date, time and option, and the date on a hidden field.
- The only catalog language is English, so that a catalog title comes in the language of the share (point 5) shows in no test: the
  code hands the row's `lang` to `shareTitle`, as the list does.

Deviations: none in behaviour. The test of the record store's error through the handler stands in `shared-get-between.test.ts`, because it
needs a module replaced by a wrapper.

Skipped: none.

Rows for TAS8: `screens.sharedGet`, class `read`, no grounds.

UI deferred: the page `/shared/<id>` (track TAS5, TAS5S11r): signed in as everywhere in the app; calls `screens.sharedGet` and draws the screen with
`AnswerScreen`; shows the title and the sender's name, and says how many parts are missing (`removed`), also when `screen` is null; one text for
`NOT_FOUND`, whatever the reason; nothing for anybody outside the workspace.

Rule 14: no search; everything here is specific to this product or small glue. No code copied.

Reuse: `trimScreen` (TAS10), `openableShare`, `noteOpen`, `revokeShare`, `shareTitle`, `listPeople`, `tenantContext`, `mapped`; in the tests
`crmWorkspace`, `overrideFeatures`, `keyFor`, `v1`, `createSsoSession`, `redeemedSupportHandoff`, `seedPortalUser`, `portalSignIn`, `addMembership`.
