# TADAS12b · A fresh text on request

- Mark: after TADK, TADS and TADW (contract file, section 2: `needs` first).
- Requirements: `node autobuild/steps/tada-checks.mjs req Q41.1426 Q41.1424`
- Independent of (contract file, section 7): TADAS13.

## Outcome

A rule can ask for a new text for a tired ad; the old one runs until the platform has approved the new one.

## Read

- autobuild/steps/TADA-contract.md
- packages/server/src/advertising/planner/{causes,stages,texts,launch,again}.ts; packages/ads/src/diff.ts (a replaced ad);
  packages/server/src/advertising/sync/structure.ts (review state in the mirror)
- autobuild/specs/TADP/SPEC.md, Q41.1319

## Owns

- packages/server/src/advertising/refresh-port.ts, packages/server/src/advertising/planner/refresh.ts, its registration in
  packages/server/src/advertising/jobs.ts
- packages/server/test/advertising/planner/refresh.test.ts, packages/server/test/advertising/refresh-port.test.ts

## Do not change

- packages/server/test/advertising/planner/cases/**. The text of the port when TADP brought it.
- The contract file, section 3, "Never edited".

## Interfaces and what is settled

- `refresh-port.ts` is the block of Q41.1426, word for word (TADP is in `main`: take its file, change nothing).
- `refreshAd` looks the four keys up in this tenant's running version (an unknown one: `open_already` and nothing else), adds
  the cause `refresh`, or answers `open_already` when `refreshed` holds that ad for one of the last 14 days. Two calls at once:
  one is `asked`.
- The run: one `writeGroupTexts` with the old text in `earlier`; a version in which the same ad key holds the new text and all
  else is equal; launch; cause `swap` after 24 hours, which launches the same version again without the AI until no replaced ad
  runs, at most 14 times, then `plan_waiting`. It sets itself again with `settleCause`, whose `tries` is the count.
- **Performance Max at Google** (TADG2, Q41.1531): group and ad are one object there and a second ad in a group is refused. So
  the refresh writes a **new ad group key** with its ad: version n + 1 holds both groups; when the mirror says that the new ad
  is `approved`, `swap` saves version n + 2 without the old group, without the AI, and launches it: that launch pauses the old
  group. Everywhere else the same ad key holds the new text, as above. Which way holds is one function,
  `exchangeOf(campaign.kind)`, that TADAS12c uses too. When one more group would be over the kernel's most for a campaign, the
  old one is left out in n + 1.
- What counts goes on with the new key: an entry of `refreshed` is `{ path, day, became }`, `became` the path of the new ad or
  null, and `refreshAd` answers `open_already` for **both** paths; the entry stays until the exchange is over, also past its 14
  days. `swap` counts its looks in `tries` as before, whichever way. Until the exchange is over `nextVersion` (TADAS12a) keeps
  both groups in every version of another cause and drops the old one when the new ad is approved. The new group key goes into
  `usedKeys` like any other: neither key is ever given again, and the budget of the campaign does not change.
- **Modes and newer versions.** `automatic`: as above. `approve`: the refreshed version waits for staff; `swap` begins when they
  launched it, and launches exactly that version again (`onlyInModes: ['automatic', 'approve']`): nothing new is approved by it.
  For Performance Max that is version n + 2, whose only difference from the launched one is the old group that goes (a test
  compares them): a pause, so staff are not asked again. `suggest`: no `swap`. `launchPlan` takes the current version only: with
  a newer one waiting or saved by staff, `swap` waits and looks again after 24 hours; the launch of the newer one finishes the
  exchange, because it holds the same new text. In Performance Max a version of staff may still hold both groups: it is not
  replaced; the alarm `plan_waiting` names the old group.
- Refused or not valid: the old ad stays, noted, no second try within the 14 days.

## Done when

- Performance Max: both groups until the approval, then the old one off; never approved; refreshed again by its new path within
  14 days: `open_already`; another run in between keeps both; no key twice
- `refresh.test.ts` on the simulated platform: new ad approved after 1 and after 3 days; never approved (14 swaps, alarm, the
  old ad still runs); refused; asked twice; the ad's campaign gone meanwhile; each mode, and a newer version saved between the
  two launches; at no moment no active ad in the group
- every command of `node autobuild/steps/tada-checks.mjs gate TADAS12b` passes, last of all your `save TADAS12b` (contract file,
  section 1); the report has `Rule 14:`, `Provides:`, `Size:` and the line `Verify: exit 0 in <s> s`

## Out of scope

- When a text is tired (TADP). Two texts against each other (TADX). A text that is no longer true (TADAS12c): there the old ad
  does not wait for the new one.

## Review

By an agent that did not see the work, on Opus at high effort. Can the group be without an active ad? Can a refresh change
anything but one text?
