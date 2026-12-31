STATUS: DONE

# TWS5S15a: one test of the profile no longer fails by a random id

Changed `packages/server/test/knowledge/profile.test.ts` only (first case of `saveProfile`). The two saves are now named
inputs, and what is looked for is taken from them: each word of a name, the host of the web and e-mail address, each
group of three digits or more of a phone number. The audit rows and events are searched in lower case, with uuids and ISO
times cut out (replaced by `|`, so digits never join across them) and the signs between digits removed. A guard asserts
that the list holds `Acme`, `555`, `0199` and `example.test`, so it cannot become empty unnoticed.

## Done when

- `pnpm test packages/server/test/knowledge`: exit 0, "Test Files 17 passed (17), Tests 493 passed (493)".
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- `! grep -nF '|555|' packages/server/test/knowledge/profile.test.ts`: grep finds nothing.

## Both sides, proven once by hand (temporary edits, then restored)

- A value added to the searched text makes the case fail: `Acme Plumbing`, `ACME`, `+1 (555) 010-0100`, `5-5-5`,
  `INFO@EXAMPLE.TEST`, `https://example.test/contact` (each "1 failed").
- The real rows plus an id that holds `555` (`01935550-5550-7555-8555-000555010010`): "1 passed".

## Item 3: the other tests of this track

Searched the files of `git diff --name-only origin/main...HEAD` under `test/` for negative text matches and `includes(`
filters with short needles. No other case has the fault: their needles are long marks with letters no uuid holds, full
ids, whole texts, or hold signs such as `$`, `,` or spaces. No row added to `autobuild/FINDINGS.md`.

## The reviewer's question

A part of a value is still found (a word, the host, one group of a number), also in another case or with other signs
between the digits. Ids and times are removed before the search, so they cannot match; the two rows hold no hash. Because
of the removal, the short groups stay usable: this is why parts are searched and not only whole numbers, which would have
been weaker than the old `555`.

Reused: the case's own inputs; no new code outside the test.
Deviations: instead of only whole values with a long digit run, parts are searched in a text without ids and times (see
above). No full `pnpm verify`, as the brief says (TWS5S15b runs it). No line in `docs/DECISIONS.md`.
Skipped: none.
