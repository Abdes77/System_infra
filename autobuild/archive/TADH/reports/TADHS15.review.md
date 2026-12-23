# TADHS15: review

Five problems fixed: the three points the builder left open, and two found beside them.

Verify: not run, `pnpm test packages/server`; `pnpm test packages/server/test/advertising/transport packages/server/test/connectors/oauth-golden.test.ts`; `node tools/verify.mjs --only typecheck`; `--only lint`; `--only check`

- `packages/egress`, `packages/db` and `packages/config` are untouched, and the builder's `.tmp/verify-TADHS15.log` ends with `exit 0`.
- `packages/server`: 645 files and 10,759 tests passed, 22 files and 37 tests skipped (none by this step or review). After that run only
  the comment at the top of `reach.ts` and one line of `docs/DECISIONS.md` changed.
- "Done when", run again on the final files: 16 test files, 939 tests passed; typecheck, lint and check exit 0. The test files of the
  folder were also typechecked with a temporary config (removed), without an error.
- Four faults put into the sources one at a time (no look at the reach, the held refresh token not cleaned, the replaced one not
  cleaned, the credential not compared) each turned tests red, and were taken back.

## Found and fixed

1. **High: a request with our manager's credential could name only its own account and still return other tenants' accounts.** Real, on
   all five platforms. The account check compares ids, and these requests name no foreign one:
   - Meta: `/act_<own>?fields=business{owned_ad_accounts}`.
   - Microsoft: `CustomersInfo/Query` with the own account in the header.
   - TikTok: `/report/integrated/get/` with the own `advertiser_id`, our `bc_id` and `report_type=BC`.
   - LinkedIn: `/rest/adAccountUsers?q=authenticatedUser` with the own account beside it.
   - Google: `FROM customer_client`. It lists others only when the row is itself a manager account below ours.

   New `packages/server/src/advertising/transport/reach.ts`, called in `index.ts` for managed rows, for `sendWire` and `sendWireAsPage`,
   before our manager's row is read. Refused is `wrong_account` with an alarm:

   | Platform | What a managed row may send |
   | --- | --- |
   | Meta | The wire's paths. `fields` with plain names only; `creative{...}` is the one that may be opened. No list of accounts, businesses, agencies or users, no `id` in the query |
   | Google | POST inside the customer, and `events:ingest`. No GAQL on `customer_client`, `customer_client_link`, `customer_manager_link` |
   | Microsoft | Customer Management: only `Account/Query` with the account in the body. Reports: `Submit` only with `Scope.AccountIds`, `Poll` only when the caller gave `objects`. Campaign service: as before |
   | TikTok | `/open_api/v1.3/` without `bc_id`, and nothing below `/bc/`, `/oauth2/`, `/user/` |
   | LinkedIn | The wire's paths, no projection or decoration |

   Every sample of `requests.ts` that the account check takes for an account below a manager passes, and so does every account request
   in the build fixtures of `packages/ads-wire-meta`. Connected accounts are not held to this: their own sign-in sees only what its
   owner may see.
2. **Medium: an answer was not cleaned of the manager's refresh token.** Closed. `managerAccess` adds the refresh tokens behind the token
   to a set its caller gives (`madeFrom`), the replaced one too when it was just refreshed. Its answer still holds the access token only.
3. **Low: an answer to a replaced credential marked the new one as verified.** Closed without a migration. `noteManagerVerified` gets the
   token that was used, compares it with the row's and writes under the lease, which a new credential ends. A test puts a new credential in
   between the comparison and the write: nothing is marked. After a `401` it is the token of the repeat that counts.
4. **Medium: a finished Microsoft report could be fetched by its id alone** with our credential, when the caller gave no `objects`: the header
   names the own account and the id was compared with nothing. Refused for managed rows (table above). The protected `accounts.test.ts`
   says the account check itself lets it pass, so the rule stands in `reach.ts`.
5. **Low: `copy_from.source_account_id` at Meta** (`/act_<own>/adimages`) named another account unseen. It now counts as an account, at every
   door.

## What remains exposed

- **TikTok, Google and Microsoft's campaign service are not lists of allowed paths.** Only the ways out named above are closed. What the
  platforms answer is from the specs and from memory; no vendor page was reachable. The reviews of those three wires must look for others.
- **TikTok `/identity/get/` with `identity_authorized_bc_id` = our Business Center** passes when `owned` vouches for that id. By the spec it
  lists what the advertiser may use; I could not confirm it. TADS must decide whether `owned` ever says yes to our own center.
- **An object of a foreign tenant beside the own account, without `objects`**, is still left to the platform at Google, TikTok and LinkedIn, as
  Q41.417 and the protected tests have it.
- **`sendManager` answers can name every tenant's account** (`owned_ad_accounts`, `customer_client`, the balance list). That is their purpose:
  TADM must pick out the tenant's own.
- **A refresh token replaced by an earlier refresh** is no longer stored, so a later answer cannot be cleaned of it. The same holds for
  connected accounts.

## Checked, nothing to change

- The origin of the row alone chooses the credential; both contradictions are refused before any credential is read. The parent rule per
  platform. Our manager as the row itself. No row, a failed one, a missing key, another manager put in between check and use.
- `sendManager`: the table, `accountOf`, the target (missing, foreign, not owned, throwing, not named), all 18 samples and their swapped forms.
- `sendWireAsPage`: `pageId`, every failure of the token read as `not_sent`, the Page's token in answers, logs, rows and files.
- `importers.test.ts` can fail, and refuses the new `reach.ts` from outside as it does the other inner files.
- No copied file, no new dependency, no stub. No frozen contract file changed, by the step or by this review.

## For later steps

- **A new path for managed accounts** at Meta, LinkedIn or Microsoft's Customer Management and reports must be added to `reach.ts`, else it is
  `wrong_account` with an alarm.
- **TADS** must pass `objects` for Microsoft's `Poll`.
- The builder's report is out of date in "Not closed here" (both points) and in the deviation on the refresh token.

Changed: `packages/server/src/advertising/transport/reach.ts` (new), `index.ts`, `managed.ts`, `managers.ts`, `connected.ts`, `accounts.ts`;
`packages/server/test/advertising/transport/reach.test.ts` (new), `managed.test.ts`, `managers.test.ts` (cases added, none loosened);
`docs/DECISIONS.md` (this step's line on the refresh token corrected, four lines added).
