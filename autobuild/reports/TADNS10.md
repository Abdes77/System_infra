STATUS: DONE

TADNS10, Documents. Only lines were added to four documents; no code changed.

Sections: `docs/ARCHITECTURE.md` `## 6i. Advertising signals (track TADN)` (plus the line `ads-signals   -> (none)` and the import note); `docs/HOWTO.md` `## Change a formula or a default of the advertising signals`; `docs/BUILD_REPORT.md` `## Final build, track TADN`. `docs/DECISIONS.md`: three `- TADNS10:` lines in the track's section.

Done when:

- `node autobuild/steps/tadn-checks.mjs docs`: exit 0, `tadn-checks docs: ok, documents` (this includes that no line under `docs` was removed).
- `node tools/verify.mjs --only check`: exit 0, `check ok` (with `selftest ok: 201 fixtures of 36 checks`), `verify: ok in 82.4 s`.
- The `Sections:` line: above.
- No full `pnpm verify`: documents only (contract section 6).

Also: `node autobuild/steps/tadn-checks.mjs files TADNS10`: exit 0, 5 changed files before this report (the four documents, and `autobuild/state.json`, which this step did not edit). `git diff --numstat` shows 0 removed lines in the four documents.

Deviations:

- `DECISIONS`: the points on `maxDays`, locked items and 1600/1599 were already written by TADNS05 and TADNS06, so only the missing ones were added (`notify_anomaly`, the merge of `params` over `DEFAULTS`, the platform of a figure, design A21).
- HOWTO says that a changed default does not always change `golden.json` (TADNS07 review, finding 1).
- BUILD_REPORT: K6 is written as "target met", not "not worse": the TADNS09 reading (82.2 ms, 317.61 kB) is a little above the start reading (76.2 ms, 317.25 kB).

Rule 14: nothing to search; no code.

Skipped: none.
