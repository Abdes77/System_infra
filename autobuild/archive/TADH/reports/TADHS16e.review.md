# TADHS16e: review

Verify: not run, `pnpm test` over the transport folder, `oauth-golden.test.ts` and `isolation/advertising-transport.test.ts`; `pnpm kpi:k1 --gate`; `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; `pnpm test packages/server/`

No fault found in the code of the step. Two changes, both in `packages/server/test/advertising/transport/send-wire.test.ts`.

## Found and changed

1. **Low, missing test.** `firstToken` (`connected.ts`) hands out the held token without the features only when `reduces` is true. With that
   condition removed, all 1,360 tests of the transport folder and the isolation file still passed. It matters when the features go between
   the first check, which reads a cache of 30 seconds, and the refresh: a start would then leave. Added: "is held for a request that only
   reduces, and for no other", at both stages without the features. It fails without the condition.
2. **Low, an older test that fails by chance.** "answers the same when the alarm cannot be noted" looked for `999` in the whole log line,
   which holds two random ids; it failed once here on an id with `999` in it. It now compares the whole line exactly, which demands more
   than before. This is a changed assertion from before the step; it says nothing about features.

## Left for the chain session

- **The gap the step names is real** (read in `connectors/oauth/refresh.ts`, and tested): without the features, a connected account whose
  token has run out cannot be paused. `connectors/` was frozen for this step, so nothing was changed. Until it is closed, the outcome "a
  pause leaves at every billing stage" holds for connected accounts only while the token lives.
- The removal and the pause of a Google keyword keep the feature check. I agree with the step: the request does not show whether the
  keyword is an excluded one.
- `packages/server/test/auth/signin-second-factor.test.ts` ("an altered, expired, foreign-keyed or malformed value reads as none") failed
  once in the run of `packages/server/`, and passed twice alone. It replaces the last two characters of a random signature with `AA`, which
  now and then changes nothing. Sign-in is outside this step; not touched.

## Checked

- `onlyReduces` line by line: exact method, address, query, header names and body; a member written twice, bytes that are no UTF-8, an empty
  list, an operation with two kinds; the copy that is checked is the one that is sent.
- What still stands for a pause: availability, the stop (asked again right before sending), account and objects, `reach.ts`, pacing, the
  alarm. `sendManager` and `sendDiscovery` pass no `reduces`.
- Every fixture of all five wires, with Google's and Microsoft's read from `final-build-tadg` and `final-build-tadb` outside the tree: only
  pauses and removals pass (Google 10, Microsoft 8, Meta, TikTok and LinkedIn 2 each); of the pauses and removals only Google's keywords do not.
- The tests bite: without the check for a repeated member 18 fail, without the check that the token lives 2 fail.
- The five stages come from `billing_state` and the plan, and the helper reads them back.
- `.tmp/verify-TADHS16e.log` ends with `exit 0`. No golden file, contract file, migration or file under "Do not change" is in the diff.
  Nothing was copied from elsewhere.

## Runs

- The first command of "Done when": 20 files, 1,521 tests passed, after the last change. An earlier run failed on finding 2 alone.
- `--only typecheck`, `--only lint`, `--only check`: exit 0 each, after the last change.
- `pnpm kpi:k1 --gate`: exit 0, 0 leaks, 2,673 cases. Run after change 1 and before change 2, which touches one test only.
- `pnpm test packages/server/`: exit 1; 10,084 passed, 30 skipped, 1 failed, the sign-in test above. Change 2 was made while it ran; the
  first command was run again after it.

Changed files under `packages/*/test/contract/` or `docs/contracts/`: none.
