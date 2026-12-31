VERDICT: PASS

Note (third merge of main, 18 December 2026): TINB3's finding, F-35 when this review was written, is renumbered F-35 -> F-34, because TSCH took F-33 on main and F-34 is the next free id (docs/DECISIONS.md, "TINB3 third merge of main (findings)"). This review now names it F-34 throughout.

Note (seventh merge of main, 18 December 2026): TINB3's finding, F-34 since the third merge of main, is renumbered F-34 -> F-36, because track TKNW took F-34 and F-35 on main and F-36 is the next free id (docs/DECISIONS.md, "TINB3 seventh merge of main"). Where this review means TINB3's finding it now names it F-36.

Independent review of merge 0ca96b40, the second merge of `main` into TINB3. Its first parent is a61f24d8 (the track); its second parent is e93fa277 (main, with TOAU and TDSN). I reviewed it under docs/REQUIREMENTS.md section 12 because it touches tenant isolation tests and a frozen contract test. I did not see the work being done. I read `git show --remerge-diff 0ca96b40`, `git diff 0ca96b40^2 0ca96b40` and the two "TINB3 second merge of main" lines at the end of `docs/DECISIONS.md`.

## Findings

No MUST.

- **SHOULD, fixed: a duplicated threat-model row (left by the first merge, not this one).** `docs/THREAT_MODEL.md` had the row "Print templates and made files (part 10)" twice, at lines 168 and 175.
  - The first merge (d38d4c63) caused it. On main the row had moved down and gained "(isolation cases 1 to 11 in `print.test.ts`)". That merge resolved the move's conflict by "keeping both sides", which kept the old copy as well.
  - TINB3 never edits THREAT_MODEL, so the only effect was that the branch appeared to add a stale row to main's threat model.
  - I removed the stale copy at line 168. `git diff 0ca96b40^2 -- docs/THREAT_MODEL.md` is now empty, and `findings.mjs --schema` still passes.
- **SHOULD, fixed as asked: a stale finding id.** `autobuild/reports/TINB3mergemain.review.md` still named TINB3's finding F-32. Both places said F-35 (F-34 since the third merge, F-36 since the seventh), each with a note that it was renumbered F-32 -> F-35 at the second merge (TOAU took F-32; F-33 and F-34 were then reserved for TKNW).

## What I checked

**Tenant tables (`packages/db/test/tenant-tables.test.ts`).**
- The merged `TENANT_TABLES` has 43 restore, 27 keep, two counters, two transient and one guard.
- The test asserts those counts and checks each new table by name: main's `integration_oauth` (TOAU, migration 3740) and `design_settings` (TDSN, migration 0060) and TINB3's `inbox_ai_turns` (migration 3621), all `keep`. That matches design part 38 section 2.4: model calls already made are not rewound, just like `inbox_messages`.
- The catalog test "every table of schema tenant has an entry, every entry a table" passes.
- `rls-catalog` (the frozen contract), `inbox-ai-tables`, `oauth-tables`, `security/design-settings`, `inbox-tables` and `restore` pass.
- K1 covers 75 of 75 tenant tables.
- Migration numbers do not collide: TINB3 uses 3620 and 3621; main uses 0060 and 3740 (tenant) and 0060 and 3741 (platform).

**Feature keys.**
- In `packages/config/src/features.ts` and the frozen `packages/api-contract/test/contract.test.ts`, main's `design.packs` and `connectors.oauth` and TINB3's `inbox.ai.reply` (last) are all present. The test title names all three.
- No plan, seed or tool grants any of them, so each starts off (the header of features.ts says a key is on only through a plan or an override).
- `node tools/checks/frozen.mjs --reviewed` exits 0.

**`packages/server/test/billing-stage/matrix.test.ts`.**
- Compared with main, the only change is that `inbox.ai.settings.get` was added to the reads.
- Main's `design.settingsGet` is kept, and so is every other token of both sides.

**Findings.**
- `findings.json` and `findings.lock.json` differ from main only by the added F-36 entry (TINB3S10, medium, closed by `takeover.test.ts`).
- Main's F-1 to F-32 are byte-identical to main, including F-32 (TOAUS10).
- F-33 and F-34 appeared nowhere outside `docs/DECISIONS.md`, which noted them as reserved (at this merge; since the third merge F-33 is TSCH's; F-34 was TINB3's from the third merge until the seventh, when TKNW took F-34 and F-35 on main and TINB3's finding became F-36).
- F-36 appears in:
  - `docs/BUILD_REPORT.md`: the table row, and the TINB3 section in two places;
  - `docs/ARCHITECTURE.md`: the TINB3 section;
  - `packages/server/src/inbox/ai/reply/commit.ts`: two comments;
  - the title of the case in `packages/server/test/inbox/ai/takeover.test.ts`.
- No F-32 is left that refers to TINB3, outside the frozen archive and the historical DECISIONS line.
- The security line reads "33 findings, 27 closed by a test, 5 accepted, 1 open", which is main's figures plus one closed finding.

**Conflicted files.** All 15 were checked hunk by hunk in the remerge diff. Every resolution only removes markers and keeps both sides, apart from the intended changes (the feature-key order, the recount, F-36):
- THIRD_PARTY: TINB3's AI rows and TOAU's pkce and flow rows.
- `autobuild/FINDINGS.md`, plus two new lines from this merge.
- UI_DEFERRED: the TINB3 and TOAU sections.
- KPI_LOG: the TINB3, TOAU and S081/S083 rows.
- RUNBOOK: the Inbox AI sections and the OAuth refresh section.
- ARCHITECTURE: the TINB3 and TOAU sections.
- BUILD_REPORT: the TDSN section, then TINB3's.
- DECISIONS, findings, findings.lock, contract.test, features.ts, tenant-tables.test and matrix.test, as above.

The auto-merged `.env.example` and `kpi.test.ts` changes are TINB3's own. Typecheck passes.

## What I changed

- `docs/THREAT_MODEL.md`: removed the stale duplicate row described above. It is documentation only, so there is no code test; `findings.mjs --schema` and `client-functions.test.ts` both read this file, and both pass.
- `autobuild/reports/TINB3mergemain.review.md`: F-32 -> F-35 in two places (F-34 since the third merge, F-36 since the seventh), with the renumbering note.
- `autobuild/kpi.json` was rewritten by the K1 and K2 runs.

## Commands run

- `pg_ctlcluster 16 main start` -> already running.
- `pnpm exec tsx tools/db/prune-test-tenants.mjs --all` -> deleted 24, failed 0; before the KINB runs, deleted 1638, failed 0.
- `node tools/checks/frozen.mjs --reviewed` -> "frozen ok: 52 frozen files match the manifest and are reviewed", exit 0 (before and after my edits).
- `node tools/checks/findings.mjs --schema`, `--inventory` and `--report` -> all "findings ok", exit 0 (before and after my edits). Run without a mode it only prints its usage and exits 1.
- `node tools/checks/findings.mjs --closed TINB3S10` and `--closed TOAUS10` -> ok, exit 0.
- `pnpm test packages/db/test/tenant-tables.test.ts packages/api-contract packages/server/test/billing-stage packages/server/test/inbox/ai` -> 25 files, 434 tests passed, exit 0.
- `pnpm test packages/db/test/contract/rls-catalog.test.ts packages/db/test/inbox-ai-tables.test.ts packages/db/test/oauth-tables.test.ts packages/db/test/security/design-settings.test.ts packages/db/test/inbox-tables.test.ts packages/db/test/restore` -> 7 files, 126 tests passed.
- `pnpm typecheck` -> 28 of 28 successful (all cached).
- `pnpm kpi:k1 --gate` -> K1: 0 leaks (1749 cases, 0 failed; tenant tables 75 of 75, procedures 159 of 159, jobs 37 of 37), exit 0.
- `pnpm kpi:k2 --gate` -> K2: 100% (12549 of 12549), exit 0.
- `INBOX_KPI=1 pnpm test packages/server/test/inbox/ai/kpi.test.ts packages/server/test/inbox/ai/takeover.test.ts` -> 2 files, 14 tests passed. I ran it a second time with `--silent=false` to get the readings:
  - KINB7: seed 20261217, 200 races, AI after member 0 (target 0).
  - KINB9: p95 6875 ms over 200 conversations; missing 0, double 0 (target 8 s).
- `pnpm test packages/server/test/inbox/ai/guard.test.ts packages/server/test/isolation/client-functions.test.ts tools/checks/test/findings --silent=false` -> 4 files, 141 tests passed. KINB8: blocked 21/21, allowed blocked 0/30.

The full `pnpm verify` was not run, as instructed.
