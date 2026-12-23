# TWS5S01: handover to a fresh container (23 December 2026)

The work of the step is `autobuild/failed/TWS5S01.patch` (made on c50ef6947): `.env.example`, and in
`packages/server/test/knowledge/`: `old-names.test.ts`, `old-names.recorded.json`, `retrieve.test.ts`, `support.ts`.
It is not in the tree, not gated and not reviewed. The builder was stopped before it wrote its report, so whether it
considered the step complete is not known.

## Known

- `old-names.test.ts` and `retrieve.test.ts` pass alone (137 tests, with this work in the tree).
- Typecheck, lint and check passed inside the full runs.

## Not done

A full `pnpm verify` with exit 0, the report, the gate, the review.

Two full runs in the old container ended with exit 1 (2,536 s and 2,564 s); a third was stopped at about 35 minutes with
7 failures shown. An earlier log (run 1) was not kept. No failing test is in a file of this step. None of them was run on a clean main.

- Over a time limit (5 s, 10 s hook, "less than a second", 120 s): `tools/kpi/test/kpi.test.ts` (runSuite hook),
  `ai-eval/builder.test.ts` ("plays every step"), `request-path.test.ts` ("a locked tenant answers 402"),
  `isolation/offline.test.ts` ("T21B 8"; in the stopped run "T21B grants" at 5,005 ms), `scope-index-review/implies.test.ts`,
  `ads-wire-tiktok/test/harden/answers.test.ts` and `files.test.ts`; in the stopped run also "touches no tenant inside a
  cutoff" (120 s).
- Not a time limit by their message, cause not examined: `ai-eval/builder.test.ts` "the repair case needs its repair" and
  `isolation/offline.test.ts` "T21B grants" (each after a timed-out case of the same file); `inbox/ai/kpi.test.ts` KINB9
  (3 jobs instead of 10); `billing/self-service.test.ts` "an increase is invoiced at once" (the audit row matched
  `/card|pm_|4242/`; perhaps digits of a random id). Look at these again if they fail on the new machine.

## To go on

1. `node autobuild/ab.mjs takeover --lean`, `pnpm install`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`,
   a check-in of its own (`node autobuild/ab.mjs watchdog <id>`), then `node autobuild/ab.mjs start`: it issues TWS5S01 again
   (phase build, attempt 1 of 4). The step's brief tells the builder to apply the patch.
2. The rules of this build are in the `notes` of `autobuild/plan.json` (the wait for TKNW2, the merge, the Fable review,
   the gates, the `Deploy:` line); `autobuild/PLAN_REVIEW.md` holds the review of the plan.
3. The review of the step still has to check the whole patch against the brief, above all that the recording was made
   from the code before any change to it.
