STATUS: DONE

# TIMPVGS05a: repairs of the two Google connectors

Changed: `packages/server/src/connectors/types/google.ts`; new `packages/server/test/intake/sources/google-connectors.test.ts`;
`fakes/google-contacts.ts` (switch `strangeTokens`) with one new test in `google-contacts-fake.test.ts`; both connector tests;
the one paragraph of `docs/THREAT_MODEL.md`; two lines in `docs/HUMAN_TODO.md`; `docs/DECISIONS.md`. Nothing was checked against Google.

No full `pnpm verify`, as the brief says: the full run of TIMPVGS07 covers this step.

## Attempt 2

The gate wants the word `revokeUrl` nowhere in `google.ts`, and two comments named it. Both now say "revoke address"; no code changed.
`grep -c revokeUrl packages/server/src/connectors/types/google.ts` gives 0. Run again after that: `google-connectors.test.ts`,
`google-contacts-connector.test.ts` and `google-sheets-connector.test.ts`, 3 files, 159 tests passed; `node tools/verify.mjs --only lint` exit 0.
Everything else below was run in attempt 1, before these two comments changed, and not again.

## Done when

- **The four describes**, 54 tests, all passed (`pnpm exec vitest run packages/server/test/intake/sources/google-connectors.test.ts`):
  - `tokens` (6): with every sign of the brief in the token, page tokens, sync tokens and the page token of the groups arrive as one
    parameter, unchanged, over two pages; all 92 allowed characters go both ways; braces, space, control characters, non-ASCII
    and 16,385 characters are `invalid_input` with nothing handed to the gate, and `bad_answer` in an answer.
  - `removal` (2, one for each connector): through the procedure `connections.remove`; nothing handed to the gate, outcome `none` in the audit row, no
    row left, and neither a form of either token nor the sealed box in any tenant table (the box is found there before the removal).
    The same person's two other connections have unchanged rows and still work. The made-up revoke ends all sign-ins of the person.
  - `who can call` (27): the tripwire (two pages, both kept in the run), the same for four other operations, the refusals of a data
    source and of a scheduled import for all nine operations, and the test of a connection.
  - `fresh answers` (19): for every operation one answer is changed and the next read; two requests share no object either.
- **The texts** are in the threat model, `12.TIMPVG-1` and `12.TIMPVG-2` with `Confirm:` lines, and five DECISIONS lines. Two older lines of this track
  were corrected (the known limit about the revoke, the token pattern). No line of another track changed beside the one paragraph.
- **Type check and phases**: `tsc --noEmit -p .tmp/google-ts-TIMPVGS05a.json` (the new test and the three changed test files) exit 0;
  `--only typecheck` with `--only lint` exit 0; `--only check` exit 0 (`verify: ok in 128.2 s`).
- **The listed test files, once**: `test/connectors`, `test/intake/sources`, `test/procedures`, `test/workflows/connector-step.test.ts`:
  99 files, 2,304 tests passed, 0 failed, 0 skipped, 0 todo, 280.57 s (copy: `.tmp/google-run-TIMPVGS05a.json`).

## Each repair undone for a moment (attempt 1)

The files were restored from a copy and compared afterwards.

| Undone | Tests that turned red |
| --- | --- |
| the old token pattern | 4 of `tokens` |
| a pattern that takes braces | 2 of `tokens` |
| the revoke address back | both of `removal` (at the check that there is none, which stood first then and now stands last) |
| one shared empty list | 3 of `fresh answers` |
| `rows` on every operation | the 18 refusals |
| a refusal of `import_*` to a workflow, put into `call.ts` for the try | the tripwire, its 4 siblings, and the test of who ran |

## Found on the way

- **Cells of a sheet are not reachable by a workflow step today, by accident.** `import_heads` and `import_page` of
  `google_sheets` ask for a list of objects, and a step's input is a formula or a text, so the step fails with `invalid_input` and no request.
  `import_spreadsheet` (title and tab names of any spreadsheet the colleague can open) is answered. Two tests hold this, and a DECISIONS line
  asks TIMPVH to refuse every `import_*` operation all the same.
- **What is kept.** A step keeps at most 16 KB, a larger answer fails it; the page of a run shows only the status; a later
  step can use texts and numbers of the answer but not the list of people (tried in a throwaway test). The threat model says so.
- **A very long token.** 12,000 plain characters pass; 16,384 got a 431 from the test server, whose limit for a request's headers is about
  16 KB. Our gate let it through. What Google takes is not known; such an answer would be `refused`, not a loop.
- Tried in a throwaway test, and held: tab names with quotes, `'!A1:B2`, `&ranges=x`, a line break, half a surrogate pair and a
  placeholder; spreadsheet ids with `../`, `%2e%2e%2f`, `/values` and a line break at the end.

## Deviations

- The tripwire's `import_page` is that of `google_contacts`; for `google_sheets` the answered operation is `import_spreadsheet`, for the reason above.
- The new test makes a small workspace of its own instead of using `test/procedures/support.ts`: that helper imports an untyped
  `.mjs`, so the gate's type check of the test file fails with it.
- Existing tests changed because they called a now valid token a fault: tokens with `?`, `#`, `%` or `&` were taken out of the refused
  lists, and braces, a tab and DEL put in; the test about an address now uses one with a query.

## Skipped

No live check in this step (TIMPVGS10).

## Existing code (rule 14)

No search: small repairs of platform-specific code. Nothing copied.
