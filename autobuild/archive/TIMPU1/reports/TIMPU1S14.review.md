# TIMPU1S14 · Review

I had not seen the work. I read the code and tried my own list of ways before I opened the builder's report.
Everything below was run on this container's Node 22.24.0. Children were started by the step's `childRunner`, with an entry of my own.

Verify: exit 0 in 1832.1 s

## Problems found

1. **Serious, repaired: the runtime did not refuse writing.** The design (D14), the comment of `host.ts`, the reason in `egress-allow.json`, the `OWNER` line and the builder's report all said it did. Two ways past `--permission`, in plain JavaScript:
   - `node:sqlite`: `new DatabaseSync('/tmp/x.db').exec(...)`, `attach` and `vacuum into` each created a file.
   - V8 flags set at run time: `--redirect-code-traces-to=<path>` with `--redirect-code-traces` and `--trace-opt` created a file.

   `host.ts` now also gives `--no-experimental-sqlite` (the module does not exist in the child) and `--freeze-flags-after-init` (setting a flag ends the child). The tests for both failed before the change and pass now.
2. **Medium, named and not closed: the canvas opens files by itself.** It is native code. `savePng(path)` wrote a picture to `/tmp`; `Image.src = path`, `registerFromPath` and `loadFontsFromDir` read from there. Closing this needs the child to run without `--allow-addons`, or changes in files this step does not own. No document tried reaches it: `src` gives the canvas bytes only, and a search found `savePng`, `registerFromPath` and `loadFontsFromDir` in no parser file I searched. It now stands in the open row of D14, in `host.ts` and in the allow-list reason. A test states writing and reading a picture as open, and `imports.test.ts` refuses these functions in `src`.
3. **Small, repaired: "code from a string" is not refused in general.** `eval` and `new Function` are. `node:vm`, `module._compile` and an import of a `data:` address all ran text. D14 and the comment of `ReaderRunner` are corrected; a test states `node:vm` as open.
4. **Small, repaired: any file of the package could import `childRunner`,** which starts any entry with any flags. `imports.test.ts` now lets only `src/process/runner.ts` import `host.ts`, with cases.

`docs/DECISIONS.md` only gets new lines, so the `OWNER` line stays as it was, and two lines `TIMPU1S14 (review)` correct it. `autobuild/reports/TIMPU1S14.md` is not mine to change: its "Guaranteed by the runtime:" is to be read with points 1 to 3.

## The three questions of the brief

**Can anything else now start a process?** Nothing I tried could.
- Another package: a file in `apps/worker/src` importing `host.ts` by relative path was refused by `check:imports`. `script-sandbox` and `egress-only` did not notice it, so that import rule is what holds.
- The package's exports: `.`, `./testing` and `./process` only; `processRunner` takes no option, and another entry throws (existing tests).
- The child: `spawnSync`, a worker, `cluster.fork`, `process.execve`, `process.binding`, WASI and the inspector were refused by the runtime; `_linkedBinding('spawn_sync')` found nothing. `run()` of `node:test` gave no error; I did not check further whether it started anything.

**Can a value of a document or a tenant reach the command line, the environment or a path?** No, by reading `host.ts` and by the existing test, which compares `/proc/<pid>/cmdline`, `environ` and `cwd` for two documents. The one value from a caller is `maxMemory`, a checked whole number that only sets the heap size.

**Does each limit really end the child?** Yes, but for the known case. The tests, run again, show by pid: an endless loop at 5,000 ms, typed arrays past `maxMemory`, `signal`, unreadable memory, a caller that exits, and a killed caller with a waiting child. A killed caller with a looping child leaves it running, as named. By reading: a caller ended by `SIGTERM` without a handler counts as killed; the job worker has a handler and exits.

## Also checked

- The diff of `tools/checks`, line by line: two full paths, no pattern, no other rule touched, no existing case changed. I changed only the reason of the `host.ts` entry. It now says that the permission model refuses *JavaScript* writing to files, reading others, processes and workers, "but not native code (the canvas can write and read files by path)". The diff quoted in the builder's report shows the old reason.
- Closing `connect` through the class of standard input keeps to the sense of the checks: no network module is imported, loaded or named, and it only takes an ability away.
- Every sentence on the network against `host.test.ts`: 10 ways closed, 5 open, and all of them arrive when the entry is kept from closing them.
- The count of open questions (3 in the table, 27 in the lists), row D12, 12.TIMP-9 and 12.TIMP-10.
- No file was copied from elsewhere. No frozen contract file changed.

## Commands

- `timpu1-checks.mjs guard`: nothing out of bounds. `tests`: 72.6 s of 100 s for 22 files, KIMP31 and KIMP32 met. After that run I changed only the typing of one call in `test/process-tasks.ts`; the three test files concerned and the full verify ran after it.
- `timpu1-checks.mjs report`, run before this file existed, asked only for the `Verify:` line above.
- `selftest.mjs`: 193 fixtures of 37 checks. The tests of the two checks: 79 passed.
- `typecheck`, `lint`, `check`: exit 0. `typecheck` failed once on that call and was repaired.

## For the chain session

- When TIMPU lets the server import `@erp/intake-docs`, the rule in `.dependency-cruiser.cjs` should name the entries, not the folder. Otherwise `childRunner` can be reached by relative path.
- The question about `doors.ts` stands. It would not close points 2 and 3, nor other native code. A guarantee needs the reader outside the server's own machine or user.
- The preview check 12.TIMP-10 should also confirm that the Node there accepts the two new flags.
