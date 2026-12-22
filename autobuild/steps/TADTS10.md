# TADTS10 · Daily figures

## Outcome

The server gets spending, impressions, clicks, leads and value per day for the account, campaigns, ad groups and
ads. The spending is what the guard and the invoices count with, so an unreadable spending is an error and
never 0, and it is rounded up.

## Read

- autobuild/SPEC.md Q41.903 (amounts), Q41.907, Q41.915; docs/design/part-41.md 4.2 (settled days)
- docs/research/advertising-wire-tiktok.md: `readFigures`
- packages/ads-wire-tiktok/src/{request,answer,amount,cursor}.ts, test/support.ts

## TikTok's pages

1740302848100353 (37 KB), 1751443975608321 (filters and their defaults), 1854103649826817 (what `ad_id_v2` counts), and the page of basic report metrics the first one links to.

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

- packages/ads-wire-tiktok/src/figures.ts; its lines in src/index.ts, src/notes.ts, test/open.ts; test/figures.test.ts;
  fixtures; the two document sections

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

- `GET /report/integrated/get/`, `report_type: 'BASIC'`, 1,000 rows a page, `maxResponseBytes` 4,194,304, the page's `data_level` for each
  level, `dimensions` the id and `stat_time_day`, days in the account's zone, `start_date` and `end_date` as given. More than 30 days
  is `range_too_long`; an end before the start or an impossible day is `day_invalid`.
- **Spending of removed objects.** Without a filter TikTok's synchronous basic report leaves deleted objects out (`STATUS_NOT_DELETE`, doc
  1751443975608321), and their spending would vanish from the guard. So `filtering` always holds, for the level asked, `campaign_status`,
  `adgroup_status` or `ad_status` with `filter_type: 'IN'` and `filter_value: '["STATUS_ALL"]'` (text). A field of another level is an error at
  TikTok, so level `account` has none: check on the page whether its sum includes deleted objects, and say it in the note.
- Levels `account` (`advertiser_id`), `campaign`, `ad_group`, and `ad` with **`ad_id_v2`**: `ad_id` is the creative and matches nothing we
  made. `keyword` is `not_supported`.
- `spendMinor` from `spend`, rounded **up**, never from `billed_cost`, which leaves out credit. `leads` is `onsite_form` plus `form`, not
  `conversion`. `valueMinor` is `total_complete_payment_rate`, which TikTok's page calls "Purchase value (website)". Confirm each
  metric's name and meaning on the page; if `onsite_form` and `form` can count one lead twice, say so in the note.
- A count given as `-` or missing is 0; a `spend` that is missing, `-` or unreadable makes the whole answer an error of class `unknown`.
- `day` is the first ten characters of `stat_time_day`; a row outside the asked range or with another id than text of digits is an
  error. Two rows with the same id and day are an error: adding or dropping one would both be a guess.
- **A cut answer.** Above 20,000 objects TikTok leaves the rest out and says so only in the header `x-tt-ads-throttle` (doc 1740302848100353). An answer with
  that header is an error of class `unknown`, code `x_tt_ads_throttle`, never a page: spending would be missing.
- Paging by `page_info`: `nextCursor` null on the last page; a page number that does not match the cursor is an error.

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
nohup setsid bash .tmp/tadt/verify.sh TADTS10 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tadt/verify-TADTS10.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tadt/verify-TADTS10.log
```

Repeat the last line until `VERIFY-END` shows. Only `VERIFY-END exit 0` counts; the report then holds the line
`Verify: exit 0 in <n> s`. The gate reads `.tmp/tadt/verify-TADTS10.json` and refuses a run that started before the last change in
the package: after any later edit there, run it again. A failing test outside this package (autobuild/CHAIN_E.md,
difference 12): run that file alone; when it passes alone, add a row to autobuild/FINDINGS.md (finding id with TADT in it: file, test,
runs, passes alone) and the same to the report, and run the full verify again, alone in the container (nothing else runs beside it), until it
ends with exit 0. Only a test that also fails alone, or the same test red in four full runs, is `STATUS: BLOCKED` with the outputs. Never
raise a limit, skip, loosen or repair another track's test.

## Done when

- the plan's fixture check passes: every operation of this step has build, answer and error fixtures with page and day, a complete `WIRE_NOTES` entry, and is out of `test/open.ts`
- build and answer fixtures for each of the four levels and a two-page answer; the status filter is pinned in the three build fixtures
- tests: spending with four decimals rounded up, a currency without decimals, `-` in each metric, a missing `spend`, the header of a cut answer, 30 and 31 days
- the gate's commands under "Commands" exit 0, the full verify ran to its end, and the report has its `Verify:` line
- the report has `Not confirmed:` and `For the chain session:` ("none" when there is nothing), and `Rule 14:` when something generic was written or taken

## For the reviewer

You did not see the work. Open TikTok's pages yourself and compare every fixture with them, then the code with the fixtures, then the tests with the requirement. The question is always: can this under-state the spending without an error? Check the metric names against the page yourself.
If you changed a file, run `pnpm test packages/ads-wire-tiktok` and the three `node tools/verify.mjs --only …` phases until they pass. You do not
run the full `pnpm verify`: this sentence replaces 'keep "pnpm verify" passing' of your prompt (nothing outside this package
imports it, and TADTS15 runs the full verify on the final code).

## Out of scope

- Asynchronous reports (absent by Q41.902). Storing and correcting figures (TADS).
