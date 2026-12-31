# TADTS12 · Results back to TikTok, hashed

## Outcome

TikTok learns which leads became customers, matched by its own lead id or by hashed e-mail or phone. No plain
address or number ever stands in a request, an error or a refusal, and without consent only the lead id is
sent. Each result gets its own answer, so a refused one never holds back the others.

## Read

- autobuild/SPEC.md Q41.918 (its 1,000 is overtaken, see below); autobuild/CHAIN_E.md difference 11; `WireResult`, `SendResultsInput`, `SendResultsOutput` in packages/ads-wire-tiktok/src/wire.ts
- docs/research/advertising-wire-tiktok.md: `sendResults`, `listConversions`, `createConversion`
- packages/server/src/inbox/leads-resolve.ts lines 1 to 60 (how the repository uses `libphonenumber-js`)
- packages/ads-wire-tiktok/src/{request,answer,refuse,account-of,cursor}.ts, test/support.ts

## TikTok's pages

1771101303285761 (37 KB; its two printed hash pairs), 1835052243486786 (CRM events), 1780896521680898, 1861366342223874, 1765596808589313.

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

- packages/ads-wire-tiktok/src/{results,conversions,hash}.ts; its lines in src/index.ts, src/notes.ts, test/open.ts;
  test/results.test.ts, test/max-results.test.ts, test/hash.test.ts, test/hash.node.test.ts; fixtures; the two document sections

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
- The conformance test tries only code 50000 for `sendResults`: test 20001 and 40002 here yourself (autobuild/reports/TADTS03b.md)

## Interfaces

- **listConversions**: stage one `GET /crm/list/` (`crm_event_sets`), stage two `GET /offline/get/` (`event_set_list`), neither with pages or `page_info`; ids `crm:<event set id>` and `offline:<event set id>`.
  **createConversion**: `POST /crm/create/`, name at most 40 characters after trimming (`too_long`); answers `crm:<id>`.
- **sendResults**: `POST /event/track/`, at most `wire.maxResults` (`too_many` above it); the event source and set from
  `conversionId`, another form is `id_invalid`.
  - **maxResults is measured, not 1,000** (autobuild/CHAIN_E.md difference 11): TikTok takes 1,000 events, but the gate's body holds 262,144
    bytes. `test/max-results.test.ts` builds results with **every** optional field filled (a `key` of 64 characters, a lead id of 19
    digits, e-mail, phone, 9,999,999.99 US dollars, consent granted; both event sources, the larger counts) and proves that `maxResults` of them fit
    and the next multiple of 50 does not. `MAX_RESULTS` in results.ts is that multiple of 50; `wire.maxResults` uses it.
    `WIRE_NOTES.sendResults.note` states the number, the size measured and the test's file name. A longer key can still pass the limit:
    then `body_too_large`.
  - `crm` needs `platformLeadId` as `lead.lead_id`; events `qualified`, `won`, `lost`; `lead_event_source: 'crm'`.
  - `offline` needs a hashed e-mail or phone and takes only `won`, as `Purchase`; other kinds `kind_not_supported`.
  - `event_id` is the result's `key`, `event_time` whole seconds of `at`, `value` and `currency` in `properties` when both exist (the value in
    the result's own currency and its digits, not the account's: if they cannot be known, leave the value out and say so). A currency that is not among the 62
    of doc 1771101303285761 leaves out both, `value` and `currency`; the event still goes; the list stands in words.json.
- **hash.ts**: `hashEmail` (trim, lower case, SHA-256 as hex), `hashPhone` (E.164 with `+` by `libphonenumber-js`, then SHA-256; one that does not
  parse is left out, not sent raw). The two pairs of the page are tests:
  `alice_abc@gmail.com` → `848a7714…3bb4f`, `+12133734253` → `9f7ec22d…d2fd` (copy them whole from the page).
- **Consent** `unknown`: neither hash is sent, only the lead id.
- **A result that cannot go** stays out of the body and gets its own `WireError` at its place in the output: `too_old` (over 28 days before
  `ctx.now`; the page names no age: not confirmed), `in_future`, `no_match_key`, `kind_not_supported`; class `invalid`, `not_applied`. A click id
  alone is `no_match_key`. None left: `data: []` (the caller need not send it). `build` and `parse` decide by one shared function, since
  `parse` gets the same input again.
- **Answer**: `code` 0: `error: null` for each one sent; 20001: each one sent has an error of class `unknown`; every other code is the
  operation's error. The output has exactly one entry per input result, in order, also for repeated keys.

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
nohup setsid bash .tmp/tadt/verify.sh TADTS12 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tadt/verify-TADTS12.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tadt/verify-TADTS12.log
```

Repeat the last line until `VERIFY-END` shows. Only `VERIFY-END exit 0` counts; the report then holds the line
`Verify: exit 0 in <n> s`. The gate reads `.tmp/tadt/verify-TADTS12.json` and refuses a run that started before the last change in
the package: after any later edit there, run it again. A failing test outside this package (autobuild/CHAIN_E.md,
difference 12): run that file alone; when it passes alone, add a row to autobuild/FINDINGS.md (finding id with TADT in it: file, test,
runs, passes alone) and the same to the report, and run the full verify again, alone in the container (nothing else runs beside it), until it
ends with exit 0. Only a test that also fails alone, or the same test red in four full runs, is `STATUS: BLOCKED` with the outputs. Never
raise a limit, skip, loosen or repair another track's test.

## Done when

- the plan's fixture check passes: every operation of this step has build, answer and error fixtures with page and day, a complete `WIRE_NOTES` entry, and is out of `test/open.ts`
- the two printed hash pairs pass under happy-dom and node
- `test/results.test.ts` has a describe `no plain personal data`: over 500 generated results with marked addresses and numbers, no body, URL, error or refusal holds one, a part of six characters of one, or its lower-case or digits-only form
- `test/max-results.test.ts` passes; `wire.maxResults`, the note and docs/DECISIONS.md state the measured number
- a result in a currency TikTok lacks goes without value and currency
- every reason for leaving a result out has a test, alone and among good ones; the output order is kept
- the gate's commands under "Commands" exit 0, the full verify ran to its end, and the report has its `Verify:` line
- the report has `Not confirmed:` and `For the chain session:` ("none" when there is nothing), and `Rule 14:` when something generic was written or taken

## For the reviewer

You did not see the work. Open TikTok's pages yourself and compare every fixture with them, then the code with the fixtures, then the tests with the requirement. Read each error and refusal path for a value taken from the input. Check consent for both sources and for a result with every key.
If you changed a file, run `pnpm test packages/ads-wire-tiktok` and the three `node tools/verify.mjs --only …` phases until they pass. You do not
run the full `pnpm verify`: this sentence replaces 'keep "pnpm verify" passing' of your prompt (nothing outside this package
imports it, and TADTS15 runs the full verify on the final code).
This review was owed to Fable and runs on Opus: append to autobuild/FABLE_OWED.md the line
`- TADT TADTS12: independent review of personal data: no plain e-mail or phone number in a request, an error or a refusal; consent respected (was fable high, ran on opus high) — commits: <sha of "TADTS12: …">, review commit of TADTS12`
(`git log --format=%h --grep='^TADTS12: ' -1`). This brief allows you that one line there; the gate looks for it.

## Out of scope

- Which results are sent and when, corrections (TADC). Web and app events, `ttclid`.
