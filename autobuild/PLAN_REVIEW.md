# TWEM: review of the plan

Round 1, 22 December 2026: three read-only critics (Opus, high): A completeness, B step design, C model, effort and cost. Every finding was
checked against the code of this branch, `autobuild/ab.mjs` and TINB2's branch at `617c668335a`. None was factually wrong.
"Applied" means in the plan, the briefs, the check script or `autobuild/SPEC.md`.

## The pause

`ab.mjs` arms its guard on `packages/server/src` and `packages/db` when TWEMS05 is issued, so `main` with TINB2 has to be merged before that. The
procedure below was run on a scratch repository with the real `ab.mjs` and this plan's TWEMS04 (`integrate`) and TWEMS05: both gates passed.

1. TWEMS04 is built, its gate passed and its review agent has finished. **Before** the gate of the review:
   `node autobuild/ab.mjs pause "waits for TINB2 in main"`.
2. `node autobuild/ab.mjs gate --wait 540`. It works while paused, closes TWEMS04 and issues nothing. If it fails: `resume`, `next`, let the reviewer
   repair, and begin again at 1. (Forgotten the pause? TWEMS04 is `integrate`, so its gate issues nothing either: run step 1 now, and no `next`.)
3. Wait. The hourly check-in reads this section; it does **not** resume. It looks only whether TINB2 is there:
   `git fetch origin main && git cat-file -e origin/main:packages/server/src/routes/inbox-widget.ts`.
4. When it is: `git merge --no-edit origin/main` (conflicts by the rules of `autobuild/CHAIN.md`), `pnpm install --frozen-lockfile`
   (after a conflict in the lock file `pnpm install`), `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`.
5. One subagent (Opus, high) compares the briefs TWEMS05 to TWEMS08 with the code as it is now, starting from `Plan changes needed:` in
   `autobuild/reports/TWEMS04.md`, corrects file names, helpers and commands without changing what is required, and runs `node autobuild/ab.mjs validate`.
   `TWEM-wire.md` stays as it is: TWEMS05 finds the differences by test.
6. Commit and push the merge and the briefs. If `plan.json` changed: `node autobuild/ab.mjs replan`.
7. `node autobuild/ab.mjs resume`, then `node autobuild/ab.mjs next`: it issues TWEMS05 with the merged commit as its base.

Never pause after TWEMS05 was issued in order to merge: the guard would undo the merge's files and the attempt would count as failed.

### What was done (23 December 2026)

- Steps 3 and 4 went another way: TINB2 was merged from its branch head `b9abb275cb1281f17a4d87e14a2413ad1c61ceba` (pull request 137, in the lane), not from `main`. `main` is merged only at the track's closing.
- **Check script.** What the track changed was read against the merge base with `origin/main`, which would now count TINB2's work as the track's (it failed on `docs/contracts/records.md` and three documents). `base()` now takes TINB2's commit while the merge base is older,
  the merge base once it contains TINB2, and the two merged if neither contains the other. All five comparisons use it: files of the track in the full verify, `e2e`, frozen contracts, the catalog, removed lines. A line of others counts as gone when it is no longer in the file; moved lines and empty ones do not
  (the merge itself dropped three empty lines of `docs/DECISIONS.md`). If a newer TINB2 is ever merged here from its branch, the constant `TINB2` moves with it.
  Tried on the real tree and on 90 made-up cases: six histories (today; `main` with TINB2 by a merge or squashed, each merged here or not; `main` without TINB2 merged here), each untouched and with a new, deleted and changed browser test, a changed contract, removed and changed lines of others,
  the track's own lines corrected, and red tests of TINB2 and of the track; a shallow clone too.
- **Briefs.** TWEMS05 lists the differences seen; a throwaway version of its test ran on the real routes: 18 of 19 cases passed, `W06` failed (lengths are code points, the wire page misread it). TWEMS06 has a ninth attack, `attack-revoked-early:`, and the report line `Early revocation:`; both are in the script.
  `attack-globals:` stands in `tools/build/test/widget.test.ts`, because the package's typecheck refuses the import of `widget.mjs`. TWEMS07 and TWEMS08 name what they compare with.
- **`plan.json` changed** (KW3's command, one reason, one milestone title): `replan` before `resume`. `autobuild/SPEC.md` still says `git diff --stat origin/main -- e2e`; the check of TWEMS07 replaces it.

## Findings

| Finding | Applied | How, or why not |
| --- | --- | --- |
| A1 MUST, recovery without backoff | yes | TWEMS03 rules 4 and 5: one count of failures, reset only by a good list; the session check has a wait of its own; test `list-down-session-up:` |
| A2 MUST, "nothing was stored" is not proven | yes | D7 and rule 7: a lost answer is never sent again by itself; only a readable `401` allows it, and a renewal that is due comes before the post; test `send-lost-asleep:` |
| A3 MUST, two tabs and a short outage | yes | Rule 2; test `other-tab:`; the same words in TWEMS06 |
| A4 MUST, a send waits up to 5 minutes | yes | Rule 7: a send triggers the session check. No `retryNow()`: `setVisible(true)` again does it, also for `online` |
| A5 MUST, failed messages vanish or stay for ever | yes | Rule 8's three conditions, `retry(id)`, `discard(id)`, `localId`, D8 |
| A6 MUST, preflights count | yes | Read in `app.ts` ("for every method"). Wire page, D2, `browserFetch`, fake, W18 with both bounds, `constants:` with `OPEN_ROUTE_LIMITS` |
| A7 SHOULD, closed conversation | yes | Wire section 4, W19, `closeConversation`, HOWTO |
| A8 SHOULD, three smaller facts | yes | Wire sections 3 and 4; rule 3 asks again when the cursor moved; HOWTO names the message that was put aside |
| A9 SHOULD, clock | yes | Rules 6 and 9, TWEMS04 names `Date.now`, test `clock-jump:` |
| A10 SHOULD, first real browser | yes | The screens row in SPEC; `code TWEMS08` looks for it |
| A11 SHOULD, nothing stops the run | yes | "The pause" |
| A12 SHOULD, start-form details dropped | yes | `profileTaken`, test `start-profile:`, HOWTO |
| A13 SHOULD, SPEC contradicts the plan | yes | SPEC amended; no requirement lowered |
| B1 MUST, pause | yes | "The pause". TWEMS05 no longer asks for BLOCKED: without TINB2 its agent writes no report, which `ab.mjs` counts as no attempt |
| B2 MUST, TWEMS08's reviewer cannot correct | yes | Compared with the merge base of `origin/main`; tested with a corrected sentence |
| B3 MUST, frozen files in TWEMS06 | yes | Named under "Do not change", with what to do when one is wrong |
| B4 MUST, `frozen.mjs --reviewed` | yes | In TWEMS07's checks. The clone was shallow when the plan was written and has been completed since; `code TWEMS07` completes it only if git says it is shallow |
| B5 MUST, TWEMS03 too much for Sonnet | yes | Opus, high; one step, because its rules share one state |
| B6 SHOULD, pacing | yes | With A1 |
| B7 SHOULD, tag check | yes | A tag matches only at the start of a word; tested |
| B8 SHOULD, egress check | yes | Common file, section 2; run in TWEMS01 to TWEMS04 |
| B9 SHOULD, W18 | yes | Resume calls with one token, the first `429` without CORS headers |
| B10 SHOULD, helpers that cannot be imported | yes | Named; small local versions of three allowed |
| B11 SHOULD, findings path | yes | "Owns" extended; the check reads the `Findings:` lines with severity and state. `--closed` left the plan: it passes without any work |
| B12 SHOULD, second look, Fable line | in part | TWEMS06 has an Opus/high review by an agent that saw neither building nor attack. **No row in FABLE_OWED:** `autobuild/COORDINATION.md` section 13 (owner's order 14, 22 December 2026) lists what Fable is required for: isolation, sign-in or permissions, money, the guards, a part's design. This client changes none of these, and that section replaces the earlier rule and the "Fable owed" of design part 37 section 5 |
| B13 SHOULD, record lost at a second gate run | yes | The script keeps record, log and vitest's report in `.tmp/twem/` |
| B14 SHOULD, SPEC; TWEMS02's "Owns" | yes | With A13; the two test files are named |
| C1 MUST, retries reach Fable | yes | `models`: haiku, sonnet, opus; `max_attempts` 4 |
| C2 MUST, TWEMS03 on Opus | yes | With B5 |
| C3 MUST, pause | yes | TWEMS04 is `integrate`, and the pause comes before its last gate (B1) |
| C4 MUST, TWEMS06 without review | yes | With B12 |
| C5 MUST, verify until green | yes | One run. Red tests only in files the track did not change: run alone by the script, reported, in FINDINGS, and the step goes on. TWEMS07 needs exit 0 |
| C6 MUST, browser suite | yes | SPEC amended; TWEMS07 writes `Owed at closing: pnpm test:e2e`, which the check wants |
| C7 MUST, `frozen.mjs --reviewed` | yes | With B4 |
| C8 SHOULD, checks nobody sees | yes | `autobuild/steps/twem-checks.mjs`: tags once, protected in every step, named in briefs and reviewer part. TWEMS07 now reads the tags of all steps |
| C9 SHOULD, helpers | yes | With B10; line ranges given |
| C10 SHOULD, TWEMS07 repeats and destroys | yes | KW1 from the kept report; typecheck and lint dropped there (nothing under `packages`, `tools`, `apps` may change); `check` stays, last |
| C11 SHOULD, a typed line is trusted | yes | The record decides: commit, digest of the code, phases, number of files, red tests. In a review gate the build's gate has read it already |
| C12 SHOULD, one step fewer | **no** | TWEMS04 stays a step of its own: it is the only one that touches a shared check (the egress allow list), so its review is about that and nothing else; its size reading needs the finished client, which rules out TWEMS02; in TWEMS03 it would put a second subject on the hardest step, where a failed size or bundle test would cost another Opus attempt. It also carries the close of group A, which the pause needs. The price is one Sonnet agent, one review and one full verify |
| C13 SHOULD, long common files | yes | Three files: common, wire, verify; D1 to D12 moved to TWEMS01, the others read them by `grep` |

## Warnings of `ab.mjs validate`

- "the last step should be kind accept": the documents come after the acceptance, as `autobuild/CHAIN.md` step 3 orders.
- The warning about milestone A is gone: TWEMS04 is its `integrate` step.

## The check script

`autobuild/steps/twem-checks.mjs` was tried on 46 made-up cases in a scratch repository, all as expected. Passing: a green record; only outside red with report
and FINDINGS lines, alone passing or failing with its cause; a review gate; tests-only TWEMS06; a corrected sentence in TWEMS08. Failing: no record, another commit, code changed after the run, a typed
`Verify: exit 0` over a red record, a missing or altered line, a red test in the track's own file or in an outside file the track changed, red lint, too few files, no vitest report, an unhandled error, TWEMS07 with any red,
a tag inside another word, a failed or skipped test, server code named in group A, an open high finding, a removed line of another track.

Its `verify` and `wait` were also run for real on this branch on 22 December 2026, before any code of the track: exit 0 after 1,461 s, 1,523 test files, typecheck, lint
and check ok. `tools/autobuild/coord.test.ts` was green in that run.
