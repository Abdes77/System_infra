# TADHS16e · A pause leaves at every billing stage

## Outcome

A request that can only reduce spending leaves the door whatever the workspace's plan or billing stage is: unpaid, read-only,
locked, closing, advertising no longer in the plan. Everything that can raise spending keeps the feature check. Decision of chain
E's chain session, 23 December 2026, 02:45 UTC, on a finding of TADHS16; it goes before the sentence of autobuild/SPEC.md that
asks the features of every request.

## Read

- packages/server/src/advertising/transport/index.ts (`closedFor` and the order of the lines), connected.ts, managed.ts, reach.ts,
  request.ts (how a body is read), accounts.ts; their tests; autobuild/reports/TADHS16.md, "Closed or unpaid workspace"
- autobuild/SPEC.md Q41.416, Q41.408 and the features of a connected and of a managed account
- how `setStatus` and removal look on the wire, per platform: packages/ads-wire-meta, -tiktok, -linkedin; for Google and Microsoft
  packages/ads-wire-* if there, else `git show origin/claude/final-build-tadg:...` and `...-tadb:...` (`git fetch` first; read
  only); the samples in packages/server/test/advertising/transport/requests.ts
- how a billing policy takes feature keys away (`readonly_features` in packages/server)

## Owns

- packages/server/src/advertising/transport/reduces.ts (new), index.ts, and connected.ts or managed.ts where the feature check is
  asked again; packages/server/test/advertising/transport/reduces.test.ts (new) and added cases in send-wire.test.ts,
  managed.test.ts, requests.ts
- docs/DECISIONS.md: one line per choice, `- TADHS16e: <choice and why>`, at the end of the section `## Final build, track TADH`;
  older lines are not touched

## Do not change

- packages/server/src/connectors/**, billing/**; wire-types.ts; every migration; packages/ads*; reach.ts and accounts.ts.
- oauth-golden.json, oauth-golden.test.ts and body-limit.test.ts in packages/server/test/connectors/, and
  packages/egress/test/body-limit.test.ts (TADHS02): the specification of "nothing changed".
- An existing assertion, except one that says a pause is refused for a missing feature: name it in the report with the reason.

## The contract

- `onlyReduces(platform, request)`: pure, no option, no word of the caller; it reads the finished request alone. True only for an
  exact method, path and body of the list; anything else, unknown, unreadable or with one member more than the list knows, is
  false. The list per platform holds **what the request itself proves**: a status that ends or pauses serving (each platform's
  words), and a removal, for one or several objects, when **every** object and member of the body is of that kind.
- **A budget, a cap or a bid is not in the list**, because the request does not show the value it replaces: nobody can tell from
  it that it is lower. The chain session's decision names "a lower cap or budget" too. Only if the door can prove it by itself
  without a new read and without believing the caller may it be added; else the report says under `For the chain session:` that a
  stop pauses, and that lowering an amount keeps the feature check, with this reason.
- When true, `sendWire` and `sendWireAsPage` skip the **feature check only**. All else stays, in its order: the platform is
  available, the registered stop refuses everything (`registerPlatformStop`: "send nothing at all"), the account and object
  checks, reach.ts, the credential, pacing, the alarm. `sendManager` and `sendDiscovery` keep their feature check, unless a
  removal through the manager's table is the only way to end spending at a platform: then name it, do not build it.
- The door does not ask whether the tenant is closed today (TADHS16); that stays so. If the credential of a connected account
  cannot be opened or refreshed in such a stage, find where, and say so: do not work around it.
- Attacks, each with a test on every platform that has the form, for a workspace without the features: a status change to active;
  a pause with a raise in the same body (budget, cap, bid, end date, another object set active); a list with one object to
  pause and one to start; the status written twice, in another case, in the query and in the body with different values; a pause
  of another tenant's object (still refused); a pause while the platform is stopped (still refused); a creation with the status
  "paused" (it makes something new: refused). And: each plain pause and removal of requests.ts leaves at each of the five
  billing stages, built with the real billing states and not with a faked feature list.

Report, `For the chain session:`: the step id, the list per platform, what is not in it and why, and what TADS must do so that a
stop needs nothing but these requests.

## Verify on this machine

`pg_ctlcluster 16 main start` first. The gate does not run `pnpm verify` (about 20 minutes on these 4
CPUs, over its 1,000 s limit; `autobuild/CHAIN_C.md`, difference 8). **You run it once, in full, when your
work is complete**, as a background command with a timeout of 3,600,000 ms:
`mkdir -p .tmp; pnpm verify > .tmp/verify-TADHS16e.log 2>&1; echo "exit $?" >> .tmp/verify-TADHS16e.log`.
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
`Verify: not run, <the commands you ran>` into `autobuild/reports/TADHS16e.review.md`. **If you changed
`packages/egress`, `packages/db` or `packages/config`**, or `.tmp/verify-TADHS16e.log` does not end with
`exit 0` (a replaced machine), run the full `pnpm verify` as above into the same log and write
`Verify: exit 0`. If you changed nothing: `Verify: not run, nothing changed`. The golden JSON never changes.
List each changed file under `packages/*/test/contract/` or `docs/contracts/` by full path.

## Done when

- `pnpm test packages/server/test/advertising/transport packages/server/test/connectors/oauth-golden.test.ts packages/server/test/isolation/advertising-transport.test.ts` passes
- `pnpm kpi:k1 --gate` exits 0
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; `Verify: exit 0` in the report

## Out of scope

- Bindings, wires, documents (TADHS18).
