# Review of TADSS02d

No changes needed. No code, test or script was changed by the review; only the line in `autobuild/FABLE_OWED.md` was added.

Review model: Opus. Planned on Fable; it ran on Opus by the coordinator's order 871 of 25 December 2026, because the account's Fable usage is over 70 percent. The line for the second look is at the end of `autobuild/FABLE_OWED.md`.

## What was checked

- **`judge` before and after, line by line.** Only `isLowering` changed. The old and the new rule could differ only for a pause or removal that is raising, and `raises` answers false for every `set_status` to `paused` or `removed`. The order of the rules, the verdicts and the reasons are the same lines as before.
- **Old and new guard compared.** An own script, outside the repository, ran the guard of 60dc25996 and of 8f788b0cd on 94,500 generated inputs (two seeds; usual, plain, broken). Actions the kernel's generators do not make were added: every other kind, unknown kinds and statuses, objects nobody finds, amounts and days that are none. 554,693 verdicts, 0 different, nothing thrown. For each change `lowers` was exactly what the old guard allows with the basis `safety`, and `raises` exactly what the old `weigh` calls raising.
- **Planted faults, made anew**, against `spend-effect.test.ts` and `guard-cases.test.ts`: `judge` with its old rule and a changed `raises`: 27 tests fail; `neither` as `raises`: 68; `inFlight` left out: 25. Two of my own: the other changes of the list counted: 9; a cap that `lowers`: 6. A new kind in `ChangeAction` fails the typecheck at `test/spend-effect.test.ts(131,7)`.
- **Who could read `neither` as safe under a stop.** Nobody in the code calls `spendEffect` yet. The comment of the export says that a stop holds `neither`, and contract section 13 says the same. The briefs of 07b, 07d, 10c, 15c, 16, 20a and 23 were searched for how they use the answer: none treats `neither` as lowering.
- **Tests.** `exports.test.ts` has the two names alone. `hostile.test.ts` has additions alone; no line was taken out or loosened. The generated test runs 8 batches of 2,500 and asks for a minimum of each answer.
- **Commands.** `tads-checks.mjs tests` on the spend-effect, exports, hostile and guard-cases tests: 853 passed. `pnpm test packages/ads`: 237 files, 23,619 passed. `phases.mjs`: typecheck, lint and check exit 0. `scope`, `only TADSS02d`, `attacks --step TADSS02d`, `verified TADSS02d`: exit 0. `proof KAD1`: taken from the builder's record, which is of exactly this code; not run again. `ads-kernel.mjs --plant all`: run again, all 11 faults found. The full `pnpm verify` was not run (contract section 1).

Landing alone: yes. `packages/ads/src/guard.ts`, `packages/ads/src/index.ts`, `packages/ads/test/spend-effect.test.ts`, `packages/ads/test/exports.test.ts`, `packages/ads/test/hostile.test.ts` copied whole into a worktree of origin/main (25691b4a5): `pnpm install --offline --frozen-lockfile`, `verify.mjs --only typecheck`, `--only check` and `pnpm test packages/ads/` (30 files, 4,445 tests) all exit 0; worktree removed.

## Noted, not changed

1. **Minor, comment of `spendEffect`: two cases are not spelled out.** The answers are right and are the guard's own. A comment change would void the KAD1 record and the full run, so it is left for the next step that opens the file.
   - A budget change of an item whose own budget is not known (`dailyMinor` null) is `raises`, as Q41.120 asks. The comment does not name it.
   - "An amount that is none gives `raises`" holds in an account that can be read. In one that cannot be read, 0.5 is `lowers`, because it is not above the item's budget; -1 and NaN are `raises` there too. The comment's sentence on accounts that cannot be read covers it, but only by inference. TADSS15c asks readability by itself, so nothing is sent on it.
2. **A protected file is in the diff: `autobuild/steps/tads-checks.mjs`.** The one line (`hostile` in `ALLOWED`) is the orchestrator's own commit 1a66b4dde, made between the two attempts for TADS-F10. It is identical to that commit, and it only lets `scope` accept a file that the brief gives to this step. I did not edit it.

Frozen contract files changed: none. `THIRD_PARTY.md`: no row needed, nothing was copied.
