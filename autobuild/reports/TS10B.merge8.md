# TS10B.merge8: merge of origin/main (ac70546eec) into claude/final-build-ts10b-f

Made between TS10BS24 (closed, `b2abc37649`) and TS10BS25. 285 commits, mainly TUI16 (chat), TUI19 (staff screens) and the keeper's repairs 25 to 28.

- **Conflicts:** `autobuild/FINDINGS.md` and `docs/DECISIONS.md`, both sides kept. Our run files stayed in `autobuild/`; `git diff --stat origin/main -- autobuild/archive` is empty.
- **No migration**, no change in `packages/records` or `packages/jobs`. In `packages/db/src` only `role-check.ts` and `role-safety.ts`, in `packages/server/src` only
  `adapters/model.ts`, `ai/proposals.ts` and `procedures/ai.ts`: none names a record table, none was changed by this track, no conflict.
- **Commands:** `pnpm install`, `db:migrate --target test`, `node tools/verify.mjs --only typecheck`, `lint`, `check`, `node tools/checks/frozen.mjs --reviewed`: exit 0 each.
- **Not run:** no test on the merged tree. The full verify is owed and shared with the next steps (board order 1214).
- **Known red in main** (order 1247): `apps/admin/test/tenant-restore.test.tsx`; the keeper repairs it.
