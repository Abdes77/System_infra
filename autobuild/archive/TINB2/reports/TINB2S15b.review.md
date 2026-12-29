# Review of TINB2S15b: uniform refusals of the hooks, and the poll keeping `inbox_route_taken`

Reviewed: `git diff 61c114ed 001fd76e`. I read the brief, the diff, `inbox/channels/secrets.ts`, `connectors/secret-box.ts`, the test channel's `webhook.ts` and adapter, and `poll.ts` `finishRun`. I did not read the builder's report first. Opus at high.

No changes needed.

The only edit in the working tree is the row the brief asks for in `autobuild/FABLE_OWED.md` (commit 001fd76e).

## What I checked

- **Every refusal path does the same work.** In `routes/inbox-hooks.ts`, every 401 goes through `refuseAfterFloor`. The paths are: a body that is not UTF-8, not JSON or names no account; an unknown account; a refused tenant (`inbox_route_find` answers nothing); a wrong kind or account; a missing or short secret; a box that does not open; a bad signature; a channel that is not active; a tenant without the features.
  - Each path opens exactly one box through `openInboxBox` (the channel's, or else the dummy box) and calls verify once through `checkSignature`.
  - Every box failure throws `SecretsUnavailableError` (`secret-box.ts`), which is mapped to null. Any other error is rethrown, as before.
  - The dummy box is sealed again lazily if the keys were missing when the module loaded.
  - The database reads left that differ between paths (the tenant channel read, and `tenant_runtime` after the proof) are covered by the floor.
  - Measured again with `INBOX_KPI=1`: the work p99 was at most 9.0 ms, against a 60 ms floor.
- **The answers are identical.** They share one `errorResponse('UNAUTHENTICATED')`. `hooks-timing.test.ts` compares status, headers apart from `x-request-id`, and body for all four kinds.
- **No valid request waits.** The 204, 400, 413 and 503 paths never call `refuseAfterFloor`, and the test confirms that no refusal timing is recorded for a valid post.
- **The seam.** `floorMs`, `onWork` and `onRefusal` throw when set outside `APP_ENV=test`. `refusalFloorMs()` and the observers also ignore an earlier override once `APP_ENV` is not test. Both cases are tested.
  - `test/inbox/support.ts` sets the floor to 0. The isolation world imports that file, so it is covered as well.
- **The poll never undoes `inbox_route_taken`.**
  - `needsWrite` skips such a channel unless there is a cursor to write.
  - `finishRun` re-reads the row `for update` and leaves the status, code and `last_ok_at` alone. A failing poll cannot overwrite the code either.
  - The only remaining `set status = 'active'` outside the poll is the reconcile's successful claim (`routes.ts:170`).
  - I put back the old `poll.ts` for a moment and ran the new poll test. It failed (`expected { status: 'active' … } to match { status: 'error' … }`), so it proves the change. The file is restored.
- **No duplicates.** `DUMMY_SECRET` and `NIL_ID` moved out of the route into `refusal.ts`, and no other dummy-secret or refusal helper exists under `packages/server/src`. `sealChannelSecrets` and `openChannelSecrets` are reused. Nothing was copied, so `THIRD_PARTY.md` needs no new row.
- **Frozen files.** No frozen contract file changed. The `DECISIONS.md` lines were added at its end.

## Commands run

- `pnpm test packages/server/test/inbox/hooks-timing.test.ts packages/server/test/inbox/hooks-test.test.ts packages/server/test/inbox/email/poll.test.ts packages/server/test/inbox/kpi.test.ts`
  - Result: 4 files and 29 tests passed, in 14.4 s.
- `INBOX_KPI=1 pnpm test packages/server/test/inbox/hooks-timing.test.ts`
  - Result: `TINB2 refusal timing (100 each, floor 60 ms): median unknown 61.8 ms, badSignature 61.7 ms, refusedTenant 61.6 ms; spread 0.2 ms`. Passed.
- `pnpm verify`
  - Result: exit 0, 891 files passed and 17 skipped, `verify: ok in 914.1 s`.
  - **Over the 900 s limit, worth noting:** this is above the brief's 900 s. The builder measured 882.8 s, and TINB2S15a's verify took 969.3 s, so the duration moves with machine load. This step adds only `hooks-timing.test.ts` (2.4 s) and one poll case (0.5 s), and `hooks-test.test.ts` stayed at 3.9 s.
- `pnpm kpi:k1 --gate`
  - Result: exit 0. `K1: 0 leaks (1517 cases, 0 failed; tenant tables covered 67 of 67; tenant procedures covered 131 of 131; tenant jobs covered 32 of 32)`.
