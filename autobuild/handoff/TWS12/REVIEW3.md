# Third independent review: TWS1's code in `main`, the real merge, and S14b (replan5)

1 January 2027. By an agent that wrote none of it. **Verdict: may be put in place as repaired, once S14 is closed by its review gate and nothing is owed.** The repairs below have been read by nobody else yet.

## Found and repaired

| No. | Where | Fault | Weight | Repair |
| --- | --- | --- | --- | --- |
| 1 | merge.sh | It did not ask whether a run is owed. Merged before S14's stack is paid, that stack can never be paid: no run on joined code counts for it | high | it asks `gate.mjs owed`, and that S14 was closed by its review gate (not `dropped`) |
| 2 | gate.mjs | A second merge of `main` with TWS1's archive in it could write our SPEC.md, state.json and PLAN_REVIEW.md over TWS1's. Only plan.json was looked at | high | a file that `main` brings new and that is not as `main` has it is refused and named; `gate.mjs merged <commit>` and `merged all`; `hub.mjs ready` asks for all merges |
| 3 | plan, brief S14b | 20 of the 21 test files of packages/server-admin/test/fleet had gone from S14b's checks | medium | the folder is back in group 1 |
| 4 | merge.sh | One new line at the end of docs/DECISIONS.md since the rehearsal, and the script could not merge: the rehearsal has a line there too | medium | DECISIONS.md and KPI_LOG.md get the lines of both sides; that none is missing is checked |
| 5 | merge.sh | Ended by a signal half way, it left the merge open | low | it goes back then too, and says so if the tree is not as before |
| 6 | merge.sh | It did not say when `main` has moved on; GitHub's run for S14b would then not count | low | it says so |
| 7 | gate.mjs | Only four paths of TWS1's code were asked for; another file of its folders lost in the merge passed | medium | every file of `main` in packages/server/src/sites and tools/kpi/sites has to be there |
| 8 | plan S14b | KWS23 behind the new stand-in was asked for in the brief and by no check | low | a check asks for S14b's own row with `target met` |
| 9 | brief S14b, point 8 | The seam in domain-release.ts was described too loosely: APP_DOMAIN may be empty, and the names have a kind | medium | only the kind `site`, only the exact two names, only when APP_DOMAIN is a hostname, with the cases that prove the rest is taken off as before |

Self-tests, all green: gate, hub, take (numbers in the final message). New cases for 2 and 7. merge.sh has no self-test: it was tried in a clone, see below.

## Tried, in a clone with the tree as it stands and S14 closed by hand

- merge.sh: a run owed, a step not clean, a second merge, product code changed since (stops; with `more` it takes the change and names the file), product code that clashes with the rehearsal (goes back), `main` moved, ended half way. After each refusal head and tree were as before.
- Its result: parents right, tree clean, no file of `main` missing, plan, state, spec, briefs, reports and run files ours byte for byte, every new line of DECISIONS.md and KPI_LOG.md there, kpi.json `main`'s with our newest KWS23. Against the rehearsal only records differ.
- The commands of the author from merge.sh to `ab.mjs next`, without `pnpm install` and everything at GitHub: `base` says main, the plan is valid, S14b is issued on Opus.
- A made-up later `main` with TWS1 archived: the plain merge took our four files away and wrote them into the archive, without a conflict. HANDOVER's commands put it right; half of them was refused by the gate (fault 2).
- The gate: another branch, a `main` before TWS1, a squash or a copy, a run from before the merge, the old base after it: refused, each by a case.

## Answers

- **Plan**: no review, requirement, KPI or limit lost, no limit raised. Each group is one vitest run, one after the other; only typecheck, lint and check stand beside group 1, as in `pnpm verify`. The two halves with `--shard` hold every file: the split depends on committed times alone. The list of MERGE.md is in the checks but for one line: `db:migrate` on a database at `main` and on one at this branch is asked for in the brief and seen by the reviewer alone.
- **SPEC.md** names Opus for S14's review now. That is what the plan in force says already, with the row in FABLE_OWED.md.
- **Decisions**: the main domain may stay connected. It can only be given by staff to the company with the right, and every other way refuses it. One code for the two limits and the two sentences of TWS1 are harmless.
- **Push and base**: the push holds the merge and the replan; both say `[skip ci]`, so it starts nothing. Changing the base starts nothing either. Push first, then the base: the other way round GitHub would show conflicts with `main` for a moment. Neither before S14's run has ended and is paid.

## Open

- `main` may move at any time. From then on GitHub's run for S14b does not count until `main` is merged again.
- The times of the groups are not measured here; by the committed times the longest (deletion, isolation) have about 14 minutes of work for all processes together, with 20 minutes as the limit.
- The Fable pass over the guard code changed after S14 (HANDOVER, point 8) is still due, and more so with domain-release.ts.
