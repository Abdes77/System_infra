STATUS: DONE

# TKNW2S07 · Tenant overrides `knowledge.playbook.get`, `.override`, `.reset`; the inbox reads them

Verify: exit 0 in 1287 s

## Done when

- **One full `pnpm verify` exits 0**: run once by `autobuild/steps/tknw2-gate.md`; `.tmp/TKNW2S07-verify.log` ends
  `Test Files 1511 passed | 27 skipped (1538)`, `Tests 57794 passed | 49 skipped (57843)`, `exit 0 in 1287 s`. This
  step adds no skipped test. No flaky test was met. Nothing but this report was written after it.
- **The six test targets of the brief** (`pnpm test packages/server/test/knowledge/playbooks.test.ts
  packages/server/test/procedures/knowledge-playbook.test.ts packages/server/test/inbox/ai
  packages/server/test/isolation/procedures.test.ts packages/server/test/billing-stage/matrix.test.ts
  packages/api-contract/test/contract.test.ts`), run again after the full verify: `Test Files 21 passed (21)`,
  `Tests 1234 passed (1234)`, 52.6 s.
- **`docs/DECISIONS.md`** ends with the two lines of the brief; four more TKNW2S07 lines stand before them.
- `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` were not run, as the brief says.

Wall times, each file run alone (`real` of the whole command, with about 5 s of global setup):

| File | Tests | Test time in the full verify | Command alone |
|---|---|---|---|
| `packages/server/test/knowledge/playbooks.test.ts` (new) | 7 | 0.4 s | 10.4 s |
| `packages/server/test/procedures/knowledge-playbook.test.ts` (new) | 12 | 2.8 s | 13.1 s |
| `packages/server/test/inbox/ai/knowledge.test.ts` (4 cases added) | 15 | 10.0 s | 20.8 s |

Where the cases are:

| Case | Test |
|---|---|
| overrides applied; tenant A's never in B's snapshot | `playbooks.test.ts` "applies the tenant's overrides, for this tenant only" |
| invalid row skipped, the others kept | "skips a stored override that breaks a rule ..." |
| null without a segment or a playbook, JSON `null` document | "is null without a segment ..." |
| a draft or a retired version never read | "answers the published version, never a draft ..." |
| audit row and event per change, no text in them; a reset of nothing leaves none | "stores a section, raises its version ..." |
| refusals write nothing, size and unstorable characters included | "refuses a section that cannot be replaced ..." |
| feature off 404, grant missing 403, meta of each procedure | `knowledge-playbook.test.ts` "who may call knowledge.playbook.*" |
| each refusal by path and code | "refuses content by the path and code of each problem ..." |
| segment follows `playbook.trade` | "follows a change of the trade in the AI settings" |
| tenant, segment or version in the input counts for nothing | "writes in the workspace of the request ..." |
| prompt carries the published playbook with own sections | `inbox/ai/knowledge.test.ts` "is the published one with the own sections ..." |
| own price norm allowed exactly when `usePriceNorms` is on | "gives the guard the price norms of the prompt ..." |
| switched off for one tenant: placeholder on the next turn, overrides stay | "is the placeholder from the next turn on ..." |

## Deviations

- **`docs/ARCHITECTURE.md` has one added row** (section 10, `knowledge.playbook`). It is not under "Owns", but
  `contract.test.ts` compares the contract with that table, so the step cannot pass without it.
- **`packages/server/src/testing.ts` and `packages/server/test/billing/support.ts` are unchanged.** Their filters
  already leave out every key that starts with `knowledge.`, and the comment in `testing.ts` already names the
  `knowledge.*` keys.
- **The check against `OVERRIDABLE_SECTIONS` is in the store** (`setOverride`, `resetOverride`), which the handlers
  call, so it holds for every caller. A test also compares the contract's enum with that list.
- `setOverride` and `resetOverride` take the `actor` as second argument, like the store of the facts; `commitChange`
  needs it.
- Input outside the contract (an unknown section, no `content` at all) is refused 400 by the contract; the coded
  refusals are 422 `VALIDATION`, as in TKNW2S06.
- A small test helper was added, `packages/server/test/knowledge/playbook-support.ts` (a published playbook row for a
  segment of its own, removed after the file); the three test files share it.
- Choices the brief left open are in `docs/DECISIONS.md`: a published document that breaks a rule counts as nothing
  published; `get` shows the placeholder without the overrides, as the inbox uses it; refusals carry path and code
  only, with `playbook_not_storable` for content the column cannot hold; a reset of nothing writes nothing.

## Notes

- One row in `autobuild/FINDINGS.md`, TKNW2-07-1: the size of a workspace's whole effective playbook in the prompt
  has no limit of its own (each section has).
- Setting the trade needs `inbox.ai.reply` (the feature of `inbox.ai.settings.*`), so a workspace with
  `knowledge.playbooks` alone sees the general placeholder.

## Searched and used (rules 14 and 15)

- No package search: platform-specific code. Reused: `@erp/knowledge/playbooks` (`applyOverrides`,
  `parsePlaybookSection`, `parsePlaybookDocument`, `tradeSegment`, `placeholderPlaybook`), `readAiSettings`,
  `commitChange`, `platformApi`, the knowledge procedures module.
- From the source's `overrides.ts` the database part was adapted; `THIRD_PARTY.md` has its row.

## For `autobuild/UI_DEFERRED.md`

- TKNW2 | TKNW2S07 | Tenant: the playbook of its segment by section (published or placeholder, own sections marked, a
  stored section that is no longer valid shown as such), replace or reset a section, the segment chosen through the AI
  settings' trade. The issue codes `schema`, `money_outside_price_norms`, `instruction_text`, `duplicate` and
  `playbook_not_storable` need catalog texts then. | `knowledge.playbook.get`, `.override`, `.reset`,
  `inbox.ai.settings.get`, `.set`

## Skipped

- None.
