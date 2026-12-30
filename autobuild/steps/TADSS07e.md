# TADSS07e · [needs TADH] The door lets two reads out without the features: the read-back of a pause, and the spending figures of an own account

- Mark: needs TADSS15a (the journal) and the door as it is in `main`. **The only step that may change `advertising/transport/`** beside `wire-types.ts`: leave and limit are in docs/DECISIONS.md ("TADS, replan of 29 December 2026" and "reads for a workspace that lost the feature") and in autobuild/SPEC.md, "Existing files the track edits".
- Joined on 30 December 2026 from TADSS07e and TADSS07f (order 1031): one door, one place in `sendForRow`, one review over both. Build part 1 whole, with its tests green, before part 2. What another text says of TADSS07f is part 2.
- Requirements: Q41.1107, Q41.1143, Q41.1170. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1107 Q41.1143 Q41.1170`

## Outcome

1. A workspace without the feature keys can not only send a pause, it can also learn whether it took effect: one read, of the one campaign its own journal is pausing at this moment. Every other read, every start, every raise and every write stays refused as today.
2. The last days of a workspace that lost the feature keys can be read and booked, so refund and deletion end without staff. It is a second purpose, for reading alone: what an account that the workspace holds has spent, day by day. Everything else stays refused as today.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it; section 8 above all)
- packages/server/src/advertising/transport/{index,connected,reduces}.ts (all), request.ts (`addressParts`, `bodyText`), accounts.ts (`checkTenant`, `LINKEDIN_DRAFT`)
- packages/db/migrations/tenant/4112_ads_changes.sql, packages/server/src/advertising/changes/journal.ts (`ChangeRow`, `noteOpenStep`); packages/ads/src/change.ts (`set_status`)
- packages/server/test/advertising/transport/{send-wire,managed,reduces,importers}.test.ts, support.ts (`stagedTenants`); `getObject/` in packages/ads-wire-*/test/fixtures, and `getObject` in packages/ads-wire-*/src/objects.ts
- docs/ARCHITECTURE.md, the section with "Features of the tenant" (what the door asks), and the one that names `reduces.ts`
- For part 2: packages/server/src/advertising/transport/reach.ts (`staysInAccount`), request.ts (`isDownloadHost`)
- `readFigures/` (Google, Meta, TikTok, LinkedIn), `submitReport/`, `pollReport/`, `downloadReport/` (Microsoft) in packages/ads-wire-*/test/fixtures, and the operations of that name in their `src`
- packages/server/src/advertising/accounts/routes.ts (head comment, `keeperOf`); `AdsRoute` in packages/db/src/contract.ts, `ads_routes_of` in platform-api.ts; `tenant.ads_reads` in packages/db/migrations/tenant/ and `report_id` in sync/figures-store.ts
- packages/server/test/advertising/attacks/{cases.ts,door.json}

## Owns

- packages/server/src/advertising/transport/read-back.ts (new, part 1), figures-read.ts (new, part 2), index.ts (two members of `SendInput` and a few lines of `sendForRow`), connected.ts (**comments alone**)
- packages/server/test/advertising/transport/{read-back,figures-read}.test.ts (new); send-wire.test.ts and managed.test.ts (**added cases alone**); packages/server/test/advertising/attacks/door.json (four new cases)
- docs/ARCHITECTURE.md (the two places that say what leaves without the features), tools/test/count-baseline.json

## Do not change

- **Every existing case and assertion of `send-wire.test.ts`, "a read and a start stay in" above all.** Can the step not be done without changing one: stop, `STATUS: BLOCKED`, and name the exact line. The same holds for the other tests of `transport/`.
- Every other file of `transport/`: `fake.ts` and `page.ts` get an edit of TADR's, which must merge with this one; `reduces.ts`, `accounts.ts`, `discovery.ts` and `managed.ts` need none. No signature of `closedFor`, `connectionSource` or `onlyReduces` changes.
- `changes/journal.ts` and every migration: this step only reads the table.
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

### Part 1: the read-back of a pause under way (`read-back.ts`)

- **A purpose of its own, named by the caller:** `SendInput` gets `readBackOf?: string`, the id of **our change** whose effect is read back. It is a pointer and proves nothing. Left out, everything is as today, also for a read of the very same campaign.
- **How the door knows that a lowering came before: it looks into the workspace's journal itself.** The request cannot show it, a word of the caller may not count (TADHS16e), and a note in the memory of the process is gone after a restart and unknown to the next worker, where most doubts are read back. `readsBack(input, row): Promise<boolean>` in `read-back.ts` is true only when **all** of this
  holds, else false:
  1. the request is **exactly** the read of one campaign, by the door's own list per platform (next point), and gives its id;
  2. `readBackOf` is a UUID, and `tenant.ads_changes` has that row, read through the `db` of the call, so of this workspace, with `account_id` the id of the loaded account row;
  3. the row lowers and does nothing else: `action.kind` `set_status`, `action.status` `paused` or `removed`, `raising` false;
  4. it is **under way**: state `sending` or `unknown`, and `open_step` is not null. `noteOpenStep` writes that in a transaction of its own right before the changing request leaves, and it is cleared when the step is recorded. So before the pause there is nothing to read back, and once it is settled the door is shut again, without a clock;
  5. `action.objectId` names the campaign of the request.
- What 4 cannot see: a process that died between the note and the request. Then the read says "still active" about the workspace's own campaign, and the pause is sent again. Nothing is spent by it and nobody else's data is read. Write this into the comment.
- **The list of reads**, pure, in the manner of `reduces.ts` (never throws, unreadable is no): method, address, query, header names and body of the wires' `getObject` for kind `campaign`, whole. Google: `googleAds:search` with one `query`, `SELECT <fields of the list> FROM campaign WHERE campaign.id = <digits> LIMIT 1`, no field beside those of the fixture, so no `metrics` and
  no second condition; Meta: `GET` of the bare id with the campaign's `fields` and the proof; Microsoft: `Campaigns/QueryByIds` with one id; TikTok: `smart_plus/campaign/get/` whose `filtering` has one id and no other key than the wire's; LinkedIn: `GET` of one `adCampaignGroups/<id>` without a query (also what `readState` sends). A list, figures, an ad group, an ad, a
  keyword, two ids, the account itself: no. A stop pauses campaigns alone (`stopIn`, `pauseCampaign`), so no other kind is needed.
- `objectId` is the wire's id: at Google `<campaign>~<budget>~<letter>`, of which the first number is compared; at the other four the id itself, as text.
- **Where it is asked:** in `sendForRow`, only when `closedFor(…, reduces)` answered `feature_off`, `readBackOf` is given and it is no `sendWireAsPage`. True: `closedFor` is asked again with the features skipped, and **everything below runs as for every request**: `checkRequest`, `accountOf`, `owned`, `checkAccount`, `staysInAccount`, pacing, the gate. With the keys there the journal
  is never read and the member changes nothing. A database that does not answer throws, and nothing was sent.
- **A stopped or unavailable platform stays closed**: `closedFor` still asks `platformAvailable` and the stop, and `tryOnce` asks the stop once more right before it leaves. The answers are `not_available` and `platform_stopped`, as for a pause. No answer to a pause can be read back under a seal, and that is right: nothing at all leaves.
- **The token**: `connectionSource` gets `reduces` true for this read too, so it uses the token it holds while that lives and never renews one without the features. Run out: `feature_off`, and TADSS19c's way for a door that refuses stays needed.
- `sendDiscovery`, `sendManager` and `sendWireAsPage` know no such purpose.
- **No figures**: they are the second purpose, with a list and a check of their own (part 2). Do not widen this list for them. What reads a request into its parts (method, address, query, headers, body) is exported from `read-back.ts`, so that part 2 does not write it a second time.
- The new file is not in `OPEN_FILES` of `importers.test.ts`: only `index.ts` imports it.
- Keep it small: about 150 lines without tests, of which at most 15 in `index.ts`.

### Part 2: the spending figures of an account the workspace holds (`figures-read.ts`)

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
- **Stop, availability, pacing and token as in part 1**: `platform_stopped` and `not_available` stay; a connected account uses the token it holds while that lives, a managed one our manager's.
- Both origins pass. That a connected account is not read without the keys is TADSS22b's rule, not the door's.
- With the keys there neither the routes nor `ads_reads` are read. A database that does not answer throws, and nothing was sent.
- Keep it small: about 250 lines without tests, of which at most 10 in `index.ts`. `figures-read.ts` is not in `OPEN_FILES` of `importers.test.ts`.

## Done when

- `git diff` of `send-wire.test.ts` and `managed.test.ts` has added lines alone (imports may grow); the report shows `git diff --numstat` of both and names each removed line, which can only be an import

Part 1:

- **the read-back leaves**: at each stage without the features and each of the five platforms, a pause noted as under way in the journal and then the read of that campaign: it arrives, once; the same with `removed`, with state `unknown`, and for a managed account
- **added cases beside "a read and a start stay in", each `feature_off`, nothing sent, no alarm, at all five platforms:** a change of another workspace, whose campaign is read; another campaign of the same workspace; another account of the same workspace; **no lowering before it**: no change, one in `ready`, one in `sending` without `open_step`, one that is `applied`; a change that starts, one
  that sets a budget, an end day or a cap; the right change without `readBackOf`; the id of a change that is no UUID; the wire's list, figures, a read of an ad group and a write, each with `readBackOf` of a pause under way
- a read-back whose `owned` says no, or whose request names another account: `wrong_account` and the alarm, as for a pause
- **the keys are there again**: every read leaves as before, with and without `readBackOf`, and the journal is not asked (count the reads of `ads_changes`)
- platform stopped, not available, stopped between the first look and the sending: `platform_stopped` and `not_available`; a token that has run out: `feature_off`, and nothing went to the token endpoint
- `read-back.test.ts`: every `build*.json` of the five wires against the list: only `getObject` of a campaign, and LinkedIn's `readState` of a campaign, are in; each accepted request with one field, one condition, one header, one member or one id more: out. **Planted**: the journal not asked; the campaign not compared; the state not asked: each turns a case red

Part 2:

- **the figures leave**: at each stage without the features and all five platforms, both levels, the first page and a next one; at Microsoft all three requests in turn; for a connected and a managed account, and for a managed one that is closed
- **four attack cases** in `attacks/door.json`, with step `TADSS07e`, written before the code and run by `attackCase` in `send-wire.test.ts`, each at all five platforms; nothing sent in any of them: **a change shaped like a read** (Meta's `POST` to `insights`, Google's `googleAds:mutate` with a `query`, a header or member that names another method, the list's request with one member more): `feature_off`; **a read
  that names another account** (in the path, a header, the query, a second one in the list): `wrong_account` and the alarm; **another workspace's account**: its id, for which `load` finds no row: `no_account`; a row of our own whose account has its route with the other: `feature_off`; **an account the row no longer holds**: the route given back, and given back and then taken by another workspace: `feature_off`
- `feature_off` too, and nothing sent: each accepted request without `readsFigures`; the levels below; a list of objects, search words, `getAccount`, discovery and an audience search with `readsFigures`; a pause under way read as a figure; Microsoft's poll with another report id, and poll and download with no report under way
- platform stopped, not available, stopped between the first look and the sending: `platform_stopped` and `not_available`; a connected account's token that has run out: `feature_off`, nothing went to the token endpoint
- **the keys are there again**: every read leaves as before, with and without `readsFigures`, and neither the routes nor `ads_reads` are asked (count)
- `figures-read.test.ts`: every `build*.json` of the five wires against the list: those of the two levels and Microsoft's poll and download are in, all others out; each accepted request with one field, member, header, day too many or id more: out. **Planted**: the route not asked; the level not asked; the method alone asked: each turns a case red

Both:

- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/transport packages/server/test/advertising/attacks` passes, and so do the other commands of the plan for this step: `node autobuild/steps/tads-checks.mjs only TADSS07e`, `pnpm kpi:k1 --gate`
- `node autobuild/steps/phases.mjs` and `node autobuild/steps/tads-checks.mjs scope`, `attacks --step TADSS07e` exit 0; last, the full run of this step (contract section 1), which **the session** makes after the builder, ends with exit 0; the builder's report has the line `Full run: left to the session`, and the session's command puts `Verify: exit 0 in <s> s` in its place; the report has the lines `Rule 14:`, `Provides:`

## Out of scope

- Who sends the read-back and names the change (TADSS10b hands `readBackOf` and `readsFigures` on; TADSS17, 19c). Reading, storing and booking figures (TADSS22a to 22c); spending by country without the keys (TADSS22d does without); renewing a token.

## Review

By an agent that did not see the work, on Fable at high effort. **One review over both parts as one change** (the diff of the step, and the door as it stands now); say in the report that both were read. Get anything out of the door without the feature keys that is neither the read-back of a pause under way nor the figures of an account this workspace holds.
Get a read out that is not the read-back of a pause under way: by a change id of another workspace or account, a request that only looks like the list, a journal row in the wrong state. Try one purpose with the other's request, both named at once, and a route in the wrong state. Read the removed lines of the test files. A reviewer does not run the full `pnpm verify` (contract section 1).

**On `fable`/`high`** (contract section 2). Look first at: whether a start, a raise, any write or another workspace's data passes under either purpose (a guard on spending; tenant isolation). The review report has the line `Review model:`. Only when it ran
on Opus, it adds this line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS07e | second look at the two reads the door lets out without the features, both parts (a guard on spending; tenant isolation) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS07e'` |
```
