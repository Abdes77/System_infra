# TADHS13 · Pacing, stops and the alarm rule

## Outcome

Before each call one function says "go", "wait" or "not now", for our whole app, one tenant and one account, over
all processes; after each answer one function records a stop or clears it. Staff get a critical alert when a request was
refused as another tenant's.

## Read

- packages/db/migrations/platform/4100_ads_pace.sql (comments) and the typed methods `ads_pace_take`,
  `ads_hold_get`, `ads_hold_put`, `ads_hold_clear` in packages/db/src/contract.ts
- packages/server/src/advertising/transport/platforms.ts, wire-types.ts
- packages/server/src/adapters/egress.ts, `setEgressForTests` (the form of a test seam)
- docs/research/advertising-sign-in.md, "Meta" (`X-Business-Use-Case-Usage`)
- docs/HOWTO.md, "Write a test that runs beside the whole suite" and "Add an alert rule"
- packages/server-admin/src/fleet/alert-rules.ts lines 95 to 150 and 270 to 285;
  packages/server-admin/test/fleet/alert-rules.test.ts lines 160 to 215; autobuild/SPEC.md Q41.409, lines 233 to 238 (the table and function exist)

## Owns

- packages/server/src/advertising/transport/pacing.ts, packages/server/test/advertising/transport/pacing.test.ts (new)
- packages/server-admin/src/fleet/ads-rules.ts, packages/server-admin/test/fleet/ads-rules.test.ts (new); one import and one
  entry at the end of `FLEET_RULES` in alert-rules.ts; src/fleet/locales/en.json; the pinned list in alert-rules.test.ts
- docs/DECISIONS.md: one line per choice, `- TADHS13: <choice and why>`, at the very end under `## Final build, track TADH`
  (add the heading if missing); older lines are not touched

## Do not change

- Migration 4100 and its functions.
- oauth-golden.json, oauth-golden.test.ts and body-limit.test.ts in packages/server/test/connectors/, and
  packages/egress/test/body-limit.test.ts (TADHS02): the specification of "nothing changed".
- `connectors/registry.ts`, `connectors/call.ts`, `inbox/**`, `routes/inbox-*.ts` and `billing/` of packages/server/src,
  `templates/crm/**`, `tools/checks/no-crm-code.mjs`, `packages/ads*` (other tracks work there).

## The contract (autobuild/SPEC.md, word for word)

**Q41.422 Pacing and stops.** `transport/pacing.ts`. Requests a second for our whole app: TikTok
8, Google 8, Microsoft 5, LinkedIn 5, Meta 20. One tenant: a fifth, rounded down, at least 1.
Windows are one second. `cost` is an integer from 1 to the platform's maximum. A tenant with
nothing used in the window may take a cost above its share, so TikTok's ad creation is `cost: 2`
(4 a second) and still possible. `priority: 'safety'` skips the tenant's share only. Meta: a
change of one object also takes the bucket `object:<id>`, 1 in 30 seconds. `sendWire` waits for a
slot up to 2 seconds in all, then answers `paced` with `retryAfterMs`. Stops, per platform and
account: HTTP `429`, or `noteRate`; for `retryAfterMs` (`retry-after` in seconds or as a date),
else 60 seconds, doubled each time to 30 minutes. For `safety` our own doubling counts at most 60
seconds; a wait the platform named is kept. Meta's `X-Business-Use-Case-Usage` above 80 % holds
that account for 60 seconds, or for the time the header names. A stopped account never stops
another one.

`noteRate` (Q41.415): "A wire's `parse` found class 'rate' in the body of an answer: stop that account."
`noteRate(input: { platform: AdsPlatform; accountId: string | null; retryAfterMs: number | null }): Promise<void>`;
"`accountId` of `noteRate` is the platform's id, as in the request; null stops the whole platform."

Settled here:

- `pacing.ts` exports `takeSlot(...)`, `noteAnswer(...)` (status and headers of an answer), `noteRate`; the clock, the
  sleep and the four database functions are options with defaults, so the tests use a fixed clock and wait for
  nothing.
- Order: hold, then the app's bucket with the tenant's share, then Meta's `object:<id>` bucket. The object's
  bucket comes last: a slot of the app that is wasted costs a fraction of a second, an object slot 30 seconds. A
  wait longer than what is left of the 2 seconds answers `paced` at once.
- The 30-second windows are fixed ones, so two changes of one object can stand closer together across a border;
  Meta then answers `rate` and the stop holds. One DECISIONS line.
- `retry-after` as a date is measured against the clock option; a past, unreadable or negative value counts as
  none; the longest wait taken is 24 hours. `takeSlot` returns the streaks it read (`ads_hold_get` answers them also after
  a stop has ended); **`noteAnswer` calls `ads_hold_clear` when a streak read before the call was above 0** and the answer
  is no `rate`, so a normal call costs no extra write.
- **What "a change of one object" is**: Meta, method not GET, path exactly `/v27.0/<digits>`, no further segment.
  `pacing.ts` exports `changedObject(platform, request)`; results (`/<id>/events`) and forms (`/<id>/leadgen_forms`) take no
  such bucket.
- `X-Business-Use-Case-Usage` is JSON per business id; the largest of its percentages counts; an unreadable header
  is ignored. `estimated_time_to_regain_access` is in minutes.
- Test files share the tables and run side by side: `setPaceScopeForTests(scope | null)`, only while
  `APP_ENV=test`, puts a prefix before bucket and account and passes `<scope>*` as the platform-wide
  account, for `noteRate` with null too. Every later test file that sends uses its own scope.
- The rule `ads_wrong_account`: critical, subject the tenant, every 300 s; key `ads_wrong_account:<tenant id>:<platform>`;
  params `tenantId` (`uuid`), `platform` (the closed list), `count` (`count`), the sum of today and yesterday (UTC), never a
  platform's account id. It respects `ctx.tenantIds`. The text says what to check first (the account's row, the log line).

Tests: every number of the table; share rounding; a cost above share first and second; `safety` against share, own
doubling and a named wait; cost 0, 1.5 and above the maximum (`TypeError`); waiting up to 2 seconds in all; a stopped
account beside a free one; `null` stops the platform of
this scope and no other scope; stop, end of the stop, an accepted answer, then a new `429` gives 60 s; an events POST beside a
change of the same object; the rule at 0 and 1, yesterday, two days ago, resolved; both forms of `retry-after`; one run against the real database.

## Verify on this machine

`pg_ctlcluster 16 main start` first. The gate does not run `pnpm verify` (about 20 minutes on these 4
CPUs, over its 1,000 s limit; `autobuild/CHAIN_C.md`, difference 8). **You run it once, in full, when your
work is complete**, as a background command with a timeout of 3,600,000 ms:
`mkdir -p .tmp; pnpm verify > .tmp/verify-TADHS13.log 2>&1; echo "exit $?" >> .tmp/verify-TADHS13.log`.
Wait with foreground commands under ten minutes until the log's last line starts with `exit`. Only when it
is `exit 0`, write the line `Verify: exit 0` (alone on its line) into your report; the gate reads both.
A failing test this step can have caused is repaired in the code. One in a file this step cannot
touch, which passes when run alone, is named in the report and the full run is repeated.
Known cause: `packages/server/test/limits/import-start.test.ts` fails on a fresh `erp_test` (the plan row
`records.csv` is missing). After a rebuild run `pnpm test tools/seed/platform.test.ts` once before any other test; when that file fails
for this reason, seed and repeat the run. No limit raised, no test loosened, no skip, no retry. Leave no
process of yours running.

**For the reviewer** (a fresh agent, Opus at high). Read the step's diff against this brief. If you changed something, run
every command of "Done when" and `pnpm test` for the packages you touched, and write
`Verify: not run, <the commands you ran>` into `autobuild/reports/TADHS13.review.md`. **If you changed
`packages/egress`, `packages/db` or `packages/config`**, or `.tmp/verify-TADHS13.log` does not end with
`exit 0` (a replaced machine), run the full `pnpm verify` as above into the same log and write
`Verify: exit 0`. If you changed nothing: `Verify: not run, nothing changed`. The golden JSON never changes.
List each changed file under `packages/*/test/contract/` or `docs/contracts/` by full path.

## Done when

- `pnpm test packages/server/test/advertising/transport packages/server-admin/test/fleet packages/server/test/connectors/oauth-golden.test.ts` passes
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; `Verify: exit 0` in the report

## Out of scope

- Calling it from `sendWire` (TADHS14a); TikTok's cost of 2 is passed by TADT2.
