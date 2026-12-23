# TVSP2: handover note (23 December 2026, chain A's session)

- Orchestrated with `autobuild/ab.mjs` as `autobuild/ORCHESTRATOR.md` says. After a lost container: `node autobuild/ab.mjs takeover --lean`, `watchdog <check-in id>`, then `start`.
- Step 06 is done. Order of the rest: S06c (feed lock, flaky tests, slow imports), S06d (KINB9), S07, S08, S09.
- **Chain A's session does, and this track leaves alone:** K1's time with `packages/server/test/isolation/**` and `tools/kpi/k1*.mjs` (`claude/final-build-k1-split-a`); `hosting.test.ts` and the 402 case of `request-path.test.ts` (`claude/final-build-hosting-split-a`); ai-eval/builder, schedule/calendly-sync, auth/signin-pending (pull request 156); the other cases near 5 s, `ci.yml` and the split of GitHub's test phase (`claude/final-build-ci-shards-a`). `autobuild/checks/guards.mjs` names the files.
- `kpi.test.ts` (43b7ef9c6) is also in pull request 156.
- **Closing merge of main:** main also changed `middleware/rpc.ts`, `packages/jobs/src/testing.ts`, `ingest.ts`, `isolation-probe.test.ts`, `vitest.config.ts`, `tools/db/global-setup.mjs` and `lib.mjs`; about 300 test files carry step 06's undo block. After the merge `layout-frozen.mjs` needs a new reference, and the count baseline is refreshed (`baseline-refresh.mjs`).
- TVSP2S08 needs 20 of 20 under load for two cases chain A repairs (the 402 case, ai-eval/builder): check what is merged before that step starts.
- One row is owed to `autobuild/FABLE_OWED.md` after S06c (the review of `rpc.ts`), if S06c changes that file.
