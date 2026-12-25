STATUS: DONE

# TIMPVDS05b · Documents

Documents only. No request to `api.monday.com`, no account, no key; nothing is given as checked against monday.com.

## Done when

1. **The four documents have their sections.** `docs/ARCHITECTURE.md` `## Reading from monday.com (track TIMPVD)`; `docs/BUILD_REPORT.md` `## Final build, track TIMPVD`; `docs/HUMAN_TODO.md` `## Connected platforms: monday.com (track TIMPVD)` with 12.TIMPVD-1 to 6; `docs/HOWTO.md` one row for `pnpm test:live intake-monday`. Written from the four source files of the source, the connector and the step reports. `git diff --numstat` shows 0 removed lines in all of them and in `docs/DECISIONS.md`. The gate's checks before `check` (from `autobuild/plan.json`), run by their own lines: each exit 0. `node tools/verify.mjs --only check`: exit 0 (`check ok`, 219 fixtures of 41 checks), after the last document change.
2. **12.TIMPVD-1 is the first item of its section**: the gate's second check, exit 0. The item is the ready-made entry of `autobuild/VENDOR_TERMS.md`, copied by script, plus one line with the address, the day read and 12.TIMP-1.
3. **This report has `## Screens owed`**, below, with the same list.

## Screens owed

For TIMPVW, by orders 471 and 507 (`docs/DECISIONS.md`, TIMPVDS01a):

- monday.com in the platform picker.
- The field for its token, with where to find it.
- Its list of boards, with counts, the calls a read takes and what is left out.
- Reading progress, the reason for a wait, and "read again from the start".

Looked up for 12.TIMPVD-5: `origin/main` at `1a94b9df16` (fetched 25 December 2026) has no `ConnectorOperation.sources` and not TIMPVG's `call.ts`. Both exist on their track branches only.

Deviations:

- No row in `autobuild/UI_DEFERRED.md`, although `autobuild/SPEC.md` asks for one (builder rule 16; the brief says the same).
- 12.TIMPVD-5 asks for one thing more than the brief: that monday's `import_*` operations name `sources: ['import']` once TIMPVH is in `main`, since TIMPVH's brief names the operations in `main` and these are not there. A line in `docs/DECISIONS.md`.
- 12.TIMPVD-2 also names a board with over 100 items, which the head of the live test asks for.
- `autobuild/state.json` was changed before this step began; it is not mine.

Skipped: none. This step has no live check; the track's one is `docs/HUMAN_TODO.md`, 12.TIMPVD-3.

Rule 14: documents only, nothing searched, nothing copied.
