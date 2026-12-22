# TSCHS10 · Screens recorded for later

## Outcome

The screens this track would have built are written down for the owner's mockups (owner rule of
9 December 2026, builder rule 16; `autobuild/SPEC.md` Q37.40), so nobody builds them now and
nobody forgets them. Nothing else changes.

Append to the end of `autobuild/UI_DEFERRED.md` (this brief names that file; add lines only):

```
### Track TSCH (scheduling), added by TSCHS10

The rows of "Screens for later" in `autobuild/SPEC.md` of track TSCH (owner rule of 9 December 2026, builder rule 16). The procedures they call are built and tested.

| Track | Step | What the screen must do | API procedures |
| --- | --- | --- | --- |
```

then the three rows of the table "Screens for later" of `autobuild/SPEC.md`, word for word,
with these procedure names (TSCHS09 built them): the settings row calls `schedule.settings.get`,
`schedule.settings.set`, `schedule.settings.bind`, `schedule.calendly.connect`,
`schedule.calendly.disconnect`, `connections.*`; the booking row `schedule.slots`,
`schedule.book`; the upcoming row `schedule.bookings.upcoming`, `schedule.cancel`. Keep a blank
line before the heading.

## Read

- `autobuild/SPEC.md` section "Screens for later"
- `autobuild/UI_DEFERRED.md` lines 225–240 (the TINB section, the shape to copy)

## Owns

- `autobuild/UI_DEFERRED.md` (lines appended at its end)

## Do not change

- Anything else: code, tests, tools, templates, other documents.

## Done when

- `grep -q '### Track TSCH' autobuild/UI_DEFERRED.md` and the file names `schedule.slots` and `schedule.bookings.upcoming`
- `git diff --numstat HEAD -- autobuild/UI_DEFERRED.md` shows 0 deleted lines, and no file under `packages`, `apps`, `tools`, `templates` or `e2e` changed (this step runs without `pnpm verify`)

## Out of scope

- Any screen; the other documents (TSCHS14).
