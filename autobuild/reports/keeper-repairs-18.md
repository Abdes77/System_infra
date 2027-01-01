# Keeper's repairs 18 (chain E): billing

Branch `claude/keeper-repairs-18-e`, from main 76bcacd23. No migration, no new key, no new feature key.

| id | area | severity | state |
| --- | --- | --- | --- |
| BIL-1 | billing | medium | repaired |
| BIL-2 | billing | low | repaired |
| BIL-3 | tests of the payment events | low | test added, red without the line |
| BIL-4 | tests of the payment events | low | test added, red without the line |
| events of the endpoint at Stripe | billing | - | one list, kept equal by a test |

Review: independent, on Fable, high, by an agent that did not see the work: autobuild/reports/keeper-repairs-18.review.md.
Choices and changed older tests: docs/DECISIONS.md, "Keeper repairs 18".

NOT FROM BLOCKS: the dialogs "Close tenant" and "Open tenant again" of the staff app: existing hand-made dialogs, given one paragraph each.

Skipped: Stripe's test mode (no key used): docs/HUMAN_TODO.md, 9.KR18-1. Browser suites: not run here.

Deploy: none beyond the release of the client server, the staff application and the job workers; no migration, no online step.

## Second piece

| id | area | severity | state |
| --- | --- | --- | --- |
| SR-3 | billing, plans of workspaces | low | repaired |
| bounds of a longer trial | billing | - | built as ruled |
| LS-1 | staff side, upgrades in waves | low | repaired |
| LS-2 | staff side, upgrades in waves | low | repaired |
| LS-3, LS-4 | tests of the staff side | low | tests added |
| TIMPVW-F1 | tests of the payment events (chance) | low | repaired by cause, in two cases |

TIMPVW-F1: two cases of `webhooks.test.ts` build a seat event before the stand-in sends a newer one. Its time is set by the
test now, every assertion is kept. Shown with a wait of 1,005 ms planted in the stand-in before each change: both red before,
all 968 tests of `packages/server/test/billing` green after, so no other case there has it.

No migration, no new key. Deploy: the staff application and the staff worker.
