# Second independent review: the second machine (B) and GitHub's run before the merge (A)

1 January 2027, by the agent of the first review, which wrote neither B nor A. The repairs here are its own and have been read by nobody else.

**Verdict.** B (replan2): may be put in place as repaired. A (replan3, which holds B): may be put in place as repaired.
**When, for both**: after the review gate of S04, with the run paused and no step in progress. `plan.json` and the briefs are guarded while a step is issued; changed earlier, the gate takes it for the agent's doing and spends a try. For A there is a second reason: until the new `commit_trailer` is in force, ab.mjs's own push starts a run, which would replace the browser jobs of one that is needed. So S04's whole verify is made here, by the gate in force.

## Found and repaired

| No. | In | Fault | Weight | Repair |
| --- | --- | --- | --- | --- |
| 1 | A, hub | `offer` pushed first and moved the branch here after two more questions to GitHub. If GitHub broke off between them, the next push needed force | high | the branch moves here first, then the push; a push that fails moves it back |
| 2 | A, gate | After the merge the two `--reviewed` checks were not asked for. A run that began while the base was still the old one leaves them out, and GitHub then shows the pull request with the base `main` | high | they are run here for every run, before and after the merge |
| 3 | A | The final head: only a sentence, and its way did not work. S16's gate, `ab.mjs finish` and the archive all commit with `[skip ci]` after the run, and with an archived plan `offer` breaks | high | `hub.mjs last` and `hub.mjs ready`; the order is in HANDOVER, "At the closing" |
| 4 | B and A, take | A build that stands upon code of the other branch which never came in (a step or review not taken) was taken without a word | high | refused, with the commits named. `build` takes a third word, the commit the step was begun on, and then brings all of the step's own commits in. **Needed at once**: the other branch has such a commit already (96c774855, code of S05); the build alone would have come in without it |
| 5 | A, hub | `offer` noticed a wrong pull request (base, base commit, no draft, two of them) only after the push | medium | asked before the push; `gate.mjs base` says what is right |
| 6 | A, hub | `offer <last step>` worked before that step was built, so a stack could have more than one run | medium | refused |
| 7 | A, gate | A re-run counted in silence, any number of them | medium | one more attempt counts, as the board allows; what was red in the first stands in the record and in the reports; a third is refused |
| 8 | A, gate | A run that ended green between `pending` and the gate, or whose last jobs waited for a machine, made the gate red and cost a try of the review | medium | the first is judged by the gate itself, the second is waited for |
| 9 | A, gate | Whether `main` had moved was worked out from dates | medium | the run's own log names the commit it was joined with; that one is compared |
| 10 | A, gate | Which base is right was asked of our head and not of the commit that was tested | low | asked of the tested commit |
| 11 | B and A, take | A file that both sides changed and Git put together alone was named nowhere | medium | named in the answer, the report and the record |
| 12 | B and A, take | A change that did not fit left its lines in docs/DECISIONS.md; marks of a conflict in the step's own reports passed | low | both repaired; each file that came in is compared with theirs |
| 13 | A, hub | A run of a fork with a branch of the same name could be cancelled | low | the repository is asked too |
| 14 | A, HANDOVER | The result of `github`, written while a step is built ahead, stood uncommitted: a review taken out by ab.mjs would have taken it along | medium | HANDOVER: commit it at once |

Self-tests, all green: gate 104 (B) and 153 (A), take 52 (41 before), hub 43 (25 before). Changed fixtures, no case dropped: GitHub's made-up answers now hold the log and the job `static`, the made-up state says which step is closed, and the case of a run before a newer `main` goes by the log and no longer by a date.

## The six questions

1. **Another code than ours.** Wrong commit, moved base, base not in our commit, another tree, job cancelled, skipped or missing, other workflow, event, fork or pull request: each is refused, and each has a case. A commit that `offer` took back does no harm: the tested tree is compared with the commit, and the commit's code with the tree here. The forms of GitHub's log, jobs and steps were compared with a real run (53074625270), a partial re-run with 51210310397.
2. **History and ab.mjs.** Tried with the real ab.mjs in a small repository: a review offered, red, second try offered, red and taken out, third try offered and passed. Each try found its own changes, and every push went without force. The offered commits stay in the history.
3. **[skip ci].** It starts no run and ends none. The final head has no checks until a commit without it is pushed; `ready` enforces that as far as a script here can. Landing: eight merge commits of `main` whose branches held such commits started their run on `main` (2efc83bb8 held 40). A squash would carry the words into `main` (the repository is set to put all messages into it), a rebase most likely too: HANDOVER asks for a merge commit.
4. **One step ahead.** Exactly the next step of the plan, its build gate only, only while the last step of the stack waits for a named run. The next but one, a step that stands alone, the step after the merge and the review gate of the step ahead are refused. The way back from a red run loses nothing; a red run that still goes on has to be ended first (added to HANDOVER).
5. **take.mjs.** plan.json, state.json, other reports, briefs and protected files are refused; a review is needed, theirs or one made here. As for a builder here, no script compares the files with "Owns": the plan's `protect` and the reviewer do.
6. **Plan.** Compared with the plan in force by script: no check, review, requirement, protection or limit lost. S05 stands before S06a, S14 is unchanged (fable, high, after all guard code but the merge). `commit_trailer` is used by ab.mjs for commit messages alone.

## Open

- That a push with `[skip ci]` leaves a run alone that goes on could not be tried without a push. It follows from ci.yml and GitHub's rules. Look at the first one.
- Whether the other machine's reviewer was independent of its builder cannot be proven by a script; the record names one session for both.
- `hub.mjs ready` is not asked by ab.mjs, because the run is finished by then. Whoever tells the chain session has to call it.
- GitHub keeps logs for a limited time: a run has to be judged by `github` soon after it ended.
- As before: a run file can be forged by hand.

## Read by a third, and repaired (1 January 2027)

The planning agent, which wrote B and A, read the repairs above. All 14 are kept; four things were added, each with a case:

| In | Fault | Weight | Repair |
| --- | --- | --- | --- |
| take | The other machine builds S09 while S05 is reviewed there (e05c737cb stands upon S05's build). S05's review would have brought S09's unfinished code in, unseen, and S09's build S05's | high | a commit belongs to the step its subject names; those of another step are left out, named in report and record, and missed when that step is taken without them |
| hub, repair 1 | A push that came through but reported a failure moved the branch back: the next push then needed force, the very fault repair 1 closes | medium | GitHub is asked; without an answer the branch keeps the commit |
| HANDOVER, repair 14 | `git commit -- <paths>` leaves a new file out: the record of the run itself was not in the commit | medium | `git add` first |
| gate, repair 7 | A job that ran out of time or was cancelled in the first attempt was not named as red | low | everything but success and skipped is named |

Tried: S05 with the commits that are on the other branch, and a made-up review behind e05c737cb. Seen at GitHub: in a second attempt the jobs that were not run again are listed with their logs (53057939633), so repair 7 can work.

