# Plan review: TUI01, part B

25 December 2026, round 1. Three critics who had not seen the plan being made: A completeness and architecture, D step design, M model, effort and cost; 15 findings each. The track session ruled
which to apply; each was checked against the code of f85fe1386 before the plan was changed. After round 1 the plan had 14 steps: S11 became S11 and S11b, S16 was joined into S15 and S17. Round 2, at the end, made it 15 and replaced some of what round 1 did: S14b, the verify groups, `shell`, `baseline`.
The review of part A is in `autobuild/archive/TUI01A/PLAN_REVIEW.md`. "Design" is `autobuild/steps/TUI01B-DESIGN.md`.

## Applied

| Finding | Checked in the code | Done |
| --- | --- | --- |
| A1 Somebody else's session on the platform | Right: the two sessions are separate, and S11 went straight to the hand-off | Links carry `again=1`; the return from a sign-in is known by a one-time mark, not by the address; any other arrival asks "Continue as ..." (design 1, S11b, S13); `/account` shows whose it is (S15); tests with two people on each path |
| A2 No session between the two factors | Right: the library's after hook ends the cookie and gives a challenge (better-auth 1.7.29, `two-factor/index.mjs`, `deleteSessionCookie`); `unauthenticated` then wipes and leads away (`api.ts`, `root.tsx`) | S14 point 3 and design 4: nothing is raised, polls, feed and focus rest; closing there asks; test with a poll and a focus |
| A3 The owner rule on the platform | Right: `followOwner` reads `me` only; `tenants.mine` names nobody | Decided in S10: `platformOwner()` keeps id and address of `GET /api/auth/get-session`; another id empties and redraws everything. Messages carry at most the user's id |
| A4 Password for "Remove" and "New backup codes" | Right: `shouldRequirePassword` in both routes, `allowPasswordless` in `auth/instance.ts` 984 | S15 point 3 asks when `account.password`; facts file corrected; both kinds of person tested |
| A5 Workspace that accepts passkeys only | Right: part 05, 2.11 and 9.2; the server's test is `signin-passkey.test.ts` 305 | "Add a passkey" with `workspace` and `next` (design 2, S15 point 5), the sentence in S17, the browser test in S15 |
| A6 Second factor newly required | Right: `1206_signin_company.sql` deletes such sessions | The real way is written down (design 4); S17's question says that unsaved text is lost; S14 keeps the case of a session made in another tab; both tests rewritten |
| A7 A hidden refusal, a circle, a wrong text | Right: `errorURL` has no `again`; `handoffRefusal` says `policy` for an old sign-in too | `error` shows the page whatever session exists; buttons after a refusal carry `again=1`; "Sign in again" when the method is accepted (told by `signin.devices`, entry `current`) |
| A8 Support sessions | Right: `assertFreshAdmin` makes no exception | No window, a sentence instead; tests in S14 and S17 |
| A9 Devices | Right: `signin_sessions_end_others` keeps one token; only `REPLACE_ROUTES` replace a session | The page speaks of sign-ins, says why a browser may appear twice, and its question names the open workspaces; no grouping, because no row has a mark of the browser |
| A10 What the link carries | Right | One function, `platformLink`: `/shared/<id>`, kept path or `next`; `remember=1`; tested through Google and passkey |
| A11 The kept path and the listener | Right: `Root` navigates without state | `root.tsx` belongs to S11b; "never had a session" and "ended here" are told apart; three tests |
| A12 Back from a reset | Right: without `workspace`, `next` means the platform | S12 point 3 and its browser test |
| A13 The installed app | Right: `display: 'standalone'` | Design 1, S13, S14 point 2, a test with the mode emulated |
| A14 `workspace: null`, both lists, 512 characters | Right: `routes/signin.ts`, `LOCAL_PATH_MAX_LENGTH` | Design 2, S11b point 6, S13 |
| A15 Sign-up switched off | Right: `signup.status` refuses before it looks at the id | S20 point 7 asks once when the company's form opens; SPEC.md corrected |
| D1 The offline queue | Right: `classify.ts` knows only `UNAUTHENTICATED` as `auth`; the brief named the wrong file | Files, wanted outcome (`auth`: stays pending, the run halts) and test folders in S14. No step of its own: one line of `classify.ts` and what the window does with it |
| D2 No page for the proof | Right: no client page calls webhooks, API keys or payments | S14: an existing form, its save answered once by `page.route`; S17: the server's own refusal |
| D3 First load | Right: 11 kB were allowed with 4.5 left | A budget per step, 3.0 kB together, kept by `shell <step>`; "before" is the last step's "after", which its own gate compared with the build; S18 has the check |
| D4, M2 Proof of a group is typed | Right | `full` and `full-ok` in `tui01-checks.mjs`: run and recorded by the track session once per group, after the review, with a hash of all code. Neither builder nor reviewer runs `pnpm verify` |
| D5 An old record passes | Right: `cp` gave it a new time | S22 asks `full-ok TUI01S22 or TUI01S21`: the hash. The command `record` is gone |
| D6 A blocked last step | Right: `cascade` | Rule in design 7, for the track session |
| D7 A red reading | Right | `STATUS: BLOCKED` with command, output and step; the repair is planned before S22 |
| D8 A test that does not exist | Right: no test counts the statements of `me.get` | S17, which registers the entry (M14), writes it in `numbers.test.ts` |
| D9, M13 S11 too large | Right | S11: form, options, refusals, "Stay signed in", look, late chunk. S11b: search, way on, hand-off, picker, kept path, `setup`. The look stays in S11, because form and page share the markup; a third step would touch `login.tsx` at the same time |
| D10 No workspace accepts passwords | Right: no row for acme, so `LEGACY_POLICY` | S11 writes acme's rules into the suite's configuration (it needs "Stay signed in"); S13 adds methods |
| D11 The two-person case | Right: with a session `/login` leads away | The order of the tabs is written in S10; a tab on `/login` stays there; the announcement stands in `api.ts` |
| D12, M6 The baseline | Right: `--write` records HEAD whatever the tree is | Taken by the track session in a worktree of f85fe1386, with a copy in `autobuild/handoff/TUI01/`; `baseline <commit>` checks the commit and brings a lost file back |
| D13 Tests S20 can break | Right: all three files of `test/print` use detail blocks | `runtime/test/print`, `builder/test/preview` and `e2e/two-users.spec.ts` in S20's gate |
| D14 `shell.test.tsx` of the console | Right: it lies beside its source | `pnpm test apps/admin` in S18 and S21 |
| D15 KTUI01B1 | Right | `signin-suite TUI01S22 3`: three values in the report and the gate's own run, each at most 420 s |
| M1 The prompts order a full verify | Right: RULES builder 7, reviewer 4 and 5, `ab.mjs` 623 | Design 7 and the heading "Done when" of every build and docs brief: do NOT run it; it narrows those rules |
| M4 S17 on Sonnet | Right | opus at high |
| M5 Browser time | Right: 2,291.6 s in part A's S08 | Planned from 108 s left; part B adds at most 40 s (S10 30, hard; S20 10); S21's cases of two people go to the sign-in suite with a shared witness |
| M10 Three light checks | Right that they can run together | One entry `light`. Not with `verify.mjs --only` three times, as the finding says: see below. The advice on unit tests is corrected |
| M11 `setup` too late | Right | Built in S11b, on Opus; S15 only links to it |
| M12 Join S16 | Right | Sign-ins and links in S15, "Sign out of this workspace" in S17 |
| M14 Dependencies, S19 on Sonnet | Right | S20 depends on nothing; S17 registers the entry `notifications`, so S19 stays in one app. No second builder: `ab.mjs` runs one |
| M15 Reading lists | Line numbers looked up again | Line ranges in the briefs; S18 names its pattern from S13; S21 reads only open points and test titles |

## Wrong in a detail

- **M10**: three `verify.mjs --only` side by side would disturb each other: each empties `.tmp/verify` and runs `ensure` first (`tools/verify-run.mjs`, `main`). `light` runs `ensure` once and then `pnpm typecheck`, `pnpm lint` and `pnpm check`, the same commands as the phases.
- **D4**, correction: `git status` at the gate would not see a change that was made after the run but before the report. The hash does.
- **D12**, correction: with the baseline taken outside, S10 has nothing to keep on a retry; only the commit is checked.

## Not applied (rulings of the track session)

| Finding | Reason |
| --- | --- |
| M3 No full run for S22 and S23 | The group keeps its own full run |
| M7 The gate of S22 repeats readings | No check is run less often than planned |
| M8 One whole browser run instead of two | Both stay: S21 finds, S22 measures |
| M9 Only some specs of the sign-in suite in middle steps | The whole suite stays in each gate |
| M14, second part: a second builder in a side worktree | `ab.mjs` runs one builder |

## Warnings of `ab.mjs validate`

- *the last step should be kind "accept"*: the documents come last on purpose, because they quote the readings of S22; they change no code.

## Self-test of `tui01-checks.mjs`

On made-up data in a small repository of its own, no suite started: `full-ok` is red without a record, after an uncommitted change, after a new file, after a commit that changed code, on exit 1, on a vitest record of another run and on a record of another command; green on the same tree, also once it is
committed. The build gate does not ask, the review gate does, a review report left over does not count. `shell`, `report`, `baseline`, `signin-suite` (its values) and `light` were tried green and red.

## Round 2

The same day, one critic on the corrected plan: 7 findings, all applied after a look at the code. None was wrong; three got an addition, marked with +.

| Finding | Checked in the code | Done |
| --- | --- | --- |
| 1 The window on the platform address | Right: `me` has no meaning there, and `platformOwner()`'s "none" would take window and page away | Design 4 and S14 point 1 and 3: address and person from `platformOwner()`, done by `signin.account.fresh`, typed methods and passkey only, "none" rests for messages too; unit tests in S14, two cases in S15's `account.spec.ts` |
| 2 The other open tabs | Right: the cookie is shared; `api.ts` 291 wipes and `root.tsx` 102 leads away in each tab; `wipeOnUnauthenticated` clears the copies of the whole address (`wipe.ts` 68) | Design 5, "a second factor is being entered", S14 point 6, a case with a second tab. + The message goes out **before** the first factor, because the cookie ends with the server's answer; the limit is 10 minutes, the life of the library's challenge (`twoFactorCookieMaxAge ?? 600`) |
| 3 The mark of a sign-in given up | Right: nothing removed it but its use | Design 1, S13 point 4: the mark holds the earlier session's id and is good for 5 minutes; asked otherwise; test in `social.spec.ts` |
| 4 `error` taken out of the address | Right: `loginRoute.beforeLoad` depends on the search and runs again | S13 point 5: `again=1` in the same replacement; the test looks after the address has changed |
| 5 A group closed by a dropped review | Right: `ab.mjs` 1092 calls `finalize(..., 'dropped', false)` | `group-ok`, asked first by S13, S17, S18, S20 and S21 and by the track session before `next`; before `ab.mjs finish` it is the track session's duty (design 7). + S18 and S20 ask too, because they do not depend on S17; a small copy of each record lies in `autobuild/handoff/TUI01/`, so that a lost `.tmp` does not stop the next group |
| 6 "Before" of the first load | Right: `park` keeps the reports (`ab.mjs` 152) | `shell` goes by `autobuild/state.json`: done steps only, no line of a dropped review; `shell-now` after a merge. + In a build it takes the report's line only, because an old review report can still lie there |
| 7 The baseline | Right | Exact numbers from `tui01b-baseline.txt`, the `.json.gz` always there and equal to the byte, the total counted from the files |

S14 grew by findings 1 and 2, so the offline queue is a step of its own, S14b (sonnet at medium, reviewed by fable at high, needs S14). With 15 steps a group of four no longer fits everywhere: S10 to S12; S13, S14, S14b, S15; S17 to S20; S21; S22 and S23.
That is one full run more than after round 1, five instead of four; the run of S21 also serves S22 while the code is the same. The budgets of the first load stay at 3.0 kB together: S14b has 0.1, taken from S21.

**What is left of finding 3**: when nobody was signed in at the start, and somebody else signs in on the platform in another tab within the 5 minutes, going back counts as a return. S21 looks at it with its cases of two people.

Self-test of the changed script, as above, each case with the exit code it should have, green and red, among them a dropped review with a red run, a repair before and after its commit, a blocked last step, a lost `.tmp`, a blocked step's report, a merge that added 1.5 kB, and baselines with another number of tests, of files, another commit and another content.
