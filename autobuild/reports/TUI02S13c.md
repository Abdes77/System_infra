STATUS: DONE

Verify: GitHub

Independent review of the first part of TUI02: `ebb138158a` to `9971265446`, with the review of S13b on top (`TUI02S13b.review.md`). The code was read first and the step reports last.

**Verdict: no screen and no procedure was found that gives access away.** Three things were said wrongly or not at all; all three are repaired.

## The nine questions

1. **Widening by accident.** Read: `ReachPicker`, `ConditionEditor`, `reach.ts`, `TagRules`, `NamedActions`, `CopyRole`, `store.ts`, `useRebased`. Tried on the screen: a rule begun to be replaced and left again, neighbours changed in two languages, the role left and opened again. An unfinished condition is never sent and holds publishing; a removed last line keeps the stored rule; "Not allowed" for export is always written; a unit field that is gone turns the rule into words that stay stored. Nothing widens without a choice. One low finding is left open (L1).
2. **What is shown is what holds.** `when` with `via`, a link asking `update`, `not`, an empty unit list, no main unit, a tag beside an entry and a calculated field all agree with the engine as read. Repaired (low): reading and exporting with different rules, one of them with links, give a list (CSV) but no PDF, because the engine fails closed there; the editor said nothing. The editor shows one role at a time and does not say that several roles add up.
3. **Kept rules.** Twenty stored rules of this review, none from `KEPT_CASES` or `KEPT_RULES`, as `read`, `update`, `export` and `approve` at once: 20 of 20 unchanged. Two more that were tried first (an empty `via`, a link with an unknown action) cannot be stored at all: the configuration refuses them.
4. **`access.viewers` and `access.explain` called directly.** One doubt was followed up: whether a calculated field made from a hidden one counts as seen. It does not: `context.ts` applies `effectivePolicy` before the asker is made. `access-viewers-worlds.test.ts` changes everything a lesser admin may not see and compares every word, count, order and cursor: 7 of 7 pass. Response times were not measured.
5. **A person without the right.** `access-closed.spec.ts` (pages by address, calls, menus) and `tui02-checks.mjs absent` pass. By reading: sign-out empties the query cache and wipes the device copy; the audit log and the network list were not found among what the device keeps; a support session may only empty the network list. The portal and the builder preview were judged by reading only.
6. **Network page.** Conflict, stale sign-in, key off, read-only, support session and the warning before locking oneself out were read; `e2e/network.spec.ts` passes. Nothing found.
7. **Audit log.** Repaired (low): an amount stood as `{"amount":12500,"currency":"EUR"}`, which reads as 12,500 where 125.00 is meant. It now reads as an amount with its currency. Legal entities and files shown by their ids were found here too, and the review of S13b had already repaired them.
8. **The key `access.tags`.** See "Join of the merge". A draft made while the key was on may still be published after it is off, as with `access.rules`. **A formula taken out did need a sentence** (medium). Proven with a scratch test on the record store, since removed: a role that did not see the calculated field reads the stored result (42) once the formula is gone. The field form said nothing. It now says so, with and without the key.
9. **Honest tests.** See "Broken on purpose".

Join of the merge: `config-edit-rules.ts`, `procedures/builder.ts` and `packages/config/src` were compared with main `ebb138158a`; `packages/config/src/server/contract.ts` and `tenant-store.ts` are the same as main's. The logic of `access.rules` holds no less than main's, and `access.tags` follows it for apply, restore and rollback. Verdict: sound. `builder-access-rules.test.ts` and `builder-access-tags.test.ts` pass. The import of a configuration and the template upgrade were judged by reading.

Repaired:
- Formula taken out (medium): `TagsEditor.tsx`, `FieldForm.tsx`, catalog. Test: `formula-section.test.tsx`, "says with/without access.tags that the field is no longer hidden by what it read".
- No PDF beside links (low): `reach.ts` (`closesPdf`), `NamedActions.tsx`, catalog. Test: `named-actions.test.tsx`, "says that no PDF is made where a link stands beside another rule".
- Amounts in the audit log (low): `AuditDetail.tsx`. Test: `audit-page.test.tsx`, "show an amount with its currency, not as the minor units it is stored in".

Each of these tests failed before its repair. New and green from the start: `kept-rules-review.test.tsx`.

Left open:
- L1 (low, owner TUI02S16): an amount with two readings is held back; when the language is then changed to one in which it has one reading, the condition counts as finished and goes into the draft without another click. The line shows what is stored, and publishing is still a step of its own. An existing test asks for this behaviour, so it was not changed here.
- L2 (low, owner TUI02S16): taking a tag off a field names the roles that see this field again, but not the calculated fields that read it and open with it. Found by reading.

Neither gives a person anything an admin did not publish, so neither is in `docs/security/findings.json`.

Broken on purpose:
- KU2a: in `reach.ts` a link with an `action` was read as a plain link: 4 tests red (`reach.test.ts` 3, `named-actions.test.tsx` 1). `kept-rules.test.tsx` stayed green, because it saves rules nobody touched and those are passed on whole.
- KU2b: in `ReachPicker.tsx` an unfinished condition was sent as "every record": 65 of 70 tests red (`unfinished.test.tsx`, `amount-currency.test.tsx`).
- KU2c: in the contract `audit.list` lost its grant `manageMembers`: `access-closed.spec.ts` red at "a member without the right finds no page and gets no answer" (the call answered 200).

Each was put back at once; `git diff` of `ReachPicker.tsx` and `packages/api-contract` is empty, and that of `reach.ts` holds only `closesPdf`.

Engine changed: none

## Done when

- The nine questions and the named lines: above.
- Every repair has a test that failed before: 4 tests red before the repairs, green after.
- `pnpm test packages/builder packages/blocks apps/client/test packages/server/test/procedures packages/server/test/isolation/access-viewers.test.ts packages/server/test/isolation/access-explain.test.ts packages/i18n`: `Test Files 454 passed (454)`, `Tests 10520 passed (10520)`.
- Specs of what the repairs touch, `playwright test` on access-closed, access-rules, audit-log, network and a11y/access: `15 passed (2.3m)`.
- `pnpm bundle:report`: exit 0. `tui02-checks.mjs shell 3`: `shell 342.33 kB, at most 344.95 (main 341.95 + 3)`.
- `tui02-checks.mjs absent`: `nothing in 1093 files leads to "Check access" or "Who can see this?"`.
- `node tools/verify.mjs --only typecheck`, `lint`, `check`: exit 0 each. `pnpm i18n:test-language` was run after the texts changed.

First load: shell 342.33 kB, at most 344.95 (main 341.95 + 3); 342.32 kB before this step.

Browser seconds: the five specs together 155, start of the servers included; not measured one by one.

Deviations: the review of S13b is applied and committed locally under this step's diff, as the coordinator asked; the step's patch is made against that commit.

Skipped: the whole `pnpm test:e2e`, the whole `pnpm verify` and the pictures were not run here; the gate and GitHub run them. `test:contract`, `kpi:k2` and `kpi:k3` were not run, because the engine is unchanged.
