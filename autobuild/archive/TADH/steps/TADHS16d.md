# TADHS16d · What an account under our manager may ask besides

## Outcome

An account under our manager can advertise at TikTok, LinkedIn and Microsoft with the bindings' specs, and still cannot see or
change anything of another tenant. Only managed rows are concerned (`reach.ts`), and one role of one TikTok member. Asked for by
chain E's chain session on 23 December 2026, 00:28 UTC, after the second look at the binding specs.

**Each entry below is judged by itself.** It is built only when its request is exact (path, method, members named by the binding's
spec, a fixture or the vendor's page) and you hold it safe, with its attack tests. Else it is left, and the report says `left to
<track>, because <reason>`. Leaving one is a right answer; widening one to make it pass is not.

## Read

- packages/server/src/advertising/transport/reach.ts, accounts.ts, index.ts, discovery.ts, and their tests;
  autobuild/reports/TADHS15.review.md and TADHS16.md with its review (what the managed door must hold, and why)
- `git fetch origin claude/specs-bindings`, then `git show origin/claude/specs-bindings:autobuild/specs/<track>/SPEC.md` (read
  only; head f985cb64d or later): the door's entries with their attack cases are TADB2 Q41.1558, TADT2 Q41.1579 (and 1578) and
  TADL2 Q41.1586. They are asks, not orders: where one is wider than "The contract" below, the contract holds
- docs/design/part-41.md, A16 and 10.1; autobuild/SPEC.md Q41.417, Q41.420

## Owns

- packages/server/src/advertising/transport/{reach,accounts,index,discovery}.ts and the tests of the transport in
  packages/server/test/advertising/transport/; requests.ts there: samples are **added**, none is changed or removed
- packages/server/test/isolation/advertising-transport.test.ts: cases are added
- docs/DECISIONS.md: one line per choice, `- TADHS16d: <choice and why>`, at the end of the section `## Final build, track TADH`;
  older lines are not touched

## Do not change

- packages/server/src/connectors/**; platforms.ts; wire-types.ts; every migration; packages/ads*.
- oauth-golden.json, oauth-golden.test.ts and body-limit.test.ts in packages/server/test/connectors/, and
  packages/egress/test/body-limit.test.ts (TADHS02): the specification of "nothing changed".
- `inbox/**`, `routes/inbox-*.ts` and `billing/` of packages/server/src, `templates/crm/**`, `tools/checks/no-crm-code.mjs`.
- An existing assertion that something is refused, except the ones entry 1 replaces by a narrower rule; name each in the report.

## The contract

1. **TikTok, the ad under a linked TikTok account.** `identity_authorized_bc_id` gets the role `manager`: it must equal the row's
   `parentExternalId`, at every door. For a managed row it may stand **only** in the JSON body of exactly
   `POST /open_api/v1.3/smart_plus/ad/create/`, and only when the caller gave `objects` and the ad's `identity_id` is among them
   and owned. On every other path and in every query a managed row that names our Business Center stays refused.
   The TikTok wire writes the member once per video, so the same Business Center may stand several times in that one body, each
   equal to the row's parent; one that differs refuses the whole request.
   `/open_api/v1.3/identity/get/` that names **our own manager's** Business Center is refused everywhere but in `sendManager`,
   because its answer names the TikTok accounts of every tenant: for a managed row, for a connected row whatever its parent, and
   in `sendDiscovery`. Today `checkTenant` compares it only with the row's own parent and `checkDiscovery` compares no id (read at
   783d0a829; verify). Our manager's id comes from its row (`managerOf`), read by the door, never from the caller; when it cannot
   be read, a request that names any Business Center there is refused only if that does not stop a connected tenant from
   listing its own identities, else say what you chose. One attack test per door. **Both halves or neither**: if the list cannot be kept
   refused with the new role, leave the entry.
   Attacks: our Business Center in the query of the create call; two different ones in one body (and the same one per video passes); the create call without `objects`; with
   another tenant's `identity_id`; the member at another depth; the list for a connected account whose `parentExternalId` is our
   Business Center.
2. **LinkedIn, the state of a picture.** For a managed row GET `/rest/images/<urn of one image>`, plain or percent-encoded once,
   only when the caller gave `objects` with that image. No other method, no `?ids=`, no second URN, no URN of another kind.
   `organizationsLookup` stays refused.
3. **Microsoft, the insertion orders** (host `clientcenter.`, money of an account). Only if TADB2's spec or the vendor's page
   gives the members exactly: `POST /CustomerBilling/v13/InsertionOrders/Search` only with exactly one predicate, `AccountId`
   `Equals` the row's account; `POST /CustomerBilling/v13/InsertionOrder` only with the row's `AccountId` **inside** `InsertionOrder` (one at
   the top of the body does not count); `PUT` of
   the same path so too, and only when the order's `Id` is among the caller's `objects`. "Objects must be given" holds for the
   `PUT` at the tenant's door as well. Attacks: no predicate, two, another field or operator, a missing or a foreign `AccountId`,
   a second order in the body, `PUT` without `objects`.
4. **One table to copy.** A test runs `checkAccount` and `staysInAccount` over the samples of requests.ts, per platform, with what
   each must answer for a connected and for a managed row. The report names the file under `For the chain session:`; the bindings
   copy it.

Report, `For the chain session:`: each entry with `built` or `left to <track>, because`; how the list of identities stands at each
door; and for TADM: what its planned row
`GET /open_api/v1.3/identity/get/` in the manager's table must not break (`isManagerOnly`, `DISCOVERY_SHARED` and
`checkDiscovery` in accounts.ts: a connected tenant must still list its own identities), with file and line.

**Not built here:** the host `adinsight.api.bingads.microsoft.com`; a row for `/identity/get/` in the manager's table.

## Verify on this machine

`pg_ctlcluster 16 main start` first. The gate does not run `pnpm verify` (about 20 minutes on these 4
CPUs, over its 1,000 s limit; `autobuild/CHAIN_C.md`, difference 8). **You run it once, in full, when your
work is complete**, as a background command with a timeout of 3,600,000 ms:
`mkdir -p .tmp; pnpm verify > .tmp/verify-TADHS16d.log 2>&1; echo "exit $?" >> .tmp/verify-TADHS16d.log`.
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
`Verify: not run, <the commands you ran>` into `autobuild/reports/TADHS16d.review.md`. **If you changed
`packages/egress`, `packages/db` or `packages/config`**, or `.tmp/verify-TADHS16d.log` does not end with
`exit 0` (a replaced machine), run the full `pnpm verify` as above into the same log and write
`Verify: exit 0`. If you changed nothing: `Verify: not run, nothing changed`. The golden JSON never changes.
List each changed file under `packages/*/test/contract/` or `docs/contracts/` by full path.

## Done when

- `pnpm test packages/server/test/advertising/transport packages/server/test/connectors/oauth-golden.test.ts packages/server/test/isolation/advertising-transport.test.ts` passes
- `pnpm kpi:k1 --gate` exits 0
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; `Verify: exit 0` in the report

## Out of scope

- Bindings, wires, documents (TADHS18).
