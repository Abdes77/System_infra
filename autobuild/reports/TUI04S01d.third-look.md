# Third look at TUI04S01d: the one line on role conditions in `workflowUpgradeIssues`

Verdict: **the line is right and may stay.** `conditionIssues(seenIn(holder, schema), def)` is what publishing does (`serviceRoleIssues`), with the right holder and the right schema. I changed no product code; I added tests.

## 1. Findings on the line
- **Right holder.** `holderBefore()` is the role the workflow ran as before the write, as `coverIssues` on the same line has it.
- **Right schema: `after`.** The condition runs on the schema the write makes live. The schema before misses a field that now reads something hidden; the template's own schema misses what the tenant's part of the schema does.
- **No refusal is lost.** `effectivePolicy` only adds to `hidden` and `readonly` and keeps the rules, so every field hidden before is hidden now, and the test for an equal condition compares the same rules.
- **Nothing refused where nothing was gained.** Role and condition unchanged, with the workflow changed or not: no issue. The condition of staff's own version is still judged when the tenant holds the workflow or the role; that is the older rule (staff's version never excuses the role), and the hidden field itself was already refused so.
- **One narrowing is refused** (seen, correct): from "total is x or y" to "total is x", over a hidden value. Publishing refuses it too, as it does for the hidden field itself.
- **Compared with publishing:** 18 pairs of stacks (script outside the repository), the publisher holding the role as it was: the same issues in all 18.
- **Other uses of the bare `holder`:** `coverIssues` must keep it (fault 7). `hiddenNames` and `workflowFormulaIssues` of a changed workflow keep it too, where publishing uses the effective policy. That is strictness, not rights: by the code of `triggers.ts` a hidden watched field never matches and a condition over one does not hold. Contract (c) says nothing is added there.

## 2. Findings beside the line
1. **Tests (repaired).** With the schema of the template alone in the line, every test stayed green. Now one turns red.
2. **Left open, low, not in `docs/DECISIONS.md`.** A workflow and role of staff's alone: the tenant's entry makes a template field read a hidden field, and a later version gives the role a condition on it. Nothing refuses it, because `schemaGives` does not judge conditions; publishing gives no issue on the same pair. Same family as the open point of the second look.
3. The contract's record line names `TUI04S01d.review.md`, which was written before the sentence. The independent review of that sentence is this file.

## 3. Changes (tests only)
- `packages/server-admin/test/upgrades/upgrades.test.ts`: two tests through the staff API on a real database, `upgrades.apply` and `upgrades.rollback`. Over the hidden field: refused, nothing written. Over a field the role sees: it passes.
- `packages/server-admin/test/upgrades/upgrade-check.test.ts`: two assertions in the second look's test on role conditions, where the tenant's entry on the field decides what it reads.

## 4. Faults planted, one at a time (117 tests; file restored, sha256 equal)
| Fault in the line | Red |
|---|---|
| 1 the old call | 3: the second look's test, my apply, my rollback |
| 2 schema of `before` | 1: the second look's test |
| 3 schema of the template alone | 0, then 1 with my assertions (same test) |
| 4 the role as it is after / 5 nobody as holder / 6 no `conditionIssues` | 4 each: those of fault 1 and one older test |
| 7 `coverIssues` on the effective policy too | 4: those of fault 1 and "run as a role it reads as that role" |
| 8 not applied when staff's version speaks for the workflow | 1: my rollback |

## 5. The documents, and the commands
True: the new sentence of `configuration.md` 10.7 (c), the threat model row, and the last lines of `docs/DECISIONS.md`. I ran the point they leave open (same condition, the field begins to read something hidden): no issue, as written. No document changed.
- `pnpm vitest run packages/server-admin/test/upgrades`: 115 passed at the start, 117 at the end; 170 passed with the two publish-check files.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, with my tests in. `node tools/checks/frozen.mjs`: ok.

## 6. Read, and not checked
- Whole: `upgrade-check.ts`, the second look. In part: `publish-check.ts`, `upgrade.ts`, `classify.ts`, `service.ts` and `rule-compare.ts` (permissions), `delegation.ts`, `get.ts`, `triggers.ts`, both upgrade test files, the diffs of the documents.
- Not checked: the full verify, browser suites, a real workflow run picking records, the rest of the step's diff.
