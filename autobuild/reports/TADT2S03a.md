STATUS: DONE

Verify: exit 0 in 1716 s (1603 test files, 62422 tests)

That is the second full run, made by the orchestrator (`autobuild/reports/TADT2S03a.verify.json`). The first full run was red in one file outside the track, `tools/kpi/test/kpi.test.ts` (its `beforeAll` hit the 10 s hook timeout waiting for a lock); alone that file passes, 22 of 22. It is finding TADT2-F1 in `autobuild/FINDINGS.md`. The local test database was rebuilt between the two runs.

`TTK` below is `packages/server/test/advertising/platforms/tiktok`.

## Done when

- `speaker.test.ts` runs the check over every part in `PARTS`, fails for a part's operation without fixtures and for a left-out `build*`: `node autobuild/steps/tadt2-checks.mjs tests TTK/speaker.test.ts` -> `Tests  29 passed (29)`.
- Seven broken speakers are each found (number for an id, minor units, day in UTC, missing next page, swapped account id, unknown member let through, a sent name in `unheard`): same run, block "broken speakers are found".
- Three planted faults in a request of the real wire (renamed member, swapped id, removed `primary_status`) are refused or heard as something else: same run.
- `tadt2-checks.mjs free` -> `free: 6 files read ... ok`; `types` -> `0 errors in our files`; `contract` -> `ok`.
- `node tools/verify.mjs --only typecheck` -> exit 0; `--only lint` -> exit 0 (warnings only); `--only check` -> exit 0; `tadt2-checks.mjs scope TADT2S03a` -> ok.
- Full run: not run by the builder, as the prompt says for a pair; the orchestrator made it, see `Verify:` above. `tadt2-checks.mjs verified TADT2S03a` -> ok.

Rule 14: no new package; `Intl` for zones, `URL` and `JSON` for reading. zod is installed in `@erp/server` but a free step may import only `node:`, `vitest`, its folder and the wire, so the small rule reader is our own.

Size: 956 + 542 (speaker*.ts + fixture-check.ts and speaker.test.ts). Above the aim of 770, under 1,500; no clean cut.

Provides: the TikTok stand-in `createTiktokSpeaker` with its parts (`PARTS`, `readPart`), the rule reader for requests, and the check `checkPart` of a part against the wire's fixtures:
- `TTK/speaker.ts`: `createTiktokSpeaker(world: SpeakerWorld, parts?: readonly SpeakerPart[]): Speaker`, `PARTS`, `SpeakerWorld` (`account`, `byHand?`, `now`, `shortPages?` only for recorded answers), `Asked`, `SpeakerPart`.
- `TTK/speaker-request.ts`: `need(type)`, `may(type)`, `Type`, `Member`, `PathRule`, `fail(where, what): never`, `pageOf(key, rows, {page, size}, next, short?)`, `endOfDay(day, timeZone): string`, `envelopeOf(request)`, `fieldsOf(envelope, rule)`.
- `TTK/speaker-types.ts`: `Json`, `Heard`, `Speaker`. `TTK/speaker-read.ts`: `readPart`.
- `TTK/fixture-check.ts`: `checkPart(part, make?): { problems: string[]; checked: string[] }`, `NOT_HELD`, `FIXTURES`, `filesOf(operation)`, `load(name)`, `requestOf(fixture): WireRequest`, `MakeSpeaker`.
- For later parts: `id` is text of digits, `text` any text (ids of videos and pictures). The frame answers `http_<status>`, numeric codes, and `error_list` for a heard input with `status`; a part's `says` sees only `ok` values. `GET /advertiser/balance/get/` without `filtering` is heard by `readPart` as `listAccounts`: the manager's part (TADT2S13) must require `filtering` in its rule or return null without it, and list `manager.findAccounts`' marker-less fixtures in `twins`. `fixture-check.ts` takes `answer*`/`error*` requests from `wire.operations`, so `manager.<name>` parts (TADT2S13) need that lookup extended (TADT2S05 replaces the file).

Unheard: `listAccounts.cursor`, `listIdentities.cursor`, `listObjects.cursor`, `readFigures.cursor` (the wire's own text; heard as null or the page number); `getObject.parentId` (TikTok takes the id alone); `findByMarker.cursor`, `findByMarker.marker` (ad groups and ads are listed by parent). Not `findTargets.country`: the brief's rule "a name on the list does not stand in the request" fails for it, as the place search sends it; the interest search hears `country: null` and never sends it.

Not held: six answer fixtures (`NOT_HELD` in `TTK/fixture-check.ts`), because their value lacks what the answer says:
- `listAccounts/answer-centers.json`, `listAccounts/answer-assets.json`: no account in the value, so the ids of the next cursor cannot be said.
- `listAccounts/answer-account-gone.json`: an error of one account that the list stage turns into no items.
- `findByMarker/answer-ad-address.json`: the marker stands in a second landing address, which the value does not hold.
- `findByMarker/answer-ads-none-yet.json`: the value holds none of the rows the wire filtered out of the page.
- `findTargets/answer-places.json`: the wire composes the labels; the value holds only the text.
Error fixtures without a numeric code of TikTok are not run, as the brief says.

Deviations:
- `primary_status` (and the status filter of a report below account level) is required, though TikTok makes it optional: without it removed objects are left out, which a `Heard` cannot express.
- Each path knows only the members the wire's fixtures send (a few more in `fields` of `/advertiser/info/`); other members of TikTok's pages are refused, so the stand-in is stricter than TikTok there. `primary_status` accepts `STATUS_ALL`, `STATUS_NOT_DELETE`, `STATUS_DELETE`; TikTok's full enumeration page was not found, so that list is unconfirmed.
- With `shortPages` (the check only) a page that has a next one names its row count as `page_size`, as the shortened fixtures do; otherwise the full-page rule throws.
- The check gives `say` the next page as the recorded answer's `page_info` says, not the wire's cursor text.

Also changed: none
Skipped: none

Lines for docs/DECISIONS.md:
- TADT2S03a: the TikTok stand-in requires `primary_status` and the report's status filter although TikTok has a default, because without them TikTok answers another list, which `Heard` cannot express.
- TADT2S03a: `findTargets.country` is not named in `unheard` (the place search sends it; the interest search hears null).
- TADT2S03a: six answer fixtures of the wire are left out of the local check, named with reasons in `fixture-check.ts`.
