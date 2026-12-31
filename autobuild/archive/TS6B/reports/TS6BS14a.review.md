# Review of TS6BS14a

Verify: exit 0 in 3172 s

One full run, in the background, after my last change to code, tests and docs (`.tmp/rev/verify.log`).

## Found and changed

1. **Low, a leak of the kind of F7 (A1), repaired.** `db:storage`, `db:logs`, `db:reporting`, `db:parts`, `feed:reset` and `replica` repeated an unknown command, an extra argument, an unknown option or a malformed value as it was typed, so `erp_migrator:<password>@host/db` came back with its password. The step closed this for `db:typemoves` only, while its lines "For THREAT_MODEL" say it of all commands of tools/db. The five now refuse such an argument with the sentence of `db:typemoves`; the rule stands once, as `refuseTypedUrls` in packages/db/src/url-scrub.ts, and `db:typemoves` uses it too. `db:parts` still takes `--retry-archive <database id>:<part>`. `replica` names no unknown command any more. With this change the THREAT_MODEL line is true.
   Test: packages/db/test/registry/no-leak-commands.slow.test.ts, "the other commands of tools/db and pnpm db:online, with a URL for a word, an option or the target". Red on the old sources (`db:storage: unknown command "erp_migr…`, `forbidden text #1`). It holds `pnpm db:online --target <URL>` as well, where only `commandEnv` stands before the message.
2. **Low, A1, repaired.** `--note` let `user:@secret@host` pass, a password that begins with "@". `holdsCredentials` refuses it; a mail address still passes. Test: one more form in the case of tools/db/databases.test.ts, red before.
3. **A test was missing (F10).** No case showed that a database of the environment which refuses the connection still ends the phase. Added in packages/db/test/generated/registry.slow.test.ts: "ends the run, as before, when a database of the environment refuses the connection". It passes on the step's code; it guards, it repairs nothing.
4. One line in docs/DECISIONS.md for point 1.

No frozen contract file was changed, by the step or by me.

## Checked

- **Each test fails without its repair.** I took out one line each: the look at the own id in archive-drop.ts, `planned.begin` in migrate.ts, the rule for "no id" in versions.ts and the `!held` branch in apply.ts. Exactly the four cases of F13, F15, C1 and F10 went red, 67 others stayed green. For the other id in the gate and for F28 I read the builder's red run (`.tmp/ts6bs14a/red2.log`) and did not repeat it.
- **C1.** A first `--all` on an `active` row with an empty database passes (first lines of the F15 case). A creation that stopped goes on: its row is `preparing`, and the versions row is written after the id. A database of the environment is never looked at. The gate names the id only.
- **The deviation on `draining`** (refused only while a tenant lives there) is sound: such a database serves nobody, and once it is `active` again it is looked at.
- **F10.** A lock lost after it was taken still ends the phase, with the id and a code.
- **F11.** No step before the two commands sees a secret but "Check the secret", with its one address. ci.yml changed in `env`, `timeout-minutes` and comments only.
- **F28.** The hourly job ends after 15 minutes and the wait is 20, so it does not make a healthy release red. One rest: when GitHub ends that job during a long index build, the server can finish the statement first and hold the lock that long. It is then named as a failed database.
- **stack.slow**, run once by me on 2026-12-25: 12 passed, 2 failed, the case of the report in its two settings ("drops the old month with finishArchiveRuns once C is gone"). Main's repair is not in this tree.
- No finding of the step ends `wrong` or `not reproduced`.

## The step's checks, after my changes

- `findings TS6BS14a`, `ci`, `hourly`, `frozen`: each ok.
- First test check: ok on the second run, 589 tests of 22 files, with typecheck, lint and check. **The first run was red**: packages/db/test/migrate/online.test.ts, "loads the step files of packages/db/online in order", ran into its 5 s limit beside typecheck, lint and check. The file passed 3 of 3 alone (about 4 s for all of it) and in the full verify. Neither the step nor I changed it or online.ts. The gate can meet it again on a busy machine.
- Second test check: ok, 19 tests of 3 files, 21 s.

## Seen, not changed

- Commands outside tools/db repeat an unknown argument too: tools/money/default-entities.ts, tools/jobs/rebuild.ts, tools/files/move-logos.ts, tools/staff/owner.mjs. They belong to other tracks. Their `--target` is closed by `commandEnv` where they use it.
