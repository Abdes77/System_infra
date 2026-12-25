# TADR: hand-over

For a session that continues this track. Read `autobuild/CHAIN.md` ("A track session, step by step"), `autobuild/CHAIN_E.md`, then this. Where the run stands is in `autobuild/state.json` (`node autobuild/ab.mjs start`); the notes of `autobuild/plan.json` say where to pause and why.

- **Built and reviewed:** see `autobuild/state.json` and `autobuild/reports/`. Each step has its own full `pnpm verify`, about 50 minutes here; none is shared between steps.
- **Chain session:** session_01LiNex3EWvEKm6pVDSwp3dq (board orders 878, 888). Nothing to an earlier one, nothing to `@parent`.
- **Where it stands:** 01a, 01f, 01b, 01c, 01e are closed (25 December 2026, 14:00 UTC); next is TADRS01d, whose brief also corrects two cases of 01e (ruling TADR-E1). If the run is paused: `node autobuild/ab.mjs resume`, then `next`. The account's week resets on Thursday 31 December, 21:00 UTC.
- **No Fable agent** before that reset; a review named for it runs on Opus at high effort with a line in `autobuild/FABLE_OWED.md`.
- **Blocked: the cap rule.** TADS's contract section 12 is not proven on its final text. TADRS02g waits for the chain session's words "cap rule confirmed", after the reset at the earliest. Everything from TADRS04 on waits for TADS and TADM in `main`. Until then a cap counts as an unknown change and is held.
- **Agreed with the chain session (25 December 2026):** the rule of the United States held once (`autobuild/PLAN_NOTES.md`, "Proposal", with its conditions); one fact per platform, `registerCapUnits` filled by our `moneyFactsHold`; no raw comparison of caps.
- **Never:** merge or copy from TADS's or TADM's branches; open or merge a pull request (the chain session does); write the attack steps of a fault that is not repaired in `main` into a pushed file.
- **After a restart of the container:** `pg_ctlcluster 16 main start`, `pnpm install`, `pnpm db:setup`, `pnpm db:migrate`; a verify that was cut off counts for nothing.
