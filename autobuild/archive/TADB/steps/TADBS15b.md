# TADBS15b · Documents: what was built, what is owed, what waits for a person

## Outcome

The shared documents say what track TADB built, how it is used, what it leaves out and what a person
must still do, so that TADS, TADB2 and TADM can rely on it. Only added lines.

## Read

- autobuild/SPEC.md: Q41.824, "Decisions taken by default", "Out of scope"
- autobuild/reports/TADBS14b.md (whole; if that step was blocked, the reason is in docs/HUMAN_TODO.md and
  autobuild/state.json, and the build report says so in place of the readings); the others through `grep -n -A8
  -E 'Rule 14:|Deviations|Unconfirmed:|Found:|For the chain session:' autobuild/reports/TADBS*.md`
- packages/ads-wire-microsoft/src/index.ts, src/notes.ts
- docs/research/advertising-wire-microsoft.md
- autobuild/kpi.json (`K6`), docs/acceptance/suites.json (`check:selftest`, `frozen:reviewed`,
  `e2e-gate:reviewed`), written by the gate of TADBS14b
- the models to follow: docs/ARCHITECTURE.md, section 2 (the package lists) and `## 6e.`; the last `## Final build`
  section of docs/BUILD_REPORT.md; the last section of autobuild/FABLE_OWED.md; docs/HUMAN_TODO.md
  from `## Advertising (part 41)`

## Owns

- added lines in docs/ARCHITECTURE.md, docs/HOWTO.md, docs/BUILD_REPORT.md, docs/DECISIONS.md,
  docs/HUMAN_TODO.md, docs/research/advertising-wire-microsoft.md (corrections found while building) and, only for
  a copied file without its row, THIRD_PARTY.md
- autobuild/FABLE_OWED.md: this brief allows you this one file under `autobuild/` beside your report

## Do not change

- any line that was in these documents before this track; all code; docs/KPI_LOG.md, docs/acceptance,
  autobuild/kpi.json; docs/design/**, docs/plan/**, docs/REQUIREMENTS.md, CLAUDE.md, docs/README.md

## Interfaces

- **docs/ARCHITECTURE.md:** in section 2 the package's line and import rule (imports no workspace
  package; none imports it yet; TADB2 lets `server` do so); before `## 7.` one section with the next
  free letter, "Wire: Microsoft Advertising (track TADB)": one paragraph and a short list of the
  exports.
- **docs/HOWTO.md:** a section at the end, "Raise the API version of an advertising wire
  (`ads-wire-microsoft`)": read the release notes, change the research document, the fixtures, then the
  code, then `API_VERSION` and `API_VERSION_SUNSET`. Name as proof only `pnpm test
  packages/ads-wire-microsoft` and `pnpm verify`: the gate script of this track is archived.
- **docs/BUILD_REPORT.md:** `## Final build, track TADB` at the end: what it is; steps and their state;
  KAD14, plain contact data and K6 with target, reading, main's reading and verdict; K1 and K2 not run (no table,
  procedure or job); that the `verify` entry of docs/acceptance/suites.json is an older run, and how this
  track ran verify (TADBS14b); `Not verified` (nothing was sent to Microsoft; the unconfirmed shapes by name; `pnpm
  test:e2e` runs at closing); `Deploy: nothing`; what changes for users: nothing.
- **docs/DECISIONS.md:** under `## Final build, track TADB`, lines `- TADBS15b: …` for the choices others
  meet: places in a second request, the intent in a third, and never active before `readTargets` shows a wanted place in force and `PeopleIn`; excluded places alone leave the
  rest of the world open, so `setTargets` asks for `hasPlace`; a change is done only when the list of errors is there; the end day on all ad groups;
  no cap per click; no age and gender limits; own search pages only; code 0 `transient`, and a listed code decides
  under a 5xx; accounts named only in the header; the closed download host; `leads` is
  `ConversionsQualified` without a fallback; whose day a row is, is open; a spending that cannot be read makes the report unreadable;
  `listAccounts` starts empty; the goal's name is its id and must be unique in the customer; the preparation of e-mail addresses; `maxResults` as measured in place of
  the design's 1,000; hash-only repeats unconfirmed; auto-tagging is TADB2's to set; the rule for housing, employment,
  financial services, insurance and education (TADK, TADA decide the places); `AutoApplyRecommendations` can change ads without us (TADB2); refusals are a `TypeError` with a `WireError` as `cause`; the package's `wire.ts` is
  `wire.ts.txt`; the verify phases in halves.
- **docs/HUMAN_TODO.md:** one line `- **TADB-1** …` at the end of the section "Advertising (part 41)…" (at
  the end of its list, not of the file, if others follow): once TADB2 has built it and test credentials exist, run `node
  tools/ads/live-microsoft.mjs` (makes a paused campaign, reads it back, removes it, spends nothing)
  and check the shapes marked unconfirmed, which the line names: the answer of a change (`{}`?), a list without rows (`null`?), the code for an unknown id, the setting for Microsoft's own texts and the bid strategy read back
  (with `ResponsiveSearchAdsSetting` added to `ReturnAdditionalFields`), an old `TargetCpa`, the
  leads column, the day of a report row (an hourly report beside a daily one), the two download hosts and the size of the places file, the picture limit, the form of a telephone number, a second number on a
  campaign, `findAccounts` without a marker, the aggregator role, repeats with only a hash; and that hashed e-mail addresses are matched, which only Microsoft's figures show. Nothing the owner already gave
  (`docs/ACCOUNTS.md`) is asked for again.
- **autobuild/FABLE_OWED.md:** at the end `## Track TADB: Microsoft wire` and one line each, beginning
  `- TADB <step>:`, with what Fable was to do and the commits (`git log --oneline --grep '^TADBS'`):
  `plan review` (completeness and architecture critic), TADBS04 (independent review: credentials in a
  request, account check), TADBS06b, TADBS07b (independent review: money), TADBS08 (independent review:
  money, places), TADBS11 (independent review: personal data). Each ran on Opus at high.
- No screen was left out, so `autobuild/UI_DEFERRED.md` gets no line; say so in the report.

- Only what the files show: a number is copied from its file. No Fable, no call to a platform, no code,
  no commit.

**Reviewer:** compare each claim with the code, the notes and the readings; a sentence that promises
more than `WIRE_NOTES` is wrong. Compare the `Rule 14:` lines and the headers of files in `src` with
`THIRD_PARTY.md`: a copied file without its row gets one. Correct the text, added lines only.

## Done when

- `node autobuild/checks/tadb-checks.mjs added docs/ARCHITECTURE.md docs/HOWTO.md docs/BUILD_REPORT.md …` passes: nothing that was there
  was changed or removed
- the sections, lines and words above are in place (the gate looks for the headings, `TADB-1`, eight
  `- TADBS15b` decisions and the six owed reviews)
- `node autobuild/checks/tadb-checks.mjs research all` and `scope`, `node tools/checks/findings.mjs --report` and `pnpm
  check` exit 0 (no code changed, so no full `pnpm verify`)

## Out of scope

- Archiving, merging `main`, `pnpm test:e2e`, the "ready" message (the track session).
