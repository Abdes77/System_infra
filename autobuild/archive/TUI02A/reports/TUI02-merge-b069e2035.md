STATUS: DONE

Repair after the merge of main b069e2035 into `claude/final-build-tui02-e`, plus the labels of the condition lines (added by the coordinator while the repair ran).

**The full `pnpm verify` was not completed by this repair.** One was running when the coordinator took it out of the task; it was stopped after 1,555 s in its test phase. It is no proof of anything. See "Not proven".

## What changed

### `legalEntity`
- It is a field type of class `id` with the operators `eq`, `ne`, `in` and "is empty"; its value is a lower-case UUID (records.md §2.1, §4.3; `packages/records/src/contract.ts`).
- The conversions already took it. The editor now says "Legal entity id" under the text input (one id or several), as it does for a unit or a file without a lookup.
- The words say "a legal entity that cannot be named", unless the caller gives a name for the id. The id is never shown as a name.
- No variable is offered on such a field.
- Company picker: none exists. `schema-editor/FieldForm.tsx` only names one in a comment (it leaves the type out of its choices), `blocks/src/fields/FieldInput.tsx` says it comes later, and a search of `origin/claude/chain-d-records-3` and `origin/claude/chain-d-repairs-1` found none. So nothing was reused.

### `user.portalRecord` (permission code: please read closely)
What the server does, from `packages/permissions/src/vars.ts`, permissions.md §1.5, §1.7 and design part 20, 2.11:
- It is a variable of kind `value`: the id of the record a portal user stands for. It is null for every member and for a portal user without a record. It comes only from the portal user's row.
- Null makes `eq` and `in` false, and `ne`, `not eq` and `empty` true.

Measured with `parseRoleCondition`, `expandRoleVars` and `evaluate` (a probe, since removed):

| Condition on a reference field | member (null) | portal user, own record | portal user, other record |
| --- | --- | --- | --- |
| `eq`, `in` | false | true | false |
| `ne`, `not eq` | **true** | false | true |
| `empty` of the variable | **true** | false | false |

Which field types the engine takes it on: every type of class `id` (`reference`, `user`, `orgUnit`, `legalEntity`), the text types, `choice`, and the list types through `hasAny` and `hasAll`. It refuses number, money, date, date-time and boolean (`type_mismatch`).

What the editor offers is narrower, on purpose:
- **Only on `reference` fields and the record's own `id`, with "is" and "is one of".** The value is a record id. On a person, unit, legal entity, text or choice field the engine takes the comparison, but it cannot mean what it says.
- **Never with "is not"**, because that is true for every member. It has `mayBeEmpty: true`, the existing rule of the units. Changing the operator from "is" to "is not" drops the variable and leaves the line unfinished.
- **Everything else the engine takes stays as stored, in words**: `ne`, `empty`, the variable on the left, `hasAny` on a field of several records, a field of another type.
- **A negated line or group can be built, as with units, and warns.** The unit note would be false here, so it has its own: "A portal user without a record of their own, and everybody who is not a portal user, reaches every record with this." Both notes show where both hold. The warning also comes when the caller does not offer the variable.

Two limits the reviewer should weigh:
- The editor does not know which record type a portal user stands for, so the variable is offered on a link to any type. "Is" on a wrong link matches nothing. Under "Not" a wrong link matches every record, for portal users with a record too; the note does not say that.
- `roleVariables` gives the variable for member roles too, because the engine accepts it there; the line then matches nothing. TUI02S07b can leave it out for roles that are not `audience: 'portal'`; a stored one is then kept in words, with its warning.

### Labels in `ConditionLines.tsx` and `values.tsx`
- The selects for combinator, field and operator, and the value control, have a real label with screen-reader-only text, in the form of `Named` on the TUI05 branch and with the same catalog keys. "Compare with" and "Add a unit" have one too.
- The search for a person has its label beside it, not around it: around the list, a click on a person would also be a click on the input.
- The cross of the remove buttons is hidden from screen readers. Each button holds "Remove condition" or "Remove group" as on TUI05. The `aria-label` stays and says which line: "Remove: Title is “a”".
- The labels use `contents` and `sr-only`, so no visible change is intended. No picture was taken to confirm it.

### Tests
- `cases.ts`: a legal entity field; new stored, unfinished and refused cases and two rules for both. All shared tests run over them.
- `model.test.ts`: two expected sets grew because the variable exists: the variables that may be empty (3 to 4) and the number of labels (6 to 7). None was narrowed.
- `words.test.ts`, `words-view.test.tsx`, `editor.test.tsx`: the warnings, the sentences, what is offered, and each control and remove button found by its spoken name.
- `incomplete.test.tsx`: one selector of its typing helper now goes through the label around the combinator (`header > label > select`). Without it 7 cases failed with "setValue: no element". No assertion changed.
- Blocks (`UnitPicker`, `FilterEditor`), runtime and seed needed no change.

## Results

| Command | Result |
| --- | --- |
| `pnpm test packages/builder packages/blocks packages/i18n packages/permissions` | exit 0, 147 files, 21,412 tests passed, 214 s |
| `node tools/verify.mjs --only typecheck` | exit 0, 57 s |
| `node tools/verify.mjs --only lint` | exit 0, 48 s (92 warnings, 45 infos) |
| `node tools/verify.mjs --only check` | exit 0, 124 s |
| `pnpm verify` | **not completed**: stopped on the coordinator's word after 1,555 s; typecheck, lint and check had passed, the tests had one red (below) |
| `pnpm test packages/db/test/ads-pace.test.ts` | exit 0, 46 tests passed, 21 s |

The four tests named in the task are green. The three phases ran together, after the tests; no two vitest runs ran at once.

## Not proven
- **The whole test suite on this tree.** It is left to the full verify after the next merge.
- **One red in the stopped run**: `packages/db/test/ads-pace.test.ts`, "removes at most 100 windows older than one hour a call, the oldest first, in both tables". The run was stopped before it printed the error, so the cause is not known. The file is not touched here and passed alone afterwards. Watch it in the next full verify.
- `packages/server/test/inbox/ai/kpi.test.ts`: no result from this repair.
- No browser suite was run (`test:e2e`, `test:a11y`), so the labels are proven in component tests only.
- Permission code: the independent review is still to be done.

Deviations: the full verify was not completed (coordinator's change of task).
Skipped: none.
Rule 14: nothing generic was built; no search was needed.
