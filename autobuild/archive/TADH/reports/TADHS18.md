STATUS: DONE

# TADHS18: documents

Added lines only; no code. No full `pnpm verify` and no `Verify:` line, as the brief says.

## Done when

1. `node tools/verify.mjs --only check` and `node tools/checks/report.mjs` exit 0.
   - `check ok: layout, pins, licences, ... ai-catalogue, selftest`, `verify: ok in 79.3 s`, exit 0.
   - `report: ok`, exit 0. The first run failed with `no row for suite kpi:ai`: `docs/acceptance/suites.json` holds that reading
     and `docs/BUILD_REPORT.md` had no row for it. My section now has the row, marked as a reading of 22 December 2026 that this
     track did not run.
2. The headings exist (`grep -n`), and `docs/HUMAN_TODO.md` names every variable of Q41.406 (a loop over the 14 names printed no
   `MISSING`).
   - `docs/ARCHITECTURE.md`: `## The door to the advertising platforms (track TADH)`
   - `docs/HOWTO.md`: `## Add a sign-in dialect`, `## Add a platform to the advertising door`, `## Renew a manager credential`
   - `docs/BUILD_REPORT.md`: `## Final build, track TADH`
   - `docs/HUMAN_TODO.md`: `## Advertising: the door to the platforms (track TADH)`, lines 41-TADH-10 to 15
3. `git diff --numstat` shows 0 removed lines in every file I changed: FABLE_OWED 20, ARCHITECTURE 88, BUILD_REPORT 55,
   DECISIONS 19, HOWTO 40, HUMAN_TODO 17, RUNBOOK 8.
4. `git status --short` lists those seven files and `autobuild/state.json`, which was already modified when the step started and
   which I did not touch.

## Also served

- `docs/RUNBOOK.md`: `ads_wrong_account` in the list of alerts, with what staff do first.
- `docs/ARCHITECTURE.md`: `maxRequestBytes` beside the 262 144 byte limit; the procedures and the Microsoft second factor text
  for track TADO (no row in `autobuild/UI_DEFERRED.md`, order 79); the pace key of Google's results, the reserve per platform,
  `reduces.ts`, and as not solved TADH-F8, the Google keyword and the Microsoft insertion order.
- `docs/HOWTO.md`: the `reach.ts` sentence; the wrong redirect address on test hosting with `APP_DOMAIN` alone.
- `autobuild/FABLE_OWED.md`: TADHS03 to 12, 14a, 14b, 15, 16, 16b to 16e and the review of the merge of `main`.

Deviations:

- "Stop the platform before if in doubt" (Renew a manager credential): this track has no stop switch, and `registerPlatformStop`
  refuses pauses too. It is written as pausing the managed campaigns first; `docs/DECISIONS.md` has the line.
- The three places where the track left the spec's text already had lines from TADHS07 and TADHS15. I added a short TADHS18
  line for each that points to them.
- The KPI readings "after" were copied from `autobuild/kpi.json`; K2 reads 13003 of 13003 both before and after.

Skipped: none. The step has no live check.

Rule 14: nothing was built, so nothing was searched. No UI.
