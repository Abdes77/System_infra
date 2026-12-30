# Hand-over of track TIP1 (the industry pack)

Chain C continues the track on the copy `claude/final-build-tip1-c` (chain F built it on `claude/final-build-tip1`). The truth is
`autobuild/state.json`; this page says what it does not.

## State on 29 December 2026, 21:45 UTC (this section wins over what follows)

- `main` 4117a9995 is merged (b1bdbb9c0), independently reviewed: PASS (`autobuild/reports/TIP1merge.review.md`).
- TIP1S14's review is written (`autobuild/reports/TIP1S14.review.md`), documents only. Open: its gate.
- The full verify and then the browser tests run detached on c4ff498a9 in the worktree `/home/user/wt-tip1`
  (`.tmp/tip1s14-verify.log`, `.tmp/tip1s14-e2e.log`). The gate reads both logs and `.tmp/verify/vitest.json`
  in the main checkout: copy them there. In a new container both have to be run again.
- First full verify (c4ff498a9): exit 1, 146,377 passed, 5 failed, none of this track. Four in
  `packages/server-admin/test/revenue/deletion.test.ts` (rows left by `tools/db/prune-test-tenants.test.ts`; the
  keeper's repair d2c1137d32 is taken over as 67939086f), one 5 s limit under load in
  `tools/test/vitest-projects.test.ts` (2.7 s in run 2).
- Browser tests on c4ff498a9: exit 0, 235 passed.
- Second full verify (67939086f): exit 1, 146,381 passed, 1 failed, `packages/ads-wire-google/test/media.test.ts`
  (stack on the largest image): the other half of d2c1137d32, taken over as 05e8f8445.
- The third full verify runs on 05e8f8445 since 01:15 UTC on 30 December (`.tmp/run3-done` says it ended).
  It is red already: one case of `packages/server-admin/test/trials/lock-order.test.ts` (15 of 15 alone, three times).
- Next (order 1031 of the board: GitHub's whole run on the track's draft pull request takes the place of the local
  one): when pull request 292 (repairs of tests red by order) is in `main`, merge `main` once, push, open the one
  draft ("draft, not for the lane"), read its run; if it waits over 20 minutes for a machine, cancel it and run here.
- Then: gate, `ab.mjs finish`, archive, delete `autobuild/specs/TIP1/`, join the track's tests to
  `tools/test/count-baseline.json`, measure KIP1 and KIP2 again, "ready" to the chain session, which alone joins the lane.
- The pause until 31 December and chain F's session, named below, are over.

## State on 25 December 2026, 20:45 UTC

- 15 of 16 steps are built, reviewed and pushed: all but TIP1S14 (documents, browser tests, full verify).
- `main` c235e15c79f8198316a0d669dd5bc975fbd083ed is merged (3fb1488b3); typecheck, lint, check and the
  track's 1,006 tests passed there. The last full verify that passed is TIP1S13's, before that merge.
- TIP1S14 is built; see "Pause" at the end of this page. What follows is from before its gate. Its documents stood in the branch as a commit
  "WIP, not reviewed". An independent reading asked for corrections (below); whether they are in, `git log`
  and the documents say. Its browser run began at 20:40 UTC, its full verify comes after that.
- The account's weekly limit was expected at about 21:10 UTC and opens again on Thursday 31 December,
  13:00 UTC. The hourly check-in of the track (minute 16) stays and takes the work up again.

## To go on

1. `git fetch origin claude/final-build-tip1`, `pg_ctlcluster 16 main start`. In a new container also
   `pnpm install`, `pnpm db:setup`, `pnpm db:migrate`.
2. `node autobuild/ab.mjs start` (a new session: `takeover`). It gives TIP1S14 out again, or asks for its gate.
   - `autobuild/reports/TIP1S14.md` is there with `STATUS: DONE`: the gate, then the review.
   - No report: the builder takes the tree as it is, checks the corrections below, and runs point 7 of its
     brief again (browser tests, lint, check, full verify). The logs in `.tmp` are gone in a new container.
3. The closing: `autobuild/CHAIN.md` step 6 a to e with difference 10 of `autobuild/CHAIN_F.md`: `ab.mjs finish`,
   archive, delete `autobuild/specs/TIP1/`, merge `main` again, `pnpm verify`, `pnpm test:e2e`, both figures,
   the reading of deleted files, a draft pull request, "ready" to the chain session with `Deploy: nothing`.
   The track never merges its own pull request. The check-in goes only after the answer "merged".

## Corrections TIP1S14 was asked for at 20:41 UTC

1. HOWTO, "Add a pack": `pnpm verify` does run the 200 broken packs (`tools/kpi/test/industry-packs.test.ts`);
   a change that moves an index is repaired in `tools/kpi/industry/packs/broken.mjs`.
2. HOWTO, "Retire, never remove": take a retired field out of `required`, a retired identifier out of `main`;
   `checkPack` does not ask for it. Also for TIP2 and TIP13, and a line in DECISIONS.
3. HUMAN_TODO TIP1-2 and BUILD_REPORT: BT-1 and BT-2 name what TIP9S03 found about ISO 10087:2006; VEH-5 says
   "the DVLA format".
4. ARCHITECTURE: `group`, `unitOf`, `required` and `retired` are not in the objects of a pack; `sftp://` is seen.
5. The report, for the chain session: TIP1-F14-C1 (the measure `count`: `checkPack` wants a text,
   `measureUnitFits` of `@erp/units` only `null`); `helperKind` for TIP13; `nav-icons.ts` for TIP12; branches
   whose words `neutral-words` will refuse (tws11, tadm-e, tadm-c, tada-d). The chain session has the first and
   the last already.

## What is good to know

- One full verify takes 50 to 57 minutes on 4 CPUs (about 115,400 tests before the merge). `fsync` is off on
  the local test database (docs/DECISIONS.md).
- The plan tool refuses changes while a step is issued, and a passed gate issues the next step at once. To
  correct briefs: `ab.mjs pause <reason>` before the last gate of a step, then the gate, the corrections,
  `replan`, `resume`.
- After every merge of `main`: `node tools/checks/neutral-words.mjs`. A word that is right gets an exception with
  file, number and reason in `tools/checks/neutral-words-allow.json`.
- In a merge both sides stay in docs/DECISIONS.md, docs/KPI_LOG.md and autobuild/kpi.json.
- Findings for the keeper: TIP1-F1 (`packages/server/test/scim/harden.test.ts` line 409) and TIP1-F2
  (`packages/records/test/rollup/store-answer.test.ts`, 5 s), each red once in a full run and green alone.
- The web-fetch tool fails in this container; `curl` works for most hosts.
- No line of `FABLE_OWED.md`: no step of this track is on the list of `COORDINATION.md` section 13.

## Pause until Thursday 31 December 2026, 13:00 UTC

No agent, builder or review starts before then; a check-in before then does nothing.
TIP1S14 on 25 December: browser tests exit 0, 234 passed; full verify: "TIP1S14 verify exit 0", Tests 141109 passed | 84 skipped (141193).
Its gate passed (5145395126459280e5c5254c126b4b2e6a33a346, pushed). Next: `node autobuild/ab.mjs next` gives out its review
(Opus, high), then the gate, then the closing.
