# TOF3JIT · Independent review

Done on 2 January 2027 by an agent that did not see the work, at high effort: the commit `ec355e8833`, tried in scratch databases of its own (two kinds on one database, a second run, eight runs at once, a database of another owner, a restored copy). 118 files, 2,312 tests green. A last review is owed (`autobuild/FABLE_OWED.md`).

The migration is right and safe.

| | Finding | What was done |
|---|---|---|
| MUST 1 | Two tests of the isolation check compare the role settings of the whole server; scratch databases of other files now bring and take a row, so a whole run could go red at random | They compare the databases under test and the server-wide rows; nothing is left out by name of the setting |
| SHOULD 1 | The warning where another role owns the database reaches nobody: `db:migrate` prints none | The documents say so, and that only the check tells |
| SHOULD 2 | After a restore the file does not run again, whoever owns the database | The runbook says it |
| SHOULD 3 | Set by hand, it reaches the migrator too | The runbook says it; harmless |
| NOTE 1 | One test of totals proved less, because the database has `jit` off by itself now | It begins with `jit` on |
| NOTE 2 | "A pooler passes no setting" said more than is documented; a restart of the servers does not close the pooler's connections | Said as it is |
| NOTE 3 | More roles are reached than the report named | Named |
| NOTE 4 | The new test takes the server's default to be `on` | Left: it is, here and on GitHub |
