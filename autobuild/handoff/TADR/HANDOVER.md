# TADR: hand-over

For a session that continues this track. Read `autobuild/CHAIN.md` ("A track session, step by step"), `autobuild/CHAIN_E.md`, then this. Where the run stands is in `autobuild/state.json` (`node autobuild/ab.mjs start`); the notes of `autobuild/plan.json` say where to pause and why.

- **Built and reviewed:** see `autobuild/state.json` and `autobuild/reports/`. Each step has its own full `pnpm verify`, about 50 minutes here; none is shared between steps.
- **Waits:** TADRS02g waits for the confirmed text of the rule on account caps (TADS, passed on by the chain session). Everything from TADRS04 on waits for TADS and TADM in `main`. Until then a cap counts as an unknown change and is held.
- **Agreed with the chain session (25 December 2026):** the rule of the United States held once (`autobuild/PLAN_NOTES.md`, "Proposal", with its conditions); one fact per platform, `registerCapUnits` filled by our `moneyFactsHold`; no raw comparison of caps.
- **Never:** merge or copy from TADS's or TADM's branches; open or merge a pull request (the chain session does); write the attack steps of a fault that is not repaired in `main` into a pushed file.
- **After a restart of the container:** `pg_ctlcluster 16 main start`, `pnpm install`, `pnpm db:setup`, `pnpm db:migrate`; a verify that was cut off counts for nothing.
