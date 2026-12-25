STATUS: DONE

The pretended networks now have accounts in pages, `granted`, facts, changes, removals, comments and figures, each where the rule files say so.

Package tests: 11 s (`npx vitest run packages/posts`: 18 files, 3018 tests passed, Duration 10.68s)

## Done when

- `test/stand-in/beside.test.ts` (41 tests, all pass). It covers:
  - the members of all seven networks exactly as the rules say;
  - three accounts over two pages, one blocked;
  - change, remove, remove again;
  - a comment from notice to answer, edited, hidden, removed, with notices twice and in the wrong order;
  - a wrong signature, an empty secret and a body that is no JSON;
  - figures given, never set and 0, and a post missing at LinkedIn;
  - `lost_after` at `remove` and at `answer`, with what stands there.
- Saved and loaded in the middle it goes on: test "a restart in the middle" gives the same answers and saved state with and without the reload.
- The gate's commands exit 0:
  - `node autobuild/steps/tpo9-checks.mjs step TPO9S08b`: `tpo9 step TPO9S08b: ok`
  - `node tools/verify.mjs --only typecheck`: `verify: pnpm typecheck ok`
  - `--only lint`: `verify: pnpm lint ok` (the warnings shown are in files outside `packages/posts`; `biome check packages/posts` is clean)
  - `--only check`: `check ok: ... selftest`, `verify: pnpm check ok`
- The tests of TPO9S08a are unchanged (`git status`: the only test file is the new `beside.test.ts`). `sending.test.ts` also runs the new cases of `wireCases`, fast and slow.

No full `pnpm verify`, as the brief says.

## What was built

- `src/stand-in/beside.ts`: comments, notes, names and figures on the network's saved state.
- `src/stand-in/wire-beside.ts`: the new wire members. `wire-read.ts` holds what both halves of the wire share (moved from `wire.ts`).
- `src/stand-in/contract-beside.ts`: the new cases, with every fault at every new call. `sending.ts` holds the stepwise sending (moved from `contract.ts`, so that the two case files do not import each other).
- `network.ts`, `read.ts`, `form.ts`: the new calls, the signature, and the methods on the network.
- The judge of TPO9S08a is used for a changed text. No new export and no new dependency; no search for existing code, as this is the platform's own test stand-in.

Deviations:
- `wireCases` puts the new cases under the first form of the network (`text: ...`), because a test of TPO9S08a expects every case name to begin with a form.
- A wire with comments or figures needs `comment`, `noticeOf` and `setFigures` on its stage's network (optional in the type); without them the case fails rather than being skipped. The three wire tracks have to provide them.
- `comments.fields` is not built: the brief does not list it.
- A blocked account is only listed as blocked; the network does not refuse its posts.
- Choices are recorded in `docs/DECISIONS.md` (lines `TPO9S08b:`).

Skipped: none.
