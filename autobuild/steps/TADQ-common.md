# TADQ: what holds for every step

After `CLAUDE.md` read sections 1 and 2 of this file, then your brief; section 3 only where the brief names it. `P` is
`packages/server/src/advertising/business-profile/`, `T` is `packages/server/test/advertising/business-profile/`. The checks script is
`autobuild/steps/tadq-checks.mjs`; its head names its commands. `autobuild/SPEC.md` wins over the design; section 3 wins over the spec where they differ
(each difference is a TADQ line at the end of `docs/DECISIONS.md`).

## 1. How a step is worked

1. No call to Google's interfaces, no key, nothing that spends money. Google's public documentation (`developers.google.com`, `support.google.com`,
   `docs.cloud.google.com`) may be read with WebFetch or `curl`. A fixture names its page and the date read; what no page confirms is `confirmed: false` with a note.
2. `pg_ctlcluster 16 main start` before any database command. One working tree, one step at a time.
3. **The full run.** A step that changes code ends with `node autobuild/steps/tadq-checks.mjs full <step>` (`pnpm verify` to its end, 20 to 60 minutes).
   Start it with the Bash tool's `run_in_background: true` **and `timeout: 7200000`**: without that number the tool kills it after 30 minutes and nothing is
   recorded. Send its output to `.tmp/full.log`. While it runs, nothing else runs and no file is changed. Its last line `Verify: exit 0 in <s> s (...)` goes into
   your report word for word. Before it, run your tests, `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`: they find most faults in minutes.
4. **A red full run is never closed.**
   - Red in your own work: mend it.
   - Red outside the track, passes alone: a line in `autobuild/FINDINGS.md`, "- <date> (TADQ-F<n>, track TADQ, <step>): <file>, <test>, <how often>, passes alone", and run again.
   - Red outside the track, also red alone: `STATUS: BLOCKED` with the line `Base red: <file>, <test>`. The orchestrator brings the repair from `main`.
   - Time-outs of `packages/records/test/rollup/store-answer.test.ts` and `packages/records/test/owner/stored-totals.test.ts` are known. The orchestrator settled this before
     TADQS01 with a run of the untouched branch; do not take the files unless you meet the time-outs. If you do: `git fetch origin claude/keeper-repairs-2-c`, `git checkout 9bd16328a -- <the two
     files>`, `git restore --staged` them, a line in `docs/DECISIONS.md` that names 9bd16328a, and run again. These two files and no other.
   - Never a raised limit, a changed, skipped or removed test.
5. A command marked **gate** under "Done when" is run by the gate; you need not run it.
6. **Files.** Yours are those under "Owns". A list or test outside them that must grow with your work may be changed; the report then has a line
   `Also changed: <path>, <reason>`. Shared lists grow by added lines, never by reordering.
7. `docs/DECISIONS.md` gets lines at its end only, "- TADQ (<date>, <step>): ...": append with `cat >>`, never open it (4 MB). Never commit; leave the work in the tree.
8. **Report** `autobuild/reports/<step>.md`: line 1 `STATUS: DONE`, each "Done when" item with command and output, and the lines the brief names, each at the start of a line.
   `Rule 14:` says what existing code was reused and what was searched.
9. **A frozen case is wrong.** A builder may not change `T/cases/**`. Report `STATUS: BLOCKED` with a line `Case wrong: <id>, <Google page or line of this file>, <right value>`. The orchestrator has
   that checked by an agent that did not build the step, corrects and commits the case with a line in `docs/DECISIONS.md`, then runs `ab.mjs retry`.
10. **Review.** By an agent that did not see the work, Opus, high. The reviewer changes only what is wrong, runs the step's tests again, and names each code file it changed on a line
   `Changed after the full run: <paths>` of its report; the next step's full run covers them. A reviewer may correct a case of TADQS01 and says why.
11. **No waiting in tests.** Time that decides something is an injected clock (`clock: () => Date`, default `() => new Date()`), moved by the test; a slow Google is a promise the test releases, never a
   timer. `docs/HOWTO.md`, "Write a test that runs beside the whole suite", holds. `runJobsUntilIdle` does not wait for `again` or `runAt`: a test calls the handler itself for each continuation, as
   `sync()` in `packages/server/test/schedule/calendars.test.ts` does, and uses the harness for single runs only.
12. Builder rule 16 (screens) does not apply: this track builds no screen (spec, "Screens for later"; `docs/DECISIONS.md`).
13. A line the gate looks for (`Rule 14:`, `Provides:`, `Account:` ...) has its answer in the same line. Run the `report` command of your step's checks before you finish.

## 2. Existing code to use, not to write again

| Need | Use |
| --- | --- |
| A connector with Google's sign-in | `packages/server/src/connectors/types/google-calendar.ts`, `google-ads.ts`; its input checks `AUTH`, `segment`, `textOf`, `optionalText`, `bodyOf`, `answerOf` in `types/calendar-inputs.ts` |
| Calling Google | `callConnector` (`connectors/call.ts`), source `schedule`; never the gate itself, never `fetch` |
| A job with a schedule and a clock | `packages/server/src/schedule/jobs.ts`, `schedule/calendars/sync.ts` (`write` refuses after `ctx.signal.aborted`); a job later or with a payload: `jobEvent`, `enqueueJob` with `runAt` (`packages/jobs/src/enqueue.ts`) |
| The tenant's keys in a job | `platformApi().tenant_runtime(ctx.tenantId)` as `jobs/connections-oauth-refresh.ts` does |
| Fake Google | `startFakeVendor` with `other` and `hosts` (`packages/server/test/connectors/oauth-fake.ts`); a workspace: `crmWorkspace` and `overrideFeatures` as in `test/connectors/ads-connectors.test.ts` |
| Jobs in tests | `runJobsUntilIdle`, `closeJobsHarness` (`@erp/jobs/testing`), rule 11 |
| Reading an address | `new URL` in a `try`, never `URL.canParse`: in our Node it answers false for good for a host with an umlaut after about 5,000 calls |
| Cutting text at a whole character | the loop of `fitName` in `packages/ads-wire-linkedin/src/names.ts` (`Intl.Segmenter`); it is not exported: write the same few lines |

## 3. Settled (recorded in `docs/DECISIONS.md`; not to be decided again)

**Names.** Connector `google_business`, exported `googleBusiness`. Key `advertising.business_profile`. Jobs `advertising.business-profile` and `advertising.business-profile.clean`. Event and audit
action `advertising.business_profile.read`. Table `tenant.ads_business_profiles`.

**Facts** (`P/facts.ts`), stored as they are:
```ts
export interface BusinessProfileFacts {
  title: string; categories: string[];
  address: { country: string | null; region: string | null; city: string | null; postalCode: string | null; street: string | null } | null;
  areas: string[]; phone: string | null; website: string | null;
  hours: string[]; services: { name: string; text: string | null }[]; description: string | null; language: string | null;
}
```

| Fact | Google's member (`accounts.locations`, read 25 December 2026) | Rule |
| --- | --- | --- |
| `id` | `name` | the digits after `locations/`; anything else: the answer is refused |
| `title` | `title` | at most 200; missing or empty: the answer is refused |
| `categories` | `categories.primaryCategory.displayName`, then `additionalCategories[].displayName` | in this order, each once, at most 10 of at most 100 |
| `address` | `storefrontAddress`: `regionCode`, `administrativeArea`, `locality`, `postalCode`, `addressLines[]` | country, region, city, postal code; street is the lines in their order, joined with `, `; each part at most 200; all parts null: null. `recipients`, `organization`, `sublocality` are not kept |
| `areas` | `serviceArea.places.placeInfos[].placeName` | each once, at most 20 of at most 100. `serviceArea.regionCode` is not kept: it says where the company sits, not where it works |
| `phone` | `phoneNumbers.primaryPhone` | at most 40; no other number |
| `website` | `websiteUri` | kept as written, only trimmed, when it parses as an `https` address without user info, has at most 2,048 and holds no space, `Cc` or `Cf` inside; else null, never cut |
| `hours` | `regularHours.periods[]`: `openDay`, `openTime`, `closeDay`, `closeTime` (`hours`, `minutes`; a missing one is 0, `{}` is 00:00, 24 is allowed) | `MONDAY 08:00-17:00`; another closing day: `FRIDAY 18:00-SATURDAY 02:00`; as Google gives them, in order, at most 14; left out: a period without a known day, without an `openTime` or `closeTime`, or with a time that is none from 00:00 to 24:00 |
| `services` | `serviceItems[]`: `freeFormServiceItem.label.displayName` and `.description`; `structuredServiceItem.serviceTypeId` and `.description` | at most 100, name at most 120, text at most 300; a structured one takes its name from the `serviceTypes[]` of the categories; without a name either kind is left out. As given, repeats too (TADQS09 drops them by id). `price` and `category` are never kept |
| `description`, `language` | `profile.description`, `languageCode` | at most 750; at most 35 |
| `verified`, `closed` (beside the facts) | `metadata.hasVoiceOfMerchant`, `openInfo.status` | exactly `true`; exactly `CLOSED_PERMANENTLY` |

- **Text.** Line breaks and tabs (U+0009 to U+000D, U+0085, U+2028, U+2029) and every other space (`Zs`, also one that does not break) become a space, several spaces one, the ends are trimmed. Every other `Cc` goes, and every `Cf` but U+200C and U+200D that stand between two letters, marks or emoji. What is then empty counts as missing.
- **Lengths** are UTF-16 units (`.length`); a longer text is cut at the last whole character as a reader sees it (grapheme) that fits; a space or joiner then left at its end goes too.
- **Size.** `Buffer.byteLength(JSON.stringify(facts))` at most 30,000: over it the services' texts go first, the last one first, then services from the end.
- An optional member of another type than Google names counts as missing. Nothing else of an answer is kept.
- **Lists.** A body that is no JSON object is refused; so is `accounts` or `locations` that is no list, and an entry whose `name` is not of its form. `{}` for locations is an empty list (JSON of proto3 leaves empty lists out);
  `accounts` missing is refused, because Google says the person's own account is always the first. `next` is `nextPageToken` or null. "Refused" is `ConnectorInputError`, which `callConnector` answers as `invalid_answer`.
- **A place outside the United States is read like any other and never dropped without a word**; what a plan may target is decided by the bindings, not here.

**Candidates** (`jsonb`): `{ items: { id, title, city, verified }[], cursor: { accounts, at, token, accountsToken, requests } | null }`; the cursor (ids, numbers, Google's page tokens) only while listing. Title at most 100 (missing: empty),
city (`storefrontAddress.locality`) at most 60 or null; one id once, though several accounts show it. The list ends at 200 locations, at 20 requests, or at the location that would bring
`Buffer.byteLength(JSON.stringify(candidates))` over 60,000: that one is not kept, nor any after it. `more` is written when a listing ends (L2 to L4): true only when something was left unread (a page, an account) or unkept; 200 locations and nothing left is false, and a repeat is
nothing left.

**When a try is due.** A *try* is one listing or read with its slices and its three retries. `tried_at` is when the last try ended or first failed; null means: owed now (a new row, an open cursor, a location just found or picked). A new try starts when
`tried_at` is null, or 60 minutes have passed since `tried_at` **whatever its outcome** and either `asked_at` is later than `tried_at` or `next_read_at` has come. In `listing` `next_read_at` counts as come, whatever it holds: a listing that failed by C3 or C4 is tried again by the next daily run, from its cursor when it has one.
In another state a try that ends by C4, or by C3 after its third retry, sets a `next_read_at` that is later than `tried_at` to `tried_at`, so that the next daily run finds it come after an early request too. A run looks once, at its start: a try that falls due within the next 24 hours is made by this run, continued at that moment
(`again` with `afterSeconds`): so an early request is not lost and 5,000 tenants do not read in one minute (Google: 300 a minute). A retry carries `{ try, of }`, `of` being the `tried_at` it belongs to; when the row has another one, the retry ends. Each retry
is counted from the end of the attempt before it: 5 minutes, then 30, then 120. `tried_at` stays the time of the first failure through all three, also when the third fails, so `of` keeps matching.
**The second read of R4** is part of the same try: while `missing_at` is set and `tried_at` is less than 60 minutes after it, a read is due 60 minutes after `missing_at`, whatever `tried_at`, `asked_at` and `next_read_at` say. So a daily run makes it when the continuation was lost.

**States.** The row is made by `refresh` only. Facts stand in `ready` and `failed` only. "Drop" is facts, candidates and `missing_at` null. Each line has a number; each state case of TADQS01 names one, and every number has a case.

| # | Now | What happens | Then |
| --- | --- | --- | --- |
| L1 | no `location_id`: list | the slice is over and something is left to list; while the slice has time the run goes on with the next page | `listing`, cursor kept, `tried_at` null; goes on after 1 second |
| L2 | | complete, one verified | `location_id` set, candidates null, `tried_at` null; read in the same run |
| L3 | | two or more verified, or one and `more` | `choose`, candidates without cursor |
| L4 | | none verified, `more` or not | `not_verified`, `error_code` null, drop; next after 7 days |
| L5 | | 401, 403, 404 or another final code | `failed` with the code, drop; next after 1 day |
| R1 | `location_id`: read | open, verified | `ready`, facts, `read_at`; candidates, `missing_at`, `error_code` null; next after 7 days plus 0 to 12 hours from a hash of the tenant's id |
| R2 | | closed (looked at first) | `closed`, `error_code` null, drop; next after 7 days |
| R3 | | not verified | `not_verified`, `error_code` null, drop; next after 7 days |
| R4 | | 401, 403, 404, `missing_at` null | state, code and facts stay, `missing_at` set to the same moment as `tried_at`; the run goes on after 60 minutes (`again`) |
| R5 | | the same, 60 minutes or more after `missing_at` | `lost` with the code (`http_404` ...), drop, `location_id` null |
| R6 | | the same, sooner | nothing but `tried_at`; nothing is queued, R4's continuation is |
| R7 | | another final code (`invalid_answer`, `http_400`, `response_too_large`, `secrets_unavailable` ...) | `failed` with the code, facts stay stored and are given to nobody, `missing_at` stays; next after 1 day |
| C1 | any | `connection_missing`, `connection_disabled`, `oauth_not_connected`, `oauth_refresh_failed` | `lost` at once with the code, drop, `location_id` null |
| C2 | any | `connector_off`, `oauth_not_configured` | nothing is sent or written |
| C3 | any | the result says `transient` | nothing but `tried_at`, and a retry that fails not even that; three retries (above); after the third a later `next_read_at` becomes `tried_at`: then the next daily run |
| C4 | any | 403 whose reason is `SERVICE_DISABLED`, `RATE_LIMIT_EXCEEDED` or `RESOURCE_QUOTA_EXCEEDED`: Google refuses our whole project, not this tenant | nothing but `tried_at`, and a later `next_read_at` becomes `tried_at`; no retry; the next daily run. Any other 403 is L5 or R4 to R6 |
| C5 | any | at the start of a run, before anything about time (T1 to T3), and before each request: `connected_at` of `tenant.integration_oauth` is later than the later of `listed_at` and `read_at` (one of them set) | another sign-in: drop, `location_id`, `listed_at`, `read_at` null, `listing`, `tried_at` null: listed anew in the same run |
| T1 | `choose`, `lost` | time passes | no try by itself; `refresh` makes them `listing`, and so does C5 |
| T2 | any | asked again less than 60 minutes after `tried_at` | no request; made at the 60th minute |
| T3 | any | nothing due within 24 hours | one query, the end |
| T4 | **any state** | `read_at` is 28 days old | facts null; `ready` becomes `failed` with `expired`, another state and its code stay |
| T5 | **any state** | candidates stand and `listed_at` is 28 days old | candidates null, the cursor too; `choose` becomes `listing`; `tried_at` null, so the next daily run lists anew. Without candidates an old `listed_at` changes nothing |

Every outcome that is not marked otherwise sets `tried_at`. `read_at` and `listed_at` are when the first request began, never earlier than `connected_at`. Nobody is given facts or candidates that are 28 days old or older than the sign-in (C5), whatever the job did.

**Time of a run.** The limit is 20 seconds (`RUN_LIMIT_MS`, `@erp/jobs`). No request begins later than 2 seconds after the run did (`LAST_START_MS`), a renewal takes at most 10 (`OAUTH_TIMEOUT_MS`), a request at most 5 (`REQUEST_TIMEOUT_MS`), 2 stay for
writing. A test adds these constants up and compares with the limit.

**Writing.** Every write is an `update` with `version` **and** `created_at` of the row that was read, the latter read and compared as text (`created_at::text`: a `Date` loses the microseconds): after `remove` and a new `refresh` the new row also starts at version 1. No
row hit: the run ends and changes nothing. Every write first refuses when `ctx.signal.aborted`. A write in a run that goes on with `again` uses `commitChange(ctx.db, ...)`, not `ctx.commit`: that one records the event as done, and the continuation would be
skipped (`packages/jobs/src/run.ts`).

**An account that does not pay** (billing stage `restricted` or `shut`). Settled, not in `main` yet (chain F's repairs 5): `defineJob({ account: 'waits' | 'drops' | 'records' })`; a job that names nothing waits; `records` runs in every stage and is for jobs that only lower, pause, pay back,
delete or record. `advertising.business-profile` wants `waits`: it never reads for such an account. `advertising.business-profile.clean` wants `records`: the 28 days hold in every stage. `main` today (25 December 2026) asks no stage: `run.ts` leaves out only a tenant that is gone
or `closed` and a job whose feature is off, `schedules.ts` every tenant whose status is not `active`; an account that is `restricted` or `shut` stays `active`, so both jobs run there. While `defineJob` has no `account`, the step that builds a job writes the wanted value on a line
`Account:` of its report and builds no check of its own; TADQS07 sets it at the `defineJob` once `main` has it.

**Copies of the profile's words.** The spec names `tenant.ads_briefs`. TADA also copies them into **`tenant.ads_planner_state`** (`last`, `claims`, beside fact ids that begin with `gbp:`). Both are emptied after 28 days and at a tenant's closing, and both are in
the test of day 29. TADA is not in `main`. TADQS06 builds one list, `PROFILE_COPIES`, and a list of exceptions with a reason; a test turns red for every `tenant.ads_*` table that is in neither, and for a planner table that is an exception although the port
(`advertising/planner/brief-source.ts`) exists. TADQS09, or the track that merges second, moves the two tables into `PROFILE_COPIES`. A tenant can be closed in two ways (`tenants.close`, and `platform_api.billing_advance` for a trial): both are covered.
