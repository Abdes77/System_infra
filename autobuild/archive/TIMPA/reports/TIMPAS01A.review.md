# Review of TIMPAS01A

One problem found and fixed.

## 1. Test workspaces had `intake.ai` switched on (medium, test support only)

`seedTenant` in `packages/server/src/testing.ts` gives a test plan every feature key its list does not leave out. The step added `intake.ai` to the same kind of list in `packages/server/test/billing/support.ts`, but not to this one. Every plan the helper made therefore held the key: a fresh plan had `builder`, `core` and `intake.ai`. The product itself was not affected (no product plan has the key), but the tests of the coming steps would have run with the key granted without asking for it, so a missing feature check could have gone unseen.

Changed:

- `packages/server/src/testing.ts` (outside "Owns", needed to wire the key in): leaves `intake.ai` out, as it does `ai.builder`. Added lines only.
- `packages/server/test/intake/ai-key-off.test.ts` (new): a fresh plan of `seedTenant` has `core` and not `intake.ai`. It fails without the change and passes with it.
- `docs/DECISIONS.md`: one line, `TIMPAS01A (review)`.

For the next builders: a test of the intake AI must grant `intake.ai` by override. Some plans left in this machine's `erp_test` database by earlier runs (`isolation`, `restore-test`, `email-test`, `email-ops-test`) still hold the key, because the helper leaves an existing plan as it is; `standard` does not. A new database has none of this from `seedTenant`. The `isolation` plan has every tenant key on purpose.

## Checked, no change needed

- The task row, the feature entry, the dependency entry, `package.json` and the lockfile are as the brief says; the shared files hold added lines only, apart from the list `AI_TASKS` and the test title.
- The existing assertions in `tasks.test.ts` and `contract.test.ts` are extended, not loosened.
- `Exists:` in the builder's report: the named functions, their files and which are private, checked by search in the code. The `Shared files:` list has the brief's text; the branches were not compared again.
- No secret, no copied file, no UI, no stub.

Frozen: no frozen contract file is changed. The brief's search was repeated: the only hits are in `packages/blocks/test/contract/define.test.ts`, which refuses an unknown key and pins no list.

## Commands run after the change

- `tasks.test.ts`, `packages/server/test/intake`, `contract.test.ts` of api-contract and `tools/seed/platform.test.ts`: 5 files, 53 tests passed.
- `packages/server/test/ai`, `test/billing`, `test/auth/organizations.test.ts`, `test/handoff.test.ts`: 32 files, 615 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- `pnpm install --frozen-lockfile` and the step's other checks: exit 0.

The full `pnpm verify` was not run again, as the brief tells the reviewer. The builder's log ends with `exit 0`, but it is of the tree before this change; the next builder's full verify covers the change.
