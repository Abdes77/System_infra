# TADL2S16 · [after TADM, TADR] The live check command

- **[after TADM, TADR]** Starts only when TADM (with TADS, TADK and TADH) and TADR are in `origin/main` and merged in
  here. **TADL2S05 corrects the names, files and commands below against the merged code first**; read its lines in
  docs/DECISIONS.md ("TADL2: names that differ from the specs").
- Requirements, in full: `node autobuild/steps/tadl2-checks.mjs req Q41.1511 Q41.1599 Q41.1595`

## Outcome

Staff have one command that checks every open point of LinkedIn on an account of our own, prints everything before it
sends, cannot spend more than the amount named, and tidies up.

## Read

- autobuild/steps/TADL2-contract.md (all of it: gate, rules, folders, reviews)
- `tools/ads/live/run.mjs`, `tools/ads/manager-sign-in.mjs`, docs/HOWTO.md "Run a live check and commit its result"
- packages/server/src/advertising/platforms/linkedin/*.ts, live.json;
  packages/server/test/advertising/platforms/linkedin/speaker.ts

## Owns

- `tools/ads/live-linkedin.mjs`, `tools/ads/live/linkedin-points.mjs`; `tools/test/ads-live-linkedin.test.ts`

## Do not change

- the frame (TADR's); **never run it against LinkedIn**
- what contract section 3 lists; under autobuild/ only your report and FINDINGS.md

## Interfaces and what is settled

- Every point of the table of Q41.1599, and `wire_<operation>` for each unconfirmed note (the two of the manager are
  `wire_manager.createAccount` and `wire_manager.identityState`); the five money points as there. `result_repeat` only
  with `--results`.
- `--start-ahead <amount>`: `setStatus` `active` for one group and one LinkedIn campaign of this run; at most 20 units;
  the start read back at least 20 days ahead; last day = first day; prints both ids and the day by which they must be
  gone, before `start`. At the end, after an error and after `Ctrl-C`: paused, both removed; the next run tidies up
  first.
- `--group-total <amount>`: `setGroupTotal` only on a `DRAFT` group of this run, which is never switched on afterwards.
  `--spent <day>=<amount>` for `figures_unit`.
- The binding's own `nextStep` makes the requests. No id, name or token goes into `live.json`.

## Done when

- against the speaker: without `--send` nothing leaves; every point confirmed; one that differs; each forbidden
  operation tried and refused
- `SIGKILL` right after `start`: the ids were printed, the next run removes both
- with the start 19 days ahead, 21 units, or an account with a foreign campaign: refused
- `casesFor('TADL2S16')` pass; live.json in the repository is unchanged
- `pnpm test tools/test/ads-live-linkedin.test.ts` passes
- the gate's `scope`, `report` (`Rule 14:`, `Provides:`) and the three `--only` phases pass; last, builder only, the
  full `pnpm verify` ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`

## Out of scope

- Running it (staff, `TADL2-1`).

## Review

By an agent that did not see the work, Opus, high. Make it spend. Try a second campaign, another account, an amount in
the wrong unit, an interruption at each line.
