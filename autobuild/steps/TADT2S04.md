# TADT2S04 · The speaker: leads, results

- Mark: free, as TADT2S03a and S03b, which it needs (`SpeakerPart`, `PARTS`, `speaker-request.ts`, `checkPart`). It may be built while TADT2S01 is
  still open. **When the orchestrator's prompt says that a pair runs, you do not run `save`**: you end with every other check green and the report
  without the line `Verify:`, which the orchestrator adds (contract section 3).
- Requirements: Q41.1504, Q41.1584 points 2, 3 and 5. Print them: `node autobuild/steps/tadt2-checks.mjs req Q41.1504 Q41.1584 Q41.1513`.

## Outcome

The stand-in also plays TikTok's way of giving leads (a task per region, a wait, a file) and of taking results, with everything that makes a lead
late, missing or doubled at TikTok.

## Read

- `node autobuild/steps/tadt2-checks.mjs part 1 2 4 6 7`; the files of TADT2S03a and S03b in `packages/server/test/advertising/platforms/tiktok/`;
  their reports, `Provides:`
- `packages/ads-wire-tiktok/test/fixtures/{listLeadForms,listLeads,listConversions,createConversion,sendResults}/*.json`; `WireLead`, `WireResult`,
  `SendResultsInput` in `packages/ads-wire-tiktok/src/wire.ts`. **Not** the wire's other source files (Q41.1504)

## Owns

- `packages/server/test/advertising/platforms/tiktok/speaker-leads.ts`, `packages/server/test/advertising/platforms/tiktok/speaker-results.ts`,
  `packages/server/test/advertising/platforms/tiktok/lead-file.ts` (writes TikTok's CSV)
- `packages/server/test/advertising/platforms/tiktok/speaker-leads.test.ts`
- one line in `packages/server/test/advertising/platforms/tiktok/speaker.ts` (`PARTS`)

## Do not change

- `packages/ads-wire-tiktok/**`; the cases of TADT2S01; the frame and the check of TADT2S03a (a rule there that is wrong: mend it and name it under
  `Also changed:`).

## Interfaces and what is settled

- `leadParts(options): readonly SpeakerPart[]`, with the traits, each off by default: `running: n` (the task answers `RUNNING` n times),
  `keepsMinutes` (10: a file asked for later is refused with the code of the fixture `error-expired`), `emptyRegion`, `failedRegion`, `partlyRejected`
  (20001), `rejectsEvent: key[]`, `forgetsAfterHours` (48: a repeated `event_id` counts once inside, twice outside).
- **`listLeads` is several requests**, three regions one after another, each told by its header (fixtures `build-task-us`, `-eu`, `-other`): the task
  is made (`POST /page/lead/task/` without `task_id`), asked for (with it), and its file is brought (`GET /page/lead/task/download/`). The part keeps
  the tasks in memory: id, account, form, region, when it was made. A request with a task of another account, a task that does not exist or the file
  of a task that is not done is refused. Only the request for the file is heard with what the platform must list; the first two are heard as
  `listLeads` too, and `say` answers them from the task alone.
- A lead belongs to one region (a function of the option `regionOf(lead)`; default: the first region asked). So every lead comes once over the three
  files.
- **The file**: UTF-8 CSV, header row with TikTok's ten own columns in the order of the fixture, then one column per question; `created_time` as
  `2020-06-24 12:18:11(UTC+00:00)`; an answer with a comma, a quote or a line break is quoted as CSV asks; `ad_id` is a **creative's** id, never our
  ad's: that is TikTok's way, and the lead must still arrive. `from` is not sent and stands in `unheard`.
- **Results** are heard from the event: key, kind, time in seconds, value, the hashed identifiers as they are. `email`, `phone` and `consent` stand in
  `unheard`: the speaker sees hashes only, and a test fails when anything in the request looks like an e-mail address or a phone number. At most
  262,144 bytes and 650 events, else refused. `lost` results are not sent.
- The speaker also counts: `seen(): { forms, tasks, files, events }`, for the pace (KAD30) and for "each once".

## Done when

- `speaker-leads.test.ts` runs the check of TADT2S03a over the five operations; all 23 operations of the wire are now heard, and a test counts them
- with the **real wire's** `listLeads`: 30 leads over three regions come once each; the same with `running: 3`, with an empty region, with a quote and
  a line break in an answer; an expired file ends with an error and a new start at `cursor: null` brings all; a failed region ends the list with an
  error, never with fewer leads and success
- with the real wire's `sendResults`: 650 events fit; one bad event is named alone; 20001 leaves each in doubt; the same key twice counts once inside
  48 hours and twice after
- **six broken speakers** are found: a region left out, an answer without quotes, the time in the account's zone, our ad's id in `ad_id`, an event
  left out without a word, a plain e-mail let through
- `node autobuild/steps/tadt2-checks.mjs free`, `types`, `contract` pass; `node autobuild/steps/tadt2-checks.mjs tests
  packages/server/test/advertising/platforms/tiktok/speaker-leads.test.ts packages/server/test/advertising/platforms/tiktok/speaker.test.ts` passes
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadt2-checks.mjs scope TADT2S04` exit 0; last,
  **builder only, and not while a pair runs**, `node autobuild/steps/tadt2-checks.mjs save TADT2S04` ends with exit 0 and the report has its line
  `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`, `Provides:`, `Not held:`, `Plan changes needed:` (for the briefs of 02 and 05, or
  "none")

## Out of scope

- TikTok's lead notification (Q41.1584, 4: not built); storing leads (TADI); sending results from the server (TADC).

## Review

By an agent that did not see the work, on Opus at high effort. Try to lose one lead without an error, and to count one twice.
