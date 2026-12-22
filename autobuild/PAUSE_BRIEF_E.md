# Brief for the coordinator: chain E (part 41, advertising), paused 22 December 2026, 16:50 UTC

The owner's words (board order 7): "pause all the sessions for now until I coordinate the work
between the 3 accounts working on that repo and resume with a unique plan, create a brief that I
can have there to let the coordinator know exactly where you are at and not loose or have to redo
any work".

This file is on the branch `claude/friendly-knuth-ssi1kl` (chain E's records). Chain E runs on the
second account, with chain B; chain B's brief for the whole account is
`autobuild/PAUSE_BRIEF_B.md` on `claude/final-build-b`. Everything named here is in git or on
GitHub; nothing lives only in a session.

## 1. What chain E is

- The owner's request of 21 December 2026: an automation that manages advertising on the
  platforms American small businesses mainly use. Requirements: `docs/REQUIREMENTS.md`
  section 16. Design: `docs/design/part-41.md`. Catalog: `autobuild/tracks/part-41.json`
  (25 tracks). Rules: `autobuild/CHAIN_E.md`.
- Chain session: `session_01LiNex1M42LrVkP4TRdz6q8` (the owner's conversation "SMB advertising
  automation"). Cloud environment of its tracks: `system-infra-advertising`
  (`env_01WkVHm3n45BV1QaoNCaiyad`).
- The owner's product answers are the `OWNER:` lines of 21 December in `docs/DECISIONS.md`:
  managed accounts (the owner's company holds the accounts with the platforms), prepaid through
  Stripe, a fee as a percentage of the budget, fully automatic. Question C14 (Amazon) is open in
  `docs/OPEN_QUESTIONS.md` and holds TADZ.

## 2. What was done to pause

- Chain B switched off every scheduled check-in of the account at 16:48 UTC, chain E's two
  included: `trig_01HxSGMczmViWjpL1Cracf84` (hourly, minute 34) and
  `trig_01MzvUEKrPD8J5mro8GgXpuA` (once, Thursday 24 December 21:05 UTC, after the weekly
  reset). They are disabled, not deleted.
- The chain session deleted its one-off lane check of 17:15 UTC and told each of its ten track
  sessions: stop at a safe point, push the work as it is (an open step stays open, nothing is
  closed or skipped because of the pause), `node autobuild/ab.mjs pause`, stop the database,
  wait for a message from the chain session.
- Nothing was merged after pull request 114 (15:05 UTC). Nothing is started, merged or joined
  to the lane until the owner resumes.

## 3. In `main`

| Track | What | Pull request | Merge commit |
| --- | --- | --- | --- |
| (plan) | requirements, design, 11 specs, chain E's rules | 104 | `d696835a` |
| TADN | `@erp/ads-signals` | 111 | `b72034c5` |
| (repair) | print isolation test (from T21CS06b), contract notes | 112 | `1071cf86` |
| TADF | `@erp/ads-wire-meta` | 114 | `6befe96f` |

## 4. Closed, pull request open, not merged

| Track | Session | Head | Pull request | Checks on that head | Lane |
| --- | --- | --- | --- | --- | --- |
| TADL, Wire: LinkedIn | `session_01LiNex3cw3y2ucirpZDiMUS` | `a8eaa0d8` | 116 | `verify` green, `e2e` green | number 2 |
| TADT, Wire: TikTok | `session_01LiNex1EhHMYJobptab1jmU` | `fa36c895` | 117 | were running at the pause; read them again | number 3 |

Both heads contain `main` `6befe96f`. The chain session's own checks passed on both (nothing
deleted outside `autobuild/archive`, no line removed outside documents and records, no
migration, `frozen.mjs --reviewed` exit 0). Pull request 115 (the owner's coordination
conversation) is ahead of them in the lane; when it lands, each merges `main` again at the head
of the lane and its checks run again before the merge.

## 5. Paused in the middle

Branch of each: `claude/final-build-<id in small letters>`. Heads are those pushed after the
pause order. Each track merges `main` as its first act on resume. None has a pull request.

| Track | Session | Head | Steps done | At the pause | First act on resume |
| --- | --- | --- | --- | --- | --- |
| TADK, kernel and spending guard | `session_01LiNewynApN6q64Yceo1WrK` | `0dc971e3` | 14 of 23 | TADKS13 (`watchSpend`), build attempt 1: code, tests and decision lines written; no report, gate or review; no full `pnpm verify` ended on exactly this tree | `ab.mjs resume`, `ab.mjs next`; the builder checks the work in the tree, runs one full verify and writes the report |
| TADH, the door | `session_01LiNex3Woxi9Zt6PJfe3G2D` | `cdbccadb` | 13 of 21 | TADHS13 built, full `pnpm verify` exit 0; gate and independent review not run | `ab.mjs resume`, then the gate of TADHS13 (no rebuild); a new container runs a full verify first |
| TADW, ad text | `session_01LiNewzqJ7G1wHSipk44WoT` | `93769bd8` | 18 of 24 | TADWS10a built and through its gate; its review was stopped before it changed anything | `ab.mjs resume`, `ab.mjs next` (the review runs again) |
| TADY, the money | `session_01LiNex15go1CQAPNbHyPUEa` | `4369b2bc` | 9 of 25 | TADYS07b in its review phase, attempt 1; **at 17:02 UTC the session was still inside the turn that runs that review and had not yet answered the pause** (two pause messages are delivered; it reads them at its next safe point) | read its branch head and `autobuild/state.json` first; if the review of TADYS07b ended, go on from the gate, else the review runs again |
| TADG, Wire: Google Ads | `session_01LiNex2pyKuECfmqtrWKvp9` | `38047f23` | 22 of 23 | TADGS16a (acceptance) done; TADGS16b (documents) not started; contains `main` `6befe96f`; `pnpm test:e2e` not yet run on the branch | `ab.mjs resume`; repair its own finding TADG-F1 (a 200 ms limit passed once) without raising the limit, with an independent review; TADGS16b; closing |
| TADB, Wire: Microsoft Advertising | `session_01LiNex3ttVXDaAgweFziXj5` | `252e6402` | 15 of 17 | TADBS14b (acceptance): builder done with a full verify exit 0; its gate stopped during the first of two test halves | `ab.mjs resume`, `ab.mjs gate --wait 540` (no new builder), then TADBS15b |
| T06D, AI use beyond the allowance (part 6, home chain B) | `session_01LiNex1d3hdsTT4DvCsjuhS` | `11885f65` | 1 of 8 | T06DS01b (a subscription with two items), build attempt 1: code and tests committed, no report, gate or review; its full verify was stopped before its end | `ab.mjs resume`, `ab.mjs start`; the builder checks the committed work, runs a full verify and writes the report |
| T20C, portal fair use (part 20, home chain B) | `session_01LiNewzp8RAcHGdYQYFm5qS` | `6a38a747` | 1 of 5 | T20CS02 build attempt 1, stopped; code and tests in the `PAUSE:` commit, no verify result | `ab.mjs resume`, `ab.mjs start`; the builder finishes T20CS02 |

T06D and T20C are chain B's tracks that chain E claimed on the board at 14:36 UTC, when chain B
had no free place (`autobuild/COORDINATION.md` section 2). Chain B's T20D waits for T20C.

The first TADT session (`session_01LiNex2W1Jh3JbmuBrW9tF6`) is retired; its check-in
`trig_01BKaczFLvAohoVJtqaN3hqo` is disabled and it does nothing.

## 6. Not started

- TADS (server core): spec ready (`autobuild/specs/TADS/SPEC.md`, 33 steps, migrations 4110 to
  4116), starts when TADK and TADH are in `main`. Every later track waits for it.
- TADM, TADP, TADA, TADI, TADV: designed (design section 5), specs not written. The brief for
  their spec writers is `autobuild/specs/part-41/spec-writer-brief.md`.
- TADG2, TADF2, TADB2, TADT2, TADL2 (bindings), TADO, TADC, TADX: designed, specs not written.
- TADZ (Amazon): held by question C14.

## 7. What must not be lost

- `autobuild/specs/part-41/NOTES.md` section 8 holds what the finished and running tracks found
  for the later ones (contract gaps of Meta, LinkedIn and TikTok; the two changes of the
  kernel's contract, design section 11 points 21 and 22). It wins over the specs. It is on
  chain E's branch and reaches `main` with chain E's next pull request of records.
- Chain E's branch is `main` `6befe96f` plus records only (`autobuild/CHAIN_E.md`, the notes,
  this brief). No pull request of it is open.
- No advertising platform was ever called by any track. The live checks are in
  `docs/HUMAN_TODO.md` (TADF-1, TADF-2, 41-TADL-1, the TADT-5 lines, and those of the tracks
  still open).
- Seven reviews each of TADF, TADL and TADT are owed to the stronger model
  (`autobuild/FABLE_OWED.md`).
- Tests outside part 41 that were red now and then in full runs are in each track's
  `autobuild/FINDINGS.md`; none was changed by chain E except the print isolation test, taken
  from T21CS06b through pull request 112.

## 8. On resume, in this order

1. Switch the two check-ins of chain E back on, and each track's own (chain B's brief lists
   them).
2. `node autobuild/coord.mjs beat --chain e --slots 10`, `orders --chain e --ack`, `board`,
   `next --chain e`; follow the new plan where it differs from this brief.
3. Tell each track of section 5 that the owner resumed: merge `main`, then its first act from
   the table.
4. Land 116, then 117, through the lane; tell TADL and TADT "main moved, merge again" when
   each is at the head, merge on green `verify` and `e2e`, then "done".
5. Start TADS when TADK and TADH are in `main`; write the specs of TADM, TADP, TADA, TADI and
   TADV while it builds.
