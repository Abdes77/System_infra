# TADTS11 · Lead forms and leads

## Outcome

Every lead people left in a TikTok form reaches the server, each once per read, with all its answers and the
campaign it came from. TikTok gives leads as a file made by a task; three requests are folded into one
paged list, and a file that is too large or not a file is an error, not an empty list.

## Read

- autobuild/SPEC.md Q41.907 and, in Q41.917, `listLeadForms`, `listLeads` and the header `x-lead-region`
- docs/research/advertising-wire-tiktok.md: `listLeadForms`, `listLeads`
- packages/ads-wire-tiktok/src/{csv,answer,cursor,errors,refuse}.ts, test/support.ts

## TikTok's pages

1820826387779586, 1739052936772610, 1739053563877378 (with a sample file), 1806817505894402 (regions), 1737586324313089 (zones).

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

- packages/ads-wire-tiktok/src/{lead-forms,leads,lead-region}.ts, src/vendor/lead-region.json; its lines in src/index.ts, src/notes.ts,
  test/open.ts; test/lead-forms.test.ts, test/leads.test.ts, test/leads.node.test.ts; fixtures; the two
  document sections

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

- **listLeadForms**: `GET /page/get/`, `business_type: 'LEAD_GEN'`, 100 rows; `active` is `PUBLISHED`.
- **listLeads**, one request a page, stages in the cursor: (1) `POST /page/lead/task/` with `page_id` makes a task; (2) the same path with
  `task_id` asks for it: `CREATED` and `RUNNING` give an empty page whose `nextCursor` **equals** the cursor given (the note: wait at least
  5 seconds), `SUCCEED` goes on, `FAILED` is an error of class `transient`; (3) `GET /page/lead/task/download/` brings the file, which lives
  10 minutes. `effect` is `read`. These three stages run once for each of the **three regions** below, so that `nextCursor` is null only after the third. `formId: null` is `lead_form_missing`.
- **After an error** in stage two or three (a failed task, a file that has expired) the task is spent: the caller starts again with `cursor: null`.
  `WIRE_NOTES.listLeads` and `For the chain session:` say so; error fixture for an expired file.
- **The file**: CSV, or a zip above 10 MB; told apart by its first bytes, not by a header. `maxResponseBytes` 8,388,608: a CSV
  between that and 10 MB cannot come through the gate; the note says so (asking per `ad_id` would need a field the contract lacks), with a TADT-5 line. With `fflate`
  read the zip's own sizes and count what really comes out: over 33,554,432 bytes unpacked, or more than one CSV, is class `invalid`,
  code `too_large`, and nothing beyond the limit is ever unpacked (a zip can lie about its sizes: stop while unpacking).
  `readCsv` of src/csv.ts reads it. A JSON body is TikTok's error; a file without the column `lead id` is an error; a row with another
  number of columns than the header is an error.
- **A row**: `id` from `lead id` as text; `at` from `created_time`, `2020-06-24 12:18:11(UTC+00:00)` on the page, as ISO text in UTC (another
  form or offset is an error); campaign, ad group and ad ids null when `0` or empty; rows older than `from` are dropped;
  the note says that `adId` may be one of our ad's creatives, so it must not be matched with our ads untested; every column
  that is not TikTok's own becomes a `fields` entry with its name as it is, two columns of one name both kept. `clickId` null, `test` false.
- **lead-region.ts**: header `x-lead-region`: `us`, `eu` (EEA, Switzerland, United Kingdom), or no header for all others. The region follows the places
  the ads **target**, not the account's zone (doc 1806817505894402; this corrects Q41.917): an account in New York that advertises in Sweden has its leads under
  `eu`, and a wrong region answers without them and without an error. The contract has no field for the places, so `listLeads` asks **all three
  regions**, one after the other: first the one that `ctx.timeZone` suggests by lead-region.json (IANA names; source in the note; for `Etc/GMT` zones by
  currency as Q41.917 lists), then the other two. The cursor carries which are done. The same header goes on all three requests of a region. A region
  without leads (a file with the header row only) adds nothing and goes on; a file without that row stays an error. The note says what this costs, that no lead should come twice but the
  caller drops by lead id all the same, and that the answer for an empty region is not confirmed (TADT-5).
- Leads moved to a form library of a Business Center need `library_id`, which the contract does not have: note and TADT-5 line.
- People's data: no error text holds a value of a row, only the column's name or the row's number.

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
nohup setsid bash .tmp/tadt/verify.sh TADTS11 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tadt/verify-TADTS11.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tadt/verify-TADTS11.log
```

Repeat the last line until `VERIFY-END` shows. Only `VERIFY-END exit 0` counts; the report then holds the line
`Verify: exit 0 in <n> s`. The gate reads `.tmp/tadt/verify-TADTS11.json` and refuses a run that started before the last change in
the package: after any later edit there, run it again. A failing test outside this package (autobuild/CHAIN_E.md,
difference 12): run that file alone; when it passes alone, add a row to autobuild/FINDINGS.md (finding id with TADT in it: file, test,
runs, passes alone) and the same to the report, and run the full verify again, alone in the container (nothing else runs beside it), until it
ends with exit 0. Only a test that also fails alone, or the same test red in four full runs, is `STATUS: BLOCKED` with the outputs. Never
raise a limit, skip, loosen or repair another track's test.

## Done when

- the plan's fixture check passes: every operation of this step has build, answer and error fixtures with page and day, a complete `WIRE_NOTES` entry, and is out of `test/open.ts`
- fixtures per stage: task made, running, done, failed, CSV, JSON error, text error in the CSV; a zip built in the test with `fflate`
- tests: quoted commas and line breaks, a byte order mark, a zip bomb stopped below 34 MB of output, a zip that lies about its size, ids of 19 digits
- one form with leads in all three regions comes back whole, from an account in New York and one in Stockholm; the waiting page returns the same cursor; a made-up form of 12,000 leads comes back whole and in order
- a test puts a marked e-mail address into every column of broken files and finds it in no error
- the gate's commands under "Commands" exit 0, the full verify ran to its end, and the report has its `Verify:` line
- the report has `Not confirmed:` and `For the chain session:` ("none" when there is nothing), and `Rule 14:` when something generic was written or taken

## For the reviewer

You did not see the work. Open TikTok's pages yourself and compare every fixture with them, then the code with the fixtures, then the tests with the requirement. Look for a way a file with leads in it gives an empty list or fewer leads without an error.
If you changed a file, run `pnpm test packages/ads-wire-tiktok` and the three `node tools/verify.mjs --only …` phases until they pass. You do not
run the full `pnpm verify`: this sentence replaces 'keep "pnpm verify" passing' of your prompt (nothing outside this package
imports it, and TADTS15 runs the full verify on the final code).

## Out of scope

- The notification (TADTS11b). Making a form (TikTok has only an editor). Leads from direct messages.
