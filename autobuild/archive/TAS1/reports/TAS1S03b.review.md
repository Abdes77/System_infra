# TAS1S03b · Review

No changes needed.

## Runs

- `npx vitest run packages/server/test/assistant`: 35 files, 1747 tests passed; `turn-resume.test.ts` and `turns.test.ts` alone: 115 passed; `model-callers.test.ts`: passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The full `pnpm verify` was not run again, as the brief says. The builder's log ends in `VERIFY-END exit 0 in 2713 s`; no code changed since.
- A test of my own, removed afterwards: two proposals `running` and both missing from `calls`, with the call killed at the 1st to the 8th commit that going on makes (a number past the last commit kills nothing). After going on again each was saved once, each had one entry, and both were told as saved. A `failed` proposal was not carried out again and was told with its code.
- The live check was not run: there is no key. It is in `docs/HUMAN_TODO.md`, item `46.TAS1-1`.

## What was checked, by reading the code and the tests

- **Access.** The digest, then every noted record, before anything else is read. The grounds of the history given are in every write of the turn, so a value copied from an earlier answer ends the turn too when its record is gone. A proposal that holds such a value cannot be confirmed: `scopeOf` asks the same digest and grounds.
- **Overflowed grounds.** The builder checks the records that were noted. This is stricter than the brief and on the safe side.
- **Proposals.** What was begun is finished with its own command id. One still `running` is told as not known, also when the history shows the save.
- **Reads again.** Two workers over one list, none starts after the time or after an error, and a late rejection is handled. Only what fits is noted behind a proposal with values.
- **Messages.** Results are in role `tool` only and pass `neutralOutput`; a call refused now gives its name alone. An input that is no object is made one by the installed `@ai-sdk/anthropic` (`toAnthropicToolInput`), so it does not break the request.
- **The last call.** Every way out of `call.ts` was followed for call 7 and 8. Only a call that cost nothing leaves the turn `working`, and `attempts` goes back by one. A provider that answers 500 counts as such a call; the report names it.
- **Reuse, licences, secrets.** No second implementation, no copied file, no row in `THIRD_PARTY.md` needed, and no text in a log or an audit row. `adapters/model.ts` is outside "Owns" and changed by the word `export` only.

## Known limits, left as they are

- Access is asked once, at the start of going on. A record that goes out of reach while the reads run is noticed by the next call, not by this one. The brief fixes this order, and a call that is not cut has the same limit between its steps.
- When the time for the reads is over, up to two still run beside the model's step (the builder's report says so): with the call itself up to three of the tenant's four database places.

Frozen contract files changed by this step: none.
