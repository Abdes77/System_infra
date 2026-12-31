# TADTS07 · Create an ad group; targets

## Outcome

An ad group can be created with its end day, bid and targeting exactly as asked, or is refused before any
request. TikTok ignores settings that do not fit its targeting mode without an error; here nothing asked
for is ever left out silently. Places and interests can be searched for the ids that request needs.

## Read

- autobuild/SPEC.md Q41.906, Q41.910 (ad group, bid, dates, targeting), Q41.914
- docs/design/part-41.md 4.5 (end dates)
- docs/research/advertising-wire-tiktok.md: `createAdGroup`, `findTargets`, "Corrections to the spec"
- packages/ads-wire-tiktok/src/{targeting,bid,days,names,request-id,create-campaign}.ts, src/vendor/words.json, test/support.ts

## TikTok's pages

1843314887930946 (156 KB: grep), 1843324592169986 (lead campaign, cost target), 1739381236849665 (special categories), 1847839827327106 (what each targeting mode allows), 1761236883355649 (places), 1796638342793218 (interests), 1737174886619138 (languages), 1745292444424193 (bids).

Read them this way (tried on 21 December 2026; the portal page itself is an empty shell for a program):

```sh
mkdir -p .tmp/tadt; id=1843314887930946; f=.tmp/tadt/doc-$id.md
[ -s $f ] || curl -sS -m 60 "https://business-api.tiktok.com/gateway/api/doc/client/node/get/?doc_id=$id&language=ENGLISH" | node -e 'let s="";process.stdin.on("data",(d)=>{s+=d}).on("end",()=>{const j=JSON.parse(s);if(j.code!==0)throw new Error(s.slice(0,300));console.log("# "+j.data.title+"\n"+j.data.content)})' > $f
wc -c $f; grep -nE '^[|#]+ *(request_id|budget) ' $f | cut -c1-900
```

Pages reach 156 KB: grep the rows you need (`|`, `#|`, `##|` give the nesting), never print a whole
one. An unknown id: grep the title in the tree, `…/gateway/api/doc/client/platform/tree/get/?identify_key=c0138ffadd90a955c1f0670a56fe348d1d40680b3c89461e09f78ed26785164b&language=ENGLISH`.
Enumerations are doc 1737174886619138. Help articles (`https://ads.tiktok.com/help/article/<slug>`):
`curl -sSL`. WebFetch reads the same addresses but answers through a small model: never take a field
name from it alone. **On that host only `/gateway/api/doc/client/` may be requested; `/open_api/` is the
advertising API and is never called.** If the network refuses an address, do not work around it: write
the shape as not confirmed. (The line "Network" of the rules' environment is older than this.)

## Owns

- packages/ads-wire-tiktok/src/{create-ad-group,find-targets,targeting,bid}.ts; its lines in src/index.ts, src/notes.ts,
  src/vendor/words.json, test/open.ts; test/create-ad-group.test.ts, test/targeting.test.ts,
  test/find-targets.test.ts; fixtures of the two operations; the two document sections

## Do not change

- `packages/ads-wire-tiktok/src/wire.ts`, `test/wire-copy.test.ts`, `package.json`; the frozen `test/conformance.test.ts`, `test/support.ts`, `test/account-of.test.ts` (TADTS03b: they define what every operation must meet); any other package, app or tool; autobuild/ beyond your report

## Rules of this track

- No call to TikTok's API, no account, no real credential, nothing that spends money. Ids, names and
  addresses in fixtures are made up; the only credential text is `{{secret:oauthAccessToken}}`.
- What wins: `src/wire.ts` (the contract), then TikTok's page for a vendor fact, then this brief, then
  autobuild/SPEC.md. A page that says otherwise than the spec: follow the page, write a
  `docs/DECISIONS.md` line. A mistake in the contract itself: `STATUS: BLOCKED`, naming the member.
- Node runs these files without a build step: imports end in `.ts`, JSON with `with { type: 'json' }`,
  no `enum`, namespace or parameter property. No `node:` module and no `@erp/` package in `src`.
- `no-crm-code` refuses the words `company`, `contact`, `deal`, `companies` in `src` code, as names and in
  strings (`contact_info` passes). TikTok's key `company` stands in `src/vendor/words.json` only.
- What could not be confirmed: `confirmed: false` with the reason in the fixture and in `WIRE_NOTES`, a
  line under `Not confirmed:` in the report, and a line `- TADT-5, <operation>: …` at the end of the
  section `## Advertising: the TikTok wire (track TADT)` of docs/HUMAN_TODO.md (live check:
  `node tools/ads/live-tiktok.mjs`, built by track TADT2).
- Refusals use `refuse(code, field)`: beside the codes of Q41.906 there are `day_invalid` (an impossible day, an end not
  after its start), `amount_invalid` (negative, fractional or unsafe), `id_invalid` (an id of another form) and `marker_missing`.
- Decisions: lines `- <step id>: …` at the end of the section `## Final build, track TADT` of
  docs/DECISIONS.md. No other line of a document changes.

## Fixtures (written from the page before the code)

`packages/ads-wire-tiktok/test/fixtures/<operation>/{build,answer,error}<-name>.json`; the folder of a manager
operation is `manager.<name>`. The form is the comment at the top of `test/support.ts`: each file has
`source: { page, read, confirmed, note }` (`page` is `https://business-api.tiktok.com/portal/docs?id=<number>`,
`read` the day you read it), `ctx`, `input`, and `request` with `account` (build), `response` with `value`
(answer) or `response` with `error` (error). A body with ids of 16 digits and more is given as
`bodyText`. `test/conformance.test.ts` runs every fixture; take the built names out of `test/open.ts`.

## Interfaces

- **createAdGroup**: `POST /smart_plus/adgroup/create/`, with `request_id`, `operation_status` (`ENABLE` for
  `active`, `DISABLE` for `paused`), `campaign_id`, `adgroup_name`. `dailyMinor` not null is `not_supported`: the
  budget is the campaign's, and no budget field is sent. `leads`: `promotion_type: 'LEAD_GENERATION'`,
  `promotion_target_type: 'INSTANT_PAGE'`, `optimization_goal: 'LEAD_GENERATION'`. `visits`, `sales`:
  `WEBSITE` with `TRAFFIC_LANDING_PAGE_VIEW`, or `CLICK` for `max_clicks`. `billing_event` `CPC` for `CLICK`, else
  `OCPM`. `placement_type: 'PLACEMENT_TYPE_NORMAL'`, `placements: ['PLACEMENT_TIKTOK']`.
- **Dates**: always `schedule_type: 'SCHEDULE_START_END'` with `schedule_start_time` and `schedule_end_time` in UTC from
  `runTimes` of days.ts, which refuses an end that is not after the start (`day_invalid`). The end can never be left out. `checkMarked` on the
  name; `campaignId` and every target and place id by `checkId` (`id_invalid`).
- **Bid**: `BID_TYPE_NO_BID` without an amount; `max_clicks` with `maxClickMinor`: `BID_TYPE_CUSTOM` and `bid_price`;
  `target_cost`: `BID_TYPE_CUSTOM` and `conversion_bid_price`. `max_clicks` for leads, `target_cost` without an
  amount, `maxClickMinor` with another strategy: `bid_not_supported`. A cost target for a lead form is allowed: doc
  1843324592169986 states it and has an example, though the path's own page does not list `LEAD_GENERATION`: send it, that fixture names the guide.
- **Targeting** (in `targeting_spec`, names from the page): `location_ids` from `platform` places, none is
  `place_missing`; a radius is `place_radius`; an excluded place `place_excluded`. `languages` by the table in
  words.json (language part of BCP 47; the 41 codes of doc 1737174886619138; unknown refused with `not_supported`, Danish and Norwegian, `da`, `no`,
  `nb`, `nn`, among them: TikTok has no code for them). Ages only as a union of 18-24, 25-34, 35-44,
  45-54, 55+ (`age_range`); 13 to 17 never. `interest` to `interest_category_ids`, `audience` to `audience_ids`, other
  facets `not_supported`.
- **Targeting mode.** `AUTOMATIC` with `suggestion_audience_enabled: false` and `spc_audience_age: 'OVER_EIGHTEEN'` when no age, gender or target is asked, or
  only 18 and older; 25 and older alone is `AUTOMATIC` with `OVER_TWENTY_FIVE`. Everything else is `MANUAL` and then **always** has `age_groups` (all five
  adult groups, `AGE_18_24` to `AGE_55_100`, when no age was asked: without them TikTok sets 18+ only in some cases) and `gender`
  (`GENDER_UNLIMITED` for `all`). Never a field of the other mode: TikTok ignores it without an error.
- **Restricted category** (`housing`, `employment`, `credit`): never `AUTOMATIC`. Doc 1739381236849665 wants automatic targeting disabled, "Otherwise, an error
  will occur": send `MANUAL`, the five adult groups and `GENDER_UNLIMITED`. With any age, gender or target asked it is `restricted_targeting`.
  The page is written for the older paths: say so in the note.
- **What counts as success**: `code` 0 and `adgroup_id`; a missing id is `unknown`. When `operation_status`, `schedule_type`, `schedule_end_time`,
  `bid_type`, `bid_price` or `conversion_bid_price` is returned and differs from what was sent, the answer is `unknown` (`sameAsSent`): an ad group
  that TikTok made without an end day must not read as made as asked. Error fixture for 40050: `conflict`, outcome `unknown`.
- **Not sent, and that is allowed** (these two and no others; the note names them): `marker` (it stands in the name), `campaignKind` (always `feed`,
  another kind is refused). `categories` have no field here (TikTok keeps them on the campaign) but decide the targeting mode.
- **findTargets**: `place`: `POST /tool/targeting/search/` (`effect: 'read'`), `search_type: 'FUZZY_SEARCH'`, one text in
  `keywords`, `region_codes` from `country`, the same placements, `geo_types` without `ZIP_CODE`, and the **required** `objective_type: 'LEAD_GENERATION'` and
  `promotion_type: 'LEAD_GENERATION'` (the input names no goal; the pair of a lead form; say it in the note). Rows are `targeting_tag_list`; only
  `status_info.status` `ENABLED`; the id is `geo.geo_id`; the label names place, kind and country. `interest`: `GET /targeting/search/` with the **required**
  `targeting_type: 'INTEREST_AND_BEHAVIOR'`, `sub_targeting_types: ['GENERAL_INTEREST']` and one text in `search_keywords` (at most 100 characters,
  `too_long`); the answer `general_interest.search_result` is a **map** from the keyword to a list of `id` and `name`. Other kinds `not_supported`.

## Commands

First `pnpm --filter @erp/ads-wire-tiktok typecheck`, `pnpm exec biome check packages/ads-wire-tiktok`,
`pnpm test packages/ads-wire-tiktok`. Then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`
(the gate runs these again). Last, when every other file is final, one full verify to its end, in the
background, with nothing edited meanwhile (measured here on 21 December 2026: 1,437 s):

```sh
mkdir -p .tmp/tadt; cat > .tmp/tadt/verify.sh <<'SH'
L=.tmp/tadt/verify-$1; rm -f $L.json; pg_ctlcluster 16 main start; s=$(date +%s)
pnpm verify > $L.log 2>&1; c=$?; cp .tmp/verify/vitest.json $L.json
echo "VERIFY-END exit $c in $(( $(date +%s) - s )) s" >> $L.log
SH
nohup setsid bash .tmp/tadt/verify.sh TADTS07 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tadt/verify-TADTS07.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tadt/verify-TADTS07.log
```

Repeat the last line until `VERIFY-END` shows. Only `VERIFY-END exit 0` counts; the report then holds the line
`Verify: exit 0 in <n> s`. The gate reads `.tmp/tadt/verify-TADTS07.json` and refuses a run that started before the last change in
the package: after any later edit there, run it again. A failing test outside this package (autobuild/CHAIN_E.md,
difference 12): run that file alone; when it passes alone, add a row to autobuild/FINDINGS.md (finding id with TADT in it: file, test,
runs, passes alone) and the same to the report, and run the full verify again, alone in the container (nothing else runs beside it), until it
ends with exit 0. Only a test that also fails alone, or the same test red in four full runs, is `STATUS: BLOCKED` with the outputs. Never
raise a limit, skip, loosen or repair another track's test.

## Done when

- the plan's fixture check passes: every operation of this step has build, answer and error fixtures with page and day, a complete `WIRE_NOTES` entry, and is out of `test/open.ts`
- build fixtures: leads, landing page views, clicks with a price, cost target, manual targeting without an age, 25 and older, restricted category
- a table test over every allowed and refused age span from 13 to 100, and every refusal named above
- answers without an id, or with another status, schedule type, end time, bid type or bid than asked, are `unknown` (one test each)
- a test proves that each member of `CreateAdGroupInput` that is not empty changes the body or is refused, but for the two named exceptions
- the gate's commands under "Commands" exit 0, the full verify ran to its end, and the report has its `Verify:` line
- the report has `Not confirmed:` and `For the chain session:` ("none" when there is nothing), and `Rule 14:` when something generic was written or taken

## For the reviewer

You did not see the work. Open TikTok's pages yourself and compare every fixture with them, then the code with the fixtures, then the tests with the requirement. Take each input member in turn and ask what happens if TikTok ignores it: money, a breach of advertising rules, or nothing. The first two must be refused or sent in a mode where TikTok obeys.
If you changed a file, run `pnpm test packages/ads-wire-tiktok` and the three `node tools/verify.mjs --only …` phases until they pass. You do not
run the full `pnpm verify`: this sentence replaces 'keep "pnpm verify" passing' of your prompt (nothing outside this package
imports it, and TADTS15 runs the full verify on the final code).
This review was owed to Fable and runs on Opus: append to autobuild/FABLE_OWED.md the line
`- TADT TADTS07: independent review of ad group creation: end day, bid, targeting that TikTok would silently ignore, restricted categories (spending) (was fable high, ran on opus high) — commits: <sha of "TADTS07: …">, review commit of TADTS07`
(`git log --format=%h --grep='^TADTS07: ' -1`). This brief allows you that one line there; the gate looks for it.

## Out of scope

- Ads (TADTS08). Changing an ad group (TADTS09). A pixel: the contract has no field for it.
