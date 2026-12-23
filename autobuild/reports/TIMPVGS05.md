STATUS: DONE

# TIMPVGS05: the connector `google_contacts`

The second entry of `packages/server/src/connectors/types/google.ts`, with the Contacts facts in the head of that file.
New test `packages/server/test/intake/sources/google-contacts-connector.test.ts`; `google_contacts` added to `KEYS` and
`KEYS_WITH_OAUTH` of `packages/server/test/connectors/registry.test.ts`; two `- TIMPVGS05:` lines in `docs/DECISIONS.md`.
`google_sheets` behaves as before: its `reading` now calls a shared `readingOr`, with the same empty answer.
Nothing was checked against Google.

Verify: exit 0 in 1698 s
(full `pnpm verify`, run once, last, in the background, alone; copy in `.tmp/google-verify-TIMPVGS05.json`: 73,192 tests, 73,141 passed, 0 failed, 51 pending, 0 todo; none of the pending ones is in the two Google connector tests.)

## Done when

- Real gate against the fake, per operation the exact address and output; a page token with another `size` or without its
  `sync_token` is Google's 400, an expired sync token too; each refused input makes no request; an empty 204 and 304:
  `pnpm exec vitest run` on the new test, `google-sheets-connector.test.ts` and `registry.test.ts`: 3 files, 114 tests passed.
- Describes, all passing in the full run: `registered` 5, `import_page` 6, `import_groups` 2, `import_account` 2,
  `import_count` 2, `check_access` 1, `refuses` 3, `errors` 9, `secrets` 2, `no request but GET` 2 (and `answers that cannot
  be read (V2)` 10, which holds the empty 204 and 304). The feature off means `connector_off` (in `registered`).
  `google_sheets` still passes unchanged.
- The three phases: `(node tools/verify.mjs --only typecheck & ...; --only lint ...)` exit 0; `node tools/verify.mjs --only check`
  exit 0; `tsc --noEmit -p .tmp/google-ts-TIMPVGS05.json` (the new test and `registry.test.ts`) exit 0.
- Full run: see the `Verify:` line above.

## Deviations

- The token pattern of the brief also takes a plain address such as `https://host/path` (only addresses with `?`, `#` or
  other signs outside the pattern are `bad_answer`). The pattern is kept as written: a token only goes in as the value of
  `pageToken` or `syncToken` on the fixed host, so it is never followed. A test shows it; the head of the file says it;
  decisions line.
- An empty 204 or 304 of `import_count` is `{ count: 0 }` (the brief names no value for it). `size` outside 1 to 1000 is
  `invalid_number`. Decisions line.
- `ConnectorOperation` has no `sources` yet, so none is set.

## Skipped

No live check in this step (TIMPVGS10).

## Existing code (rule 14)

No search: the entry is small glue on the helpers of the `google_sheets` entry and `readAnswer`; nothing was copied.
