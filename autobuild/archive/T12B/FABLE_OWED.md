# Fable reviews owed (track T12B)

Fable was at its usage limit (resets 2026-12-08 15:00/16:00 UTC); these reviews ran on opus/high instead.
Each gets a second look on fable/high after the reset, before the track closes.

- [x] T12BS02 — independent review of the unit store and closure (exactness, no cycle; design 5.4). Commits d873be1e..5a4e5323. Done on fable/high: name refusal fix + 3 concurrency tests (autobuild/reports/T12BS02.fable.md).
- [x] T12BS04 — independent review of getUserAttributes and its cache (attributes that T12C turns into access rights). Commits 68dd6c3e..a03dfc67. Done on fable/high: no defect; 2 tests added; risks for T12C (query plan after bulk import, cache memory) in autobuild/reports/T12BS04.fable.md.
- [x] T12BS05 — independent review of the org.* procedures, feature gate, member-removal cleanup and isolation cases. Commits 9d3afe4e..c71516f5. Done on fable/high: 4 repairs (exact member id, post-write membership recheck, remove cleanup, FORBIDDEN mapping); independently reviewed afterwards (autobuild/reports/T12BS05.fable.md).
