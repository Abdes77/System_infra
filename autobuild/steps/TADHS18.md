# TADHS18 · Documents

## Outcome

The next tracks and the owner find in the documents what the door is, how to extend it, and what has to be done by hand.
Added lines only; no code.

## Read

- autobuild/SPEC.md: "What changes for people using the app", "Decisions taken by default", "Screens for later",
  Q41.404, Q41.405, Q41.412
- **the readings "after"** are in no report (the gate takes them later): `autobuild/kpi.json` (K1, K2, K4, K6), the last rows of
  docs/KPI_LOG.md, docs/acceptance/suites.json. "Before" is in the TADHS17 report. Copy; never write a number you did not read
- `autobuild/reports/TADHS17.md` (all) and the lines `For TADS:`, `Deviations` of the other reports
- docs/ARCHITECTURE.md, "OAuth connections (track TOAU)" (the form of a track's section) and its last section
- docs/HOWTO.md, "Add a connector with OAuth"; docs/BUILD_REPORT.md, "Final build, track T17P" (the form)
- docs/HUMAN_TODO.md: section 5 (variables per project) lines 277 to 330 and the last section; .env.example (`ADS_`,
  `OAUTH_*_ADS_*`)
- packages/server/src/advertising/transport/index.ts (exports and comments); autobuild/UI_DEFERRED.md (last table);
  autobuild/FABLE_OWED.md (last lines)

## Owns

- docs/ARCHITECTURE.md, docs/HOWTO.md, docs/BUILD_REPORT.md, docs/HUMAN_TODO.md, docs/DECISIONS.md: added lines only
- autobuild/UI_DEFERRED.md and autobuild/FABLE_OWED.md: added lines only (this brief names them; nothing else under
  `autobuild/` but your report)

## What to write

1. **docs/ARCHITECTURE.md**, new last section `## The door to the advertising platforms (track TADH)`: the parts of
   `transport/` with one line each; the nine steps of `sendWire`; connected and managed way; the hand-over of a manager
   credential from staff to client side and why; tables and functions of 4100 and 4101; pacing and stops; sent, not sent,
   lost; the fake; who may import what.
2. **docs/HOWTO.md**, three sections at the end: `## Add a sign-in dialect`, `## Add a platform to the advertising door`,
   `## Renew a manager credential`. Steps with paths and commands. The last says plainly: from `setCredential` until the new
   credential is opened and proven, no managed request of that platform is sent, **pauses included**; check the new value
   first, do it when nobody needs a pause, and stop the platform before if in doubt.
3. **docs/HUMAN_TODO.md**, last section, `- **41-TADH-<n>** ...`, numbers after TADHS01's: the redirect addresses to register
   at each platform (`https://app.<APP_DOMAIN>/api/connections/oauth/callback` and the tool's loopback address); the key
   pair (`node tools/ads/manager-key.mjs`: public key in the admin project, private key in the client project and the
   worker, never the other way round); the variables per project, by name; the manager sign-in per platform with the
   exact command (Microsoft: with a second factor); how TikTok's access is ended at the vendor (no revoke call is made);
   the live check of each fact still unconfirmed.
4. **docs/BUILD_REPORT.md**, new last section `## Final build, track TADH`: the steps with their results, the readings of
   K1, K2, K4, K6 before and after with verdict, the commands and their results, what is not verified.
5. **docs/DECISIONS.md**: the spec's "Decisions taken by default" as lines `- TADHS18: ...` that no step wrote yet, and one line for each place where the
   track left the spec's text (safety and stop, `target`, lease id, `parentExternalId` per platform).
6. **autobuild/UI_DEFERRED.md**: the row of "Screens for later" (track TADH, step TADHS08), procedures
   `advertisingManagers.list`, `.setCredential`, `.check`.
7. **autobuild/FABLE_OWED.md**: one line per step whose brief says the review was owed to Fable: `- TADH <step>: <what the
   review examined> (was owed to Fable, ran on opus high) — commits: <short ids>` from `git log --oneline`.

## What applies to a documents-only step

No full `pnpm verify` and no `Verify:` line: the commands under "Done when" only.

## Done when

- `node tools/verify.mjs --only check` and `node tools/checks/report.mjs` exit 0
- the headings named above exist, and docs/HUMAN_TODO.md names every variable of Q41.406
- `git diff --numstat` shows no removed line in any of the files above
- nothing outside the files above changed

## Out of scope

- Code; the archive, the merge and the "ready" message (the track session).
