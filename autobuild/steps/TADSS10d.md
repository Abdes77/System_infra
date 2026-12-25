# TADSS10d · `owned` by kind and id, and the task of a lead file

- Mark: needs TADH and TADSS07b (`ObjectId`, `ObjectIdKind`).
- Requirements: Q41.1108. Print it in full: `node autobuild/steps/tads-checks.mjs req Q41.1108`

## Outcome

An id in a request is vouched for only as the kind of thing it is used as, at every platform; and TikTok's lead file can be fetched by the task its own
request made, and by no other.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- packages/server/src/advertising/core/owned.ts and packages/server/test/advertising/owned.test.ts; binding.ts (`ObjectId`)
- packages/server/src/advertising/transport/accounts.ts lines 700 to 870: the door compares ids without a kind and **stays as it is**
- autobuild/steps/TADS-part-a.md, A, point 1; packages/server/src/advertising/wire.ts lines 306 to 400 (the inputs of the operations)

## Owns

- packages/server/src/advertising/core/owned.ts, core/lead-task-port.ts, core/named-ids.ts, core/context.ts
- packages/server/test/advertising/{owned,lead-task-port,named-ids,context}.test.ts, attacks/foreign-ids.json (added cases)

## Do not change

- `transport/**`.
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `sourcesOf(db, { accountId, ids: readonly ObjectId[], recorded: readonly ObjectId[], namedAs })`. Each id is looked up **as its kind** (order 510):
  `campaign`, `ad_group`, `ad`, `keyword`, `lead_form`, `conversion` in `ads_objects.kind` (a form also by its route); `identity` in the account's row or its live
  route `page`; `place`, `target`, `image`, `video`, `dataset`, `lead`, `call_to_action` in `ads_assets.kind` of the **same tenant and account**
  (`call_to_action` comes into the table with TADT2's 4198; until then nothing is stored and the answer is no); `report` in `ads_reads.report_id`; `billing_setup` (Google's), `account_budget` (Google's, and Microsoft's insertion order) and `extension` (Microsoft's) from what **reads or creates of this very change** gave (`recorded`), an `account_budget` also from
  `ads_accounts.bindings`. The right id under another kind is
  no source. `recorded` holds kinds too: what an answer gave is recorded as what was asked for. A text in two kinds: the asked one counts.
- **What the door counts, and as what it is vouched for** (sweep of 25 December 2026 over 874 recorded requests, the fixtures of all five wires in `main` and of Google's in pull request 228, through `named()` of transport/accounts.ts):

  | Wire | Members and places the door reads as an object or identity | Kind |
  | --- | --- | --- |
  | Google | `campaigns`, `campaignBudgets` (a part of our campaign id); `adGroups`, `assetGroups`; `adGroupAds`; `adGroupCriteria`; `assets` | `campaign`; `ad_group`; `ad`; `keyword`; `image`, `lead_form` |
  | | `productDestinationId`; `accountBudgets`; `billingSetups` | `conversion`; `account_budget`; `billing_setup` |
  | Meta | `campaign_id`, `adset_id`, an id in the path; `page_id`; `image_hash`; `video_id`; `lead_gen_form_id`, `form_id`; `lead_id`; `pixel_id`, `dataset_id` | as the operation says; `identity`; `image`; `video`; `lead_form`; `lead`; `dataset` |
  | Microsoft | `CampaignId(s)`, `AdGroupId(s)`, `AdIds`, `KeywordIds`, `EntityId`, `Id`; `AdExtensionId`; `ConversionName`; `ReportRequestId`; `InsertionOrder.Id`; `MediaId` | as the operation says; `extension`; `conversion` (its name is its id); `report`; `account_budget`; `image` |
  | TikTok | `campaign_id(s)`, `adgroup_id(s)`, `smart_plus_ad_ids`; `identity_id`; `video_id`; `web_uri`; `page_id`; `audience_ids`; `event_source_id`; `lead_id`; `task_id`; `call_to_action_id` | `campaign`, `ad_group`, `ad`; `identity`; `video`; `image`; `lead_form`; `target`; `dataset`; `lead`; `task`; `call_to_action` |
  | LinkedIn | URNs `sponsoredCampaignGroup`, `sponsoredCampaign`, `sponsoredCreative`; `organization`; `image`; `adForm`; `llaPartnerConversion`; `leadGenFormResponse` | `campaign`, `ad_group`, `ad`; `identity`; `image`; `lead_form`; `conversion`; `lead` |

  Calls of our manager (`sendManager`) are not vouched for here.
- `makeOwned`, the limit of 200 and "one source, equal text" stay. `door` gets the plain texts, as before.
- **The request itself is compared** (`named-ids.ts`): `idsOfInput(operation, input): ObjectId[]`, a table from the input's members to kinds (`campaignId`, `adGroupId`,
  `adGroupIds`, `conversionId`, `identityId`, `formId`, `id` with its `kind`, `parentId` by the parent of that kind, …) over every operation of `wire.ts`. Every id found
  there must stand in the step's `objectIds` under that kind, else nothing is sent: so two of our own ids in swapped places are refused.
  An extra of a binding goes through the same table. **A member named `id` or `ids`, or ending in `Id` or `Ids`, at any depth, that the table lacks throws at once**, and the binding adds its line. The kind of a plain `id` comes from the operation and
  the path, never from a neighbouring `kind`: `targeting.places[].id`, `targeting.targets[].id`, `videoState`, `getLead`.
- **Kind `task`** (orders 456, 510; TikTok's lead file). The state is TADI's; here is the narrow port it fills:
  `interface LeadTaskPort { holds(db: TenantDb, asked: { accountId: string; formId: string; taskId: string }): Promise<boolean> }`, `registerLeadTasks(port)`,
  `leadTasks()`. A task has a source only when the same request names **exactly one** `lead_form` that is owned, and the port answers `true` for that account and form.
  No port, another answer, a throw: no. Never from `recorded`, never from a row of ours, never kept for a second request.
  The request that makes the task names the form alone; `[]` is never a way round (the door refuses it for a managed row).
- **`core/context.ts`, the only maker of a `WireContext`** (TADI waits for it): `wireContext(account, now)`. `currencyDigits` comes from `@erp/money` and nowhere else; `isCurrency` is asked **first**, because `currencyDigits` answers 2 for a code nobody knows: an unknown currency is
  refused with `currency_unknown`, nothing is sent and nothing is read as an amount (docs/DECISIONS.md, chain E, 25 December 2026; four of five wires trusted this number).
- Every caller there is today (`free-half`, `linear`) is changed to the new form; there is no overload that takes a bare text.

## Done when

- the attack cases of order 456, each with a managed and a connected account: tenant B's task in A's request; a task of A's other account; a task of A's
  other form; a task the port never held; a task taken from another call's answer; no port: nothing is vouched for
- for each kind the same text stored under every other kind: refused; at all five platforms a tie with campaign and conversion swapped, an upload with its
  picture and an ad swapped: refused, by the source and by `idsOfInput`
- **the list cannot fall behind**: `named-ids.test.ts` gives every recorded request of the five wires' fixtures to the door's `named()` and wants a kind for each id of role `object` or `identity`, by member and operation; it also reads the member names of `MEMBERS` in transport/accounts.ts as text and wants a line for each (fewer than 60 found: it fails, the file has another form). A planted new
  member turns it red
- a `call_to_action` of another tenant and of another account: refused; none stored: no
- `named-ids.test.ts` walks every operation of `wire.ts` with an example input (a new operation without a line fails); an extra with `id`, `ids`, `fooId` three levels down and none of them in the table: refused
- `context.test.ts`: every code of `@erp/money` with its digits, **and each of them against the digits each wire wants**: a currency a wire would refuse is refused here, before anything leaves, so that neither a `TypeError` of a build nor an answer of class `unknown` ever comes from digits; KWD, JPY and HUF among them, small letters, an unknown code: refused before the door is asked; a test over the sources finds no second maker of `currencyDigits`
- the cases A2-1 to A2-6 still pass unchanged but for the kind
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/owned.test.ts packages/server/test/advertising/lead-task-port.test.ts
  packages/server/test/advertising/named-ids.test.ts packages/server/test/advertising/context.test.ts packages/server/test/advertising/linear.test.ts` passes
- `node autobuild/steps/phases.mjs` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS10d` exit 0; last, **builder only**,
  `node autobuild/steps/tads-checks.mjs save TADSS10d` (contract section 1); the report has `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`

## Out of scope

- The state of the tasks and the reader (TADI); sending (TADSS10b).

## Review

By an agent that did not see the work, on Fable at high effort. With ids that are all the tenant's own, build a request that acts on the wrong one of them; then
fetch another tenant's leads by a task id. A reviewer does not run the full `pnpm verify` (contract section 1).

**On `fable`/`high`** (contract section 2). Look first at: `owned` by kind and id at every platform, and the task of a lead file (tenant isolation). The review report has the line `Review model:`. Only when it ran on
Opus, it adds this line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS10d | second look at `owned` by kind and id at every platform, and the task of a lead file (tenant isolation) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS10d'` |
```
