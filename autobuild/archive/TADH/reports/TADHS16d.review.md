# TADHS16d: review

One problem found and repaired.

Verify: not run, `pnpm test` for the transport, the golden file and the isolation test; `pnpm kpi:k1 --gate`; `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; `pnpm test packages/server/`

`.tmp/verify-TADHS16d.log`, the builder's full run, ends with `exit 0`. It ran before my change, which is in `packages/server` only.

## Found and repaired

**A Business Center written as an object, or as the text of one, passed for a managed row (low to medium).** The brief wants every `identity_authorized_bc_id` in the ad's body equal to the row's parent. The account check compares ids only. `{"x":"88888"}` as an object, or the same as a text, gives it no id, so nothing was compared, and `reach.ts` let the ad out with our credential. The same held for such an object in `ad_configuration`. I know of no reading in which TikTok takes this for a center, and no wire writes it; the harm would need both. The builder had closed the same gap for `identity_id`.

- `packages/server/src/advertising/transport/reach.ts`: only a center in plain text is taken out as compared (`isPlainId`, now used for both ids). A body in which the member still stands after that is refused, at every TikTok path of a managed row.
- `packages/server/test/advertising/transport/reach.test.ts`: six cases added to "is refused when the center stands anywhere but beside that account in the body". The first run failed on the center as a text, before the repair. My own probe showed that the center as an object passed too.

## What I checked

- **Entry 1, the ad.** Other center, two centers, the query, no `objects`, another tenant's identity, another depth: all refused, with tests that send through the real door. `create-ad.ts` of the wire writes the member exactly where the door allows it.
- **Entry 1, the list.** Both doors of a tenant ask for our center before the check. The query is read a second time as it stands, so an encoded, padded or listed center is refused. The row is read directly instead of through `managerOf`; that is right, because `managerOf` is null while our credential is refused. The manager's door still has no row for the list.
- **Entry 2.** One URN of an image, GET, no query, no body, vouched for. `organizationsLookup` stays refused.
- **Entry 3.** Held against the member table of TADB2 Q41.1558: the same members, nothing more. An account at the top of the body does not count. `PUT` needs `objects` at the tenant's door too.
- **Entry 4.** `door.test.ts` compares every sample of all five platforms with a written answer, so a new sample without a line fails.
- **`DELETE` of an own LinkedIn ad account.** I ran 25 paths at two hosts, each with and without `objects`, through the account check, and through the second look for a managed row. They included trailing signs, encodings, `;`, a URN, `?ids=`, letter case and dot segments. Only addresses of one draft passed. For a connected account a draft's address also passes with a query; for a managed row it does not.
- **Changed assertions.** I read the ones the builder names. Each follows from the center being held against the row; none was loosened beyond that. No sample was changed or removed. No file under `packages/*/test/contract/` or `docs/contracts/`, no migration and no golden file changed.

## Left as it is

- A `POST` to `/rest/adAccounts/<own>/%20` that sets the account's status passes for a connected account, as the builder's report says. I read this in the code and did not run it. It is the tenant's own account with its own sign-in, and the request to the builder was about `DELETE`. A managed row is refused.
- I did not repeat the builder's 12 trials with broken source, nor look for the cause of the one failed test in its first full run (`packages/server-admin/test/plans/billing-policies.test.ts`).

## Commands I ran, after the repair

- `pnpm test packages/server/test/advertising/transport packages/server/test/connectors/oauth-golden.test.ts packages/server/test/isolation/advertising-transport.test.ts`: 19 files, 1276 tests passed.
- `pnpm kpi:k1 --gate`: exit 0, `K1: 0 leaks (2673 cases, 0 failed; ...)`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `pnpm test packages/server/`: exit 0; 537 files and 9840 tests passed, 20 files and 30 tests skipped.
