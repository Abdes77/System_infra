# TADTS06 · Create a campaign, stopped; names, repeats, days and zones

## Outcome

A campaign can be created at TikTok that is stopped, has exactly the daily budget the guard allowed, cannot
raise it by itself, and is created once however often the request is repeated. TikTok's own default is to
start at once, so the status is always sent.

## Read

- autobuild/SPEC.md Q41.910 (all of it: the refusals for start, end, bid and targeting are checked here too)
- docs/design/part-41.md 4.4 ("A lost answer cannot spend") and 4.5
- docs/research/advertising-wire-tiktok.md: `createCampaign`, `createAdGroup`
- packages/ads-wire-tiktok/src/** and test/support.ts, test/open.ts

## TikTok's pages

1843312852800706 (campaign); of 1843314887930946 (ad group) the rows on schedule, age, gender, languages, bid and targeting mode; 1737586324313089 (zones); 1745292444424193 (bids).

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

- packages/ads-wire-tiktok/src/{create-campaign,request-id,names,targeting,bid}.ts, src/days.ts (additions), src/answer.ts
  (`sameAsSent`); its lines in src/index.ts, src/notes.ts, src/vendor/words.json, test/open.ts; test/create-campaign.test.ts,
  test/request-id.test.ts, test/names.test.ts, days tests (additions); fixtures; the two document sections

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

- **request-id.ts**: `requestId64(id)`: the first 8 bytes of SHA-256 (`@noble/hashes/sha2.js`) with the top bit
  cleared, as decimal text by `BigInt`, 0 becomes 1; `requestId32(id)` the same from 4 bytes, for TADTS13.
  Fixed test values, computed once with `node:crypto` in the test.
- **names.ts**: `checkName(name, field, max = 512)`: emoji refused (`emoji`; keycap, flag and joined ones too, digits and `#`
  not), Chinese, Japanese and Korean count 2 (Unicode script classes in a regular expression, no package), over the limit `too_long`. Never cut: the marker is last.
  `checkMarked(name, marker)`: a name that does not contain its `marker` is `marker_missing`, for all three creates: it could never be found again.
- **days.ts** adds `startOfDayUtc(day, zone)`, `endOfDayUtc(day, zone)` (local 00:00:00 and 23:59:59 as TikTok's UTC
  text) and `startTime(ctx, startDay)` (the later of the start and `ctx.now`). A midnight that does not
  exist or exists twice is decided and tested, for the end always the earlier instant of the two. No
  clock is read; an impossible day is `day_invalid`. `runTimes(ctx, startDay, endDay)` gives both instants and refuses with `day_invalid` an end
  that is not after the start (the start is already the later of `startDay` and `ctx.now`); both creates use it, so no campaign is made that is over.
- **targeting.ts** and **bid.ts**: the checks of Q41.910 as functions that refuse or answer the plain result
  (`targetingOf(ctx, input)`, `bidOf(goal, bid, ctx)`). `createCampaign` only calls them, so that no campaign is
  made whose ad group must fail; TADTS07 completes them with TikTok's fields.
- **createCampaign**: `POST /smart_plus/campaign/create/`. Always sent: `operation_status` (`DISABLE` for `paused`),
  `request_id`, `budget_optimize_on: true`, `budget_mode: 'BUDGET_MODE_DYNAMIC_DAILY_BUDGET'`, `budget`,
  `budget_auto_adjust_strategy: 'UNSET'`, `campaign_name`. Goal `leads`: `LEAD_GENERATION`; `visits`, `sales`:
  `WEB_CONVERSIONS` with `sales_destination: 'WEBSITE'`; `calls` refused. `special_industries` from `categories`;
  `political` is `political_not_allowed`. A kind other than `feed`, `dailyMinor` null, `negativeKeywords` or
  `localServices` is `not_supported`. TikTok takes `special_industries` only from advertisers registered in the
  US or Canada: the wire cannot know that, so the note says it. TikTok's smallest daily budget (50 US dollars in one table, 20 on another page) is not
  checked here either: the kernel has it, the note names both, and TikTok refuses what is too small.
- **What counts as success**: `code` 0 and `campaign_id`. The page returns the campaign as made: when `operation_status`, `budget`, `budget_mode`
  or `budget_auto_adjust_strategy` is returned and differs from what was sent, the answer is `unknown`, not success, so that the server reads
  it back; so is an answer without the id. `sameAsSent(sent, data, fields)` in answer.ts does it for TADTS07 and TADTS08 too (amounts compared as
  amounts: 25.5, 25.50 and "25.5" are the same).
- An error fixture for 40050: class `conflict`, outcome `unknown`.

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
nohup setsid bash .tmp/tadt/verify.sh TADTS06 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tadt/verify-TADTS06.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tadt/verify-TADTS06.log
```

Repeat the last line until `VERIFY-END` shows. Only `VERIFY-END exit 0` counts; the report then holds the line
`Verify: exit 0 in <n> s`. The gate reads `.tmp/tadt/verify-TADTS06.json` and refuses a run that started before the last change in
the package: after any later edit there, run it again. A failing test outside this package (autobuild/CHAIN_E.md,
difference 12): run that file alone; when it passes alone, add a row to autobuild/FINDINGS.md (finding id with TADT in it: file, test,
runs, passes alone) and the same to the report, and run the full verify again, alone in the container (nothing else runs beside it), until it
ends with exit 0. Only a test that also fails alone, or the same test red in four full runs, is `STATUS: BLOCKED` with the outputs. Never
raise a limit, skip, loosen or repair another track's test.

## Done when

- the plan's fixture check passes: every operation of this step has build, answer and error fixtures with page and day, a complete `WIRE_NOTES` entry, and is out of `test/open.ts`
- a build fixture per goal and one with a restricted category; every refusal named above has a test, `marker_missing` and an end before the start among them
- answers whose status, budget, budget mode or adjust strategy differs from the request, or without an id, are `unknown` (one test each)
- day tests cover New York, Los Angeles, Phoenix, `Etc/GMT+5`, Berlin and Santiago around both clock changes of 2027, in both environments
- the same `requestId` gives the same body twice; two different ones never the same `request_id` over 10,000 made-up ids
- the gate's commands under "Commands" exit 0, the full verify ran to its end, and the report has its `Verify:` line
- the report has `Not confirmed:` and `For the chain session:` ("none" when there is nothing), and `Rule 14:` when something generic was written or taken

## For the reviewer

You did not see the work. Open TikTok's pages yourself and compare every fixture with them, then the code with the fixtures, then the tests with the requirement. Look for any input that yields a body with another status than asked, a missing status, a higher budget than `dailyMinor`, or an end after `endDay`.
If you changed a file, run `pnpm test packages/ads-wire-tiktok` and the three `node tools/verify.mjs --only …` phases until they pass. You do not
run the full `pnpm verify`: this sentence replaces 'keep "pnpm verify" passing' of your prompt (nothing outside this package
imports it, and TADTS15 runs the full verify on the final code).
This review was owed to Fable and runs on Opus: append to autobuild/FABLE_OWED.md the line
`- TADT TADTS06: independent review of campaign creation: stopped explicitly, a budget that cannot raise itself, one creation per request id, end days across clock changes (spending) (was fable high, ran on opus high) — commits: <sha of "TADTS06: …">, review commit of TADTS06`
(`git log --format=%h --grep='^TADTS06: ' -1`). This brief allows you that one line there; the gate looks for it.

## Out of scope

- The ad group's request (TADTS07), ads (TADTS08), changes (TADTS09).
