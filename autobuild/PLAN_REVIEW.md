# Plan review of track TNAV2

## Planner's notes

- `models` is `["haiku","sonnet","opus"]`, not the four tiers. The owner bars every agent on fable
  (`autobuild/CHAIN.md`, "Fable reviews wait for the owner"), and `ab.mjs`'s retry ladder would
  run attempt 4 on fable if it were listed. TNAV, T14P, TK3 and TOBS made the same choice.
- The spec's three-step outline is split into five. The six admin pages are one step (S01). On
  the client, the builder is the exemplar (S02): a chunk, a draft and the builder store. The four
  shell-chunk pages follow it on sonnet (S03). The five lazy-chunk pages are a different
  mechanism, with a K6 risk and TNAV's protected test (S04). Then acceptance (S05).
- QNAV2.2 is guarded by commands, not only by review:
  - every `beforeLoad` block and `hasSession` of both routers must equal HEAD;
  - no removed or changed line may name guard or refusal code;
  - no added `beforeLoad`, `redirect(`, `hasSession`, `isAppHost` or pending option;
  - the `isAppHost()` count is unchanged.

  The planner ran these checks in a scratch clone. They passed on HEAD. They caught a changed
  `beforeLoad` body, a changed grant line, a changed `FORBIDDEN` branch, a changed `hasSession`,
  an added `isAppHost()` and an added `pendingMs`. They let through a new loader that reads
  `grants`, an import change and a comment change. The planner also found that TNAV's guard
  pathspec `'apps/*/src'` matches no file in git. This plan names `apps/admin/src apps/client/src`.
- Loaders read `me` only from the cache that `beforeLoad` filled. They copy the page's own check
  without moving it. All four build steps get an opus review at high by an agent that did not see
  the work, and each brief says what that reviewer checks. No sign-in, host-rule or permission
  code changes (checked), so `docs/REQUIREMENTS.md` section 12 does not apply. Under PLANNING
  section 7 these permission-adjacent reviews would have been Fable's. If the track session keeps
  that view, S01 to S04 each get a line in `autobuild/FABLE_OWED.md` at closing.
- No pending component (decided, recorded by S05 in DECISIONS). The previous page stays until
  the data is ready, which meets "no flash on fast loads". A progress sign for slow loads is new
  UI, left for the owner's mockups (a UI_DEFERRED line in S05's report).
- K6 baseline: main at the plan commit `c0ca4054` reads 57 ms and 297.79 kB. So the shell may be
  at most 298.79 kB (gated in S02 to S05), and navigation p95 85.5 ms is reported, not gated.

## Warnings left

- "no step of kind harden": accepted. This is a five-step repair of page loading with no new
  data, procedure or permission. QNAV2.2 is guarded by the checks above, in S01 to S04, and by
  the opus reviews at high.
