STATUS: DONE

# TIP1S06: The check against the version before

`versionIssues` compares a pack with the version before it; the three new modules and `module_needs_consent` are in; a text that shows nothing is `format`.

## Done when

- `versions.test.ts` passes, nothing skipped, with the titles asked for. `consent:` (3) and `shown:` (3) are in `check.test.ts`. The plan's vitest command for `packages/industry-packs/` with its label counts: `725 tests passed, every label counted`.
- The version codes are covered: the list in `check.test.ts` is now `CODES_OF_VERSIONS`, counted as covered, and the case expects no uncovered code. `versions.test.ts` has `gone: each code of a version has a case here`.
- The tests of the package pass as a whole: 725 of 725.
- `docs/DECISIONS.md` has the TIP1S06 lines on what may go away and what may not.
- `pnpm verify` run to its end after the last change: 2654 test files passed, 34 skipped; 115154 tests passed, 63 skipped (the repository's own); last line `TIP1S06 verify exit 0`.

Verify: exit 0
Verify time: 3118 s

The plan's other checks each ended with rc 0: typecheck, lint, check, the grep of `src`, the DECISIONS line.

A first full `pnpm verify` was stopped by me shortly after its start, on the orchestrator's message, to repair three findings of an independent reading (below). It does not count as one of the two runs.

## Repaired after an independent reading

1. A `before` with one field id, option id of a field, or class, identifier or equipment key twice is now `format` at `@before` (`unreadable:` cases). Two fields with other ids and one key stay comparable.
2. `format` at `@before` is taken before the rules of the pack, so 1,000 faults of the pack cannot push it out (one case).
3. U+2800 alone counts as showing nothing (`shown:` case).

The reader's script (`scratchpad/read6/attack.ts`, not in the repository): 979 pass, 1 fail. The fail is `dup: same option twice in before, gone`, which expects the literal reading and not the rule of point 1.

## For TIP8:

`MODULES_BY_CONSENT` (`['market']`, exported from `@erp/industry-packs`) names the modules only a person's own consent installs. Signup links and the staff's installing refuse the same list.

## Deviations

- `src/check/rules.ts` (not under Owns): `unknown_role` is no longer said for a role of a module that needs consent. With modules given that include `market` without the role, it stood beside `module_needs_consent`; the brief allows no other code there. The case `consent: in a role set ...` shows it.
- `src/check/index.ts`: `versionIssues` is now called before the rules of the pack, so that its `@before` issue is taken first; the other version issues are still added after them (orchestrator's point 2).
- A `before` with a name held twice is unreadable, and U+2800 counts as invisible: both go beyond the brief's text (orchestrator's points 1 and 3), recorded in `docs/DECISIONS.md`.
- `test/check.test.ts`: cases that used `market` as a module nobody defined now use `nowhere`; `test/lists.test.ts` has the new ranks, list, code and the count 19.
- With 1,000 other faults, what differs from `before` is not told (the brief's limit); recorded in `docs/DECISIONS.md`.
- No difference from `docs/design/part-48.md` D14 was found beyond what the brief adds (identifiers, equipment, options, measure).

## Skipped

None.

Rule 14: nothing generic, no search.
