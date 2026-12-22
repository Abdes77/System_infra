# TADFS13 · Harden

## Outcome

Somebody who did not build the package has tried to break it, and each finding is a named test and repaired. Read
it as an attacker and as a careless caller.

## Read

- autobuild/steps/TADF-common.md (all of it)
- `node autobuild/steps/tadf-checks.mjs show 708 709 726 727`
- packages/ads-wire-meta/src/*.ts except wire.ts (types as needed); not src/vendor/
- `grep -h -A 4 "Shared ground changed:\|Fixture corrections:\|Copied files:" autobuild/reports/TADFS*.md`

## Owns

- src/** except `wire.ts`; test/harden.test.ts and further tests; test/fixtures/** by the correction rule
- docs/DECISIONS.md: added lines at the end of the track's section only
- THIRD_PARTY.md: a row for a copied file, only if one is found

## Do not change

- the runner (`test/conformance.test.ts`, `test/conformance/{run,context}.ts`), `src/wire.ts`, `autobuild/steps/tadf-checks.mjs`, every other package

## Rules

Try at least, over all 31 operations where it applies:

- ids with `/`, `?`, `#`, `..`, `%2f`, digits of other scripts, very long ones; cursors as text of the vendor; then
  `accountOf` against what Meta would act on; placeholders `{{secret:...}}` in names, texts, ids, cursors, links;
- 5,000 broken answers for **each** operation (`test/broken.ts`): never a throw, never `not_applied` when Meta may have
  acted; a good status without the proof of success;
- huge, negative, fractional and unsafe numbers in every amount; every currency of the tables;
- clock changes, 29 February, the turn of the year, zones with a day that lacks 00:00; no `end_time` empty, 0 or past;
- mixed results: refused, too old and good ones together, equal keys;
- the size of every body against 262,144 bytes at the greatest input, or a clear `TypeError`;
- the key against repeats: line breaks, a placeholder or 129 characters in `requestId`;
- with a special category every way to reach a city, a zip or a small radius;
- frozen inputs (`Object.freeze`): nothing changes its input, two calls give equal requests.

- `createAd` with a phone and a video (decided by the orchestrator, 22 December 2026): `video_data` has no place for the web
  address, so `finalUrl` would be lost in silence, and no page of Meta shows such an ad. It throws a `TypeError` that names the
  reason; test, `WIRE_NOTES` and a line at the end of docs/DECISIONS.md. A phone with an image stays as it is.

A finding that is no fault is written down too, with its test. Also look through `src` for notices, "copyright",
"@license", links to source code and anything of Meta's SDK: `Notices:` says what was found.
Rule 14: no search (the fixed line of the common file).

## Tags

- `harden:` at least 25 passed tests carry the tag; the text after it names the attack

## Done when

- `node autobuild/steps/tadf-checks.mjs cases s13`, `kad14`, `package`, `fixtures all` and `drift TADFS13` pass
- the report has the line `Verify: exit 0` and the lines `Findings:` (each with test and repair), `Notices:`, `Rule 14:`, `Copied files:`, `Fixture corrections:`, `Shared ground changed:`

## Out of scope

- New features; anything outside the package (written into the report for the chain session).

## For the reviewer

- You saw neither the build nor this step. Look for what the list above missed, and check each repair for new faults.
- Read the diffs behind every `Shared ground changed:` line of the track (`git log -p --follow` on the file): is each a repair that no operation suffers from?
