# Review of TADVS09B

One problem found and corrected in documents. No code changed.

Changed after the full run: no code file. Documents: `docs/KPI_LOG.md`, `autobuild/FINDINGS.md`.

## Found

1. **Minor: a missed target stood in `docs/KPI_LOG.md` without its cause.** The contract (section 1) asks for the reading and the cause
   there too; `autobuild/kpi.json`, the report and the "ready" text had both. I added the causes to the two `KAD21 events` rows by hand, from
   what those runs recorded.
   - **Still open in the tool:** `recordPart` of `tools/kpi/ads-reach.mjs` writes the next row without a cause again. A change of the tool
     voids the recorded proof (85 minutes), so I left it. TADVS09C changes the tool and measures again; it is TADV-F3 in
     `autobuild/FINDINGS.md`. The brief of TADVS09C does not list that file under "Read", so its builder has to be told.

## Noted, nothing changed

- **`records.list` MISSED (1.485 times), no repair.** I agree, with one precision. In the builder's check by hand (`.tmp/diag3.log`; the medians
  are as reported) the same rate of events without this track's jobs already gives 1.30 times, so no repair here could meet 1.05. But this
  track's jobs alone are 54 against 50 ms, about 1.09 times, so its share is not nothing. The load makes nearly every event miss both caches,
  whose limits the brief freezes.
- Four of the five rounds use events on top of the 100,000. The time targets of the wait take only the 100,000; the five counts take all.

## Checked

- **The load is the one asked for.** Read from the database the proof left, with SQL of my own: 1,666 or 1,667 events in every full minute for 60
  minutes, 5,000 tenants, 1,500 with runs. That database also holds the events of the builder's later check by hand.
- **A run that never came would show.** `countsOf` compares with the oracle, not with what the job says; `checkSent` refuses a lost event, and an
  event not done is refused or counted. My SQL: no event of a tenant with a workflow lacks its run, no trigger key twice, largest wait 2.01 s,
  p95 1.44 s, as reported.
- **The gate** exits on the hard numbers and on validity only. A missed target keeps `pass` false and sets no exit code.
- **Configuration reads**: the seam runs once per read of a whole version; 102,262 were seen for 105,000 events, so it does count.
- **`statements.test.ts` can fail**: with one extra read planted in `records.list` for tenants with the key, the two tests that call it failed (31
  against 26 statements). The plant is taken out again. The calls of the home page match the router, the shell and the prefetch code.
- The statement counter was moved unchanged, and no assertion of `triggers.test.ts` changed.
- No secret, no copied file, no product code in the diff.

## Commands

- `tadv-checks tests` with the three files of the brief: 80 passed, ok.
- `tadv-checks free`, `scope`, `verified TADVS09B`: ok. `proof KAD21-events TADVS09B`: ok, from the record on the same code; not measured again.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0. The full `pnpm verify` was not run, as the brief says.
- `--part cron` was not run again; its number was compared with the log of its run.
