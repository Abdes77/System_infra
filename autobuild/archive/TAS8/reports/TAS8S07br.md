STATUS: DONE

Verify: exit 0 in 1755 s

`cardOf` and `statementOf` are in `packages/server/src/assistant/card.ts`; the names are read in the new `packages/server/src/assistant/names.ts`. All `write` and `always` rows give a card for their isolation input.

## Done when

- **`pnpm test packages/server/test/assistant packages/i18n/test/i18n.test.ts` passes**: 10 files, 253 tests, 25 s. `card.test.ts` calls `createWorld` once; the CRM deal, the role `x_card_limited` (never sees the amount) and its member live in tenant A of that world.
- **`IDS_SHOWN` with its reasons**: below.
- **Phases**: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` each exit 0 (`check` 111 s, self-test included).
- **Full `pnpm verify`**: exit 0 in 1755 s, log `.tmp/verify-TAS8S07br.log`. It ran once, after the last change to code; since then only this report was written and scratch files under `.tmp/` were deleted.

## `IDS_SHOWN`

| Member | Why it is shown as it is |
| --- | --- |
| `records.create.id` | the id the new record will have; no record has it yet |
| `emailSenders.create.id` | the id the new sender address will have; no sender has it yet |
| `builder.draftApply.ops` | only inside the `body` of an object: the id of a part (block, step, option, rule) that this same body brings. An id the body does not define itself must have a name, else `hidden` |

The brief's examples (a slot, a run, an output) did not need the list: a slot is shown as its time, a run by workflow, record and start, an output by its title.

## How it works

- Rows say what their ids name in a new declarative member `ids` (`{ userId: 'member' }`, `'units[].orgUnitId'`, `'filter.**'`). An id that is not declared hides the card.
- `named` (the shared helper of the brief) reads each name through the group's own `list` or `get` procedure behind the gate (`callAsUser`, taken out of `runAction`), through `ctx.store`, or from `ctx.config`. Where a group's store function is called directly (comments, messages, bookings, hooks, draft), the gate of the matching read procedure is asked first. The exception is `workflows.start`: it uses the handler's own `startableButton` and the button's roles.
- Own `card` functions: `records.create`, `.update`, `.remove`, and `schedule.settings.set` (one row per weekday). Members not in `used` always get a row.
- A label from the catalog is used only for a member the contract names; any other member is shown under its raw name.

## Tests

- Create, update, remove; hidden field alone and among several; unknown field, option, person, type; unreadable type; deleted record; role taken away between two calls.
- Every saving row: each member of the isolation input is on the card and no value is a bare id outside `IDS_SHOWN`. Every id replaced by a new one, and by tenant B's where the registry has a swap: `hidden`.
- Every member the contract names has a label, and every id member is declared (checked against the contract, so a new procedure without it fails).
- Unknown member with and without an own card, a forgetful own card, names with U+202E and line breaks, 400 and 401 characters, languages without a catalog.

## Deviations

- `CardOf` has a third argument, `CardTools`: files of `rules/` may import no server code, so the readers are handed in. `ActionRule` has the new optional `ids`.
- Names in `value` are texts in the caller's own language (`localeOf`), because `cardOf` has no language argument. Labels stay language maps or catalog keys.
- `records.create` has no separate row for the record's name: the name is one of its fields. Its sentence starts "To be created:", a deletion "To be deleted:", any other action "To be done: <title>".
- In the sentence, a text of more than one word stands in curly quotation marks, and curly marks inside it become straight ones. "To be saved: Deal, Acme: Stage Lost." needs none.
- Line breaks stay in a text of the input on the card and are visible escapes in names; the sentence shows them as a mark.
- An old value whose name is gone or unreadable reads "not known" and does not hide the card.
- A record without a label is called by the first text the caller sees of it (a note has no label field).
- A new text value that is nothing but a UUID hides the card, also in a plain text field.
- Members the contract fills in with a default are on the card too.
- Changed outside "Owns", for wiring: `assistant/run.ts`, `assistant/text.ts`, exports of existing functions in `comments/store.ts`, `procedures/comments.ts`, `procedures/workflows.ts`, an optional `roles` argument in `test/assistant/support.ts`, `docs/HOWTO.md` (`ids`, `card`, labels), five lines in `docs/DECISIONS.md`.

## Known limits

- `builder.draftApply` shows the parts of a body by their path (`ops[1].body.title.en`), without a catalog label; such a card can be long, and its sentence is then `null`.
- Codes of the contract (`approve`, `pending`, `digest`) are shown as they are, without a translated text.
- A member without a name is known by email to those who manage the members; for anyone else a card naming that member is `hidden`.

## Reuse and search

- No package search was made: the only generic parts are the formatting of values, taken from `@erp/print/format`, and the escaping of invisible characters, one Unicode property pattern of the language. No dependency and no copied file.
- Reused: `gateProcedure`, `passesGate`, the client API's handlers, `listPeople`, `localeOf`, `textIn`, `findTemplate`, `parseMentions`, `readableComment`, `messageItemOf`, `boundInbox`, `listHooks`, `parseSlotId`, `effectiveConfig`, `catalogText`.

## Skipped

None.

## UI deferred

None: this step has no screen of its own (the card is shown by TAS7).
