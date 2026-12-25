# TIMPCBS01 · review

No changes needed.

What was checked:

- **Shapes:** `types.ts` against the block of design 4.2, the brief's hints, problem codes, `SetupProblem` and `SetupOps`, member by member. It holds types and the one list the brief asks for; the note `needs_roles_grant` is explained.
- **Helpers:** read against `packages/config/src/ops.ts`. `applyBatches` uses the real `applyOps` with the target the brief names, and keeps the published document as `base` across batches. `applyOps` itself refuses an empty batch and one over 200. `ids()` stays valid and different in the last five digits for about a million ids, and does not meet the ids of `CRM` or `SMALL`.
- **Tests:** each of the seven named cases has a test with a real assertion. The limit test shows both sides (5,001 objects refused with `too_large` by default, accepted when raised), and 200 operations are accepted beside the refusal of 201.
- **Report:** the reasons for "new" under `Existing code:` were compared with the builder, knowledge and records sources, and the package list with design 13.2; they hold.
- **Scope and safety:** only owned files, `docs/DECISIONS.md` lines at the end and orchestrator files changed. No frozen contract file, dependency, copied file or secret; no tenant data access.

Commands run in this review: `timpcb-checks.mjs types`, `pure` and `tests 7 'support:>=7'` (9 tests passed): ok; `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0. The full `pnpm verify` was not run again, as the review changed no file outside this report.
