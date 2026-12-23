STATUS: DONE

# TIMPVGS04 · The connector `google_sheets`, both feature keys, all labels

New: `packages/server/src/connectors/types/google.ts`, `packages/server/test/intake/sources/google-sheets-connector.test.ts`.
Own lines in: `types/index.ts`, `features.ts`, `contract.test.ts`, `connectors/registry.test.ts`, `en.json`, `ar-XB.json` (made by
`pnpm i18n:test-language`), `.env.example`, `docs/DECISIONS.md` (three lines).

Nothing was checked against Google: every result below is against the fake of TIMPVGS02. The head of `google.ts` says so and
lists what is not confirmed.

Verify: exit 0 in 1973 s

## Done when

1. The test runs the real gate against the fake.
   `pnpm exec vitest run packages/server/test/intake/sources/google-sheets-connector.test.ts packages/server/test/connectors/registry.test.ts packages/api-contract/test/contract.test.ts`:
   3 files, 89 tests passed. It holds, per operation, the whole address typed by hand and the output; tab names with a quote, `!`,
   space, `å`, emoji and `{{secret:x}}`; the letters of 1, 26, 27, 52, 53, 500; every refused input through `callConnector`
   with no request and no call record; `output` is `[]` for every operation.
2. Describes, from `.tmp/google-verify-TIMPVGS04.json`, all passed, none skipped or todo: `registered` 5,
   `import_spreadsheet` 2, `import_heads` 2, `import_page` 26, `check_access` 1, `refuses` 3, `errors` 9, `secrets` 3,
   `no request but GET` 2, and one more, `answers that cannot be read (V2)` 8. With `intake.google_sheets` or
   `connectors.oauth` off every operation answers `connector_off` and nothing reaches the gate. The describe `errors` asks through the
   runner, so it proves the runner's codes.
3. `registry.test.ts` (9) and `contract.test.ts` (19) pass; `git diff` shows only added lines and the title.
4. Type check of the test, `pnpm exec tsc --noEmit -p .tmp/google-ts-TIMPVGS04.json`: exit 0. The same for the two other changed
   test files: exit 0.
5. Three phases: typecheck and lint side by side exit 0, `node tools/verify.mjs --only check` exit 0.
6. Full `pnpm verify`, once, last, in the background, nothing beside it: exit 0 in 1973 s. Copy in
   `.tmp/google-verify-TIMPVGS04.json`: success true, 73148 tests, 73097 passed, 0 failed, 51 skipped (none in this step's
   three test files), 0 todo.

## For the next steps

- TIMPVGS05: `signInFor(scope)`, `SIGN_IN_HOSTS` and `readsOf({ connector, host, policy })` are shared; `readsOf` adds
  `prettyPrint=false` and the token header. `reading` answers an empty 204 or 304 with `{ empty: true }`, so Contacts, which wants
  `{ rows: [], empty: true }`, needs a reader of its own.
- TIMPVGS07: a `startRow` that is `null` is `bad_answer`, a missing one is row 1, as its brief expects.

Existing code (rule 14): no new search in this step. The package `@googleapis/sheets`, looked at in TIMPVGS01, is not used: it
makes its own requests, and every call must go through the gate. The small input helpers follow `pipedrive.ts`, which does
not export them and may not be changed.

Fake changes: none.

Deviations: none from the brief. Choices it leaves open are the three `TIMPVGS04` lines in `docs/DECISIONS.md`: the codes
`invalid_number` and `invalid_tabs`, and half a surrogate pair in a tab's name refused; a value of a cell of a kind that is not known is
`bad_answer`; `check_access` also gives `{ empty: true }` for an empty 204 or 304. As in `pipedrive`, an unknown input
whose value is `null` counts as not given.

Skipped: no live check belongs to this step. It is TIMPVGS10's; whether Google answers 404 to the made-up id of
`check_access` is the first thing for it to look at, since the connection test rests on it.
