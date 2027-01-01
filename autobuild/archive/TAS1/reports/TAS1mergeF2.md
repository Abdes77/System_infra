STATUS: DONE

Repair of the SHOULD of `TAS1mergeF2.review.md`: the assistant's `builder.rollback` names the version it replaces.

What changed
- `packages/server/src/assistant/rules/types.ts`: a row may have `needs`, the members the contract leaves optional and a proposal must hold, each with where a model gets it. The rows had no such mechanism before (only `serverMade`, which is the opposite).
- `packages/server/src/assistant/propose.ts`: `checkAction` refuses a proposal without them (`invalid_input`, "the proposal needs more: expectedVersion is the newest version that builder.versions lists", issue `expectedVersion` `required`); `givenSchema` marks them required in the schema that `find_actions` gives.
- `packages/server/src/assistant/rules/builder.ts`: the row of `rollback` has `needs`, its `about` asks for the version, and its card says "Version 2" and "Replaces version 3".
- Text `assistant.card.replacesVersion` in both catalogs, and the test language.
- `docs/HOWTO.md` (the row's members) and one line in `docs/DECISIONS.md`.
- The contract, main's handler and all frozen files are unchanged.

Done when
1. Refused without the version: `action-confirm.test.ts`, "a roll-back that does not say which version it replaces is refused, with where to get it". Red before the repair (it was proposed).
2. With it, a colleague publishes and then Confirm: "a version published meanwhile stays live: `conflict`, and the user is told": the list of versions is the same, the proposal is shown `failed` with `conflict`. Before the repair it was red for the card's row only: the handler of main already refused once the version was given.
3. Without a publish in between it works: "without one the roll-back is made". Green before too: nothing was broken there.
4. Other rows of the same kind: `rules.test.ts`, "need every version that the contract leaves optional, or say why not" (red before). It reads the contract, so a new optional version fails until it has `needs` or a reason. Not repaired, with the reason:
   - `finance.periods.lock`: its card shows the day the lock stands at now, so another lock ends as `card_changed` (a new test in `action-confirm.test.ts`; green before too).
   - `money.packs.apply`: brings the entity to the one shipped version, whatever was applied before.
   - `org.unitSave`, `org.groupSave`: their handler refuses a change without the version (`version_required`).

Commands
- `pnpm test packages/server/test/assistant packages/server/test/ai`: 98 files, 4518 tests passed.
- `pnpm test packages/i18n`: passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, beside each other: exit 0 each.
- Not run: the whole `pnpm verify` and the browser suites (the brief asked for the above).

Deviations: none. `repeat` of the row stays `once`, as the review says. A proposal stored before this change without the version would still be confirmed unchecked, and its card would not name the replaced version; it ends by itself after 60 minutes.
Skipped: none.
Rule 14: no search; this is platform-specific code.
