# TADSS10a · Whose object

- Mark: free. It touches nothing of TADK (`@erp/ads`) or TADH (`advertising/transport/`, feature keys `advertising.*`, migrations
  4100 and 4101), copies and guesses nothing of them, and leaves `main` of 22 December 2026 green on its own.
- Requirements: Q41.1108. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1108`

## Outcome

One function answers whether every platform id a request would name belongs to this tenant and this account, from our rows alone.
TADSS10b gives it to the door.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- autobuild/steps/TADS-part-a.md, A, points 1, 7 and 8
- packages/db/migrations/tenant/4113_ads_objects.sql, platform/4119_ads_routes.sql
- packages/server/src/advertising/accounts/{rows,routes}.ts
- docs/design/part-41.md lines 938 to 942
- for the forms of ids: `git show origin/claude/final-build-tadh:packages/server/src/advertising/transport/accounts.ts` lines 1 to
  120, read only; do not copy from it
- packages/server/test/advertising/attacks/{cases.ts,foreign-ids.json}

## Owns

- packages/server/src/advertising/core/owned.ts
- packages/server/test/advertising/owned.test.ts

## Do not change

- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- **`sourcesOf(db, { accountId, ids, recorded, namedAs })` → `{ ok: true, names: string[] } | { ok: false, id }`** (Q41.1519, 1;
  differs from Q41.1108). It finds for **each** id one source, a text of this tenant and account that is **equal** to it: a row
  below, or an id in `recorded`, which the caller hands in as data (what this same change got back from a create or a read).
  **`sameId` is no source** and no parameter: `12~9~S` does not pass because `12~3~S` is stored.
- `namedAs(id): readonly string[]` is handed in (default `[id]`): how a request writes a stored id (`12~3~S`: `12`, `3`). `names`,
  what the door is told, is built **only after every source is known**, from the text of the **source**, never from the id that was
  passed, and never by looking a part up on its own: two bare ids of two rows, of one tenant or of two, never pass together. Each
  text of `namedAs` must stand in its source as a whole, no digit directly before or after it (`7` in `g7`, `22` in `22~44`, never
  `2` in `22~44`); else refused.
- `isComposed(id, namedAs)`: more than one text, or another text than the id; TADSS10c allows a changing step one such id.
- `makeOwned(names)` gives `owned(db, accountId, ids): Promise<boolean>`, the shape the door asks for. True only when every id asked
  is one of `names`. A source is: a row of `ads_objects` of that tenant and account (any status, also `removed`), the account's
  `identity_id`, a route of kind `page` or `form` whose tenant **and** account are these, a row of `ads_assets` of that account, the
  `report_id` of its row in `ads_reads`, or an id in `recorded`.
- An empty list answers true and is logged nowhere: the door alone decides when an empty list is allowed (Meta's `/search` and
  `/me`). More than 200 ids, an empty text, or a text over 500 characters: false.
- One read transaction; at most one statement per table; `ads_route_find` only for ids nothing else explains.
- `noteAsset(tx, { accountId, kind, key, platformId, label, state, now })` writes `ads_assets`; the account must be the tenant's.
  `assetKey(kind, description)`: kind and SHA-256 of `canonicalJson` (`@erp/workflow/canonical`).
- **Attack case A2-4** says that `111~999~search` passes because the campaign is the same. That was the rule before the correction;
  it would let a request name a budget nobody read. This step changes that one case (false without this run's own read, true with
  it), with a line in docs/DECISIONS.md; the reviewer checks that nothing else in the file changed.
- `noteConversion(tx, { accountId, externalId, label, state: 'ready' | 'removed', data, now })`, exported beside `noteAsset` for
  TADC: writes the row of kind `conversion` in `ads_objects`; the same call twice is one row; `removed` keeps the row, `ready`
  brings it back; the account is this tenant's and not closed; `data` is a plain object of at most 2 KiB (`{ source: 'results', kind
  }`). Structure reads never touch such a row (TADSS14).
- From TADSS04: the table lets a conversion be `active` or `paused` too; `noteConversion` alone holds it to `ready` and `removed`.
  `ours`, `status` and `first_seen_at` have no default. Ids of objects have at most 200 characters; `noteConversion` refuses a
  longer one.
- **A row of `ads_assets` in state `ready` or `running` vouches for its `platform_id`** (a video of ours that is still being
  processed is ours); `none` does not (review of TADSS04).

## Done when

- an asset `running` passes, one `none` does not
- `noteConversion`: twice, removed and back, another tenant's account, a closed one, `data` too large
- `owned.test.ts`: each source of a yes; the same id at tenant B, at another account of A, and mixed in as one of ten: no; a removed
  object; with `22~44` and `33~77` stored: `22~77` no, for one tenant and for two; campaign 12 with the budget of campaign 15 no; a
  swapped budget with this run's read in `recorded` yes, without it no; a `namedAs` that gives `2` for `22~44` refused; a report id;
  a route of the tenant with another account
- `noteAsset` twice keeps one row; another tenant's account is refused
- the attack cases of group `foreign-ids` that need no platform are run; `free` passes
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/owned.test.ts` passes, and so do the other commands
  of the plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS10a` exit 0; last, **builder only**, `node autobuild/steps/tads-checks.mjs save TADSS10a` (the full `pnpm verify`;
  contract section 1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- Calling the door (TADSS10b); finding places and uploads (TADSS09b).

## Review

By an agent that did not see the work, on Opus at high effort. Isolation of object ids: look for a yes that rests on the caller's
word. A reviewer does not run the full `pnpm verify` (contract section 1).

**Fable owed.** The reviewer (not the builder) adds this one line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS10a | second look at `owned` (whose object a request names); one source for each id, and no composed id from parts of two rows (independent review done on Opus at high) | `git log --oneline --grep '^TADSS10a'` |
```
