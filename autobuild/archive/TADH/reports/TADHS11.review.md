# TADHS11 review: a larger request body in the gate, for the transport only

Verify: not run, `pnpm test packages/egress packages/server/test/adapters packages/server/test/connectors`; `pnpm test packages/server`; `node tools/verify.mjs --only typecheck`; `node tools/verify.mjs --only lint`; `node tools/verify.mjs --only check`

`packages/egress`, `packages/db` and `packages/config` were not changed by this review, and
`.tmp/verify-TADHS11.log` (the builder's full run) ends with `exit 0`.

## Found and changed

1. **Minor, fixed: the source test did not read every source file of the server.** It took `.ts` files
   only, as the brief says, but `packages/server/src` also holds 18 `.tsx` files, and the outcome
   is that no file of the server outside the transport can name `maxRequestBytes`. A `.tsx` file
   naming it would have passed. The search now reads every `.ts`, `.tsx`, `.js` and `.mjs` kind of file,
   the test asserts that it sees `.tsx` files, and a planted `print/page.tsx` proves that it fails for
   one. No such file names the member today.
   Changed: `packages/server/test/adapters/max-request-bytes.test.ts`.

No defect found in the product code; none of it was changed.

## Results after the change

- The three folders of "Done when": 42 files passed, 1 skipped; 1246 tests passed, 3 skipped.
- `pnpm test packages/server`: 632 files passed, 22 skipped; 10074 tests passed, 37 skipped; exit 0.
- typecheck, lint, check: exit 0 each.

## Checked, no change needed

- Gate: the size is the byte length of the buffer that is sent, compared before the lookup in `hop`, so on
  every hop; 301, 302 and 303 drop the body as before, 307 and 308 keep it under the same policy object.
- `validatePolicy` runs before anything else in the gate and in the stand-in; `null`, texts, fractions,
  `NaN`, infinities, 0, negatives and 6,291,457 are a `TypeError`. The default is still 262,144.
- Stand-in: same limit and same error, checked before the call file is written.
- Callers: `call.ts` spreads the policy of an operation's `build`, so the member would reach the gate, as
  the step report says; the OAuth, crawler and push policies do not set it. In `packages/server/src`
  only `adapters/egress.ts` and `advertising/transport/wire-types.ts` name it.
- The golden JSON, `oauth-golden.test.ts`, both `body-limit.test.ts` files and all existing tests are
  untouched by the step. No copied file, no dependency, no secret.
- `docs/DECISIONS.md` holds the clause, the new wording, the reason and the path of this report.

## Notes

- `docs/ARCHITECTURE.md` still gives 262 144 bytes as the request limit without naming the member. The
  step left the added line to TADHS18, whose line in `autobuild/SPEC.md` covers `docs/ARCHITECTURE.md` ("the
  door") but not this limit by name.
- The source test finds the name as text: a name put together at run time, or a policy built in another
  package, is outside what it can see.

## Frozen contract files

None changed under `packages/*/test/contract/` or `docs/contracts/`.
