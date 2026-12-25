# Review of TADWS10b: `writeAdTexts`

One problem found and repaired.

## Problems

1. **An unreachable provider was not taken as unavailable, and right texts were lost (medium).** The loop asks with
   `maxRetries: 0`. The AI SDK then throws a network failure as an `APICallError` without a `RetryError`, and the adapter's
   `providerFailure` returns that unchanged. So a refused or broken connection was "any other error":
   - before any answer the caller got an `Error` in place of `ModelUnavailableError('provider')` (Q41.313);
   - at a repair the call threw, although right texts of the first try were there (point 7 of Q41.312).

   Existing tests missed it: they throw `ModelUnavailableError` through the `ask` hook, or answer 529, which the adapter does know.

   **Changed:** `packages/server/src/ai/ads-text/index.ts`: an `APICallError` with `isRetryable` (no connection, a connection
   that breaks inside the answer, status 408 or 409) is `ModelUnavailableError('provider')` with a fixed message. A 400 is still
   thrown with its name and status only. Three tests in `packages/server/test/ai/ads-text/write.test.ts` go through the real adapter:
   no connection at the first try, none at a repair, a connection that breaks inside the answer to a repair. All three failed
   before the change. One `- TADWS10b: (review)` line in `docs/DECISIONS.md`.

## What design 10.1 names, each looked at by reading the code

- **Every string of the input:**
  - system text: a constant, nothing of the input;
  - first message: only through `boundedInput`, as JSON with `<` and `>` escaped;
  - repair message: fixed words, numbers, and the model's own lines as escaped JSON. The name is never in it. A line in which the
    model repeats the brief comes back only as such a quote;
  - assistant turn: the model's own answer, unescaped, in the assistant role only;
  - business name: from `businessNameOf`, checked before a model is asked and again within every text;
  - errors: name (word characters only) and status, no cause; those of the adapter and the new one have fixed messages;
  - log: the module writes none; `writeUsage` logs a scrubbed database error;
  - output: texts that passed `checkAdText`, and issues. An issue may hold a word of a text or name (`params.word`), or the asked
    language. It goes to the caller only.
- **No tool that writes:** `tools` is `{}` in every try, and a tool call in an answer is never run.
- **Tenant:** `db.tenantId` for the runtime, the allowance and the usage; no field of the input is read for it.
- **Route:** `routeOf(state.features)` once, given to all tries. The adapter refuses an EU call it cannot serve and never moves it.
  The state comes from the shared reader (cached 30 s), as in `knowledge/extract.ts`.
- **Allowance:** `countDaily` stands before the only path to a model; at most three requests to `askModel` for each one counted.

## Also checked

- Points 1 to 8 in their order; the check that decides runs on the object that is returned; repeats, missing and extra texts.
- The time: the end is fixed before the tenant is read, and the fallback ask shares it.
- The change of `run.ts` and `check.ts` makes `figures.firstTry` stricter, and has a test. No expectation of a case was changed.
- No frozen contract file changed, no file was copied, nothing of the "Do not change" list was touched, no stub.

## Known limits, not changed (they are in `adapters/model.ts`, which this step may not edit)

- Tokens are not counted for an answer cut off before its first word, nor for a declined first ask whose fallback ask then times out
  or, the same way, cannot reach the provider.

## Runs

- `pnpm test packages/server/test/ai/ads-text packages/server/test/ai-eval`: exit 0, 10 files, 465 tests.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The script of the gate note, once, after the last change of code:

Verify: exit 0 in 1451.1 s

`Test Files 1515 passed | 26 skipped (1541)`, `Tests 58837 passed | 48 skipped (58885)`, no failed test.
Proof: `.tmp/tadw-proof/e2c81dad4301a0730f17e67b317c349f1cc58ffd.json`.
