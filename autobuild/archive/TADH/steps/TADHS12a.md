# TADHS12a · Sample requests of the five platforms and their swapped forms

## Outcome

One file holds a finished request for every shape the five wire specs name, and for each the ways it could be
turned against another tenant. TADHS12 writes the checks against it and may not edit it.

## Read

- the wire specs, from the named lines on, as far as the clause goes: autobuild/specs/TADG/SPEC.md 54 (paths), 167
  (`accountOf`), 350 (manager); TADF 104, 124, 134, 293; TADB 60, 109, 137, 228, 256; TADT 60, 85, 141, 162, 356; TADL
  136, 173, 334, 364. Then the operations of each spec by name (`grep -n 'POST \|GET \|PUT '`)
- autobuild/specs/part-41/wire.ts.txt lines 88 to 470 (the operations; `WireManager` at 427)
- packages/server/src/advertising/transport/wire-types.ts, platforms.ts
- docs/research/advertising-sign-in.md, "Differs from the spec" and the answer on Microsoft's customer id

## Owns

- packages/server/test/advertising/transport/requests.ts, requests.test.ts (new)
- docs/DECISIONS.md: one line per choice, `- TADHS12a: <choice and why>`, at the very end under `## Final build, track TADH`
  (add the heading if missing); older lines are not touched

## Do not change

- packages/*/src/**: no product code in this step.
- oauth-golden.json, oauth-golden.test.ts and body-limit.test.ts in packages/server/test/connectors/, and
  packages/egress/test/body-limit.test.ts (TADHS02): the specification of "nothing changed".

## The contract

`requests.ts` exports, per platform, a list of samples
`{ platform, operation, kind, request: WireRequest, account, manager, accountOf, objects, identities, page, read, swapped }`:
`kind` is `account`, `object`, `identity`, `none`, `upload`, `download` or `manager`; `accountOf` what the wire spec says
comes out (id, null or `throws`); `objects` and `identities` the ids the request names; `page` and `read` the vendor's
page and the date. `swapped` lists `{ what, request }`: one place changed alone to another tenant's id.

- **Every operation** of `AdsWire` and `WireManager` each wire spec builds, at least once: account in path, query,
  header and body; object only (Meta `/<id>`, `?ids=1,2`); objects in a **body** without an account (TikTok
  `/event/track/`, LinkedIn `/rest/conversionEvents`); children named beside an account header (Microsoft ad groups, ads,
  keywords); identities (Meta `page_id`, TikTok `identity_id` and `identity_authorized_bc_id`, LinkedIn organization
  URNs); uploads; the download; a **managed Microsoft account whose customer id is not our manager's**; TikTok's transfer
  and balance; LinkedIn's and Meta's identity requests.
- **Swapped forms** of every id of a sample (account, manager, object, identity), as they apply: plain, percent-encoded
  once and twice, member or header name in another letter case, a trailing dot or slash, the member repeated, as an array
  member, nested one level deeper, as a number; and the request with a method override (headers
  `x-http-method-override`, `x-http-method`, `x-method-override`; for Meta the member `method` or `batch`).
- Ids are invented, obviously false numbers. No credential value, only placeholders.
- A shape you cannot settle from spec or page is left out and named in the report under `Left out:`; do not guess.

`requests.test.ts` proves the file, not the product: every sample parses, uses a host of `platforms.ts` and exactly its
placeholders; every swapped form differs from its sample in one place only; every platform has every kind the wire spec
gives it; each operation name of the wire spec occurs (the list stands in the test).

## What applies to a samples-only step

No full `pnpm verify` and no `Verify:` line. TADHS12's reviewer checks the samples against the wire specs.

## Done when

- `pnpm test packages/server/test/advertising/transport` passes, `requests.test.ts` in it
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- the report has a table: platform, operations covered, samples, swapped forms; and the line `Left out:`

## Out of scope

- `accounts.ts`, `request.ts`, `secrets.ts` (TADHS12).
