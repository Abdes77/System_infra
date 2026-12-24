# Keeper repairs 2: the independent reviews

Each review was made by an agent that did not see the work. Its two lists say what it ran and what it read.

## H: the builder form patch of TUI17 (2ed5810b0): accepted with changes, changes taken

The source line is right and unchanged. The test that came with it was red here: it names the block
`meetings`, which exists on `claude/final-build-tui17` only, so it failed with and without the
change. The builder of this batch had committed it without running it. The reviewer's tests replace
it (cases on the block `form`, and one through the page editor).

| Fault planted | The patch's own test | The tests now |
| --- | --- | --- |
| The change undone | not caught (red either way) | 5 red |
| A required value cleared too | caught by an older test | 2 red |
| Cleared on an empty variable | not caught | 1 red |
| `0` and `false` cleared | not caught | 1 red |

- Old pages with `{value: ''}`: only `form.recordId` is optional here. They load without an error, show
  "No record is chosen." at run time as before, and are repaired by giving an id.
- New and intended: emptying the record id of a form in edit mode now holds the page back and disables
  Publish until an id is given. Before, a form that can only say "No record is chosen." was saved. A page
  nobody empties is not held back.
- Trap for later blocks: an optional operand must list `value` before `var`, as all do today; otherwise
  choosing "value" jumps back to "var".

Ran: `packages/builder` and `packages/blocks/test` as committed (1 failed of 1,046) and with the new tests
(1,051 passed); four planted faults over both packages; the patch on TUI17 (69 passed, two faults); all nine
`e2e/builder-*.spec.ts` (14 passed; a first run was void, another agent's start ended its stack).
No browser spec touches a record id, so that run shows no general regression and not the change itself.
Read: `SettingsForm`, `OperandEditor`, `ActionEditor`, `puck/save.ts`, the settings of `form` and `detail`,
parts of `PageEditor`, `store`, `Builder`, the CRM template's pages.
