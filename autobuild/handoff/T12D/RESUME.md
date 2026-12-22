# T12D, paused on 22 December 2026 (owner's order, passed on by chain B)

Delete this folder in the commit that opens the pull request.

**Done:** all 20 steps (`autobuild/archive/T12D/state.json`), the archive, the merge of main at 6befe96fa.
Closing checks on f3e6959ed: `test:e2e` 190 passed, `kpi:k1`, `kpi:k2` (98 s of its 100 s limit), `kpi:k6`,
`access-delegation`, `frozen:reviewed`, `e2e-gate:reviewed` pass; typecheck, lint and check exit 0.

**Not done:** the closing `pnpm verify` ended with exit 1 after 1,734 s: 63,684 tests passed, 12 failed, all in
`apps/client/test/page-data-settings.test.tsx` (TNAV2S03). The log suggests one cause: "keeps the previous page visible until
the next page's data has loaded" ran into its 5 s limit and the tests after it found a page that was not reset. The track changes nothing in
`apps/client`, and the file passed in the full runs of T12DS12 and T12DS13 the same day. It was not run alone again yet.

**Next, in this order:**

1. `pnpm test apps/client/test/page-data-settings.test.tsx`. If it passes: a line in `autobuild/FINDINGS.md` (T12D-F3) and in
   `docs/DECISIONS.md`, and the closing verify counts under the owner's rule for a test outside the track. If it fails: find the cause.
2. Put the verify result in `pr-body.md` (`@@VERIFY@@`), delete this folder, commit, push.
3. Open the pull request into main, `Final build, T12D: Field tags, delegation rule, named actions, explain page`; wait for GitHub's
   `verify` and `e2e`.
4. Send chain B "ready to merge"; then no merge of main and no push until it says the pull request is at the head of the lane.
5. After "merged": delete the check-in trig_01BDX6snUotAiNAoKoKSnYmY (disabled during the pause; enable it on resuming).
