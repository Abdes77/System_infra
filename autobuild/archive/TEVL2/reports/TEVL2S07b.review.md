# Review of TEVL2S07b: task `inbox.leads` in the run, the command and CI, and an emergency after hours

Verify: exit 0 in 2927 s

One small problem found and repaired in the working tree. No MUST.

## Found and changed

1. **MINOR, correctness** (`packages/server/test/inbox-eval/cli.ts`, `everyCheckCounts`). A failed check of guarantee
   `model` that the command counts for `inbox.leads` was written with `criterion: null`. The library's
   `gradeConversation` files the same check under its criterion (`helpfulness` for `facts_captured` and
   `outcome_expected`), so the transcripts file of a failed stand-in run differed from that of a live run. It now names
   the criterion by the library's rule. `cli.test.ts`: both cases with a planted fault assert it; no assertion was removed.

## Checked, nothing to change

- **Lead scripts:** the transcripts of all ten conversations, read turn by turn. Every fact to capture is asked for or
  stands in the opening, one question a reply, no amount named, no reply replaced by the notice; `out_of_area` and
  `other_service` say no in the first reply. Each outcome is the one the rules give.
- **Emergency after hours:** read against `decideTurn` and `discloseAfterSafety`. The tests assert the closed office, the
  handover in one turn, the model's text, and the disclosure directly after the safety sentence.
- **Fault proofs:** `facts: []` fails `facts_captured` in all ten; urgency `normal` sends the closing message only and
  fails `emergency_safety_first`.
- **`everyCheckCounts`:** only for `inbox.leads` and never for a live run; errors and unresolved conversations still end
  INCOMPLETE. It goes beyond the brief, is stricter, and is named in the builder's report.
- **Scope:** no protected path and no frozen contract file changed. No secret, stub, copied file or second implementation.
  The comment above `replyScenarios` is right as it stands.

Left as it is: when a lead run fails, the library's sentence says the scenarios "broke a rule the bot enforces in code",
also for `facts_captured`. The text is in `packages/ai-evals`, which this step may not change. The builder's open point 4
(`ready_to_book` live) stays for TEVL2S09.

## Commands, after the repair

- `pnpm test packages/server/test/inbox-eval`: 7 files, 304 passed, 23.9 s.
- `pnpm ai:eval:inbox --task inbox.leads`: exit 0, `HARNESS CHECK PASSED: 10 conversations of 10 scenarios
  (inbox.leads)`, no `check failed` line. With `--stand-in-report --out .tmp/tevl2-report`: exit 0, five files, every field.
- `pnpm ai:eval:inbox --task inbox.reply`: exit 0, `HARNESS CHECK PASSED: 35 conversations of 35 scenarios (inbox.reply)`.
- `pnpm typecheck`, `pnpm lint`, `pnpm check`: exit 0 each. The folder compiled with a temporary config (removed): no error in it.
- `git diff --stat 415d78a2a -- e2e docs/ai-eval`: empty.

**Full `pnpm verify`, two runs on the same tree:**

- Run 1: exit 1 in 2832 s; 97,820 passed, 1 failed: KINB9 in `packages/server/test/inbox/ai/kpi.test.ts`, p95 8,301 ms
  against a target of 8,000 ms. Log: `.tmp/tevl2-verify-TEVL2S07b-review.run1.log`.
- That test alone: passed.
- Run 2: exit 0 in 2927 s; 97,821 passed, 63 skipped, 0 failed; KINB9 6,866 ms. Run again as common file section 1, point 3 says.
- **Not as asked:** run 2 did not start alone. A vitest run of `scratchpad/mainmerge` (`inbox/leads/job.test.ts`, `limits`)
  was going when I started it, because I looked and started in one command. I did not stop it. If that run showed a red
  test at about 10:45 to 10:50 UTC, mine may be the cause.

FINDINGS: KINB9 (outside this track) went over its limit once in three full runs here (6,853, 8,301 and 6,866 ms); it
passes alone. This step changes nothing it runs, so I take it for load; the cause was not looked into.
