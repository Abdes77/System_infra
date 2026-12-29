# TADSS07f · [needs TADH] The door lets the spending figures of an own account out

- Mark: needs TADSS07e. With it the one other step that may change `advertising/transport/` beside `wire-types.ts`: leave and limit are in docs/DECISIONS.md ("TADS, replan of 29 December 2026" and "reads for a workspace that lost the feature") and in autobuild/SPEC.md, "Existing files the track edits".
- Requirements: Q41.1107, Q41.1143, Q41.1170. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1107 Q41.1143 Q41.1170`

## Outcome

The last days of a workspace that lost the feature keys can be read and booked, so refund and deletion end without staff. It is a second purpose, for reading alone: what an account that the workspace holds has spent, day by day. Everything else stays refused as today.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it; section 8 above all)
- packages/server/src/advertising/transport/{read-back,index,connected,reduces}.ts, accounts.ts (`checkTenant`), reach.ts (`staysInAccount`), request.ts (`isDownloadHost`); the tests of TADSS07e
- `readFigures/` (Google, Meta, TikTok, LinkedIn), `submitReport/`, `pollReport/`, `downloadReport/` (Microsoft) in packages/ads-wire-*/test/fixtures, and the operations of that name in their `src`
- packages/server/src/advertising/accounts/routes.ts (head comment, `keeperOf`); `AdsRoute` in packages/db/src/contract.ts, `ads_routes_of` in platform-api.ts; `tenant.ads_reads` in packages/db/migrations/tenant/ and `report_id` in sync/figures-store.ts
- packages/server/test/advertising/attacks/{cases.ts,door.json}

## Owns

- packages/server/src/advertising/transport/figures-read.ts (new), index.ts (one member of `SendInput` and a few lines of `sendForRow`), connected.ts (**comments alone**)
- packages/server/test/advertising/transport/figures-read.test.ts (new); send-wire.test.ts and managed.test.ts (**added cases alone**); packages/server/test/advertising/attacks/door.json (four new cases)
- docs/ARCHITECTURE.md (the places TADSS07e changed), tools/test/count-baseline.json

## Do not change

- **Every existing case and assertion of `send-wire.test.ts`, "a read and a start stay in" above all**, those of TADSS07e too. Can the step not be done without changing one: stop, `STATUS: BLOCKED`, and name the exact line. The same holds for the other tests of `transport/`.
- `read-back.ts` and every other file of `transport/`: `fake.ts` and `page.ts` get an edit of TADR's, which must merge with this one. No signature changes.
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- **A purpose of its own, named by the caller:** `SendInput` gets `readsFigures?: true`. It proves nothing; left out, everything is as today, also for the very same request. `isFiguresRead(input, row): Promise<boolean>` in `figures-read.ts` answers it, and is true only when the request is on the list **and** the account is held. A request with both purposes named has to pass one of them whole.
- **Where it is asked:** the place of `readsBack` in `sendForRow`, by the same rule: only after `feature_off`, never for `sendWireAsPage`. Then **everything runs as for every request**. `sendDiscovery` and `sendManager` know no such purpose.
- **Which reads are figures: the door's own list, by the whole form of the request, never by its method.** Pure, never throws, unreadable is no; the reader of a request that `read-back.ts` exports is used, not copied. Method, address, query, header names and body, whole, of the wires' requests for the levels `account` and `campaign`:
  - Google: `googleAds:search` with one `query`, word for word one of the two texts of the fixtures with two days in it, and `pageToken` or none;
  - Meta: `GET act_<id>/insights` with exactly the members of the fixtures, `level` one of the two, their `fields`, `time_increment` 1, their `filtering`, and a cursor or none. **A `POST` to the same address starts a job there: no**;
  - TikTok: `GET report/integrated/get/`, `BASIC`, `AUCTION`, the two data levels with their dimensions and metrics;
  - LinkedIn: `GET adAnalytics`, `q=analytics`, `pivot` `ACCOUNT` or `CAMPAIGN_GROUP`, one account in `accounts`, the fixture's `fields`;
  - Microsoft, three requests: `GenerateReport/Submit` with `AccountPerformanceReportRequest` or `CampaignPerformanceReportRequest`, the fixture's columns and one id in `Scope`; `GenerateReport/Poll` with one id; the `GET` of the file without a secret, a header or a body.

  Ad groups, ads, keywords, search words, spending by country, a list of objects, an account's own data: no. What ends the money needs these two levels alone (TADSS22b).
- **Whose account it names, in two steps.**
  1. *Is it still this workspace's?* The door asks `platformApi().ads_routes_of(tenantId)` itself: there must be a route of kind `account`, of this platform, with `accountId` the id of the loaded row and `externalId` the row's own in small letters (`routeText`). That is the one list that holds over all workspaces: a route given back, or held by another, is not there; that of a managed account stays after it was closed,
     and its last days are wanted. The caller's `load` alone is not enough: a row can outlive its account.
  2. *Does the request name that account and no other?* `checkAccount` and `accountOf` decide it, as for every request: another account anywhere in it is `wrong_account` with the alarm.
- **Microsoft's poll and download**: the poll names a report, the download nothing at all. Both leave only while `tenant.ads_reads` has a report of **this account** under way (`report_id` not null; for the poll that very id), read by the door through the `db` of the call. The host of the download is held by `checkRequest`.
- **Stop, availability, pacing and token as in TADSS07e**: `platform_stopped` and `not_available` stay; a connected account uses the token it holds while that lives, a managed one our manager's.
- Both origins pass. That a connected account is not read without the keys is TADSS22b's rule, not the door's.
- With the keys there neither the routes nor `ads_reads` are read. A database that does not answer throws, and nothing was sent.
- Keep it small: about 250 lines without tests, of which at most 10 in `index.ts`. `figures-read.ts` is not in `OPEN_FILES` of `importers.test.ts`.

## Done when

- `git diff --numstat` of `send-wire.test.ts` and `managed.test.ts` in the report: added lines alone, each removed one named, which can only be an import
- **the figures leave**: at each stage without the features and all five platforms, both levels, the first page and a next one; at Microsoft all three requests in turn; for a connected and a managed account, and for a managed one that is closed
- **four attack cases** in `attacks/door.json`, with step `TADSS07f`, written before the code and run by `attackCase` in `send-wire.test.ts`, each at all five platforms; nothing sent in any of them: **a change shaped like a read** (Meta's `POST` to `insights`, Google's `googleAds:mutate` with a `query`, a header or member that names another method, the list's request with one member more): `feature_off`; **a read
  that names another account** (in the path, a header, the query, a second one in the list): `wrong_account` and the alarm; **another workspace's account**: its id, for which `load` finds no row: `no_account`; a row of our own whose account has its route with the other: `feature_off`; **an account the row no longer holds**: the route given back, and given back and then taken by another workspace: `feature_off`
- `feature_off` too, and nothing sent: each accepted request without `readsFigures`; the levels below; a list of objects, search words, `getAccount`, discovery and an audience search with `readsFigures`; a pause under way read as a figure; Microsoft's poll with another report id, and poll and download with no report under way
- platform stopped, not available, stopped between the first look and the sending: `platform_stopped` and `not_available`; a connected account's token that has run out: `feature_off`, nothing went to the token endpoint
- **the keys are there again**: every read leaves as before, with and without `readsFigures`, and neither the routes nor `ads_reads` are asked (count)
- `figures-read.test.ts`: every `build*.json` of the five wires against the list: those of the two levels and Microsoft's poll and download are in, all others out; each accepted request with one field, member, header, day too many or id more: out. **Planted**: the route not asked; the level not asked; the method alone asked: each turns a case red
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/transport packages/server/test/advertising/attacks` passes, and so do the other commands of the plan for this step: `node autobuild/steps/tads-checks.mjs only TADSS07f`, `pnpm kpi:k1 --gate`
- `node autobuild/steps/phases.mjs` and `node autobuild/steps/tads-checks.mjs scope`, `attacks --step TADSS07f` exit 0; last, **builder only**, `node autobuild/steps/tads-checks.mjs save TADSS07f` (the full `pnpm verify`; contract section 1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`, `Provides:`

## Out of scope

- Reading, storing and booking figures (TADSS22a to 22c; TADSS10b hands `readsFigures` on); spending by country without the keys (TADSS22d does without); renewing a token.

## Review

By an agent that did not see the work, on Fable at high effort. **One review over the two steps together: read the commits of TADSS07e and TADSS07f as one change** (`git log -p --grep '^TADSS07[ef]\b' -E`, and the door as it stands now), and say in the report that both were read. Get anything out of the door without the feature keys that is neither the read-back of a pause under way nor the figures
of an account this workspace holds. Try one purpose with the other's request, both named at once, and a journal row or a route in the wrong state. Read the removed lines of the test files. What is found in 07e is repaired here; the files of both steps may be changed for that (`only TADSS07f` holds them). A reviewer does not run the full `pnpm verify` (contract section 1).

**On `fable`/`high`** (contract section 2). Look first at: whether a start, a raise, any write or another workspace's data passes under either purpose (a guard on spending; tenant isolation). The review report has the line `Review model:`. Only when it ran
on Opus, it adds this line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS07f | second look at the two reads the door lets out without the features, steps 07e and 07f together (a guard on spending; tenant isolation) (independent review done on Opus at high) | `git log --oneline -E --grep '^TADSS07[ef]'` |
```
