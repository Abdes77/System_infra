# Review of TIMPU3S01 · Pictures in the adapter

No changes needed.

## The proof of "as before" (asked of the reviewer)

Run once with the command of the brief, in a worktree of 4117a99956 (since removed), with nothing else running tests: `model-unchanged.test.ts` and its fixture on the old code gave `Tests 30 passed (30)`. The two copied files were the only difference from that commit.

## What was checked

- **Range**: the diff named in the prompt also holds merges of main. Reviewed was the step's own commit 43763f10cf: `adapters/model-files.ts`, `adapters/model.ts`, `adapters/index.ts`, the two new test files, the fixture, `.env.example`, `docs/DECISIONS.md`. The merged work of other tracks was not reviewed again.
- **Protected paths**: the step's commit changed none, and no existing test. It copied no file, so `THIRD_PARTY.md` needs no row. No frozen contract file was changed by the step.
- **Refusals**: `checkFiles` runs over every message before the first ask, on the stand-in too, with no `await` before the stand-in's answer. In a throwaway run, 80,000 cut or altered headers of the two real pictures gave only `ok` or the adapter's own plain errors: no exception from inside `image-dimensions`, no endless loop.
- **Errors**: the whole live turn stands in the catch, also what is read from the result afterwards. The cleaned error is the one `spentBefore` keys. `ModelUnavailableError` passes as it is: its message holds a status or a kind only, and it has no cause. `requestRefusal`, `outcomeOf` and `isAboutAccount` were read against `cleanMessage`; the tests compare the outcomes of original and cleaned error through the real reading of a document.
- **`cleanMessage`** on messages of 5 to 6 MB: about 0.1 s for three of them, no runaway pattern.
- **Other ways in**: `runModelSteps` takes the SDK's own messages and `askText` a text, so neither can send `files` past the checks.
- **Listener**: bytes are replaced by an empty array; without files it gets the same object.
- **Tests**: they check the body on both routes, and walk errors with hidden properties, stack and cause. None was found that asserts nothing or mocks away what it claims to prove.

## Noted, not changed (low)

`cleanMessage` follows the rule of the brief (runs of 24 or more of a fixed set of characters), so these pass, up to 500 characters:

- the last piece, under 24 characters, of base64 broken by spaces or by a written-out `\n`;
- base64 in percent-encoding, where `%2B` and `%2F` split it into short runs;
- bytes written as decimal numbers.

The first is close to what the builder's report has under `Risk:`; the other two are not named there. The brief sets the pattern, and a wider one would also take the provider's ordinary words. No provider is known here to repeat a picture in these forms; no live call was made to find out.

## Commands run

- The step's checks, all ten in the order of `autobuild/plan.json`: exit 0 each; check 1 says `182 tests passed`, check 7 is `pnpm typecheck`, `pnpm lint` and `pnpm check`. Checks 9 and 10 look at the builder's verify run, not at a new one.
- The full `pnpm verify` was not run, as the brief tells the reviewer. No code was changed since the builder's run, which the report gives as exit 0.

Tests corrected: none
