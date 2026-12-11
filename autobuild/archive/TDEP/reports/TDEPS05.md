STATUS: DONE

Attempt 2. The only failing check of attempt 1 was the runbook word check: the TDEP sections lacked the literal `APP_ENV=staging` (the table had it in two cells). Fixed by adding "(set `APP_ENV=staging`)" to the paragraph after the variable table in `docs/RUNBOOK.md`.

Done when:
- `pnpm verify`: exit 0 ("verify: ok"; the first run failed once at `deploy-build` while run right after other work, `node tools/checks/deploy-build.mjs` alone passed, and the full second run passed).
- `node tools/checks/runbook.mjs`: "runbook ok: docs/RUNBOOK.md has 8 sections".
- RUNBOOK: the three headings occur once each and the 15 required words are all present in the TDEP sections (the exact awk/grep command of the failure report printed nothing missing); `deploy-mode-invalid` is in `packages/server/src/domain.ts`.
- HUMAN_TODO: lines at 413 (`6.TDEP-1`), 417 (`6.TDEP-2`, mentions Hobby), 665 (`11.TDEP-1`).
- ARCHITECTURE: last `## ` heading is `## Deployment build and test hosting (track TDEP)` (line 4087); only 2 lines removed, both the `api/index.ts` lines.
- DECISIONS: 2 `- TDEPS05:` lines at the end. FABLE_OWED: 4 `| TDEP |` rows added; no lines removed in the runbook, HUMAN_TODO, DECISIONS, FABLE_OWED (git diff numstat shows 0 removals).

Deviations: none.
Skipped: none.
