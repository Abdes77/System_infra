# TADWS09f: review

No changes needed.

Nothing but this report was written, so the full `pnpm verify` was not run again (gate note, "For the reviewer").

## What I checked

- **The reading.** `first-try.ts --round 2` and `first-try.ts --gate` (exit 0) both print `first try: 58 of 60 (96.7 %), round 2`, with
  the two misses the report names: florist-same-day ("one in") and food-truck-schedule ("zero"). `--round 1` still gives 53 of 60.
- **The cases,** compared with commit d15a684a (TADWS09e3) by a script of my own, not by `recording.ts`: the same 111 files; the 60 briefs
  differ in `standIn` only, had none before, and each now equals its answer file of `round-2` as that commit holds it; the 51 scripted
  cases do not differ at all.
- **What must not change.** `recorded/round-2`, `packages/ads-text` and `packages/server/src/ai` are as in d15a684a; `recorded/round-1` is as in
  1d1eb814 (TADWS09c3). `firstTry` and `FIRST_TRY_FLOOR` (57) are untouched. No rule or prompt line changed.
- **Code.** `standIn` is required for every case, and the check it replaces is covered by that. `RoundCase` is a change of types only: a case
  read from a recorded round may lack an answer and then never passes.
- **Tests.** None is weaker. The floor test reads the real cases and asks for 60 results, none unanswered, at least 57 right. The stand-in test no
  longer passes over an empty one. A `firstTry` case without `standIn` is refused. "Assemble refuses" now proves that the old answer stays.
- **The builder's report.** It has the four headings, the exact sentence on tuning (also in docs/DECISIONS.md), and no line that starts with
  `KAD9b missed:`. What it says of the three recorders agrees with their own reports.
- **Copied code, secrets, screens:** none in this step. No frozen contract file changed.

## Commands run

- `pnpm test packages/server/test/ai-eval/ads-text-cases.test.ts packages/ads-text packages/server/test/ai`: exit 0, 29 files, 1412 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- Proof of the builder's full `pnpm verify`: the tree hash computed again is `b7d2664074626c6d185ebad73087ca61dabb8dbf`, the name of the proof
  file. That file shows 0 failed, 56637 passed of 56685, and `ads-text-cases.test.ts` passed with 44 tests.

## Notes, no action in this step

- The margin is one case: 58 against 57, on briefs the prompt was tuned on. The live run `TADW-1` stays the independent figure.
- "one in" refusing "choose one in the shop" is a known false refusal, already named in the report as a possible finding for TADWS12.
