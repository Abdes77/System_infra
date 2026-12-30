STATUS: DONE

Verify: exit 0, in parts (3 and 8 shards, run 2, files f9b04f0b6997909a, packages 62711e4912e9ae4a), 6558 s, 150757 tests passed, 89 skipped

Shared: TPO1S14, TPO1S10, TPO1S01b, run on what 9079962e56 holds
Shared files (found on 30 December 2026, order 159 wants steps of one run to own different files): `docs/DECISIONS.md`; one line of `docs/ARCHITECTURE.md` with TPO1S14; `packages/i18n/locales/en.json` and `ar-XB.json` with TPO1S10. By order 1214 shared lists do not count, and no run of its own is owed.

Built, in `packages/server/src/connectors/send/`: the seal and the caller's `beforeRenewal` right before the request of every renewal that a send starts; the gate's policy closed to callers; keys of pacing checked; `purpose` for both hooks; `pageRefused` and `timeoutMs`. `refreshConnection` got the optional `mayAsk` (`RefreshOptions`), `managerAccess` the same; advertising's `connectionSource` hands its vendor in.

Commands, on the finished work:
- `pnpm test packages/server/test tools/test/vitest-projects.test.ts` (holds the gate's whole test command): 1,174 files passed, 1 failed, 32 skipped; 32,300 tests passed, 1 failed, 67 skipped, 51 minutes, with typecheck and lint beside it at the start. The failure is `packages/server/test/assistant/permit.test.ts`, "F-91: nor does a message that fits no form at its last word": 382 ms measured against a limit of 200 ms. It uses nothing this step touched, and the file passes alone (491 of 491). Nothing in it was changed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The gate's comparison of `moved-golden.json` with commit 1d5ddd826a: equal but for the five rows; a listing of all rows that differ names exactly these five.

## Done when

Tests are in `packages/server/test/connectors/send/repairs.test.ts` (85 cases) unless another file is named.

- **The seal goes on while the 401 is on its way**, for a tenant's connection, the read of a Page's token and our manager at Google: 1 request at the vendor, 0 at the token endpoint, `platform_stopped`. The whole OAuth row and the sealed box are compared before and after and are equal, so mark, count, pause and lease are too; no row for the connector in the two platform tables. For our manager: the whole row of `ads_managers` equal, and no failure noted for the job (its code writes to neither of the two tables). Marked `oauth_refresh_refused` with its wait over (connection and Page): the same, only `refresh_retry_at` moves. Another process holds the lease: `paced` when it stores nothing, the lease still the other's, nobody asked; `platform_stopped` at the repeat when it stores a token. Without a seal: one renewal, one repeat.
- **Paused**: `paced`, seal and `beforeRenewal` not asked for it. **A token about to end, sealed between start and renewal**: 0 requests anywhere. **A living token**: the seal once a request.
- **`beforeRenewal`** refuses (word for word, also `feature_off` where the token would live without the features), throws, rejects, answers `undefined`, `true` or half a refusal: no token request, before the first try and after a 401; not asked for a living token, nor for one without an end, whose 401 is the answer.
- **The five rows** changed by hand, no other. `moved.test.ts`, advertising's and the OAuth tests pass unedited.
- **`bodyPolicy`** with each of the five members, own, inherited and set to `undefined`, through `exchange`, `sendThrough` and `sendAsPage`: `TypeError`, no token read, no slot, nothing at the gate. A larger body leaves, also after a hook changed the object. The type test is `policy-types.test.ts`.
- **The scan** (`importers.test.ts`, 124 cases): for both files of posting every part of the folder in 13 kinds of import; only `index.ts`, `request.ts` and `page-tokens.ts` pass; the folder's path, a package path, and a path or name put together at run time are findings.
- **`purpose`**: a Page call with a 401 at the read: both hooks hear `page_token` twice, then `request`; a `purpose` on the call, or one a hook writes over, counts for nothing.
- **Keys** `''`, `*` and five values that are no text: `TypeError`, nothing at the gate, no slot; `noteAnswer` and `noteRate`: no throw, no row, one log line each; `noteRate` with null holds the vendor.
- **`timeoutMs`** 5,000 in both requests of a Page call, 15,000 when left out; 0, 15,001, 1.5, NaN and four more refused. **`pageRefused`** hears 190/463, 190/492, 200, 10, 401 without a code and 200 without the field; not 500, a rate, a code that passes or a refused renewal; one that throws or rejects: the same answer. Advertising's answers to these are in the recording and unchanged.

Do the tests catch a fault? Six were planted one at a time (the answer of `mayAsk` ignored in `refreshConnection` and in the managers, no time limit, own members only, the wrong purpose for the read, no check in `sendAsPage`); each made at least one case fail.

Searched for existing code (rule 14): not applicable, platform-specific code.

Deviations: two small files outside "Owns". `packages/server/tsconfig.json` lists the new `policy-types.test.ts`, because `pnpm typecheck` reads no other test of the package and a type test elsewhere would prove nothing. The head comment of `connectors/send/seal.ts` said that the seal is asked twice; it names the third place now. No code there changed.
Deviations: when the question before a renewal takes more than 10 s, the answer is `paced` and nothing leaves (DECISIONS): the brief does not name it, but the lease must outlast the request, or two processes could spend one refresh token.
Deviations: the scan took the name in `import(x)` for a path and found nothing; it counts as unknown now, and is a finding in the files of posting.

Skipped: none

Open points: the count baseline does not have the new cases yet; it is the session's.
Open points: `packages/server/test/assistant/permit.test.ts` F-91 measures time and was over its limit once in the long run, see above.

For Fable: `beforeRenewal` comes after the seal, as the brief orders. A seal put on while that hook is still running is seen only by the next question, so this one renewal would leave. The hook of posting should be short.
For Fable: a caller with a `TokenSource` of its own gets the uncleaned answer through its member `answered`, and `connectionSource(...).first()` answers the token itself. Advertising needs the first; posting could take both through the door, and the scan does not see it.
For Fable: under a seal, every send with a token about to end claims the lease and gives it back: two audit rows and two events each. Callers ask the seal at the start (`mayLeave`), so it should be rare.

For the live check: none

Plan changes needed: TPO1S07: `pageRefused` is a member of the call that `sendAsPage` takes (`PageCall`, exported by the door), not a fourth argument; `sendThrough` does not take it. `Connection.vendor` is required.

## Repair after the full verify

The group's full verify was red with one test: `apps/client/test/import-reasons.test.ts`, "has an entry for every code of the sources". It reads the codes out of `packages/server/src/connectors/oauth/refresh.ts` among others, and `oauth_refresh_held`, the answer this step added, had no entry. My run covered the tests of `packages/server` only, so it did not show there.

No import can hear the code today: only the sender hands `mayAsk` in. It got its entry all the same, as main's own passing answers have theirs; the test is unchanged.

- `apps/client/src/views/settings/imports/reasons.ts`: the code, with its next step `imports:reason.oauth_refresh_held.next`.
- `packages/builder/src/datasource-editor/reasons.ts`: the code in `UPSTREAM_CODES`. Its text `datasources:reason.oauth_refresh_held` is the one the import shows too.
- `packages/i18n/locales/en.json`: both texts; `ar-XB.json` made by `pnpm i18n:test-language`.
- One DECISIONS line.

Every other place that names `oauth_refresh_unavailable`, `_paused` or `_busy` was read, and none needs the code: `apps/client/src/views/settings/oauth-accounts.tsx` lists codes stored in the row, and this one is never stored; `intake/sources/run.ts` makes `unavailable` of every transient answer; the refresh job and `connectors/call.ts` hand no `mayAsk` in; the rest are tests and texts about other codes.

Run on the finished work:
- `pnpm test apps/client/test/import-reasons.test.ts apps/client/test/import-editor.test.tsx apps/client/test/imports.test.tsx apps/client/test/oauth-accounts.test.tsx packages/i18n packages/builder/test/datasource-editor packages/server/test/connectors packages/server/test/intake/sources`: 105 files, 7,099 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. No full verify, as ordered.
