# TADHS12 review: whose account, which request, which secrets

Verify: not run, `pnpm test packages/server/test/advertising/transport packages/server/test/connectors/oauth-golden.test.ts`; `pnpm test packages/server`; `node tools/verify.mjs --only typecheck`; `node tools/verify.mjs --only lint`; `node tools/verify.mjs --only check`

`packages/egress`, `packages/db` and `packages/config` were not changed, and `.tmp/verify-TADHS12.log`
(the builder's full run) ends with `exit 0`.

## The correction: the discovery door

Before, it took only a list of reads that name nothing. Now, as Q41.419 and TADHS14b's brief say:

- **GET**, whatever it names, without a body, below the API root the platform's wire uses.
- **POST** without a query, on four exact paths: Google `/v26/customers/<id>/googleAds:search`; Microsoft
  `User/Query`, `Account/Query`, and `Accounts/Search` with exactly one predicate, `UserId` equals a number.
- **Everything else is refused**: PUT, PATCH, DELETE, other POSTs, the override headers, LinkedIn's method
  header with a changing value, Meta's `method` and `batch` (these last three by `checkRequest`).
- **Every path of TADHS15's manager table is refused, whatever the method**, also with other letter case,
  encoding or slashes, but for these five overlaps:

| Overlap | Needed by | Manager call with the same path |
| --- | --- | --- |
| Google POST `customers/<id>/googleAds:search` | `listAccounts`, `getAccount` (TADG Q41.610) | `findAccounts` |
| Microsoft POST `Accounts/Search`, by `UserId` only | `listAccounts` (TADB Q41.808) | `findAccounts`, by name or customer: refused |
| LinkedIn GET `/rest/adAccounts` | `listAccounts` (TADL Q41.1010) | `findAccounts` |
| LinkedIn GET `/rest/adAccounts/<id>` | `getAccount` (TADL Q41.1010) | `closeAccount`, a POST: refused |
| LinkedIn GET `/rest/organizationAcls` | `listIdentities` (TADL Q41.1011) | `identityState` |

**Not an overlap:** TikTok's GET `/advertiser/balance/get/`. Its wire lists by it only with a
`ctx.managerId` (TADT Q41.909), and discovery has none. That one `listAccounts` sample is refused here;
every other sample of `listAccounts`, `listIdentities` and `getAccount` passes, on all five platforms
(the wires of Google and Microsoft have no `listIdentities`).

**Can one tenant reach another's data through it?** I found no way to change anything, and none to read
more than the tenant's own sign-in may see. This rests on the credential being the tenant's own
connection. Stricter than the instruction's text, because I saw a way round it:

- Another version of an API (`/v26.0/<business>/owned_ad_accounts` at Meta) would be a second way to a
  manager's path. So a GET must be below the wire's own root; download and upload hosts are out too.
- Meta's `?ids=` names a second path, so it is refused.
- A Page's token would come back in an answer that is cleaned of the connection's token only. So
  `access_token` in path or query is refused, and so is a list of Pages without `fields`. That Meta adds
  the token by default is from memory; no vendor page was reachable.

## Other problems found and fixed

1. **Medium: the tenant's door could read our TikTok Business Center.** `/bc/asset/get/?bc_id=<ours>` with
   the tenant's own `advertiser_id` beside it passed, and so did `/advertiser/balance/get` without its last
   slash. Under our manager the answers name every tenant's account. Every path below `/bc/` and
   `/advertiser/balance/`, in any spelling, now passes only for the row that is the Business Center.
2. **Medium: ids hidden in brackets were not seen.** `promoted_object[page_id]=<foreign>` in a query was
   read as `promoted_object`. A query member with brackets is now unreadable, at every door.
3. **Low: closing an account by another method.** The tenant's door refused LinkedIn's closing POST but took
   `DELETE /rest/adAccounts/<own>`. Where our manager changes something, no changing method passes now.
4. **Low: Meta's `/me?fields=adaccounts`** passed at the tenant's door although `/me/adaccounts` is
   refused. `/me` now passes only with the fields `id` and `name`.
5. **Low: a second credential.** `docs/research/advertising-sign-in.md` ("Method overrides") says to refuse
   a member `access_token` at Meta; it passed. `checkRequest` refuses it in query and body.
6. **Low: a query at Google.** No wire builds one, and Google's servers read system parameters there (the
   method among them, from memory, not confirmed). `checkRequest` refuses any.
7. **Low: the manager's door took `Accounts/Search` by `UserId`** and left the user's id to TADHS15. It is
   refused there now.

No door is wider than before but discovery's.

Changed: `packages/server/src/advertising/transport/accounts.ts`, `request.ts`;
`packages/server/test/advertising/transport/accounts.test.ts`, `request.test.ts`; `docs/DECISIONS.md`
(TADHS12's first two lines corrected, four review lines added). No file under `packages/*/test/contract/`
or `docs/contracts/` changed, nor `requests.ts`, `wire-types.ts` or the golden JSON.

**Tests turned round by the correction:** the ones that said discovery refuses everything that names an id.
"Every swapped form is refused" has one stated exception: 11 forms that put a second account beside a read
of discovery. They are listed by name, and the test also proves each is refused at the tenant's door.

## For later steps

- TADHS12's report is out of date in "One point needs a ruling", "The three doors" (Discovery), "Places
  where the ruling is stricter" 1 and 2, and "For TADHS15" on `Accounts/Search`.
- **TADHS14b:** `checkRequest`, then `checkAccount({ door: 'discovery', platform, request })`. Never use this
  door with a manager credential. A refusal is an answer with a `reason`; the brief wants a `TypeError`.
- **TADHS15:** `GET /<pageId>?fields=access_token` passes `checkRequest`; the tenant's door takes it with
  the Page in `objects`. The caller of `sendWire` must not be able to ask for it (TADF Q41.707).
- **TADS:** discovery builds with `ctx.managerId` null at TikTok. Microsoft's `findTargets` stays refused by
  `sendWire`, as the step report says.
- **Not checked by this module:** which `fields` a Meta request asks for. `/act_<own>?fields=business{owned_ad_accounts}`
  names no foreign id, and for a managed account could list our business's accounts. Fields are constants of
  the wire; the review of the Meta binding should hold that none names such a list.

## Results after the change

- "Done when" 1: 8 files, 404 tests passed.
- `pnpm test packages/server`: 636 files passed, 22 skipped; 10,219 tests passed, 37 skipped; exit 0.
- typecheck, lint, check: exit 0 each. The two changed test files were also typechecked with a temporary
  config (exit 0), since removed.

## Checked, no change needed

- `requests.ts` against the five wire specs: the 210 samples agree on operations, methods, paths, member
  names and `accountOf`. The shapes left out are those TADHS12a names, each because its spec leaves the
  shape open. No vendor page was reachable.
- `secrets.ts`: the proof (RFC 4231 vector), environment read at use, fixed error texts, the forms, cookies;
  the app secret is only in `all`, never in `gate`.
- `checkRequest`: host table, address form, placeholders, sizes, repeated headers. The three modules import
  no database, `egress()` or clock. No copied file, dependency or secret.
