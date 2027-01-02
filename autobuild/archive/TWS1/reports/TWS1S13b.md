STATUS: DONE

TWS1S13b "The documents", 1 January 2027. Only documents and comments changed; no code, no test, nothing committed, nothing deployed.

## Done when

- `node tools/checks/report.mjs --extras`: `report: ok`, exit 0. `owner-docs.mjs`: `owner-docs ok`, exit 0. `runbook.mjs`: `runbook ok: docs/RUNBOOK.md has 8 sections`, exit 0. `claude-md.mjs`: `claude-md ok`, exit 0.
  Before the edits, `report.mjs --extras .tmp/main` (origin/main a068347301) was `report: ok`, and the branch had one line: `suite test:e2e result should be "fail" as in suites.json`. That line was not main's: it is the record of this track's own gate (S13a, 14:14 UTC). Settled by one new row above the older ones in docs/BUILD_REPORT.md, result `fail`, with GitHub's run beside it; no older row, record or check changed.
- `grep -q '^## Add an address to sites' docs/HOWTO.md && grep -q '^## Websites (track TWS1)' docs/ARCHITECTURE.md`: exit 0. Paths and names: every backticked token of the added lines of ARCHITECTURE, HOWTO, RUNBOOK, HUMAN_TODO and BUILD_REPORT was looked up by script (paths in `git ls-files`, names by `git grep` in packages, apps, tools, .env.example); the one miss is the commit id `de0a27dde6`. The claims were read from the sources of `sites/`, `apps/site`, the migrations and the contracts. The builder did not compile the recipe's example nor run the SQL of the runbook; the reviewer did both, and both hold (TWS1S13b.review.md).
- `git status --short`: .env.example, docs/ARCHITECTURE.md, BUILD_REPORT.md, DECISIONS.md, HOWTO.md, HUMAN_TODO.md, RUNBOOK.md, THREAT_MODEL.md (all under "Owns"), autobuild/state.json (the orchestrator's), and this report.
- `node tools/verify.mjs --only check`: `verify: ok in 157.7 s`.
- The three lines `Deploy:`, `Deleted files:`, `For the chain session:` are below.

Migrations asked about in the brief: tenant 3811 to 3814 and platform 5990 are in the branch and in origin/main, so nothing of them has to come first before `sites.core` is switched on.

Deploy: platform migrations 4500 to 4503 and 6001 and tenant migrations 4502 to 4508, before the new build, additive; a new hosting project `site` from `apps/site` (one for each region); the variables of docs/HUMAN_TODO.md 12.TWS1-2; no DNS done, nothing deployed; 1 GB of memory for the client app's function before `sites.edit` is on; the condition "`sites.core` off until tenant migrations 3811 to 3814 are in `main` together" is met, and `sites.core` stays off for 12.TWS1-3 and until TWS12 brings the look at suspicious websites.

Deleted files: none (from autobuild/reports/TWS1S13a.md).

For the chain session:

- The required independent reviews of isolation, sign-in and permissions were done and say "may merge": TWS1-isolation.review.md, TWS1-merge-14.review.md and TWS1M15.review.md (the last with its patch, which is in). That is not the same as "nothing is owed": the row of TWS1S12 in autobuild/FABLE_OWED.md ("done on Opus at high; Fable owed by COORDINATION section 13 point 1") stands open. That further reading has not been done; the row is the chain session's to close. Its list of files, health.ts among them, is in autobuild/reports/TWS1S12.md.
- The question of a cancelled company (item 7) is built (`workspace_end` in `sites/serve.ts`); nobody has to add it.
- `test:e2e`: record `fail`, stopped at 2,400 s in both runs of S13a's gate (14:14 UTC the last), no failed test known; GitHub run 53133594869 green in every job.
- K4 on one machine, in turns, two readings each (recorded after this step in `../handoff/k4-before-after.txt`): main before TWS1 (19a0e5aa2d) p50 21.3 and 25.8 s, with it (5a021f0f7d) 18.7 and 12.9 s, 0 failed in all four. No sign that the track slows an upgrade; not "faster".
- KWS7's timing is missed (1.204 times, allowed 1.05); the reading that counts is S11b's.
- Whoever replaces `platform_api.provision_tenant` starts from the body of 4502 (no later migration replaces it today).

Lines of NOTES.md "For other tracks" that are still true, checked against the code:

- TWS2, TWS10: `siteMode` has the third value `pages`; take something new only in `open`, set `goesOn` on a POST that only ends or gives back; the mode is in `data[sectionId]['site.mode']` until `SiteBase` has a place.
- TWS3: `setVisitorReader` and `setVisitorNow` together; autobuild/reports/TWS1S05.md and its review (also T12I, TWS8).
- TWS4: `profile.current` has no loader, so pages with `contact` or `hours` are not kept; keep.test.ts and isolation/sites.test.ts register a stand-in under that key, and need another way once `register.ts` registers the real one.
- TWS4, TWS11: `putSitePicture` with no transaction open, then `addSiteImage` in the change, then `dropStoredPicture` after a failure or `repeated`.
- TWS6: a loader gets the picked `versionId` with the live version's `approvalId` and `sha256`; a `test` yes is not looked at again; a picked version is shown only with a valid yes and no open flag, and shows pictures only if it is among the 20 (live, previous, then newest yes); a picker that throws is a 5xx; `keep: true` for another version puts it into the network for everybody.
- TWS7 (its track is closed: whoever touches its text next): docs/ARCHITECTURE.md, the row `image(id, width)` and point 3 of the list below it, and the comment at `image` in packages/site/src/part.ts still say any width from 1 to 1,920 is answered; only 480, 960, 1440 and 1920 are.
- TWS8: as `siteMode` above; no form in `pages`; the sentence for `site_presentation_only` is its own.
- TWS10, TWS17: `PART_SOURCES` holds fixed addresses, so a workspace host in `form-action` does not fit; `eraseSitePerson` returns nothing.
- TWS12: `setRiskCheck` goes into `register.ts`, with a time limit of its own, and the look at a yes comes before the limit of yeses (count or keep it before a slow or paid check is set); `flagVersion`, `stopSite`, `site_switch`; no function yet clears a flag or ends a stop; a private link can be made of a version no check has seen; TWS1-F7.
- TWS11: packages/server-admin/src/lifecycle/export.ts is changed by both tracks, and TWS1's change is now in main.
- TWS18 (track closed), not confirmed by me: NOTES says `sites/door/review-order41.test.ts` can be red after `door/rules.test.ts` in one worker.

No longer true, not to be passed on: TUI08's line (the presets page `/setting-presets` exists and `settings.module.list` already leaves `staffOnly` out); the one word in `door/browser/ticket.ts` (the folder is gone); the HOWTO example with the rule `contact` (it uses `form` and `report` now); "migrations are 4500 to 4502". TWS9 is owed nothing.

## Screens owed

Not built and not reported as done. No row was added to autobuild/UI_DEFERRED.md. No block reads a website today; each line names the nearest block and what it lacks.

| Screen | From | What it must do | Procedures | Blocks |
| --- | --- | --- | --- | --- |
| *Your website*: the proposal, yes, what should change | TWS1S07, S09 | make and name a site; show the versions and a private link; say yes (sending the `sha256` and `rev` that were shown); give feedback; withdraw; go back | `sites.list`, `.create`, `.rename`, `.get`, `.versions`, `.previewLink`, `.approve`, `.feedback`, `.withdraw`, `.back` | `detail` and `list` with a source other than a record type; `form`; `button` with an action setting |
| *Your website*: pause | TWS1S09 | take offline after a question, bring back | `sites.get`, `.pause`, `.resume` | `button` with an action setting and a question, beside `detail` |
| *Your website*: pictures | TWS1S06, S09 | add a picture and choose among a site's pictures (the upload needs `files.attachments`; no procedure lists a site's pictures yet) | `files.uploadStart`, `siteImages.add` | `form`; a list source that does not exist |
| *Address* | TWS1S09 | show the free address; add, verify and remove own domains, with the DNS record and the `record` of a `hostname_proof` refusal | `sites.get`, `siteDomains.list`, `.request`, `.verify`, `.remove` | `list` with that source and row actions; `form` with one text field |

No `site_*` refusal has a text in a catalog yet; owed with these screens. The staff's setting for a company that does not pay has its screen already (`/setting-presets` of the admin app).

## Deviations

- docs/ARCHITECTURE.md: besides the new section and the lines of `apps/site` in sections 1 and 2, `site_image_gone` was added to the row of `siteImages.add` (a row of this track), as item 2 asks.
- .env.example: two comments (client project's `HOSTING_SITE_PROJECT_ID`; plain names of the database addresses in the website project). No variable changed.
- docs/RUNBOOK.md: the section on a company that does not pay already says what item 7 says, so nothing was added to it. One statement for the switch of all websites is given as SQL, for there is no staff page until TWS12; the text says it leaves no audit row.
- docs/THREAT_MODEL.md: one line under "What remains" (limits are counted per process). The two sentences TWS12 corrects are unchanged.

## Skipped

- None of the step's checks. No full `pnpm verify` (the brief says so). No command was refused.
