# TADHS16c · What the bindings need from the door

## Outcome

Four small changes the binding specs of part 41 need, asked for and confirmed by chain E's chain session on 23 December 2026,
00:22 UTC. The door lets nothing through that it refused before, but for one header pair of LinkedIn and its exact paths.

## Read

- packages/server/src/advertising/transport/pacing.ts, connected.ts, index.ts, request.ts, accounts.ts, reach.ts; their tests
- `git show origin/claude/specs-bindings:autobuild/specs/TADG2/SPEC.md`, Q41.1539; the same for TADL2, Q41.1596 and the row
  `deleteDraft`, `drafts.ts`; TADT2, Q41.1579 point 2 only (`git fetch origin claude/specs-bindings` first; read only)
- autobuild/SPEC.md Q41.417, Q41.418, Q41.422

## Owns

- packages/server/src/advertising/transport/{pacing,connected,index,request,accounts,reach}.ts and the tests of these files in
  packages/server/test/advertising/transport/; requests.ts there: samples are **added**, none is changed or removed
- docs/DECISIONS.md: one line per choice, `- TADHS16c: <choice and why>`, at the end of the section `## Final build, track TADH`;
  older lines are not touched

## Do not change

- packages/server/src/connectors/**; platforms.ts; wire-types.ts; every migration; packages/ads*.
- oauth-golden.json, oauth-golden.test.ts and body-limit.test.ts in packages/server/test/connectors/, and
  packages/egress/test/body-limit.test.ts (TADHS02): the specification of "nothing changed".
- `inbox/**`, `routes/inbox-*.ts` and `billing/` of packages/server/src, `templates/crm/**`, `tools/checks/no-crm-code.mjs`.
- An existing assertion. A test that must change because the reserve lowers a number is changed only in that number, and named
  in the report with the reason.

## The contract

1. **Google's results have a pace key of their own.** One function `paceKeyOf(platform, accountId, url)`: for the host
   `datamanager.googleapis.com` it is `<account>@datamanager`, else the account as today. It is used where the call is built, so
   `takeSlot` and `noteAnswer` agree, and in `noteRate`, which gets the optional member `host`. The app's own window stays common.
   Tests: `sendResults` answers 429 with `retry-after: 3600`: a pause of the same account goes at once, the next `sendResults`
   answers `paced`; a stop of the account itself does not come from the results' key and the other way round; a host written in
   another case or with a dot at its end does not reach a third key.
2. **LinkedIn's `DELETE`.** `DELETE: 'DELETE'` joins `RESTLI_METHODS`; a test runs over every pair of header value and method and
   lets only the five through. `DELETE` of the ad account itself stays refused at every door. For managed rows `reach.ts` takes
   exactly the paths TADL2 names for `deleteDraft` (its three kinds, below the row's own account, one id each), and nothing else
   with `DELETE`; a creative's URN in every encoding; a second id; a batch (`?ids=`): refused.
3. **TikTok: `call_to_action_id` is an object**, wherever the samples carry it (`ad_configuration` too): beside the own account a
   foreign one is refused when `objects` is given, and it is refused on a managed row without `objects` if `reach.ts` treats
   objects so. A sample with its swapped forms in requests.ts. **`identity_authorized_bc_id` stays what it is**, and
   `/identity/get/` with our Business Center stays refused at the tenant's door: a test holds that.
4. **A reserve for pauses.** `takeSlot` gives a normal call at most the platform's rate less a reserve of a fifth of it (rounded
   down, at least 1), a `safety` call the full rate; no migration. A tenant's share stays a fifth. A cost above what a normal
   call can ever get is a `TypeError`, as a cost above the rate is today, never an endless `paced`. Tests: with normal calls of
   many tenants filling the window a `safety` call still goes in the same second, on every platform; normal calls together never
   pass rate minus reserve; `safety` calls alone never pass the rate.

**Not built here, by the chain session's word:** the host `adinsight.api.bingads.microsoft.com` (TADB2's spec names the paths but
says that the form of the body is not confirmed: it is TADB2's ask after this track is in `main`); any split of ids at `~`; the
second word of TikTok; `/identity/get/` through `sendManager`. Say so in the report under
`For the chain session:`, and there also whether the reserve stands as a fifth on every platform, with the numbers (the bindings'
capacity rests on it).

## Verify on this machine

`pg_ctlcluster 16 main start` first. The gate does not run `pnpm verify` (about 20 minutes on these 4
CPUs, over its 1,000 s limit; `autobuild/CHAIN_C.md`, difference 8). **You run it once, in full, when your
work is complete**, as a background command with a timeout of 3,600,000 ms:
`mkdir -p .tmp; pnpm verify > .tmp/verify-TADHS16c.log 2>&1; echo "exit $?" >> .tmp/verify-TADHS16c.log`.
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
`Verify: not run, <the commands you ran>` into `autobuild/reports/TADHS16c.review.md`. **If you changed
`packages/egress`, `packages/db` or `packages/config`**, or `.tmp/verify-TADHS16c.log` does not end with
`exit 0` (a replaced machine), run the full `pnpm verify` as above into the same log and write
`Verify: exit 0`. If you changed nothing: `Verify: not run, nothing changed`. The golden JSON never changes.
List each changed file under `packages/*/test/contract/` or `docs/contracts/` by full path.

## Done when

- `pnpm test packages/server/test/advertising/transport packages/server/test/connectors/oauth-golden.test.ts packages/server/test/isolation/advertising-transport.test.ts` passes
- `pnpm kpi:k1 --gate` exits 0
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; `Verify: exit 0` in the report

## Out of scope

- Bindings, wires, documents (TADHS18).
