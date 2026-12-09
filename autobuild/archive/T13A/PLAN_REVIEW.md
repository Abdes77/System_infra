# Plan review of track T13A (instant start)

One round. Three read-only critics: completeness and architecture (`fable`, `high`; stopped
once by the usage limit and resumed after the reset), step design (`opus`, `high`), model,
effort and cost (`opus`, `high`). The planning agent applied the findings; `node
autobuild/ab.mjs validate` reports no errors. A second round was not needed: every MUST was
applied as written.

## Rule for the track session: Fable only where the plan names it

Fable builds nothing in this track. It runs only the independent reviews the plan names:
T13AS01, T13AS02, T13AS03, T13AS04, T13AS06, T13AS08 and T13AS11, at `high`. `ab.mjs` can still
print Fable on its own, because its retry ladder moves attempt 3 or 4 and rescues to the
strongest tier, and review try 3 to the strongest model. The track session follows this rule:

- **Builds and rescues:** any build or rescue retry that the tool prints on `fable` is started
  on `opus` at `high`.
- **Reviews:** any review try that the tool prints on `fable` is started on `opus` at `high`,
  for every step except the seven above. Those keep `fable` at `high`, never above.
- **Fable at its limit:** a review of the seven started on `opus` at `high` instead, with a line
  in `autobuild/FABLE_OWED.md` (`autobuild/CHAIN.md`, "When Fable is at its usage limit").
- **Models list:** `fable` stays in `plan.models`, because the reviews need it.

## Findings and what was done

Model and cost (11): MUST ladder rule (above); MUST measurements must not block the track
(T13AS10 now proves the reading, the verdict is the acceptance step's strict run); MUST
measurements before the harden step (T13AS10 now precedes T13AS11). SHOULD: T13AS10 on
opus/high; boot step split (runtime T13AS06, client T13AS07); T13AS01 and T13AS04 reviews on
fable/high; harden reviewer reads the whole device flow; long commands in the background;
T13AS09 review opus/high; docs review opus/medium. Kept: T13AS01 builder opus/medium, T13AS06
opus/high (the split made it smaller).

Step design (13): MUST `@erp/workflow` dependency of `@erp/server` (T13AS02 owns package.json and
lock); MUST `fake-indexeddb` reached through a runtime test helper; MUST `kpi:device` suite row in
`docs/BUILD_REPORT.md`; MUST acceptance time budget fits (T13AS10, checked in T13AS12). SHOULD,
all applied: measurement not gating, warm-start spec only prints, feature toggled once per spec
file, correct exemplars (builder-roles, gallery support), fake timers that leave `setImmediate`,
`no-store` on every answer, a seam to count `getMany`, T13AS02 after T13AS01.

Completeness and architecture (15): MUST stored configuration reused only when `me.features`
also matches, refreshed once in the background; MUST index contract closed (one item per type
and id, caps of 1,000 items and 20 types, duplicates never `same`, `VALIDATION` wipes); MUST one
overall deadline for the device start, every IndexedDB or crypto failure gives today's start;
MUST measurements before the last Fable review; MUST `e2e/device/warm-start.spec.ts`. SHOULD,
applied: wipe on definite refusals, settled fetches only, touch instead of rewrite, last screen
unsealed first, `memory` reaches an open tab, `warmApp` only with a device copy, `no-store`,
fable reviews of the browser crypto. Rejected: a KI1 warm run with a 1,000-id profile (KI2
already measures `device.open` at 1,000 ids; seeding 950 records into a spec that also runs in
K6 costs more than it proves).

## Validator warning answered

The last step is kind `docs`, not `accept`: `autobuild/CHAIN.md` (track session, step 3) puts
the refresh of the documents after the acceptance run. T13AS12 is the acceptance step.
