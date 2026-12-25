# TADHS16: review

Verify: not run, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; the eight paths of "Done when" with `pnpm test`; `pnpm test packages/server/test/isolation/advertising-transport.test.ts`; `pnpm kpi:k1 --gate`; `pnpm kpi:k2 --gate`; `pnpm test packages/server/`

All exit 0: 1,795 tests in the eight paths, 90 in the isolation file, K1 0 failed of 2,668 cases, 9,747 passed and 30 skipped in `packages/server/`.
The builder's `.tmp/verify-TADHS16.log` ends with `exit 0`; `packages/egress`, `packages/db` and `packages/config` were not changed here, so the full run was not repeated.

## Found and fixed

"The doors work on a copy" (builder's finding, medium) was closed only in part. Each case below was shown by a test that failed before
the fix. All need a mistake in our own calling code; nothing a tenant types reaches them, and nothing calls the door yet.

1. **Medium. The bytes of a body were not copied when they are a `Buffer`.** `copyOf` used `slice()`, which for a `Buffer` is a view of the same
   memory. Overwritten after the last check, B's `AccountId` arrived at the platform in A's request. Now `new Uint8Array(body)` (`request.ts`).
2. **Medium. `accountOf` was handed the very copy that is sent**, at both doors. A function that keeps and changes it changed a checked request:
   at `sendManager` a `bc/transfer` checked for A's account arrived with B's. It gets a copy of its own now (`index.ts`, `managed.ts`).
3. **Low. `owned` was handed the very list its answer is held against.** An `owned` that adds to the list made an unlisted object pass. It gets a copy (`index.ts`).
4. **Low. Meta: ids under members whose names do not say so.** `tracking_specs[].fb_pixel`, `targeting.custom_audiences` with bare ids,
   `connections`, `page`, `post`, `leadgen` and the like were neither compared nor refused, although `reach.ts` says that whatever stands beside a managed
   account must be vouched for. They count as objects now (`accounts.ts`). No fixture of Meta's wire sends one, and all its fixtures still pass.

Tests: `iso` = `packages/server/test/isolation/advertising-transport.test.ts`, "a request that changes after it was checked" (four new groups, 23 cases);
`packages/server/test/advertising/transport/reach.test.ts`, "an object under a member whose name does not say that it holds an id".
Two lines in `docs/DECISIONS.md`. `autobuild/kpi.json` was written by the KPI runs.

## Existing tests the step changed

No assertion was loosened.

- `send-wire`: expects the second question of the stop, an exact list as before.
- `managed`: one more kind of request must be refused (the identities of our Business Center); all others must still equal the connected answer.
- `reach`: the Meta fixture test became one for every platform, still with more than 50 for Meta. The exclusions added (`manager.`, `leadHook/`) match no folder with a build fixture of Meta, so its set is the same.
  For the other four platforms it finds no fixtures today and proves nothing yet; the builder says so.
- `request`: two samples got a content type or lost their body, because a body without one is now refused; the expected results are the same.
- `support.ts`: the marked values got a shared part and stay random.

## The list of design 10.1, over the whole track

Paths are below `packages/server/test/` unless they start otherwise; `transport/` is `advertising/transport/`.

- **No input chooses the platform's account id:** it comes from the row that `load` gives. `iso` "B's ids in the row, the request and the objects of A".
- **`accountOf` and a swapped id, every platform:** the request is read again beside it. `iso` the same and "B's account in every odd spelling"; `transport/accounts.test.ts`.
- **Only an object id:** refused without `objects`, or when `owned` does not say `true`. `transport/send-wire.test.ts`, `transport/accounts.test.ts`, `iso`.
- **Sign-in state, session and one-time rules unchanged:** `connectors/oauth-golden.test.ts` (golden file not touched); `connectors/oauth-dialects.test.ts` "the finish twice at once", "a finish by another member".
- **`auth_code` for no other connector:** `connectors/oauth-dialects.test.ts` "auth_code %s is ignored by both hops".
- **No token in an error, log or answer:** `transport/leak.test.ts`. I read how it searches: each kind of sink is shown to be live. F-38 (low, accepted) is described correctly and its reason holds.
- **Hosts from code only:** `transport/platforms.test.ts` (frozen table), `transport/request.test.ts` "the address".
- **The larger body out of reach of connectors:** `connectors/body-limit.test.ts`; in the server's sources only `connected.ts` of the transport sets `maxRequestBytes`.

The brief's further questions:

- **Does an existing connector, workflow or script reach the door?** No: `transport/importers.test.ts`.
- **Can a new manager credential be lost, or an old one win?** No: setting one clears the lease, and every store asks for the lease id. `transport/managers.test.ts` "of an old credential is dropped when a new one was set before it was stored";
  `packages/server-admin/test/advertising/managers.test.ts` "clears everything of the credential it replaces and ends a running lease".
- **Does a request get through a stopped platform?** No request to an advertising API: `iso` "a platform that staff stop while a request is on its way".
  Two calls to a platform's *token* address do not ask the stop: a refresh already under way (in DECISIONS) and the job `ads-managers`, which opens, checks and renews our credential.
  I left this: after a leak staff must be able to put in and check a new credential while the platform is stopped. TADS should know it.
- **Does a missing variable stop an app?** No: `transport/platforms.test.ts` "platformAvailable", `transport/managers.test.ts` "without a key or an app". Only a *set* `ADS_MANAGER_PRIVATE_KEY` stops the admin app, on purpose.
- **A fixture without page and date?** The track's one vendor fixture, `connectors/fixtures/tiktok-token.json`, has both for each entry, and `connectors/oauth-tiktok.test.ts` checks it.

Also read: `ads_hold_get` in 4100 answers the same as before (no row, one row, both). Cleaning an 8 MB answer of six values of 12,000 characters took about 0.5 s on this machine.
The track changed no frozen contract file, and nothing was copied from elsewhere in this step.
