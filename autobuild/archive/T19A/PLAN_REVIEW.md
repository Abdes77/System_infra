# T19A plan: answers to the validator's warnings

- "no step of kind harden": the spec's step outline has none. The security pass is done step by
  step: T19AS02, T19AS06, T19AS08, T19AS09 and T19AS10 each get an independent review on opus at
  high (design section 5, "What the independent reviewer must examine"), and T19AS11 (integrate)
  closes what those reviews left open with tests.
- "the last step should be kind accept": the run's instructions put the acceptance run (T19AS12,
  kind accept) before the documents (T19AS13, kind docs), as `autobuild/CHAIN.md` rule 4 and the
  spec's outline order them; T19AS13 changes no code (all of `packages`, `apps`, `tools`,
  `templates` protected) and is reviewed.
- "milestone M2 has 4 steps but no integrate step" (after round 1 split T19AS14 off T19AS06): the
  track's one integrate step, T19AS11, covers M1 to M4 together; M2's four steps are reviewed
  one by one, three of them independently.

# Round 1: findings of the three critics

Track note: the track waits for TVSP (no build step before TVSP is in main; the session then
merges main and runs `pnpm install`); see `autobuild/SPEC.md` and the T19AS01 brief.

## Completeness and architecture (C)

1. MUST redirects: applied. `core.mjs` forces `redirect: 'error'` (S02, test: 302 to a second fake that records nothing; check greps it); `outbound.mjs` uses `redirect: 'manual'` (S08, test of the fetch options). DECISIONS line.
2. MUST dispatch fails closed on a missing, blank or short secret: applied (S08, 500 without `DISPATCHER.get`, tested). DECISIONS line.
3. SHOULD overlapping runs in one isolate: applied; `worker.mjs` serialises with a promise queue (S03, test of two overlapping requests); THREAT_MODEL note in S13. DECISIONS line.
4. SHOULD name check in run and remove: applied (S06, tests with `../..`). DECISIONS line.
5. SHOULD stand-in cap 1.1 MB: applied (S06, test of exactly 1,048,576 bytes ending ok). DECISIONS line.
6. SHOULD strict development/test rule for `local`: applied (S06, tests for staging, preview, VERCEL_ENV production/preview). DECISIONS line replaces the earlier reuse line.
7. SHOULD `crypto.subtle.verify` and the parser of `verifyWebhookSignature`: applied (S08; check greps `crypto.subtle.verify`). DECISIONS line.
8. SHOULD hostname, no port, no user-info: applied (S08, tests). DECISIONS line.
9. SHOULD logging off in the upload metadata: applied (S07, test of the metadata part; NOT VERIFIED unless confirmed). DECISIONS line.
10. SHOULD independent reviews of S07 and S09: applied (reviewer sections; FABLE_OWED rows added; S12 loop over 02 06 07 08 09 10).
11. SHOULD HUMAN_TODO placement: applied (S13: item 1 in section 2, item 3 in section 5, items 2 and 4 in section 9; grep check changed). DECISIONS line replaces the earlier one.
12. SHOULD S13 depends on S11 and reads S12's readings if present: applied.
Notes: UUID masking (S03, S06, S11) and the THREAT_MODEL note on `process.getBuiltinModule` (S13): applied.

## Step design (D)

1. MUST TVSP: handled by the session as decided; S01 brief note, SPEC note, DECISIONS line. `tracks.json` untouched, no TVSP merge.
2. MUST mirrors of `nodePackages`: applied (S01 owns `tools/test/vitest-projects.test.ts` and `tools/test/count.mjs`; check `pnpm test tools/test`).
3. MUST `node.mjs` writes with the flush callback: applied (S03, 900 kB test). DECISIONS line.
4. SHOULD 1.1 MB cap, 2 MB plain-JS stdout case, 1 MB ok case: applied (S06).
5. SHOULD `newId` comparison masked: applied (S03, S06, S11).
6. SHOULD timing: applied (S06: 1,500 ms only for the loop, 10 s otherwise, elapsed < wallMs + 5 s, heap chunks, SIGABRT mapped to `limit_memory`; DECISIONS line).
7. SHOULD closed flag: applied (S02, test of a call after the answer). DECISIONS line.
8. SHOULD dependencies: applied (S05 needs S02; S08 needs S07 for the compatibility date).
9. SHOULD trim and lower-case `SCRIPT_SANDBOX`: applied (S05 reads trimmed lower case, tests `docker`; S06 tests `'LOCAL '`).
10. SHOULD deploy timeout injectable, redirect behaviour stated: applied (S07). DECISIONS line.
11. SHOULD split the check: applied as T19AS14 (sonnet high, after S06, opus review; S11 depends on it). Ids not renumbered.
12. SHOULD FABLE_OWED row for S09: applied.
13. SHOULD S11 wider Owns and checks: applied (db sources, isolation tests, THREAT_MODEL CF-8; checks migrate, selftest, K1).
14. SHOULD exported compare tested: applied as the exported `parseSignature` and `checkSignature` with their cases; constant time is Web Crypto's `verify` and left to the reviewer.

## Model, effort, cost (M)

1. MUST S12 builder runs only the two suites and the cap test; the gate runs the long command: applied.
2. SHOULD drop `verify` from the gate's `--only`: applied (the gate has just run verify).
3. MUST S05 depends on S02: applied.
4. SHOULD S08 opus high: applied.
5. SHOULD S11 opus high: applied.
6. SHOULD S11 independent reviewer section with a conditional FABLE_OWED row: applied.
7. SHOULD FABLE_OWED rows S07, S09; S12 loop: applied.
8. SHOULD S02 reviewer checks the token handling: applied.
9. SHOULD line ranges of part-19.md in every brief: applied; S02 no longer reads 2.28.
10. SHOULD drop checks `pnpm verify` already runs: applied (layout, imports, no-eval, licences, egress-only, env-example, package test runs). Kept: the KS1 and KS2 test files as the measuring checks of S04 and S06 (they are the KPI readings, a few seconds), greps, corpus count, `check:selftest`, migrate, `test:contract`, KPIs, `frozen.mjs`.
11. SHOULD S13 reviewer opus medium: applied.
12. SHOULD S05 sonnet medium: applied.
13. SHOULD S12 limit about 6,600 s, `max_attempts` 4: applied.
14. SHOULD K1 360 s, K4 1,000 s at S09 and S10: applied (S11's K1 also 360 s).

# Round 2

1. MUST workerd has no `redirect: 'error'`: applied. S02 uses `redirect: 'manual'` and refuses any 3xx or `opaqueredirect` (302-to-second-fake test kept, plus a 3xx without `location`); S02's grep check is now `redirect: 'manual'`; S08, S11, S13 wording follows; new DECISIONS line replaces the round 1 line for core and outbound; `cloudflare.ts` keeps `'error'`.
2. SHOULD three-dot e2e diff: applied in plan.json (S12) and the S12 brief.
3. SHOULD the S06 FABLE_OWED row no longer names the `script-sandbox` check: applied (T19AS14 keeps its standard opus review).
4. SHOULD SPEC note: the step outline of `autobuild/SPEC.md` now says plan.json and the briefs supersede it; plan.json's Q19.4, Q19.6, Q19.7 and Q19.11 texts state the current choices (`*.ts.txt` corpus; `core.mjs`, `node.mjs`, `script.mjs` deployed, 1.1 MB cap, name check, `limit_memory`; development/test-only rule and T19AS14; SQL method names).
5. SHOULD S11 Owns widened to the listed files, each limited to the track's own lines: applied.
6. SHOULD S05 owns `src/compile.ts` for the import change only: applied.
7. SHOULD explicit vitest timeouts (`{ timeout: 20_000 }`) on child-process cases in S03, S06, S11: applied.
