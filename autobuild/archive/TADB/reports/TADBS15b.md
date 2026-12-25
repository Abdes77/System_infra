STATUS: DONE

# TADBS15b: Documents: what was built, what is owed, what waits for a person

## Done when

- `node autobuild/checks/tadb-checks.mjs added docs/ARCHITECTURE.md docs/HOWTO.md docs/BUILD_REPORT.md docs/DECISIONS.md
  docs/HUMAN_TODO.md docs/research/advertising-wire-microsoft.md autobuild/FABLE_OWED.md THIRD_PARTY.md`: `tadb added ok`.
- Sections, lines and words in place: ARCHITECTURE section 2 (the `ads-wire-microsoft -> (none)` line and the import rule)
  and `## 6j. Wire: Microsoft Advertising (track TADB)`; HOWTO "Raise the API version of an advertising wire
  (`ads-wire-microsoft`)"; BUILD_REPORT `## Final build, track TADB`; DECISIONS `grep -c '^- TADBS15b: '` gives 17, under
  the existing heading; HUMAN_TODO `**TADB-1**` at the end of the "Advertising (part 41)" list; FABLE_OWED
  `## Track TADB: Microsoft wire`, `grep -c '^- TADB '` gives 6.
- `tadb-checks.mjs research all`: `tadb research ok`. `scope`: `tadb scope ok`.
- `node tools/checks/findings.mjs --report`: `findings ok: docs/BUILD_REPORT.md tells what docs/security/findings.json says`.
- `pnpm check`: exit 0 (`check ok: layout, ... selftest`).
- No code changed, so no full `pnpm verify`, as the brief says.

THIRD_PARTY.md: unchanged. Every `Rule 14:` line of the track says nothing was copied, and no file in the package's `src`
carries a source header, so no row is missing.

UI_DEFERRED: no screen was left out, so `autobuild/UI_DEFERRED.md` gets no line.

Rule 14: no search; the step writes documents. Nothing copied.

Deploy: nothing

## Deviations:

- `tools/ads/live-microsoft.mjs` does not exist yet; TADB-1 and the documents say that TADB2 builds it.
- ARCHITECTURE says that `apps/client` and `apps/admin` may import the package through the loops of
  `.dependency-cruiser.cjs`, as for the other pure packages; no app or package does.
- The research document got a short section "Found while building" with three lines.

## Skipped:

- None. The live check of the unconfirmed shapes is `docs/HUMAN_TODO.md`, TADB-1.
