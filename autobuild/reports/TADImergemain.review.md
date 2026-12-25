STATUS: DONE

# Independent read of the merge of main f4948a84c (f13fdb03d, 25 December 2026)

By an agent that did not see the work (Opus, high); read only, no suite run. **MERGE OK**, no MUST, one SHOULD.

- SHOULD: one decision line of the track (23 December, TADG taken in as a held branch) was lost in `docs/DECISIONS.md`.
  Accepted; it is put back with TADIS21, whose builder has that file open.
- Main: nothing lost or changed; no deleted file. Two test files have changed lines: a comma, and the two counts of keep tables.
- Track: code, tests and migrations are identical to a36c5e17c.
- Counts read from `TENANT_TABLES`: restore 56, keep 70, counter 2, guard 3, transient 5; the test says the same.
- Meaning: the record store, claims of commands, roles (portal roles cannot be a lead role), jobs, sealed boxes, purge and export
  were compared with what the track uses; no conflict. No `URL.canParse` in the track.
- Migrations 4150 and 4151: no clash, no dependence on a higher number, all six tables protected.
- The K1 reading is main's: it does not yet cover the six new tables and two new jobs.
