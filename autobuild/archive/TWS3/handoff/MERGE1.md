# TWS3 · the merge of main (before S14)

You merge `origin/main` into the branch `claude/final-build-tws3` in /home/user/System_infra. Nobody can answer a question. You change nothing beyond what the merge needs. You do NOT commit, push or fetch: the orchestrator has started the merge (`git merge --no-commit`), you resolve it in the working tree and stage it with `git add`.

## Read

- autobuild/CHAIN.md, "Rules that keep parallel tracks from colliding" (rules 4 to 10), docs/HOWTO.md: "How to change a frozen contract" (merge record lines), "Add a tenant table" (restore kinds, `rule_of_restore`), CLAUDE.md
- autobuild/SPEC.md ("Contracts", Q45.301 to Q45.310), `git log --oneline 213ab6694f..HEAD`, and for each conflict both sides' history

## Rules

1. TWS1 and TWS12 or others changed sites/ files after our base 213ab6694f. Main's repairs there are kept whole; our lines are put in again on top. Nothing of main is lost, nothing of ours: for each file with a conflict say in the report what each side wanted and how both hold now.
2. Run files of TWS1 (autobuild/plan.json, state.json, SPEC.md, PLAN_REVIEW.md, steps/, reports/, archive/TWS1): main's side for everything of TWS1; OUR run files (TWS3) stay exactly as they are. Never touch autobuild/state.json.
3. Shared documents and lists: both sides, in the order of the key. docs/DECISIONS.md: both, main's first. autobuild/kpi.json and docs/acceptance/suites.json: main's readings. `minPassed`: the larger number. pnpm-lock.yaml: `pnpm install` and take the result. Generated files: run their generator.
4. Frozen contract: `pnpm contract:record`, then the merge record line the check asks for; clause 5.1 of docs/contracts/tenancy.md keeps our exception `insertBeacon` and every change of main.
5. Migrations: ours are tenant 4520 to 4525. New, with this merge: `tenant.site_consents` is of kind `keep` and has a trigger that refuses changes, so `tenant_fn.rule_of_restore` has to name it (packages/db/test/restore/rule.test.ts tells). The number 3818 is reserved for it. BUT: if main holds tenant migration 4588 (track T12H, `staff_reach.staff_role()`), 3818 is no good: take the next free number behind 4588. Always start from the NEWEST body of the function in main (3817 of TWS8 too, if it is there), change only our name, and say in the head of the file why. Look whether the other tables of ours (`site_visitors`, `site_visits`, `site_days`, `site_steps`, `site_beacons`) need a word there too: the test decides, not a guess.
6. Every check that main gained since is satisfied by adding what it asks for, never by weakening it. Every pinned list or count in tests that both sides changed is counted anew, with the reason.
7. Seams: what TWS1 (or TWS12) changed in functions our code calls (`serve.ts`, `pages.ts`, `store.ts`, `host.ts`, `register.ts`, `door/`) is looked up in every caller of ours, also where git saw no conflict.

## Done when

- No conflict marker is left (`git diff --check`, `git grep -n '^<<<<<<<\|^>>>>>>>'`), everything is staged.
- `pnpm install --frozen-lockfile`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate` pass.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass.
- `pnpm test packages/server/test/sites packages/server/test/isolation/sites.test.ts packages/site packages/db/test/restore packages/db/test/tenant-tables.test.ts packages/db/test/contract packages/db/test/write-path packages/jobs packages/api-contract/test packages/server-admin/test/export-delete` passes. Never start `pnpm verify`: the orchestrator runs it with the next stack.
- autobuild/reports/TWS3-merge-1.md: first line `STATUS: DONE` or `STATUS: BLOCKED`; main's commit; each conflict with both sides and the result; each place without a conflict that had to change; the number of the migration and why; what was run with its result; `For the chain session:`.
