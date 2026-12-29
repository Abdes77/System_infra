# TSI1S02 · The requests of today, recorded

## Outcome

200 inputs of the website extraction and what is asked of the model for each, stored as fixtures **before** the code that builds the request is changed.
From the next step on nobody may change them. They prove KSI 9: with the version in the code, the request stays byte for byte today's.

## Read

- autobuild/steps/TSI1-common.md
- packages/server/src/knowledge/model.ts (all of it: `extractionInput`, `EXTRACTION_SYSTEM_PROMPT`, `RECORD_FACTS_TOOL`)
- packages/server/test/knowledge/model.test.ts (how a request is looked at in tests), packages/workflow/src/canonical.ts (`canonicalJson`)
- packages/server/src/hash.ts (`sha256Hex`), docs/HOWTO.md, "Write a test that runs beside the whole suite"

## Owns

- packages/server/test/automations/: `knowledge-extract-requests.json`, `knowledge-extract-requests.test.ts`, `request-text.ts`

## Do not change

- packages/server/src/** (this step changes no product code)

## Interfaces

- `request-text.ts` exports `requestText(input: AskModelInput): string`: `canonicalJson` of everything that reaches the adapter: `system`, `messages`, per tool its name, `description` and the JSON
  Schema of its `inputSchema` (`z.toJSONSchema`), `toolChoice`, `maxOutputTokens`, `timeoutMs`, `maxRetries`, `route`. `abortSignal` is left out. It throws on a member it does not know, so that a new one is noticed.
- `knowledge-extract-requests.json`: `{ system, tool: { name, description, inputSchema }, rest: { toolChoice, maxOutputTokens, timeoutMs, maxRetries }, cases: [{ id, input, sha256, user? }] }`.
  `system`, `tool` and `rest` are the same in every request, so they stand once, word for word. `input` is what `extractionInput` takes (without `signal`), `sha256` is the
  `sha256Hex` of `requestText` of the whole request, `user` the whole user message for the first 20 cases. At most 700 KB in all (Biome refuses files over 1 MB).
- The 200 inputs are written out in the file, made once by a seeded generator in your scratch folder that is not kept. They cover: title and description null, empty, with `<`, `>`, `"` and line
  breaks; a lone half of a surrogate pair; an emoji on the border of 8,000 characters (at most six pages this long, the others under 1,500 characters); page text with `</page>`, `<system>` and "ignore previous
  instructions"; known facts none, 1, 150 and 151, with titles over 160 characters; addresses over 300 characters and with quotes; German, Swedish, Arabic and Japanese text; `route` absent, `default` and `eu`. Invented businesses only.
- The test calls `extractionInput(input)` with **one** argument, as today's callers do; S08 keeps that call working. It is a node test (`// @vitest-environment node` where the neighbours have it).

## Done when

- `node autobuild/steps/tsi1-checks.mjs fixtures` exits 0: exactly 200 cases, all different, with every kind of input named above
- `node autobuild/steps/tsi1-checks.mjs tests packages/server/test/automations/knowledge-extract-requests.test.ts` passes: 200 of 200 hashes are equal (the test itself asserts the number 200), `system`, `tool` and `rest` are equal word for word, the 20 user messages are equal, all ids and all inputs are different
- the same test fails when one character of `EXTRACTION_SYSTEM_PROMPT`, of the tool's description or of the user message's fixed text is changed (try each of the three, undo it, and write the three failures into the report)
- `git diff --stat HEAD -- packages/server/src` is empty
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0

The full `pnpm verify` is not run in this step.

## For the reviewer

Make 30 further inputs of your own and compare `requestText(extractionInput(x))` with what `generateText` gets in `model.test.ts`: is anything that reaches the provider missing from
`requestText`? These fixtures can never be made again once S08 has changed the code, and from your review's commit on the gate of every later step compares the three files with it.

## Out of scope

- Cutting the prompt into parts (S08).
