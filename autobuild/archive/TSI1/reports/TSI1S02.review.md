No changes needed.

# TSI1S02: review

No problem found that needs a change. The three recorded files are as the builder left them.

## What was checked

1. **30 inputs of my own against the provider** (scratch test, removed). Titles, descriptions, texts, addresses and
   known facts were random mixes of tags, quotes, line breaks, lone surrogate halves, emoji, NUL, U+2028 and
   Arabic, Japanese and German text; 0, 1, 7, 150 and 160 known facts; no route, `default` and `eu`. Each went
   through the real `askModel` and the real AI SDK, with only `fetch` replaced. I compared `requestText` with the
   arguments of `generateText` and with the HTTP body, on the Anthropic and on the Bedrock endpoint.
   - Equal in all 30: system, the one user message, tool name, description and input schema, tool choice,
     output limit, and the endpoint the route leads to. `maxRetries` is equal at `generateText`.
   - `timeoutMs` reaches the SDK only as an abort signal, so I did not compare its value there. `requestText`
     records it, and changing it fails the test (item 2).
   - Nothing that `extractionInput` puts in the request is missing from `requestText`.
   - What the body holds besides comes from the adapter: `model`, `output_config.effort`, the `cache_control`
     marks, `anthropic_version`. `requestText` does not cover these; the builder's report says so.
   - A `signal` in the input does not change `requestText`. It throws on `task`, `output`, `signal`,
     `temperature` and on an unknown member of a tool.
2. **27 one-place changes of `packages/server/src/knowledge/model.ts`**, one at a time, the file restored after
   them and compared byte for byte with the original. The recorded test failed for all 27: the three of the brief;
   the limits 8,000, 150, 160 and 300 one up and one down; emoji cut in half; lone halves kept; quotes kept in the
   address; neutralising before cutting; empty title or description treated as null; text trimmed; title not
   cleaned; route dropped, or only `default` dropped; the blank line lost; the end of the user message; the page
   inserted with `String.replace` (`$&` patterns); timeout; retries; two fields of the tool's schema swapped.
3. **The JSON file**: 200 cases, 445,852 bytes, six long pages (7,999 to 8,060 characters), the others at most 560.
   All kinds of input named in the brief are there. Web addresses are under `example.com`, plus `evil.example`.
4. **Scope**: `packages/server/src` is unchanged by the step and by this review.

## Commands

- `node autobuild/steps/tsi1-checks.mjs fixtures`: `tsi1 fixtures ok`, exit 0.
- `node autobuild/steps/tsi1-checks.mjs tests packages/server/test/automations/knowledge-extract-requests.test.ts`:
  6 passed, `tsi1 tests ok`.
- `git diff --stat HEAD -- packages/server/src`: empty.
- `node autobuild/steps/tsi1-checks.mjs static`: typecheck, lint and check exit 0.
- The full `pnpm verify` was not run: the brief and `TSI1-common.md` say so for this step and for reviewers.

## Notes, no change made

- `canonicalJson` sorts object keys, so the order of the tool's schema fields is not in the text itself. It is still
  caught through the schema's `required` list, as long as every field is required (they all are today).
- No kept test proves that `requestText` throws on an unknown member; I tried it only in the scratch test. It is not
  a "Done when" item, and `TSI1-common.md` tells reviewers to leave these files alone.
- That the business names are invented was judged by reading; no register was searched.

Frozen contract files changed: none.
