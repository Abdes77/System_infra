# TADF2S08 · [after TADR] Registration, `live.json`, `raising.ts`, `onError`, readiness

Brief to be corrected from TADF2S05a.

## Outcome

Meta is a registered binding in local environments, and in no other: `everPassed` is false. It is registered together with the rule that a managed row names places in the United States only, never without it. Staff code can ask how ready it is. Every operation is listed as raising or not.

## Read

- `autobuild/steps/TADF2-common.md`; `docs/DECISIONS.md`, "TADF2: names that differ from the specs"
- `node autobuild/steps/tadf2-checks.mjs req Q41.1501 Q41.1502 Q41.1508.2 Q41.1512 Q41.1549 Q41.1553.4 Q41.1556.2 Q41.1557`
- `packages/server/src/advertising/binding.ts`, `platforms/{index,live-file}.ts`, `platforms/meta/*.ts`
- `packages/server/test/advertising/platforms/meta/cases/`: `raising.json`, `errors.json` and their readers

## Owns

- `P/index.ts`, `P/raising.ts`, `P/errors.ts`, `P/live.json`, `P/steps.ts` (only the rule of the United States before `defaultStep`, so that the binding can be registered; S09a fills it)
- `packages/server/src/advertising/platforms/index.ts` (one line in the list, the readiness of this platform); `.env.example` (`META_APP_ID` and `OAUTH_META_ADS_ID`, each only when it is not there yet: `pnpm check` wants every variable that code reads)
- `PT/index.test.ts`, `PT/raising.test.ts`, `PT/errors.test.ts`, `PT/live.test.ts`

## Do not change

- `PT/cases/**`, `P/cap.ts`, `P/countries.ts`, `P/names.ts`, `P/fresh.ts`, `P/person.ts`, `P/pages.ts`, `P/us-only.ts`.

## Settled

- **No wire without the rule of the United States.** `P/steps.ts` is not bare `defaultStep`: for `facts.account.origin` `managed` and a change of which `raisesSpending` says yes (a new campaign or ad set, a start of any kind of object, a higher budget, a later end day) `refusePlanned` is asked first of all, and its code refuses the change before any request. The value is an argument of `nextStep` with `MANAGED_PLACES` as default; `P/index.ts` hands over none, and a test proves it.
  For these a plan that `facts` does not hold is refused. **Every other change goes on and its places are not even read:** a pause, a removal, a lower budget, an earlier or a first end day, with a plan abroad or none. Connected rows are never asked.

- `binding` is frozen; `connectorKey` `meta_ads`, `feature` `advertising.meta`, `leads.pollMinutes` 5, `results.waitMinutesAfterClick` 0, `figureDays` 30; `joins`, `sameId`, `prepare` left out; `namesAlways` false; `capAvailable` true.
- `live.json`: `apiVersion` of the wire, `checkedOn` null, `everPassed` false; all points of Q41.1549 and Q41.1557 `open`, and `country_served`, `open` too (it is no money point: no request depends on it, only the rate at which spending is counted); `money` exactly `cap_unit`, `cap_restart`, `cap_smallest`, `cap_text`, `budget_unit`.
- `OAUTH_META_ADS_ID` equal to `META_APP_ID` (both set): the wire is registered without `subscribeLeads`, and `openPoints` holds `one_app_for_both`. The variables are read when the binding registers, in `P/index.ts` alone. A missing `ourLegalName`
  adds `our_name_missing`. Nothing here may stop a server from starting when a variable is missing.
- `onError` is asked by the core only for `invalid`, `permission`, `policy` and `notFound` (Q41.1519.3); it calls `personFor` and adds `kind: 'person'`, `holds: 'change'`; null for all else.

## Done when

- through the **registered** binding: a managed campaign, ad set and start for CH, for DE and for a circle around Basel written as US send nothing and end `place_not_allowed`; the same connected go on; with `MANAGED_PLACES` changed to `any` in the test process these cases fail. The same way: a pause, a removal, a lower budget, an earlier and a first end day of a managed campaign in DE, and each with no plan in `facts`, **are sent**; a higher budget and a later end day are refused; `places: null` refuses a new campaign and a start
- `live.test.ts`: `COUNTRY_IS_SERVED` of the wire is false while `country_served` is not `confirmed`; a planted `true` fails. Registration: the values of Q41.1501; local yes, `production` no; twice does nothing; with `everPassed` true and one money point open nothing raises (TADR's `moneyFactsHold`)
- `raising.ts` equals `raising.json` (37 operations), with a reason for each; an operation of the wire or an extra without a line fails
- `errors.test.ts`: every row of `errors.json`; the platform's text reaches no result
- one app for both, two apps, one variable missing
- the import rule of Q41.1508, 1 holds for `P` (TADR's test); `node autobuild/steps/tadf2-checks.mjs tests` with the four test files and `T` pass
- `node autobuild/steps/tadf2-checks.mjs needs`, `untouched`, `types`, `scope TADF2S08` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the full `pnpm verify` ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Provides:`

## Out of scope

- The order of requests (S09a, S09b), the row in `capacity/defaults.ts` (S21).
