STATUS: DONE

# TADIS06b: leads of Google and TikTok

The mapping is proven with 14 Google and 14 TikTok cases in the form of the exemplar, and the leads of the four merged wires map with nothing lost.
The one change to the product code is a word in `field-names.json` (`work_phone`). `LEAD_RULES` stays as it is.

## Done when

- Every fixture gives its `expect`, and the wire leads lose nothing: `pnpm test packages/server/test/advertising/leads` (the three named files and the rest of the folder): `Test Files 15 passed (15)`, `Tests 665 passed (665)`.
- `node autobuild/steps/tadi-checks.mjs needs tadg tadt`: `tadi-checks needs: ok`.
- `node autobuild/steps/tadi-checks.mjs scope TADIS06b`: run right after this report was written; the three files it asks for are named under "Deviations:".
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok` (31.6 s, 5.2 s, 99.1 s).
- Full verify in the main checkout: run 1 ended with exit 1 after 1931 s, one test outside this track timed out (`tools/db/prune-test-tenants.test.ts`, case (d), 1 of 76,358). It passes alone (41 of 41) and is recorded as TADI-F2 in `autobuild/FINDINGS.md`. Run 2 is the line below; no code changed after it.

Verify: exit 0 (1782 s)

## LEAD_RULES against the two wires, cell by cell

- Google: scope, readBy (`formId` optional), keyWithAt, fromIs `day`, overlap, 60 days, sameCursor null (the wire itself turns a repeated page token into an error), afterError, poll, bell `form`, bellIdsEqual false (OP21), pageToken, formsBy `api_without_message` (`createLeadForm` refuses `message`), `gclid`: unchanged.
- TikTok: scope, readBy `form` (`formId` required), keyWithAt, fromIs `filter`, overlap, 90 days assumed (the notes name no retention), sameCursor `wait`, afterError `restart`, poll, bell null (the wire has `leadHook`, but no operation subscribes and its signature reading is unconfirmed), bellIdsEqual null, pageToken, formsBy `hand`, `ttclid` (the file gives no click id): unchanged.

Rule 14: nothing new and nothing searched; the phone numbers are read by the installed `libphonenumber-js`, which `map-fields.ts` already uses. No dependency added.

Provides: no new export. `LeadPlatform` of `fixtures/read.ts` is now `'meta' | 'google' | 'linkedin' | 'tiktok'`, so `leadFixtures(platform: LeadPlatform): LeadFixture[]` reads all four; `mapLead(platform, fields, { country, unnamed }): MappedLead` is unchanged and reads `work_phone` as a phone.

Sources: `packages/ads-wire-google/test/fixtures/listLeads/{answer,answer-custom-question,answer-performance_max}.json` and `packages/ads-wire-tiktok/test/fixtures/listLeads/{answer-csv,answer-zip}.json`, each with its vendor page and the date 2026-12-22 in the case's `source`; both wires' `src/leads.ts` and `WIRE_NOTES`; Q41.1601, Q41.1626. Not confirmed by a wire fixture: Google's `WORK_PHONE`, `WORK_EMAIL` and the other question names beyond `full_name`, `email`, `phone_number`, `postal_code`; TikTok's column headers beyond `Name`, `Phone number`, `Email`.

Deviations:
- `packages/server/test/advertising/leads/fixtures/read.ts`: `LeadPlatform` widened to the four platforms, or the owned `map-fields.test.ts` could not read the new files.
- `packages/server/test/advertising/leads/fixtures/fixtures.test.ts`: holds all four platforms instead of a second copy of its checks in `wires.test.ts`. It reads TikTok's lead from `answer-csv.json` and its page and date from `source`, knows the Spanish name headers (`Nombre completo`, `Nombre`, `Apellidos`), and has two new tests for what the brief asks of Google and TikTok. No check was removed or loosened.
- `packages/server/test/advertising/leads/binding.test.ts`: was red on the merged branch before this step. `main` added `allows` to the record store (`restrictStore` covers it), and the test's list of methods lacked it; the call is added to the list, so it is now checked too.
- `autobuild/FINDINGS.md`: the line TADI-F2.

For the reviewer: `wires.test.ts` takes every object with `id` and `fields` in an `answer*.json` as a lead, and fails if one of the four wires yields none.
