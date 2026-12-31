# TADTS14 · Harden the whole package

## Outcome

You built none of this package. You read it as somebody who wants it to lose money, mix up tenants, leak data
or fall over, prove each weakness with a test, and repair it. Afterwards the server tracks can rely on it.

## Read

- autobuild/SPEC.md, whole; packages/ads-wire-tiktok/src/**, test/** (all)
- docs/research/advertising-wire-tiktok.md: "Corrections to the spec", "Not confirmed"
- the reports autobuild/reports/TADTS03.md to TADTS13.md: only `Deviations:` and `Not confirmed:`, after your own attack

## TikTok's pages

whichever a finding needs (doc numbers in the research document).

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

- packages/ads-wire-tiktok/src/** except src/wire.ts; src/not-built.ts (deleted); test/open.ts (kept, an empty list), test/members.test.ts;
  test/harden/** (new) and the tests of what you repair; the two document sections

## Do not change

- `packages/ads-wire-tiktok/src/wire.ts`, `test/wire-copy.test.ts`, `package.json`; any other package, app or tool; autobuild/ beyond your report
- frozen: test/wire-copy.test.ts, test/conformance.test.ts, test/support.ts, test/account-of.test.ts: new attacks go to test/harden/
- no new operation, no new export of index.ts; no existing test loosened or removed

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

## Interfaces

First: no member of `wire` is a stand-in any more, so delete src/not-built.ts, leave `OPEN` in test/open.ts as an empty list, and bring
test/members.test.ts in line; `pnpm test packages/ads-wire-tiktok` then prints KAD14 28 of 28.

Then eight new files in `test/harden/`, over **all** operations at once where possible, with a fixed printed seed:

1. **answers.test.ts**: cut at every length up to 2 KB, random bytes, JSON nested 100,000 deep, 1 MB of digits, wrong types in every place, `__proto__` and
   `constructor` keys, repeated keys, HTML with status 200, status 0 and 999. Never a throw, never success without the required
   fields, no single parse over 1 second for an answer of the size limit.
2. **parts.test.ts**: for every `change` operation, each way of naming another object, none, both lists, or
   another value than asked: never success. The ad group budget's empty `data` is `unknown` as well.
3. **requests.test.ts**: for every operation, inputs with quotes, line breaks, `&`, `#`, `%00`, emoji, 10,000 characters, the placeholder text: the URL
   keeps host and path, the query decodes to what was given, or the input is refused. `accountOf` over each built request tampered with:
   changed, repeated, moved between query and body.
4. **ids-cursors.test.ts**: ids of 19 digits as number and text, in every list, in cursors and leads. Cursors cut, swapped between operations, of another stage.
5. **days-money.test.ts**: zones with half hours, `Etc/GMT+12` to `-14`, a day that a zone skipped, end days up to 35 days ahead; currencies with 0, 2 and 3
   digits; the largest safe amounts; no path that divides a float.
   Text with half a character as an escape (`"\ud83d"`) in messages and names: PostgreSQL refuses it in `jsonb`, so it
   leaves the wire as U+FFFD (`toWellFormed`), tested (autobuild/reports/TADTS03.review.md).
6. **files.test.ts**: zips with nested zips, a wrong size, thousands of names, a CSV of 8 MB in time.
7. **purity.test.ts**: the source holds no `Date.now`, `new Date()` without an argument, `Math.random`, `fetch`, `console`, module state that changes. The same
   input gives the same output twice; inputs deep-frozen first are not changed.
8. **notes.test.ts**: every code of `REFUSALS` is used and tested; every `WIRE_NOTES` entry with `confirmed: false` has its TADT-5 line in
   docs/HUMAN_TODO.md, and the other way round.

No test may come near vitest's 5 s: split per operation. The report lists every finding: what, how serious, repaired where; and
`Not repaired:` (or "none").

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
nohup setsid bash .tmp/tadt/verify.sh TADTS14 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tadt/verify-TADTS14.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tadt/verify-TADTS14.log
```

Repeat the last line until `VERIFY-END` shows. Only `VERIFY-END exit 0` counts; the report then holds the line
`Verify: exit 0 in <n> s`. The gate reads `.tmp/tadt/verify-TADTS14.json` and refuses a run that started before the last change in
the package: after any later edit there, run it again. A failing test outside this package (autobuild/CHAIN_E.md,
difference 12): run that file alone; when it passes alone, add a row to autobuild/FINDINGS.md (finding id with TADT in it: file, test,
runs, passes alone) and the same to the report, and run the full verify again, alone in the container (nothing else runs beside it), until it
ends with exit 0. Only a test that also fails alone, or the same test red in four full runs, is `STATUS: BLOCKED` with the outputs. Never
raise a limit, skip, loosen or repair another track's test.

## Done when

- the eight files exist and pass; src/not-built.ts is gone, `OPEN` is empty, KAD14 prints 28 of 28
- each finding has a test that failed before its repair (the report shows the failing output)
- no security finding is open; `pnpm test packages/ads-wire-tiktok` takes under 60 s in all
- the gate's commands under "Commands" exit 0, the full verify ran to its end, and the report has its `Verify:` line
- the report has `Not confirmed:` and `For the chain session:` ("none" when there is nothing), and `Rule 14:` when something generic was written or taken

## For the reviewer

You did not see the work. Pick three operations, compare their fixtures and every fixture this step changed with TikTok's pages, and attack the three your own way, before you read the builder's findings.
If you changed a file, run `pnpm test packages/ads-wire-tiktok` and the three `node tools/verify.mjs --only …` phases until they pass. You do not
run the full `pnpm verify`: this sentence replaces 'keep "pnpm verify" passing' of your prompt (nothing outside this package
imports it, and TADTS15 runs the full verify on the final code).

## Out of scope

- Documents (TADTS15). The server's side of any attack (TADH, TADS).
