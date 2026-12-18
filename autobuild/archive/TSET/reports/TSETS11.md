STATUS: DONE

# TSETS11 · Documents

- `pnpm verify`: `verify: ok in 723.5 s`, exit 0.
- Headings: `grep -q` for `## Declare a module setting` (HOWTO), `## Final build, track TSET` (BUILD_REPORT) and `## Module settings registry (track TSET)` (ARCHITECTURE) succeeds.
- `node tools/checks/report.mjs --extras` -> `report: ok`; `owner-docs.mjs` -> ok; `findings.mjs --report` -> ok; `pnpm check:licences` -> `licences ok: 770 packages`.
- `git diff --numstat HEAD -- docs/ARCHITECTURE.md docs/HOWTO.md docs/BUILD_REPORT.md docs/DECISIONS.md`: 55/0, 11/0, 22/0 (DECISIONS unchanged); 0 deleted lines.
- `THIRD_PARTY.md`: compared with the files whose header says ported (settings-registry define, fields, hash, docs, resolve, validate and their tests; server settings-module store.ts and resolver.ts and their tests): all have a row with no empty cell, so no change was needed.
- `docs/DECISIONS.md`: the `TSETS01:` reuse lines and the `TSETS06:` reuse line exist; no step report names a reuse or port choice without a line, so none added.

Deviations: none. The BUILD_REPORT mentions "fourteen attack cases" (thirteen of Q37.125 plus attack 14 for F-29).

Skipped: none.
