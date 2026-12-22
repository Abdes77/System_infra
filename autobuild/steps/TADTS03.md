# TADTS03 · Requests, answers, errors, refusals, cursors and amounts

## Outcome

The parts every operation is made of: one way to build a request, one way to read an answer without losing a digit, one
error table, refusals, cursors and amounts. After this step an operation is a few lines that name TikTok's fields.

## Read

- autobuild/SPEC.md Q41.903 to Q41.907
- docs/research/advertising-wire-tiktok.md: "Error codes", "Corrections to the spec"
- packages/ads-wire-tiktok/src/** and test/** (TADTS02); packages/egress/src/types.ts (the gate's limits)

## TikTok's pages

1737172488964097 (codes), 1772544628718594 (decimals per currency), 1738373164380162 (authentication).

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

- packages/ads-wire-tiktok/src/{request,answer,operation,errors,refuse,cursor,amount}.ts, src/vendor/currency.json
- packages/ads-wire-tiktok/test/{request,errors,refuse,operation,cursor,amount,answer}.test.ts and
  test/{cursor,amount,answer}.node.test.ts (with a shared `*-run.ts` per pair); the two document sections

## Do not change

- `packages/ads-wire-tiktok/src/wire.ts`, `test/wire-copy.test.ts`, `package.json`; any other package, app or tool; autobuild/ beyond your report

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
- Decisions: lines `- <step id>: …` at the end of the section `## Final build, track TADT` of
  docs/DECISIONS.md. No other line of a document changes.

## Interfaces

- **request.ts**: `get(path, query, options?)` and `post(path, body, options?)` give a `WireRequest` on
  `https://business-api.tiktok.com/open_api/v1.3` with header `Access-Token: {{secret:oauthAccessToken}}` and
  `secrets: ['oauthAccessToken']`; objects and arrays in a query as JSON text; `Content-Type:
  application/json` for POST; `options` are extra headers and `maxResponseBytes`. A body over 262,144 bytes
  (UTF-8) is refused with `body_too_large`. The placeholder text inside an input value is refused
  (`not_supported`), so that no input can make the gate put a credential into a query or name.
- **answer.ts**: `readAnswer(response)` gives `{ ok: true, data }` or a `WireError`. `code` decides, the
  HTTP status only when the body cannot be read. Whole numbers of 16 digits and more come back as text
  (`JSON.parse` with the reviver's `context.source`; the type needs a cast), in strings nothing changes.
  Small readers: text, id, list, whole number, each answering "missing" instead of throwing.
- **operation.ts**: `operation({ effect, build, parse })` wraps `parse` so that nothing it does can throw:
  any exception becomes class `unknown`, outcome `unknown`.
- **errors.ts**: one table from code to class (the research document's, which starts from Q41.905), in
  which 40016 is `rate`; `retryAfterMs` 300,000 for `rate`; `message` at most 1,000 characters, without
  control characters; `code` at most 100. `outcome` is `unknown` for `transient` and `unknown`, else `not_applied`, with one exception:
  **40050** (repeated request) is class `conflict` with outcome `unknown`, because the first request may have been carried out and the
  contract allows `not_applied` only when TikTok certainly did nothing (DECISIONS line: it differs from Q41.904).
- **refuse.ts**: `refuse(code, field)` throws `new TypeError('ads-wire-tiktok: <code>: <field>', { cause })`,
  `cause` a full `WireError` (class `invalid`, `not_applied`). `REFUSALS` lists the codes of Q41.906 and
  four more: `day_invalid`, `amount_invalid`, `id_invalid`, `marker_missing` (DECISIONS line); no other is accepted. `checkId(text, field)`
  refuses an id that is not digits, `checkDay(text, field)` a day that does not exist, both here. A refusal never holds an input's text, only the field's name.
- **cursor.ts**: `cursorOf(stage, ...values)` and `readCursor(cursor, stages)`; anything not made here is `cursor`.
- **amount.ts**: `toAmount(minor, ctx)` and `fromAmount(value, ctx, 'up' | 'down')` with text and integer
  arithmetic only, by `ctx.currencyDigits` and TikTok's precision; what TikTok cannot state exactly is
  `amount_precision`; unsafe integers, negative or fractional minor units are `amount_invalid`; exponents and
  texts are read; an unreadable amount answers null, never 0.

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
nohup setsid bash .tmp/tadt/verify.sh TADTS03 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tadt/verify-TADTS03.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tadt/verify-TADTS03.log
```

Repeat the last line until `VERIFY-END` shows. Only `VERIFY-END exit 0` counts; the report then holds the line
`Verify: exit 0 in <n> s`. The gate reads `.tmp/tadt/verify-TADTS03.json` and refuses a run that started before the last change in
the package: after any later edit there, run it again. A failing test outside this package: run the full verify once more;
if it fails again, run that file alone and write `STATUS: BLOCKED` with both outputs. Never raise a limit, skip, loosen
or repair another track's test.

## Done when

- `request`, `errors`, `refuse`, `operation`, `cursor`, `amount` and `answer` tests pass, and `cursor.node`, `amount.node` and `answer.node`: the number, amount and cursor cases run under happy-dom and node
- each error code of the research table, each refusal code, and each rule above has a test; 40050 is class `conflict` with outcome `unknown`
- a test shows that neither an input holding the placeholder text nor a body can carry a credential
- the gate's commands under "Commands" exit 0, the full verify ran to its end, and the report has its `Verify:` line
- the report has `Not confirmed:` and `For the chain session:` ("none" when there is nothing), and `Rule 14:` when something generic was written or taken

## For the reviewer

You did not see the work. Compare the error table and the currency table with TikTok's two pages yourself. Then look for a way a credential, an input's text or a placeholder reaches a body, an error or a refusal, and for a number that comes out changed.
If you changed a file, run `pnpm test packages/ads-wire-tiktok` and the three `node tools/verify.mjs --only …` phases until they pass. You do not
run the full `pnpm verify`: this sentence replaces 'keep "pnpm verify" passing' of your prompt (nothing outside this package
imports it, and TADTS15 runs the full verify on the final code).

## Out of scope

- `accountOf`, the fixture form and the conformance test (TADTS03b). Any operation (TADTS04 on). Sending, pacing, tokens (TADH).
