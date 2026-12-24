STATUS: DONE

# TADHS11: a larger request body in the gate, for the transport only

`EgressPolicy.maxRequestBytes` exists. `validatePolicy` accepts a whole number from 1 to
6,291,456, the gate checks the byte length before the lookup on every hop, and the file stand-in
follows the same policy. Without the member the limit is 262,144 bytes, as before. Nothing uses the
member yet (TADHS14a).

Verify: exit 0

Full `pnpm verify` into `.tmp/verify-TADHS11.log`: `Test Files 1484 passed | 26 skipped`,
`Tests 56368 passed | 48 skipped`, `verify: ok in 1239.9 s`, last line `exit 0`.

## Done when

1. `pnpm test packages/egress packages/server/test/adapters packages/server/test/connectors`:
   `Test Files 42 passed | 1 skipped (43)`, `Tests 1246 passed | 3 skipped (1249)`. The golden
   JSON, `oauth-golden.test.ts` and both `body-limit.test.ts` files are unchanged (not in
   `git status`).
2. `docs/DECISIONS.md` holds the record at its end (first `TADHS11` line): the clause, the new
   wording, the reason and the review report's path.
3. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0
   (`check ok: ... egress-only ... contract ... frozen ...`). `Verify: exit 0` above.

## Tests added

- `packages/egress/test/max-request-bytes.test.ts`: 262,144 and 262,145 without the member;
  6,291,456 and one byte more with it (text, bytes, part of a larger buffer, two-byte characters
  at the border); a refusal makes no lookup and no connection; members below the default; every bad
  value is a `TypeError` in `validatePolicy` and in the gate; 307 and 308 send the large body again;
  the second hop is checked too (the test lowers the limit while the first hop is answered).
- `packages/server/test/adapters/max-request-bytes.test.ts`: the stand-in at both limits (a large
  body is written whole); `policyFor` of every built-in connector and the token and revocation
  policies of the five OAuth connectors have no member; `callConnector` with a `build` that asks;
  the source test over `packages/server/src`, and the same search on a planted tree, where it names
  every file outside `advertising/` and `adapters/egress.ts`.

Before the change these two files gave 41 failed and 20 passed: the failures were the new
behaviour.

## What `callConnector` does with a `build` that returns `policy: { maxRequestBytes }`

It passes it on. `call.ts` builds `{ ...extra, hosts, ports }`, so the member reaches the gate, and
a body of 262,145 bytes is sent (without the member the same body is `body_too_large`; the new test
shows both). No connector sets it, and what keeps it out is the source test, which fails as soon as
a file under `connectors/` names it. The source test reads names in `packages/server/src` only: it
would not see a name put together at run time or a policy made in another package.

## Deviations

- `MAX_BODY_BYTES` moved from `request.ts` to `check.ts`, beside the ceiling
  `MAX_REQUEST_BYTES_CEILING`, so that the two files do not import each other. Its value is the
  same and nothing else read it.
- Neither constant is exported from `@erp/egress` (`index.ts` is not in "Owns"); the stand-in keeps
  its own default of 262,144 as before. A later step that needs the ceiling outside the package
  adds the export.
- `docs/ARCHITECTURE.md` still says "request body 262 144 bytes" (the default); the added line
  belongs to TADHS18.

## Skipped

None. No live check is part of this step.

## Existing code and UI

Nothing generic to search for (a limit in the platform's own gate); no dependency, no copied file,
no contract file changed, no screen.
