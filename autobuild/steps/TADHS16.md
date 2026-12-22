# TADHS16 · Attack on the whole door

## Outcome

An agent that did not see the work tries to spend for another tenant, to get a credential out, and to change what
other connectors do. What it finds is fixed at the cause and pinned by a test.

## Read

- docs/design/part-41.md, 10.1 (lines 919 to 956), the row TADH; autobuild/SPEC.md: "Words", then per area the
  requirement you attack (Q41.401 to Q41.403, Q41.408, Q41.410, Q41.411, Q41.416 to Q41.421, Q41.425)
- all of packages/server/src/advertising/transport/, connectors/oauth/{dialects,flow,callback}.ts,
  packages/server-admin/src/procedures/advertising/managers.ts, migrations 4100 and 4101, tools/ads/
- the reports `autobuild/reports/TADHS*.md`: "Deviations" and `For TADS:` only, after your own first pass
- packages/server/test/connectors/leak.test.ts lines 1 to 200 and needles.ts (how sinks are searched);
  packages/server/test/isolation/oauth.test.ts lines 1 to 120, isolation/world.ts (`createWorld`, `fingerprint`)

## Owns

- packages/server/test/advertising/transport/leak.test.ts, packages/server/test/isolation/advertising-transport.test.ts (new)
- any file of this track, to fix a defect at its cause, with its test
- docs/DECISIONS.md: one line per choice, `- TADHS16: <choice and why>`, at the very end under `## Final build, track TADH`
  (add the heading if missing); older lines are not touched

## Do not change

- packages/db/test/contract/**; every migration but 4100 and 4101. A defect in one of those two is corrected in place
  (no 4102), then the local databases are rebuilt as `autobuild/steps/TADHS06.md`, "Settled here", says.
- oauth-golden.json, oauth-golden.test.ts and body-limit.test.ts in packages/server/test/connectors/, and
  packages/egress/test/body-limit.test.ts (TADHS02): the specification of "nothing changed".
- `connectors/registry.ts`, `connectors/call.ts`, `inbox/**`, `routes/inbox-*.ts` and `billing/` of packages/server/src,
  `templates/crm/**`, `tools/checks/no-crm-code.mjs`, `packages/ads*` (other tracks work there).

## The contract

**Q41.421 Nothing leaks.** Derived secrets are made in `transport/secrets.ts`: `appSecretProof` is
the hex HMAC-SHA256 of the access token with the app secret; `developerToken` and `clientId` come
from the environment. The app secret and the refresh token are never given to `sendWire`'s
gate call. No credential value, plain, base64 or percent-encoded, appears in: a log line, an error
(message, stack, cause), an answer of a procedure, a `SendAnswer`, the gate's call record, the
stand-in's files, an audit row, an outbox row, a queue row, or a request body other than the
vendor's own token request. Proven with marked values over every path of this spec, including
failing ones and answers in which the vendor sends the token back.

"The managed door: that no input chooses the platform's account id, that `accountOf` catches a swapped id on every
platform, what happens for requests that name only an object id; sign-in state, session and one-time rules
unchanged; `auth_code` for no other connector; no token in an error, log or answer; hosts from code only; the larger
body out of reach of connectors" (design 10.1).

Settled here:

- `leak.test.ts`: marked values for every credential kind (access, refresh and Page token, app secret, proof,
  developer token, manager credential, auth code, verifier), driven over success and every failure: each gate code,
  `401`, `429`, a vendor that echoes headers and body, a thrown `accountOf`, a refused refresh, a failed store, a wrong
  inbox, the staff procedures. Sinks: answers, errors with stack and cause, stdout and stderr, the error reporter's
  payload, every table of every schema, the queue, the stand-in's files. Each sink is shown to be live by a value that
  must be found in it.
- `advertising-transport.test.ts` (K1): tenants A and B under one manager and with connections of their own, on every
  platform; ids swapped in row, request, objects, discovery and signed-in accounts; odd encodings (double percent,
  full-width digits, `%2F`, mixed-case members, duplicate query names, a JSON body with a repeated member, a byte
  order mark, UTF-16, a form body); two processes; a stop, an alarm and a pace share of A never touch B.
- The spec's `isolation-inputs/advertising-tadh.ts` is **not** made: the track adds no tenant procedure, and the
  inputs of its database functions stand in `isolation-inputs/platform-api.ts` as docs/HOWTO.md asks. DECISIONS line.
- Report: a table `Probed:` with attack, result, test, and the severity of each defect. A finding that stays open is
  written as docs/HOWTO.md "Close a security finding" says; an open high one means `STATUS: BLOCKED`.

## Verify on this machine

`pg_ctlcluster 16 main start` first. The gate does not run `pnpm verify` (about 20 minutes on these 4
CPUs, over its 1,000 s limit; `autobuild/CHAIN_C.md`, difference 8). **You run it once, in full, when your
work is complete**, as a background command with a timeout of 3,600,000 ms:
`mkdir -p .tmp; pnpm verify > .tmp/verify-TADHS16.log 2>&1; echo "exit $?" >> .tmp/verify-TADHS16.log`.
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
`Verify: not run, <the commands you ran>` into `autobuild/reports/TADHS16.review.md`. **If you changed
`packages/egress`, `packages/db` or `packages/config`**, or `.tmp/verify-TADHS16.log` does not end with
`exit 0` (a replaced machine), run the full `pnpm verify` as above into the same log and write
`Verify: exit 0`. If you changed nothing: `Verify: not run, nothing changed`. The golden JSON never changes.
List each changed file under `packages/*/test/contract/` or `docs/contracts/` by full path.

## Done when

- `pnpm test packages/server/test/advertising packages/server/test/connectors packages/server-admin/test/advertising packages/server-admin/test/fleet packages/db/test/ads-pace.test.ts packages/db/test/ads-managers.test.ts tools/test/ads-manager-key.test.ts tools/test/ads-manager-sign-in.test.ts` passes, `leak.test.ts` in it
- `pnpm test packages/server/test/isolation/advertising-transport.test.ts` passes; `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` exit 0
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; `Verify: exit 0` in the report

## For the reviewer: the whole track

Read the whole track, not only this step:
`git diff $(git log -1 --format=%H --grep='^autobuild: plan for erp-final-TADH') HEAD -- . ':!autobuild'`. Go through the
list of design 10.1 above point by point and write one line per point with the file and test that proves it. Then:
does any existing connector, workflow or script reach the door or the larger body; can a new manager credential be
lost or an old one win; does a safety pause get through a stopped platform; does a missing variable stop an app; is any fixture without its page and date.

## Out of scope

- New features, taste, renames.
