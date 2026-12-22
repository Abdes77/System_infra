STATUS: DONE

# TADFS16: Documents

## Done when

- `node autobuild/steps/tadf-checks.mjs docs` -> `tadf-checks docs : ok`; `git diff --numstat` shows 0 removed lines in every document
  (`ARCHITECTURE.md` 130/0, `BUILD_REPORT.md` 60/0, `DECISIONS.md` 1/0, `HOWTO.md` 24/0, `HUMAN_TODO.md` 2/0, `KPI_LOG.md` 1/0)
- `node tools/verify.mjs --only check` -> `check ok: ...`, `verify: ok in 126.1 s`, exit 0
- `node tools/checks/kpi-log.mjs KAD14` -> `kpi-log ok: row for KAD14`
- Numbers: the figures of the runs, fixtures and measures are those of the TADFS15 report (the `origin/main` K6 reading included); the
  sizes, limits, codes and names are those of `packages/ads-wire-meta/src` (maxResults 250, 1,038 bytes and 252 also in the TADFS11 report)
- also `tadf-checks.mjs scope TADFS16` -> `ok`
- No full `pnpm verify` (out of scope).

Shared documents:
- `docs/ARCHITECTURE.md`: the row `packages/ads-wire-meta` in section 1, `ads-wire-meta -> (none)` in section 2, the section
  `## Wire: Meta (track TADF)` at the end
- `docs/HOWTO.md`: `## Move the Meta wire to a new API version`
- `docs/BUILD_REPORT.md`: `## Final build, track TADF`
- `docs/KPI_LOG.md`: the row `TADFS15 | KAD14`
- `docs/HUMAN_TODO.md`: `TADF-1` and `TADF-2` at the end of "Advertising (part 41)"
- `docs/DECISIONS.md`: one `TADFS16` line at the end

For the chain session:
- Gaps in the contract (`wire.ts`, frozen, same for all wires): first, no text for the open question of a lead form, so the wire sends the
  constant label `Message`; second, no instant for when an `fbclid` was first seen, so a bare one gets the time of the result (TADC can
  hand over a ready `fb.1.<milliseconds>.<fbclid>`).
- Also met: `WireSecretName` has no name for a Page's token (it travels under `oauthAccessToken`, `PAGE_TOKEN_OPERATIONS`); no operation sets
  an account's European defaults or gives our user a task at a new account or Page (TADF2's duty, by hand or outside the wire).

Deviations:
- The ARCHITECTURE section also lists what `build` refuses and why a single result is refused (more than the brief's list), so that TADF2
  need not read the code.
- The two owner lines carry no "Usual time", unlike their neighbours: no source says how long the check takes.

Skipped:
- The live check against Meta: no account, app or token. It is `docs/HUMAN_TODO.md`, TADF-1 (`node tools/ads/live-meta.mjs`, which TADF2
  builds; the file does not exist yet).

UI: none; this step has no screen.
