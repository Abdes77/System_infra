STATUS: DONE

# TSI1S02: the requests of today, recorded

Added in `packages/server/test/automations/`:
- `request-text.ts`: `requestText(input)`.
- `knowledge-extract-requests.json`: 200 cases, 20 with the whole user message, 445,852 bytes, six long pages.
- `knowledge-extract-requests.test.ts`: 6 tests.

The inputs were made once by a seeded generator in the scratch folder; it is not part of the repository.

## Done when

1. `node autobuild/steps/tsi1-checks.mjs fixtures` -> `tsi1 fixtures ok` (exit 0).
2. `node autobuild/steps/tsi1-checks.mjs tests packages/server/test/automations/knowledge-extract-requests.test.ts` -> `Tests 6 passed (6)`, `tsi1 tests ok`. The test asserts 200 of 200 hashes, the number 200, system/tool/rest word for word, the 20 user messages, and different ids and inputs.
3. One character changed in `packages/server/src/knowledge/model.ts`, the test run, the file restored. All three failed with `2 failed | 4 passed (6)`:
   - system prompt ("website and" -> "website, and"): `have the recorded system prompt, word for word` (c001-plain-en) and `are 200 of 200 equal by hash` (all 200 differ).
   - tool description (final "." -> "!"): `have the recorded tool, word for word` and `are 200 of 200 equal by hash` (all 200 differ).
   - user message ("(do not repeat them):" -> ";"): `have the 20 recorded user messages` and `are 200 of 200 equal by hash` (all 200 differ).
   After the last restore the test passes 6 of 6.
4. `git diff --stat HEAD -- packages/server/src` -> empty.
5. `node autobuild/steps/tsi1-checks.mjs static` -> `--only typecheck: exit 0`, `--only lint: exit 0`, `--only check: exit 0`, `tsi1 static ok`.

The full `pnpm verify` was not run, as the brief says.

Deviations: none.

Skipped: none.

Existing code used: `canonicalJson` of `@erp/workflow`, `sha256Hex` of `packages/server/src/hash.ts`, `z.toJSONSchema`. No registry search: nothing generic to implement.

For the documents:
- `requestText` throws on `task`, `output` and `signal` too: today's extraction sends none of them, so a later step that adds one is noticed.
- `requestText` is the adapter's input, not the provider's request: what the adapter adds itself (untasked settings such as effort) is not recorded.
