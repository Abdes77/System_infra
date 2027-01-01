STATUS: DONE

# Repair of the joint of merge a3b324f341 (TAS1 with main ac70546ee)

## What changed

1. Finding 1 (the card did not know TAS1's values). No cast.
   - `packages/blocks/src/blocks/chat/parts/ProposalCard.tsx`: `running` and `unknown` in `ICONS`, `action` in
     `DONE`. The heading takes a title without a name, and an action draws no empty box for fields.
   - `packages/blocks/src/blocks/chat/proposal.ts`: `cardOf` has a branch for `action`: a title without a
     name, no lines, never `complete`. `title.name` may be absent.
   - `packages/i18n/locales/en.json`, and `ar-XB.json` through `pnpm i18n:test-language`, under
     `records:chat.proposal`: `action` "Make a change", `state.running` "This is being saved now.",
     `state.unknown` "It is not known yet whether this was saved.", `done` "Done".
   - `running` and `unknown` are not open, so they have no Confirm, Dismiss or "Ask again".
   - The key `said.${part.action}` is asked for only when the title has a name. An action has none, so
     there is no text `said.action`; its result is said by its state.
2. Finding 2 (a Confirm the server always refuses). In `cardOf`, a part with `card` is never `complete`,
   for create, update and workflow. The card then gives its existing note ("cannot be shown in full, so it
   cannot be confirmed here"), or the one for a begun proposal with "Check again". The hash is not sent.
   The check stands there because the button, the note and the state line all follow from `complete`.
3. `docs/DECISIONS.md`: one line at the end, under track TAS1.

## Tests

`packages/blocks/test/chat/card.test.tsx`: two states added to "every state in words"; new "a proposal with a
card of the server has no Confirm here" and "an action says what kind of thing it is and how it stands,
without Confirm" (all eight standings of an action).

- Before the repair: 3 failed, 21 passed (the three above).
- Each of 11 parts of the repair taken out alone (every icon, text, `DONE` entry, both `card` checks, the
  `complete: false` of an action, the empty box): at least one of the three tests failed each time. This ran
  before the last edit of the test file, which changed only a type annotation and a variable's name.
- `npx vitest run --project browser --project browser-isolated packages/blocks/test/chat packages/i18n`:
  11 files, 258 tests passed. These projects have no database setup.

## Checks, beside each other on the final code

- `node tools/verify.mjs --only typecheck`: ok, exit 0
- `node tools/verify.mjs --only lint`: ok, exit 0
- `node tools/verify.mjs --only check`: ok, exit 0

A first round failed in all three. Typecheck (a `readonly` array) and check (`const of of`, which its parser
cannot read) failed on my new test, which I corrected. Lint reported 2 errors that I did not identify: lint
alone, on the same code, found none right after, over one file fewer, so probably a temporary file.

Client bundle: it grew by a little more than texts, namely one branch, two conditions and two icon paths.
No new import. The bundle was not built or measured.

Deviations: none.

Skipped: not run, as ordered: the whole `pnpm verify`, database tests, browser suites.
