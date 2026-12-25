# TAS8S12r: review

Six problems found, all in the documents, all corrected. No code, test, check, limit or frozen file was changed by the step or by this review, so there is no new test.

## Problems and corrections

| Severity | File | Problem | Change |
| --- | --- | --- | --- |
| medium | `docs/RUNBOOK.md` | The section did not say that the switch has no effect a user sees today: only `runAction` asks it and nothing calls `runAction` before TAS1. In an emergency staff would set `off` while the AI chat goes on. | Said at the top, with what works today: take `ai.chat` away; `ai.ask`, `ai.converse` and `ai.actionConfirm` all refuse without it. |
| medium | `docs/THREAT_MODEL.md` | "What is left" did not say that `runAction` trusts its caller for `confirmed` and `permit` (head comment of `run.ts`), so the wall of `always` also rests on TAS1's code. | A line added; the line on the staff switch says that it stops nothing a user sees before TAS1. |
| low | `docs/THREAT_MODEL.md` | "With the switch off" could be read as the staff switch. | "For a user who switched asking off". |
| low | `docs/RUNBOOK.md` | "(builder help, inbox replies)" read as the whole list of other AI features. | Workflow steps, file mapping and ad texts named too, "and so on". |
| low | `docs/ARCHITECTURE.md` | `webhooks` says yes in more cases than written. Missing: `busyRefusal`, the two codes of `runAction` itself, that a `CONFLICT` leaves out `current`, and that the model's answer must say what the code read. | Added from `webhooks/reaction.ts`, `run.ts` and `permit.ts`. |
| low | `docs/BUILD_REPORT.md` | K4 is met, but its latency (p50 21,559 ms, p95 23,919 ms) was not mentioned. It is the highest p50 in `docs/KPI_LOG.md`; `main` had 21,477 ms on 22 December. K4 has no target for it. | Said there, with the cause as not looked for. |

## Checked and right

- Numbers in the report, `docs/BUILD_REPORT.md` and `docs/KPI_LOG.md` against `docs/acceptance/suites.json`, `autobuild/kpi.json` and the logs in `.tmp/`: verify exit 0 in 4229 s; K1 direct 287 s, K2 direct 108 s, self-test with `--whole` 1304 s, each exit 0; KAS1, KAS2, KTAS8F, K4, K6; shell of `main` 323.38 kB in `.tmp/main-bundle.log`.
- `kpi:k1`, `kpi:k2` and `kpi:k1:selftest` stand as `fail` with `timedOut`, and no document calls them passed inside their limit. All readings are newer than the last code commit (10:26 UTC).
- The new sections against the code: gate order, classes, approvals, stop modes, reactions (11 names, as `REACTION_NAMES`), `mode.ts` (5 s, 4 s, 5 minutes, `off`), `assistantSwitch` (permission, reason, `expected`), migrations 4600 and 4601, the 60 minutes of a proposal, the feature keys.
- `docs/HOWTO.md`: both sections once; the closed list equals `WRITE_ROWS`. `023-ai-layer.md`: the three edits have the wording of the brief, nothing else changed. `autobuild/UI_DEFERRED.md` line 449 is there. Every path the new sections name exists.
- `docs/DECISIONS.md` against the "Deviations" of the `TAS8S*` reports: I found none missing that changes how something works.
- `git diff --stat $(git merge-base origin/main HEAD) -- e2e tools/accept/suites.json` is empty.

## Run after the corrections

`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node tools/checks/findings.mjs --schema`: exit 0. As the brief says, the acceptance suites and the full `pnpm verify` were not run again.

`autobuild/state.json` shows as modified; that is not from this review.

For the chain session: K4's latency varies from under 0.1 s to 21.6 s (p50) between runs, on `main` too; nobody has looked for the cause in this track.
