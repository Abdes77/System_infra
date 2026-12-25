STATUS: DONE

# TADGS03b · Fixtures of errors and reading

## Done when

1. The folders have a `build`, an `answer` and an `error` fixture (`errors` only `error-*`), each with page and date, and the cases of the brief.
   Counted with `ls`; `fixtures.test.ts` checks page and date of every file.

   | Folder | build | answer | error |
   | --- | --- | --- | --- |
   | `errors` | – | – | 76 |
   | `listAccounts` | 4 | 11 | 2 |
   | `getAccount` | 2 | 7 | 1 |
   | `findTargets` | 5 | 3 | 2 |
   | `listObjects` | 17 | 20 | 2 |
   | `getObject` | 6 | 11 | 1 |
   | `findByMarker` | 11 | 9 | 1 |

2. `pnpm test packages/ads-wire-google` passes, no unknown name: `Test Files 9 passed (9)`, `Tests 734 passed (734)`.
3. Shapes with `confirmed: false`: listed below.
4. `pnpm verify` ran to its end, twice; nothing changed between the runs or after them except this report.

Verify: exit 0 in 1594 s

- The first run ended with exit 1 after 1512 s. Two cases of `packages/server/test/isolation/print.test.ts` failed ("T10A case 8"):
  `print.render` timed out at 5,000 ms, and the next case, `print.outputs.cleanup`, saw a changed `tenant.outbox` of the other
  tenant. Run alone the file passed (17 of 17), and it passed in the second run. This step touches nothing it uses. The cause was
  not looked into; the second failure may come from the job still running after the timeout.
- Both runs took longer than the 1,000 to 1,400 s the brief calls normal. No limit was raised.
- `packages/server/test/limits/import-start.test.ts`, run alone before verify, passed (9 tests).

## Further check

A throwaway test (removed again) worked out the expected answers a second time from the bodies, with the tables of Q41.605, Q41.607,
Q41.610 to Q41.612 as I read them. It covered `listObjects`, `getObject`, `findByMarker` and all `error` fixtures but the refusal. It
found one mistake, now corrected: `several-waiting-time` had status 429, where an error without a row is `rate`, not `invalid`; it has
400 now. The same person wrote both, so this finds slips, not misreadings. The answers of `listAccounts`, `getAccount` and
`findTargets` were not worked out a second time.

## `confirmed: false`, and why

- `errors/`, 71 of 76. All with a `GoogleAdsFailure`: codes, texts and members are in the definition, but no page shows the failure
  inside `error.details` over REST, and the HTTP status I gave each code is a guess. The bodies with only `error.status`, the missing
  scope, the HTML 502, the empty 403 and the 302: no page shows them. Data Manager: the day limit, another 429, no violations, 401, 404, 409, 503
  and 302 are named or implied, not shown as JSON.
  Confirmed are the 401 of the troubleshooting page and four Data Manager bodies (one violation, several, the minute limit, `SERVICE_DISABLED`).
- The same envelope: `listAccounts/{answer-skipped-account,answer-skipped-account-last,answer-skipped-clients,error,error-account}`,
  `listObjects/{error,error-page-token}` and the `error.json` of `getAccount`, `getObject`, `findByMarker`, `findTargets`.
- No `results` when there are no rows (or an empty list left out): `listAccounts/{answer-none,answer-clients-none}`, `findTargets/answer-none`,
  `listObjects/{answer-campaign-none,answer-ad_group-none}`, `getObject/answer-none`, `findByMarker/answer-none`.
- Removed objects come back (research, OP7: from Google's samples only): `getObject/{answer-removed,answer-ad-ad_group-removed,answer-asset_group-campaign-removed}`,
  `findByMarker/{answer-removed,answer-ad_group-campaign-removed}`.
- `listObjects/answer-campaign-no-budget`: no page says when Google names no budget.
- `findTargets/answer-interest`: the shape is in the definition; that interests without Demand Gen are of no use is our reading (C6).

## For the next steps

Choices the code must follow; all are in the fixtures, the first five also in `docs/DECISIONS.md`.

- No vendor code: `error.status`, else `http_<status>` with an empty message. Topics stand in brackets after the message. `field` is
  written `mutate_operations[0].campaign_operation.create.name`.
- Message: tokens and control characters go, white space in a row becomes one space, ends trimmed, at most 1,000 characters.
- An asset group has the same review, reasons and address as ad group and as ad. An ad without a name: `''`. An account without one: its id.
- The GET has no `Content-Type`.
- `findTargets` refusal: `not_supported`, field `kind`, message `Google Ads has no targets of this kind.`
- `findTargets` for `interest` follows C6: asks for 100, keeps those usable on Demand Gen, gives at most 25. The brief of TADGS05 does not
  mention C6; section 6 wins.
- Left to unit tests: a full page of 500 rows with its last id as next cursor (a fixture would be over 10,000 lines), more than 25
  interests, several clients of one manager (the rules allow only two invented accounts), and an answer the wire cannot read, whose text is the code's own.

## Deviations

- Data Manager has no fixture for `policy` and `billing`: Q41.607 has no row for them there.
- `billingSetupError.*`, `authenticationError.*` and `authorizationError.*` have samples, not every code.
- No file of the fixture tools was changed.

## Existing code

No package was searched for: the fixtures are specific to this package. Names come from Google's definition documents and pages, read
today from the copies earlier steps of this track downloaded today to `.tmp/tadg/`; they were not fetched again. Neither `google-ads-api` nor
`@google-ads/datamanager` was opened. Nothing was copied, no dependency added.

## Skipped

None. The live check of the unconfirmed shapes is `TADG-1`, which Q41.627 gives to a later step.
