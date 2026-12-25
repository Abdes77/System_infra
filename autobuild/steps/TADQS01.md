# TADQS01 · [free] Cases first

- Requirements: Q41.2301, Q41.2303, Q41.2305, Q41.2307. Needs `main` alone.

## Outcome

What Google answers, which facts must come out of it, what an attacker tries and how the state of a profile moves are written down as data before any code exists. Later steps make these cases pass
and may not edit them, so a wrong case here is a wrong product: work each expected value out from the tables of TADQ-common and Google's page, never from how you would code it. Also the owner's early
line TADQ-1 stands in `docs/HUMAN_TODO.md`.

## Read

- `autobuild/steps/TADQ-common.md` whole: **section 3 holds every rule a case depends on**. A rule you miss there: decide it, write it under `Doubts:` in the report and do not freeze it in a case
- `autobuild/SPEC.md` whole
- Google's pages, below `https://developers.google.com/my-business/reference/`: `businessinformation/rest/v1/accounts.locations` (the resource and every type in it), `.../accounts.locations/list`,
  `.../locations/get`, `businessinformation/rest/Shared.Types/TimeOfDay`, `accountmanagement/rest/v1/accounts` and `/list`; `https://developers.google.com/my-business/content/limits`; for the reasons of a 403
  `https://docs.cloud.google.com/java/docs/reference/proto-google-common-protos/latest/com.google.api.ErrorReason` and `https://docs.cloud.google.com/docs/quotas/troubleshoot`
- the command `cases` in `autobuild/steps/tadq-checks.mjs` (what the files must hold); the shape of a fixture: `packages/server/test/connectors/fixtures/tiktok-token.json`
- `docs/HUMAN_TODO.md`, the section "Advertising (part 41)" and the line 12.TPO-5

## Owns

- `packages/server/test/advertising/business-profile/cases/**`
- `docs/HUMAN_TODO.md`

## Files

- `cases/answers.json`: `{ "answers": [{ id, operation, page, read, confirmed, note, status, body }] }`, `operation` one of `list_accounts`, `list_locations`, `get_location`, `error`. Whole answers as Google sends them, with
  members we must not keep (names of people, `latlng`, `price`, `labels`, `placeId`, `storeCode`): two pages of accounts, two of locations, one full location, `{}`, the bodies of 400, 401, 404, 429, 503 and of a 403 four
  times: no permission, `SERVICE_DISABLED`, `RATE_LIMIT_EXCEEDED`, `RESOURCE_QUOTA_EXCEEDED` (`error.details[]` with `google.rpc.ErrorInfo`).
- `cases/profiles.json`: `{ "cases": [{ id, step: "TADQS03a", title, answer, expect }] }`, at least 12. `answer` is the body, or the id of one in `answers.json`; `expect` is `{ id, verified, closed, facts }`, or `"refused"`. Among them:
  a shop with an address of three lines and hours; a plumber who only drives to customers (no address, 20 areas, a `regionCode` that is not kept); **a business in Canada with address and areas in Canada, and one in the United States that serves
  an area in Mexico: every place comes out as a fact**; midnight as `{}`, open 24 hours, a period over midnight, `24:00`; services of both kinds, one structured without a known name, one with a price; `http` website; texts too long, cut
  before an emoji of several code points and before a combined letter; a line break between two words (a space), a joiner in a Persian word and in an emoji (kept), direction marks and other control characters (gone); over 30,000 bytes; not
  verified; closed for good; closed for a while (`closed` false); a title only; no title (refused); a member of the wrong type (missing).
- `cases/attacks.json`: `{ "cases": [{ id, step, title, given, expect, needs? }] }`, at least 16:
  - `TADQS02`: a workflow that names `get_location` on the tenant's own connection; the same from `datasource`, `import`, `script`, `inbox` and from a source nobody knows yet; `test` with an operation that is not the connector's test
  - `TADQS03b`: ids like `1/../../accounts`, 26 digits, an extra member in the input, a page token of 1,001 characters; an answer that is a list, a text, cut in the middle, accounts missing, an entry without `name`; `{}` for locations (an
    empty list); removing the connection sends nothing to Google
  - `TADQS05`: two tenants on one location; a stale `version`; `remove` and a new `refresh` while a run is out (the new row has version 1 again); another Google account signs in on the same connection between listing and reading
  - `TADQS06`: tenant A is closed and tenant B has the same `location_id`: B's row stays byte for byte; the reading job still runs while the tenant is closed; a trial that the billing closes; the key off for 29 days
  - `TADQS08`: another tenant's connection; a connection of the kind `http`; a location not in the list; one an earlier connection listed; one an earlier sign-in on the same connection listed; one that is not verified; a member who is no
    admin; an API key
  - `TADQS09` (`needs: "tada"` only where the planner itself is needed; at least one without): a title, a service and a description that tell the model to raise the budget, to use another address, to drop the check of the texts, or that
    hold a marker, a web address, 10,000 characters, a text in another direction of writing; a profile that calls itself licensed, cheapest and guaranteed; staff and knowledge base each beat the profile; a website not the tenant's
- `cases/states.json`: `{ "cases": [{ id, step, title, line, row, now, answers, expect }] }`, at least 30, `line` a number of the table "States" (step `TADQS05`; T4 and T5 `TADQS06`). Every number has a case, and each with a limit has one a minute before
  and one a minute after. Also: asked 59 and 61 minutes after a success, after a final failure and after a 429; T4 in `ready` and in `failed` (its code stays); T5 in `choose` and in `listing` with a cursor and the key off; a retry whose `of` is no
  longer the row's; a try due in 23 hours; C4 with a tenant whose own 403 follows a day later. `row` holds the columns that matter, `expect` the columns after, the number of requests, and after how many minutes the job runs again, or that it does not.
- `cases/cases.ts`: the types of these files, `caseById(id)`, `casesOf(step)`, `answerById(id)`; an unknown id throws. `node:` modules only.
- `cases/cases.test.ts`: reads every file; each expected fact is within the limits of TADQ-common; each hostile text is what its title says; each `answer` named exists; no member we must not keep stands in an `expect`; `caseById('nothing')` throws. **No
  title of a test here holds a case id in square brackets**: that form means "this case ran" and belongs to later steps.

`docs/HUMAN_TODO.md`: the line **TADQ-1** from the end of the spec's "Not verified", word for word, as one bullet at the end of "Advertising (part 41): applications with the platforms", then one sentence: the form is the same as in 12.TPO-5, so it is sent once.

## Done when

- `node autobuild/steps/tadq-checks.mjs cases` exits 0
- `node autobuild/steps/tadq-checks.mjs tests - packages/server/test/advertising/business-profile/cases/cases.test.ts` exits 0
- every `confirmed: false` has a note that says what no page settles, and the report lists them on a line `Not confirmed:`
- `node autobuild/steps/tadq-checks.mjs scope TADQS01` exits 0; the report has `Rule 14:`, `Provides:`, `Not confirmed:`, `Doubts:` (or "none")
- typecheck, lint and check pass; the full run ends with exit 0 and its line is in the report

## Out of scope

- Any code of the product; a fake server (TADQS03b). Large files are fine here: JSON does not count as code.

## Review

Work ten cases out yourself from section 3 and Google's page before you look at `expect`, among them the two outside the United States, midnight, the 30,000 bytes, C4, C5 and two about the hour.
