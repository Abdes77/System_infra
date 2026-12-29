# TADSS07e · [needs TADH] The door lets the read-back of a pause out

- Mark: needs TADSS15a (the journal) and the door as it is in `main`. **The one step that may change `advertising/transport/`** beside `wire-types.ts`: leave and limit are in docs/DECISIONS.md ("TADS, replan of 29 December 2026") and in autobuild/SPEC.md, "Existing files the track edits".
- Requirements: Q41.1107, Q41.1143. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1107 Q41.1143`

## Outcome

A workspace without the feature keys can not only send a pause, it can also learn whether it took effect: one read, of the one campaign its own journal is pausing at this moment. Every other read, every start, every raise and every write stays refused as today.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it; section 8 above all)
- packages/server/src/advertising/transport/{index,connected,reduces}.ts (all), request.ts (`addressParts`, `bodyText`), accounts.ts (`checkTenant`, `LINKEDIN_DRAFT`)
- packages/db/migrations/tenant/4112_ads_changes.sql, packages/server/src/advertising/changes/journal.ts (`ChangeRow`, `noteOpenStep`); packages/ads/src/change.ts (`set_status`)
- packages/server/test/advertising/transport/{send-wire,managed,reduces,importers}.test.ts, support.ts (`stagedTenants`); `getObject/` in packages/ads-wire-*/test/fixtures, and `getObject` in packages/ads-wire-*/src/objects.ts
- docs/ARCHITECTURE.md, the section with "Features of the tenant" (what the door asks), and the one that names `reduces.ts`

## Owns

- packages/server/src/advertising/transport/read-back.ts (new), index.ts (one member of `SendInput` and a few lines of `sendForRow`), connected.ts (**comments alone**)
- packages/server/test/advertising/transport/read-back.test.ts (new); send-wire.test.ts and managed.test.ts (**added cases alone**)
- docs/ARCHITECTURE.md (the two places that say what leaves without the features), tools/test/count-baseline.json

## Do not change

- **Every existing case and assertion of `send-wire.test.ts`, "a read and a start stay in" above all.** Can the step not be done without changing one: stop, `STATUS: BLOCKED`, and name the exact line. The same holds for the other tests of `transport/`.
- Every other file of `transport/`: `fake.ts` and `page.ts` get an edit of TADR's, which must merge with this one; `reduces.ts`, `accounts.ts`, `discovery.ts` and `managed.ts` need none. No signature of `closedFor`, `connectionSource` or `onlyReduces` changes.
- `changes/journal.ts` and every migration: this step only reads the table.
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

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
- **No figures.** The last days of spending of a workspace without the keys stay in (the limit of the leave). TADSS22b and 24b know it; do not widen the list for them.
- The new file is not in `OPEN_FILES` of `importers.test.ts`: only `index.ts` imports it.
- Keep it small: about 150 lines without tests, of which at most 15 in `index.ts`.

## Done when

- `git diff` of `send-wire.test.ts` and `managed.test.ts` has added lines alone (imports may grow); the report shows `git diff --numstat` of both and names each removed line, which can only be an import
- **the read-back leaves**: at each stage without the features and each of the five platforms, a pause noted as under way in the journal and then the read of that campaign: it arrives, once; the same with `removed`, with state `unknown`, and for a managed account
- **added cases beside "a read and a start stay in", each `feature_off`, nothing sent, no alarm, at all five platforms:** a change of another workspace, whose campaign is read; another campaign of the same workspace; another account of the same workspace; **no lowering before it**: no change, one in `ready`, one in `sending` without `open_step`, one that is `applied`; a change that starts, one
  that sets a budget, an end day or a cap; the right change without `readBackOf`; the id of a change that is no UUID; the wire's list, figures, a read of an ad group and a write, each with `readBackOf` of a pause under way
- a read-back whose `owned` says no, or whose request names another account: `wrong_account` and the alarm, as for a pause
- **the keys are there again**: every read leaves as before, with and without `readBackOf`, and the journal is not asked (count the reads of `ads_changes`)
- platform stopped, not available, stopped between the first look and the sending: `platform_stopped` and `not_available`; a token that has run out: `feature_off`, and nothing went to the token endpoint
- `read-back.test.ts`: every `build*.json` of the five wires against the list: only `getObject` of a campaign, and LinkedIn's `readState` of a campaign, are in; each accepted request with one field, one condition, one header, one member or one id more: out. **Planted**: the journal not asked; the campaign not compared; the state not asked: each turns a case red
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/transport` passes, and so do the other commands of the plan for this step: `node autobuild/steps/tads-checks.mjs only TADSS07e`, `pnpm kpi:k1 --gate`
- `node autobuild/steps/phases.mjs` and `node autobuild/steps/tads-checks.mjs scope`, `attacks --step TADSS07e` exit 0; last, **builder only**, `node autobuild/steps/tads-checks.mjs save TADSS07e` (the full `pnpm verify`; contract section 1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`, `Provides:`

## Out of scope

- Who sends the read-back and names the change (TADSS10b hands `readBackOf` on; TADSS17, 19c); figures without the keys; renewing a token.

## Review

By an agent that did not see the work, on Fable at high effort. Get a read out that is not the read-back of a pause under way: by a change id of another workspace or account, a request that only looks like the list, a journal row in the wrong state. Read the removed lines of the two test files. A reviewer does not run the full `pnpm verify`
(contract section 1).

**On `fable`/`high`** (contract section 2). Look first at: whether anything but this one read passes without the features, and that no start and no raise does (a guard on spending; tenant isolation). The review report has the line `Review model:`. Only when it ran
on Opus, it adds this line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS07e | second look at the read-back the door lets out without the features (a guard on spending; tenant isolation) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS07e'` |
```
