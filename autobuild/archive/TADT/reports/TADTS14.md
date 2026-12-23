STATUS: DONE

# TADTS14 · Harden the whole package

Verify: exit 0 in 1184 s

(`.tmp/tadt/verify-TADTS14.json`: success, no failed test. Nothing in the package changed after its start.)

## Done when

**1. The eight files exist and pass; `src/not-built.ts` is gone, `OPEN` is empty, KAD14 prints 28 of 28.**
`pnpm test packages/ads-wire-tiktok/test/harden`: `Tests  1009 passed (1009)`. The files: `answers`, `parts`,
`requests`, `ids-cursors`, `days-money`, `files`, `purity`, `notes` (`.test.ts`), with `common.ts` for what they share.
The seed is 20261223. `test/open.ts` is `[]`; `test/members.test.ts` now asks that no operation is a stand-in and that no
source file makes one. `test/not-built.test.ts` went with the file it tested.
`pnpm test packages/ads-wire-tiktok/test/conformance.test.ts --silent=false`: `KAD14 28/28 100.0 %`. In this shell Vitest
hides what passing tests print, so without `--silent=false` the line does not show here.

**2. Each finding has a test that failed before its repair.** The final attacks ran against the source of HEAD
(`src` put back for one run, then the repaired one again): `Tests  75 failed | 918 passed (993)`. The outputs stand with the
findings. After the repair all pass. (The 16 tests more now come from the three new source files, eight each in
`purity.test.ts`, less the eight of `not-built.ts`.)

**3. No security finding is open; the package's tests take under 60 s.**
`pnpm test packages/ads-wire-tiktok`: `Tests  3033 passed (3033)`, `Duration  26.05s`, run beside lint, check and typecheck.
That run came before one last edit of a type in `test/harden/ids-cursors.test.ts`; the full verify ran the final files.

**4. The gate's commands exit 0.** `pnpm --filter @erp/ads-wire-tiktok typecheck` 0; `pnpm exec biome check
packages/ads-wire-tiktok` "No fixes applied"; `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` 0 each;
the full `pnpm verify`: `VERIFY-END exit 0 in 1184 s`, the first run, with nothing beside it.

**5. The report has `Not confirmed:`, `For the chain session:` and `Rule 14:`** below.

## Findings

The attacks were written before the earlier reports were read. "Failing" is what the test said on the old source.

| # | What | How serious | Repaired in | Failing |
| --- | --- | --- | --- | --- |
| 1 | Creations and changes were a success although the answer named **another account** (`advertiser_id`), and `createAdGroup`/`createAd` with another campaign or ad group | high (mixes tenants) | `src/same.ts` (new), `change.ts`, `create-*.ts` | `createAd … another advertiser_id: expected true to be false`; the same for `createAdGroup`, `createCampaign`, `setBid`, `setBudget`, `setEndDay`, `setStatus` |
| 2 | `createAd` was a success for an ad under **another identity**, with another video, landing address, form or marker | high (speaks as somebody else) | `create-ad.ts` | `creative_list.0.creative_info.identity_id: expected true to be false` |
| 3 | `createAdGroup` was a success with other places, languages or placements; it and `createCampaign` with another goal or without the marker, `createCampaign` without the category | high (money, rules on housing, jobs, credit) | `create-ad-group.ts`, `create-campaign.ts` | `targeting_spec.location_ids 6252002: expected true to be false` |
| 4 | A stop was confirmed while the answer said `operation_status: ENABLE`; only the name `status` was read | high (a failed stop) | `change.ts` | `answer-ad-group.json: operation_status: expected true to be false` |
| 5 | An empty or short last page counted as the whole list although `total_number` said more: `findByMarker` and `getObject` said "not there", which leads to a second creation | high (double spending) | `paging.ts`, `objects.ts` | `expected [ +0, +0 ] to deeply equal [ 'answer_incomplete', …(1) ]` |
| 6 | Another page than asked for was read as the one asked for | medium | `paging.ts` | `findByMarker: null: expected true to be false` |
| 7 | Rows of another account or parent stayed in `listObjects` and `findByMarker` | high (mixes tenants) | `objects.ts` | `{"advertiser_id":"7999…"}: expected [ 2, 2 ] to deeply equal [ 'answer_differs', … ]` |
| 8 | A budget with `current_budget` or `scale_budget_setting` was read as fixed when the strategy said `UNSET` | medium (ceiling too low) | `objects.ts` | `expected 5000 to be null` |
| 9 | Half a character and the character 0 left the wire in names, labels, messages, ids and answers of leads; PostgreSQL refuses both in `jsonb`. The character 0 was not named by the brief | medium (one name stops the write) | `answer.ts` (`storable`), `leads.ts` | `name: a text that PostgreSQL refuses` |
| 10 | `0`, TikTok's "none", counted as an id (`owner_bc_id: "0"` gave the manager `0`), and so did an id of a million digits | medium | `ids.ts` (new), used by all | `expected '0' to be null`; `digits as an id: expected true to be false` |
| 11 | 4 MB of tiny values took 1.3 to 1.8 s to read and held up the server | medium | `answer.ts` (at most 500,000 values) | `listObjects: small numbers: expected 1580.74 to be less than 1000` |
| 12 | A file of leads of 8 MB with a long first line took 3.1 to 3.9 s; a true one 0.9 s (now 0.4 s) | medium | `csv.ts`, `leads.ts` | `one line of commas: expected 3735.8 to be less than 1000` |
| 13 | `leadHook.verify` threw when the secret was not set, in place of `false` | low (it failed closed) | `lead-hook.ts` | `TypeError: string expected` |
| 14 | A result's `key` that is an e-mail address went out in plain text when the result itself named no address | medium (personal data) | `results.ts` | `expected '{"event_source":"crm",…' not to contain 'example.com'` |
| 15 | `createAd` sent any text as `finalUrl`, `javascript:` and `file:` too | medium | `create-ad.ts`, `media.ts` | `javascript:alert(1): expected { method: 'POST', …(4) } to be 'ads-wire-tiktok: not_supported…'` |
| 16 | `too_large` and `task_failed` of `listLeads` were one object for all callers: who changed it changed the next tenant's error | low | `leads.ts` | `listLeads: gives the same after somebody spoilt what it gave before` |
| 17 | `createConversion` was a success for an event set with another name | low | `conversions.ts` | `name Leads that became customers -> Somebody else …: expected true to be false` |
| 18 | `uploadImage` took the id `0` | low | `media.ts` | `image_id "0": expected true to be false` |

Attacked without a finding: the tampered requests of `accountOf`, hostile texts in URLs and bodies, cursors, every day of
400 in 51 zones with skipped and doubled midnights, amounts in all 100 currencies, zip bombs, zips in zips, false sizes,
5,000 names, the clock, chance and state in the source, and the agreement of refusals, notes and TADT-5 lines.

Not repaired:
- A short page **before the last** is not an error. Two fixtures written from TikTok's pages hold three rows with a larger count, and the caller reads on; only a list that ends too early is refused.
- `setStatus` stays a success when another object stands beside ours in the list of changed ones: `test/change.test.ts` holds it so, and ours did stop. The brief's "each way of naming another object" is met for another one in place of ours.
- A zip that unpacks to 32 MB of leads (some 215,000) still takes more than a second: `readCsv` alone about 1.0 s (3.4 s before). The brief's limit is met for a CSV of 8 MB.
- A file of leads cut exactly at the end of a line reads as a shorter file: a CSV has no end mark. The gate must refuse a cut answer.
- `form_id` in the file of leads is not compared with the form asked for: the pages do not say that it is the `page_id`.

Deviations:
- Files beside the ones named: `src/ids.ts`, `src/same.ts`, and `src/marker.ts` (`holds` and `checkMarker` moved out of `src/find.ts`, else the imports go in a circle). No new export of `index.ts`.
- `test/manager.test.ts`: its second page said `page: 1`. The answer now says `page: 2`; nothing else of the test changed.
- No fixture changed, no frozen file changed.
- A run that ends at a midnight that comes twice (Santiago, Nuuk, Cairo, Beirut, Scoresbysund) ends at the first 23:59:59, an hour early. This is the documented choice of `src/days.ts`; the attack accepts it and refuses anything later.
- `Number.MAX_SAFE_INTEGER` in minor units is refused with two decimals (`amount_precision`), not sent: a JSON number of that size lacks the digits.

Not confirmed:
- listObjects (also `getObject`, `findByMarker`): whether `total_number` counts exactly the rows given. If it counts more, such a list is always an error.
- createAdGroup: whether the answer gives back targeting, placements and goal exactly as sent.
- createAd: whether the answer gives back identity, videos, landing address and form exactly as sent.
- listLeads: whether `form_id` in the file is the `page_id` asked for.
- All stand in `WIRE_NOTES` and as four new TADT-5 lines in `docs/HUMAN_TODO.md`; eight lines `TADTS14` in `docs/DECISIONS.md`. Where TikTok gives something back otherwise, the answer is `unknown` and the caller reads the object back: slower, never wrong.

Rule 14: nothing generic was added or copied and no search was made. `csv-parse` (installed, MIT) still reads the CSV; it now gets
bytes and the line break. That was compared with the library's own defaults over 300,000 random texts: no difference.

Skipped: the live check, `node tools/ads/live-tiktok.mjs` (TADT-5; built by TADT2).

For the chain session: none.
