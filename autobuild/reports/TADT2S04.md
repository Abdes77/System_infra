STATUS: DONE

A pair runs: `save` and a full `pnpm verify` were not run, so there is no `Verify:` line.

`TTK` below is `packages/server/test/advertising/platforms/tiktok`.

## Done when

- `speaker-leads.test.ts` runs the check of TADT2S03a over the five operations, and a test counts 23 operations of the wire heard: `node autobuild/steps/tadt2-checks.mjs tests TTK/speaker-leads.test.ts TTK/speaker.test.ts TTK/speaker-change.test.ts` -> `Test Files  3 passed (3)`, `Tests  137 passed (137)`, `tadt2-checks tests: ok`.
- Real wire `listLeads`, 30 leads over three regions once each; also with `running: 3`, an empty region, quotes and line breaks; an expired file ends with an error and a new start brings all; a failed region (each of the three) ends with `task_failed`: same run, block "leads through the real wire".
- Real wire `sendResults`: 650 events fit; one bad (too old) event is named alone; 20001 leaves each in doubt; a key counts once inside 48 hours and twice after: same run, block "results through the real wire".
- Six broken speakers are each found, each by the problem it causes: same run, block "broken speakers are found".
- `tadt2-checks.mjs free`, `types`, `contract` -> ok; `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` -> each exit 0; `tadt2-checks.mjs scope TADT2S04` -> ok.
- `save`: not run, as the prompt says for a pair.

Rule 14: no new package or copied file; a free step may import only `node:`, `vitest`, its folder and the wire. CSV writing is a few lines (`TTK/lead-file.ts`); `Intl` gives the digits of a currency.

Size: 660 + 480

Deviations:
- "`lost` results are not sent": the wire's fixture `sendResults/build-crm.json` sends a `lost` event to a CRM set, so the speaker takes it there; an offline set takes `Purchase` only.
- `rejectsEvent`: TikTok's pages and the fixtures show no answer that names an event. A request with such a key is refused whole (40002, nothing counted); with `partlyRejected` it is 20001 and the other events count. "One bad event is named alone" is shown with an event the wire refuses itself.
- An event counts by (event set, event, `event_id`), as TikTok's page of the Events API says it removes doubles.
- `from` is heard as `1970-01-01T00:00:00.000Z`, so the simulated platform lists the whole form. A list with a `nextCursor` for the file request is an error, not a shorter file.
- The check of a CSV answer compares TikTok's ten own columns with a recorded header; a file has no member types, and a form without a lead has no question columns.
- An empty region's leads go to another region (`eu` for `us`, else `us`).

Also changed: packages/server/test/advertising/platforms/tiktok/speaker.ts (besides `PARTS`: `Asked.bytes` for the limit of 262,144 bytes, `SpeakerPart.recorded` and `.seen`, `seen()` on the speaker); packages/server/test/advertising/platforms/tiktok/speaker-request.ts (the header `x-lead-region` is allowed on `/page/lead/task/...`, TikTok's way of naming a region); packages/server/test/advertising/platforms/tiktok/fixture-check.ts (a CSV answer was read as JSON; a recorded request that names a task needs a part that holds it, through `recorded`); packages/server/test/advertising/platforms/tiktok/speaker-change.test.ts (its count of 18 went over `PARTS`, which now holds five more; it counts over the reading and changing parts)

Provides: the lead forms, leads and results of the TikTok stand-in, `leadParts` and `resultsPart`, with their options, now in `PARTS`:
- `TTK/speaker-leads.ts`: `leadParts(options?: LeadOptions): readonly SpeakerPart[]` (forms and leads, then results); `LeadOptions` = `ResultTraits` and `running`, `keepsMinutes` (10), `emptyRegion`, `failedRegion`, `regionOf(lead): Region`, `creativeOf(adId): string`; `Region = 'us' | 'eu' | 'other'`; `Recorded`.
- `TTK/speaker-results.ts`: `resultsPart(traits?: ResultTraits): SpeakerPart`; `ResultTraits` = `partlyRejected`, `rejectsEvent`, `forgetsAfterHours` (48).
- `TTK/lead-file.ts`: `leadFile(rows, form, creativeOf): string`, `OWN_COLUMNS`.
- `TTK/speaker.ts`: `PARTS` = `[readPart, ...changeParts(), ...leadParts()]`; `createTiktokSpeaker(...)` returns `Speaker & { seen(): Seen }`; `Seen` = `{ forms, tasks, files, events }` (pages of forms answered, tasks made, files brought, events counted). Tasks and counts live in the parts: one `leadParts()` per simulated platform.
- Heard: the three requests of a read are `listLeads` with `objectIds: [formId]` and input `{ formId, from: 1970, cursor: null }`; only the answer to the file request uses the value. `sendResults` has the set's id in `objectIds` and `accountId: null` (the request names no account).

Unheard: `listLeadForms.cursor`, `listLeads.cursor` (the wire's own text), `listLeads.from` (TikTok gives the whole form); `createConversion.kind`, `.name` (build: outer spaces are not sent); `sendResults.results.at` (whole seconds), `.results.email`, `.results.phone` (hashed), `.results.consent` (not sent), `.results.currency` (build-crm, build-currencies, build-offline), `.results.valueMinor` (build-currencies), `.results.platformLeadId` (build-offline), `.results` (build-left-out, build-none-left: the wire leaves out what TikTok refuses). They stand with their reasons in `TTK/speaker-leads.ts` and `TTK/speaker-results.ts`.

Not held: none added; the six of TADT2S03a stay. TikTok's lead notification is not built (out of scope).

Plan changes needed: TADT2S05: TADR's speaker check must read a CSV answer (compare the header, not JSON), build the part of a recorded request with `SpeakerPart.recorded` (else requests that name a task are refused), and know the per-fixture and dotted names of `unheard` (`sendResults`). TADT2S02: none.

Skipped: none

Lines for docs/DECISIONS.md:
- TADT2S04: the TikTok stand-in takes a `lost` CRM event, because the wire's recorded request sends one.
- TADT2S04: a key the stand-in rejects refuses the whole request (40002), or gives 20001 with `partlyRejected`, because no page of TikTok shows an answer that names an event.
- TADT2S04: the stand-in hears `from` of a lead list as 1970 and requires the whole form in one list, because TikTok's file holds every lead.
- TADT2S04: the stand-in's check compares a CSV answer by TikTok's ten own columns, and a part may give the state a recorded request presumes (`recorded`).

Verify: exit 0 in 1563 s (1605 test files, 62555 tests)
