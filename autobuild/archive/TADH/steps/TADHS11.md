# TADHS11 · A larger request body in the gate, for the transport only

## Outcome

A policy may allow a request body of up to 6,291,456 bytes; without the new member nothing changes for
anyone, and no file of the server outside the advertising transport can name it.

## Read

- packages/egress/src/types.ts, check.ts (`validatePolicy`), request.ts (`MAX_BODY_BYTES`, `request`, each hop)
- packages/server/src/adapters/egress.ts (the file stand-in); packages/server/test/adapters/egress.test.ts
- packages/egress/test/body-limit.test.ts, packages/server/test/connectors/body-limit.test.ts (TADHS02)
- packages/egress/test/check.test.ts (how `validatePolicy` is tested); autobuild/SPEC.md, "Frozen clauses changed"

## Owns

- packages/egress/src/types.ts, check.ts, request.ts; packages/server/src/adapters/egress.ts
- packages/egress/test/max-request-bytes.test.ts, packages/server/test/adapters/max-request-bytes.test.ts (new)
- docs/DECISIONS.md: one line per choice, `- TADHS11: <choice and why>`, at the very end under `## Final build, track TADH`
  (add the heading if missing); older lines are not touched

## Do not change

- oauth-golden.json, oauth-golden.test.ts and body-limit.test.ts in packages/server/test/connectors/, and
  packages/egress/test/body-limit.test.ts (TADHS02): the specification of "nothing changed".
- Existing tests of packages/egress and packages/server/test/adapters.
- `connectors/registry.ts`, `connectors/call.ts`, `inbox/**`, `routes/inbox-*.ts` and `billing/` of packages/server/src,
  `templates/crm/**`, `tools/checks/no-crm-code.mjs`, `packages/ads*` (other tracks work there).

## The contract (autobuild/SPEC.md, word for word)

**Q41.414 A larger request body, for `sendWire` only.** `EgressPolicy` gets, exactly:

```ts
/** Default 262 144, at most 6 291 456. */
maxRequestBytes?: number;
```

`validatePolicy` refuses a value that is not an integer from 1 to 6,291,456. The size is checked
in bytes, before any lookup or connection, and on every hop. The file stand-in follows the same
policy. Without the member everything is as today, proven by a test written first: 262,144 bytes
pass, 262,145 are `body_too_large`, for the gate, the stand-in, a connector call, a workflow
request and an OAuth request. A test reads the sources and fails when `maxRequestBytes` is named
in a file of `packages/server/src` outside `advertising/` and `adapters/egress.ts`.

Settled here:

- `MAX_BODY_BYTES` stays the default; the ceiling is one exported constant beside it. `EgressRequest.body`'s
  comment names the policy member. `validatePolicy` runs before any lookup, as today; `0`, a negative, a
  fraction, `NaN`, `Infinity`, a text and 6,291,457 are its `TypeError`.
- The size is the byte length of what is sent, not the string length. On a redirect that keeps the body
  the same limit holds on the next hop, under the same policy.
- The stand-in writes the body into its file as before; a large one is written too (tests only).
- No file of `tools/contract-frozen.json` holds this clause. The change is recorded in docs/DECISIONS.md all
  the same: the clause ("A request body has at most 262,144 bytes"), the new wording, the reason (Google,
  Microsoft and Meta take images only inside the request; LinkedIn takes the bytes at its upload address)
  and the review report `autobuild/reports/TADHS11.review.md`.

Tests: 262,144 and 262,145 without the member; 6,291,456 with it passes and one more byte is
`body_too_large` with no connection made (the server counts none); multi-byte strings at the border; a
redirect 307 with a large body; `policyFor(...)` of every registered connector and the policy of
`tokenRequest` have no `maxRequestBytes`; a connector operation whose `build` returns `policy: { maxRequestBytes }`:
say in the report what `callConnector` does with it (`call.ts` may not be edited; the source test below is what
keeps the member out of connectors); the source test: it reads every `.ts` file under `packages/server/src`
and fails for `maxRequestBytes` outside `advertising/` and `adapters/egress.ts` (prove that it can fail).

## Verify on this machine

`pg_ctlcluster 16 main start` first. The gate does not run `pnpm verify` (about 20 minutes on these 4
CPUs, over its 1,000 s limit; `autobuild/CHAIN_C.md`, difference 8). **You run it once, in full, when your
work is complete**, as a background command with a timeout of 3,600,000 ms:
`mkdir -p .tmp; pnpm verify > .tmp/verify-TADHS11.log 2>&1; echo "exit $?" >> .tmp/verify-TADHS11.log`.
Wait with foreground commands under ten minutes until the log's last line starts with `exit`. Only when it
is `exit 0`, write the line `Verify: exit 0` (alone on its line) into your report; the gate reads both.
A failing test this step can have caused is repaired in the code. One in a file this step cannot
touch, which passes when run alone, is named in the report and the full run is repeated.
Known cause: `packages/server/test/limits/import-start.test.ts` fails on a fresh `erp_test` (the plan row
`records.csv` is missing). After a rebuild run `pnpm test tools/seed/platform.test.ts` once before any other test; when that file fails
for this reason, seed and repeat the run. No limit raised, no test loosened, no skip, no retry. Leave no
process of yours running.

**For the reviewer** (independent review: you must not have seen the work; this review was owed to Fable and runs on Opus at high). Read the step's diff against this brief. If you changed something, run
every command of "Done when" and `pnpm test` for the packages you touched, and write
`Verify: not run, <the commands you ran>` into `autobuild/reports/TADHS11.review.md`. **If you changed
`packages/egress`, `packages/db` or `packages/config`**, or `.tmp/verify-TADHS11.log` does not end with
`exit 0` (a replaced machine), run the full `pnpm verify` as above into the same log and write
`Verify: exit 0`. If you changed nothing: `Verify: not run, nothing changed`. The golden JSON never changes.
List each changed file under `packages/*/test/contract/` or `docs/contracts/` by full path.

## Done when

- `pnpm test packages/egress packages/server/test/adapters packages/server/test/connectors` passes, golden and body-limit
  tests unchanged
- docs/DECISIONS.md holds the record with the clause and the reason
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; `Verify: exit 0` in the report

## Out of scope

- Using the member (TADHS14a).
