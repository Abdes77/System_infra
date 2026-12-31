# TADTS03b · The account a request acts on, and the conformance test

## Outcome

`accountOf`, by which the server later proves that a finished request acts on the right tenant's account (design A16), and the
conformance test that runs every fixture of the later steps. Both are frozen from here on: later steps satisfy them.

## Read

- autobuild/SPEC.md Q41.908, Q41.917 (`leadHook`), Q41.920 (fixtures, conformance)
- docs/design/part-41.md A16 and section 14.3 (how `accountOf` is used)
- packages/ads-wire-tiktok/src/** and test/** (TADTS02, TADTS03)

## Owns

- packages/ads-wire-tiktok/src/account-of.ts, src/index.ts (`accountOf`); test/account-of.test.ts, test/support.ts,
  test/conformance.test.ts, test/toy/** (the toy operation); the two document sections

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

- **account-of.ts**: Q41.908, from the finished request alone. Parses URL and body itself, reads `bc_id` for
  `/bc/*` and `/advertiser/balance/get/`, else `advertiser_id` or a single `advertiser_ids`; null for
  `/bc/get/` and `/event/track/`. Throws for: two different values (query against body, repeated query
  keys, repeated JSON keys, which `JSON.parse` hides), a list of several, an id that is not text of
  digits, another host, another path prefix, an unreadable body. A path of the package that should name
  an account and names none throws too: null is given for the two known paths only.
- **test/support.ts**: the fixture form as its first comment, the loader, a comparison with JSON bodies compared as values.
  Operations: each file has `source: { page, read, confirmed, note }`, `ctx`, `input`, and `request` with `account` (build), `response` with
  `value` (answer), `response` with `error` (error); a body with ids of 16 digits and more is `bodyText`, bytes are `bodyBase64`.
  **`leadHook`** has a form of its own, built and tested here so that TADTS11b need not touch this file: `build*.json` is `headers`, `bodyText`, a
  made-up `secret` and `valid`; `answer*.json` is `bodyText` and `value` (what `read` gives); `error*.json` is either with `valid: false` or
  `value: null`.
- **test/conformance.test.ts** (KAD14, Q41.920): for each member not in `OPEN` (test/open.ts) three kinds of fixtures and a note; every built
  request on a host of `hosts`, its `secrets` exactly those used in URL and headers, no placeholder in the body, within the size limit;
  `accountOf` equals the fixture's `account`; every `create*` body has its `operation_status` (not `createConversion`, not
  `manager.createAccount`); 2,000 damaged answers per operation (fixed, printed seed; cut, flipped bytes, swapped types, deep nesting) never
  throw. One `it` per operation so that none nears vitest's 5 s limit. It prints the table and `KAD14 <built>/<28> …%`. It knows what is
  built from `OPEN` only and never imports `src/not-built.ts`. It must work unchanged for all 28 members: prove it on a toy operation and a
  toy lead hook kept in `test/toy/`, both built and faulty.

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
nohup setsid bash .tmp/tadt/verify.sh TADTS03b > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tadt/verify-TADTS03b.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tadt/verify-TADTS03b.log
```

Repeat the last line until `VERIFY-END` shows. Only `VERIFY-END exit 0` counts; the report then holds the line
`Verify: exit 0 in <n> s`. The gate reads `.tmp/tadt/verify-TADTS03b.json` and refuses a run that started before the last change in
the package: after any later edit there, run it again. A failing test outside this package: run the full verify once more;
if it fails again, run that file alone and write `STATUS: BLOCKED` with both outputs. Never raise a limit, skip, loosen
or repair another track's test.

## Done when

- `test/account-of.test.ts` has at least twelve tampered requests that throw, among them a repeated JSON key, a repeated query key, and an id in query and body that differ
- `test/conformance.test.ts` passes with all 28 names open; tests show that it fails on a toy operation without a fixture, without a note, with a secret in the body, with a wrong `account`, or whose `parse` throws, and on a toy lead hook that accepts a wrong signature
- the gate's commands under "Commands" exit 0, the full verify ran to its end, and the report has its `Verify:` line
- the report has `Not confirmed:` and `For the chain session:` ("none" when there is nothing), and `Rule 14:` when something generic was written or taken

## For the reviewer

You did not see the work. Attack `accountOf` first: find a request that acts on another account than the one it answers. Then ask what the conformance test would let pass that a later builder is likely to get wrong: nobody may change it after you, except you now.
If you changed a file, run `pnpm test packages/ads-wire-tiktok` and the three `node tools/verify.mjs --only …` phases until they pass. You do not
run the full `pnpm verify`: this sentence replaces 'keep "pnpm verify" passing' of your prompt (nothing outside this package
imports it, and TADTS15 runs the full verify on the final code).
This review was owed to Fable and runs on Opus: append to autobuild/FABLE_OWED.md the line
`- TADT TADTS03b: independent review of `accountOf`, which keeps one tenant away from another tenant's account, and of the credential placeholder (was fable high, ran on opus high) — commits: <sha of "TADTS03b: …">, review commit of TADTS03b`
(`git log --format=%h --grep='^TADTS03b: ' -1`). This brief allows you that one line there; the gate looks for it.

## Out of scope

- Any operation (TADTS04 on). Emptying `OPEN` (each step its names; TADTS14 the end).
