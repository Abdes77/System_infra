# T15D (document foundations): hand-over

Written 25 December 2026, 20:35 UTC. Branch `claude/final-build-t15d-f`, chain F. This replaces the older text of this file.

## In main

Steps T15DS01 to T15DS14 and S4: pull request 267, merge `c235e15c7`, together with TAS8. Readings: `autobuild/archive/T15D/reports/T15DS13.md`, last section. The complete `kpi:k1:selftest` on `18c65feb4`: exit 0 in 523 s.

## Under way on this branch, for a pull request of its own (the chain session opens it)

1. **S5a** (`S5.brief.md`, part S5a with the additions at its end): the posted documents of an account are kept before anything of it is removed. Written, NOT APPROVED, NOT for main.
   - Its review has one open MUST, M1, and the SHOULDs S1 to S3.
   - First full run of server-admin, db, isolation, apps/admin and finance: 12,550 passed, 4 failed. In `packages/server-admin/test/lifecycle/delete.test.ts`: "ends when no slice has room for all the empty tables", "stops after every phase and inside them". In `line.test.ts`: "no answer when it is due" (down; no count).
   - Findings that FINDINGS.md already calls REPAIRED by S5a count as that only when the named cases are green.
   - `s5afaults.py` beside this file plants 69 faults (`check`, or numbers); none has been run yet.
   - Then a second look at the repairs, `pnpm verify`, push, "ready".
2. **The two cards of the assistant** (T15Dmerge9-S1, S2, M1 in FINDINGS.md): written (`11c8fb6dc`), types, lint and `assistant-actions` green. Left: `pnpm test packages/server/test/assistant packages/i18n/test/i18n.test.ts`, an independent look, the findings marked, a word to TAS1 (the first caller of `runAction`).
3. **S5b** (`S5.brief.md`): not begun.

## Agreements

- `lifecycle.auto_delete` stays off for every account until S5a and TWS9-F1 are both in main.
- T15I may switch on posting only when S5a runs on every server.
- TWS9-F1 step 2 joins onto S5a: it waits in `check`, before `retain`, and compares inside `closeTenantUnless`. The order of the phases stays.
- T15IS16b adds an option to `writeSystemRows` in `packages/records/src/store/documents.ts`; a change there is told to T15I and the chain session.
- One PostgreSQL serves all worktrees of a container: drop and rebuild the test databases before testing a worktree with other migrations.
- Tests that fail now and then and are not this track's: request-path.test.ts "a locked tenant answers 402", isolation/print.test.ts case 8, prune-test-tenants, db snapshot, storage-default afterAll, inbox/ai/kpi KINB9, inbox/send/window KINB5, ads-wire-tiktok createAdGroup, runtime feed "backs off 30, 60, 120", isolation/schedule "TSCH attack 10", isolation/reports cases 3 and 4, isolation/knowledge-playbooks attacks 9 and 10, tools/backup run, intake/decide/speed, signin-second-factor, billing-policies. No full run past midnight UTC.
