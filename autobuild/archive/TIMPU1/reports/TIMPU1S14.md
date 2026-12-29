STATUS: DONE

# TIMPU1S14 · The runner for production, and the one file two checks allow for it

`@erp/intake-docs/process` exports `processRunner()`. It starts the entry of the package as a child process of Node, from `packages/intake-docs/src/process/host.ts`, the one file the owner allowed. Nothing uses it yet and no switch is on.

**One finding goes beyond the brief and is repaired.** `process._debugProcess(process.ppid)`, called in the child, opened the debugger of the calling process on port 9229 (seen here). The raw TCP handle, which stays open, can reach such a port, so code that has taken over the child could have run code in the server. That last step was not carried out, only the two parts of it. `process.kill`, `process._kill` and `process._debugProcess` are now closed, in JavaScript only.

Smallest example: `(await import('node:dgram')).createSocket('udp4').send('x', 9, '127.0.0.1')` sends a byte out of the child. No document tried reaches it: one of each of the six formats, two drawings and the 41 attacks of `hostile.test.ts` made no call that `test/no-network.ts` sees (connecting, UDP, DNS, listening).

Doors: 10 closed (net, tls, http, https, http2, raw socket, unix socket, fetch, WebSocket, EventSource); 5 open (dgram, dns, listen, TCP handle, unix handle)

Guaranteed by the runtime: (as far as Node's permission model goes, which by its own documentation gives no guarantee against malicious code) writing to files, reading files other than the package's own and its dependencies', starting a process or a worker, `process.binding`; and code from a string, by `--disallow-code-generation-from-strings`. Each was tried in the child and refused.

Closed in JavaScript only: the ten names of `Doors:` above, by three globals and the `connect` of the class of standard input; `process.kill`, `process._kill` and `process._debugProcess`, also through `node:process`. The same ten ways, tried in a child whose entry was kept from closing them, all arrive at the servers of the test.

Open:
- UDP, DNS questions, listening, and raw handles for TCP and for unix sockets. They stay open unless `doors.ts` is allowed.
- Listening on a path leaves an empty socket file there, although writing is refused. The child can set the priority of its caller.
- Native code (`--allow-addons`, which the canvas needs). Not tried in this step; the brief measured that `process.dlopen` took a file outside the readable folders.
- Memory passes 512 MB for a moment before the child is ended: 558 MB in the brief, 591 MB here (a script, not kept).
- When the caller is killed, a waiting child ends itself, also in the middle of a document. One in an endless loop cannot notice and stays. A job worker stopped with `SIGTERM` exits and takes its children along; after a `SIGKILL` a looping child stays until the container ends (not tried in a container). For a hosted function it rests on the host ending the instance: untested.
- Whether a hosted function may start a process at all is untested: `docs/HUMAN_TODO.md`, 12.TIMP-10.

## Done when

- **`test/host.test.ts`**, 11 tests, 5.7 s with one worker. Together with `process.test.ts` it covers each point:
  - The ways to the network are tried in the child against a TCP server for each way, two unix sockets and two UDP sockets, which count what arrives. The open ones are asserted as open.
  - The environment is `{}` from inside and `/proc/<pid>/environ` is empty, while the parent holds `RESEND_API_KEY` and `HTTPS_PROXY`.
  - `/proc/<pid>/cmdline` is equal for two documents that differ in bytes, hint and `detail`, one with `--inspect`, quotes and shell signs in it.
  - Five other entries and ten wrong values of `maxMemory` throw.
  - Gone by pid: an endless loop at the shipped 5,000 ms, typed arrays past `maxMemory`, a loop at `signal`, and a child whose memory cannot be read any more. Without `/proc`, `start` throws.
  - `runner.ts` exports only `processRunner`.
- **The killed caller**, in `process.test.ts`: the waiting child is gone by pid; the looping one is asserted to stay and is then killed by the test. With the line that ends the child at the close of its input taken out, this test failed; with the closing of the signals taken out, two tests failed.
- `node tools/checks/selftest.mjs`: `selftest ok: 193 fixtures of 37 checks`
- `pnpm test tools/checks/test/script-sandbox tools/checks/test/egress-only`: passes, exit 0
- `timpu1-checks.mjs guard TIMPU1S14`: `nothing out of bounds`; `tests TIMPU1S14`: `Test time: 73.7 s of 100 s for 22 files` (66.3 s before this step, so 7.4 s more, see Deviations)
- `node tools/verify.mjs --only typecheck`, `lint`, `check`: exit 0 each. `check` failed once before: the test read a variable that `.env.example` does not name; the test now uses `RESEND_API_KEY`.

Verify: exit 0 in 1807.1 s

Rule 14: nothing searched and no package added; the code is `test/node-runner.ts`, moved. No file was copied from outside, so `THIRD_PARTY.md` has no new row.

Checks changed: the two files under tools/checks, `git diff` word for word:

```diff
diff --git a/tools/checks/egress-allow.json b/tools/checks/egress-allow.json
index 5f8db6ed9..911564490 100644
--- a/tools/checks/egress-allow.json
+++ b/tools/checks/egress-allow.json
@@ -66,5 +66,9 @@
   {
     "file": "packages/inbox-widget-client/src/browser.ts",
     "reason": "the entry of the website chat's script (TWEMS04): it runs in the visitor's browser, never on the server, and calls only the given API through the page's own fetch"
+  },
+  {
+    "file": "packages/intake-docs/src/process/host.ts",
+    "reason": "the reading process of documents (design part 40 D14; allowed by the owner on 22 December 2026): starts one Node child process from a fixed list of arguments, with an empty environment; host.ts itself makes no call. In the child, Node's permission model refuses writing to files, reading others, processes and workers; connecting (net, tls, http, fetch, WebSocket) is closed in JavaScript only; UDP (dgram), DNS questions (dns), listening and raw handles stay open"
   }
 ]
diff --git a/tools/checks/script-sandbox.mjs b/tools/checks/script-sandbox.mjs
index a47040ab3..15202f30a 100644
--- a/tools/checks/script-sandbox.mjs
+++ b/tools/checks/script-sandbox.mjs
@@ -1,10 +1,10 @@
 // The local stand-in of the script sandbox and process spawning stay out of production code
 // (design section 5, spec Q19.7). It complements `egress-only` (which refuses child_process in
-// server code outside its allow list): this check is stricter, one file only. It fails on an
+// server code outside its allow list): this check is stricter, two files only. It fails on an
 // import, `export ... from`, `require(...)` or literal `import(...)` of
 //  1. `@erp/script-sandbox/testing` in any file of apps/** or packages/** outside test code, and
 //  2. `child_process` or `node:child_process` in packages/*/src, apps/*/server, apps/*/api,
-//     apps/*/src and apps/worker, outside the one file named in CHILD_PROCESS_HOME.
+//     apps/*/src and apps/worker, outside the two files named in CHILD_PROCESS_HOMES.
 // Comments do not count, nor do strings that are not the argument of an import. Test code is
 // decided by `isTestPath` of lib.mjs, the rule `egress-only` uses.
 import {
@@ -21,9 +21,15 @@ import {
 const root = rootFromArgs();
 const TESTING = '@erp/script-sandbox/testing';
 const CHILD_PROCESS = new Set(['child_process', 'node:child_process']);
-// The one file that spawns the local stand-in process (T19AS06); no other file of the scope
-// imports child_process, so nothing else is excused.
-const CHILD_PROCESS_HOME = 'packages/script-sandbox/src/local.ts';
+// The files that spawn a process, each by its full path; no other file of the scope imports
+// child_process, so nothing else is excused.
+const CHILD_PROCESS_HOMES = new Set([
+  // The local stand-in process, for development and tests only (T19AS06).
+  'packages/script-sandbox/src/local.ts',
+  // The reading process of documents, in production too: the owner allowed this one file on
+  // 22 December 2026 (docs/DECISIONS.md, track TIMPU1; TIMPU1S14).
+  'packages/intake-docs/src/process/host.ts',
+]);
 
 /** Production code that may not spawn processes. */
 function inSpawnScope(rel) {
@@ -66,8 +72,10 @@ for (const rel of sourceFiles(root, { extensions: codeExtensions })) {
     const where = `${rel}:${lineOf(text, at)}`;
     if (name === TESTING) {
       errors.push(`${where}: imports ${TESTING} outside test code`);
-    } else if (CHILD_PROCESS.has(name) && inSpawnScope(rel) && rel !== CHILD_PROCESS_HOME) {
-      errors.push(`${where}: imports ${name}; only ${CHILD_PROCESS_HOME} may spawn processes`);
+    } else if (CHILD_PROCESS.has(name) && inSpawnScope(rel) && !CHILD_PROCESS_HOMES.has(rel)) {
+      errors.push(
+        `${where}: imports ${name}; only ${[...CHILD_PROCESS_HOMES].join(' and ')} may spawn processes`,
+      );
     }
   }
 }
```

New cases beside them: a fixture `intake-docs-neighbour` for each check, `tools/checks/test/script-sandbox/script-sandbox.test.ts` and `tools/checks/test/egress-only/intake-docs-host.test.ts`. No existing case changed.

For the chain session:
1. May `packages/intake-docs/src/process/doors.ts` be added, with `{ "file": "packages/intake-docs/src/process/doors.ts", "reason": "the reading process of documents: imports node:net, tls, http, https, http2, dgram, dns and module only to replace their functions with ones that throw, before any parser loads; it calls none of them" }` and the same exception in imports.test.ts? Per the brief's scratch file every door it lists was then refused, still in JavaScript only. The raw unix handle was found later and was not part of that trial. Real guarantees would be Node 25 or later, or the reader as a service without a way out. The place for it is the one line `refuseConnect()` in `close()` of `entry.ts`.
2. A caller that is killed, not one that exits, leaves a child in an endless loop running.
3. The debugger finding above also has a cure on the side of the server, which this step does not own: starting Node with `--disable-sigusr1`, if the Node of the hosts has it. Not tried here.

Design gaps:
- 10.1 and D14 did not say what the process can still reach; D14 now has the table, and 10.1 no longer says "makes no network call".
- The hosted build has to bring `src/`, `package.json` and the dependencies as files, because the child runs `entry.ts` with plain Node. That belongs to TIMPU.

Deviations:
- The step added 7.4 s of test time by the two gate runs, where the rules of the package say at most 7 s; the total is 73.7 s of 100 s. 5 s of it is the shipped clock. No case was dropped to get under it.
- `Doors:` has a fifth open name, `unix handle`, which the brief's table does not list.
- `childRunner` gives each process with its `pid`; `test/node-runner.ts` keeps the list. A list in the host would grow as long as a server runs.
- `entry.ts` uses the global `process` instead of importing `node:process`, which would have kept the unclosed `kill`. It takes its input by events, so that it sees the end of it during a document.
- `docs/OPEN_QUESTIONS.md`: the gate counts the rows of the first table, so the head says "Three owner questions are open" in that table, and thirty with the lists below it. The old head still counted C18, answered on 23 December, and left out C58-1.
- The title of a test in `shapes.test.ts` still says that the package has two entries. The brief lets no other line of that file change; the three entries are checked in `host.test.ts`.
- `autobuild/state.json` was already changed when the step began; it was not touched.

Skipped:
- The check on a deployed preview (a hosted function, `/proc`, the limits, what the child reaches there): `docs/HUMAN_TODO.md`, 12.TIMP-10, marked as Claude's work. `intake.documents` stays off until it has passed.
