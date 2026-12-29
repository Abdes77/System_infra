STATUS: DONE

# TIMPU1S15 · The reading process ends by itself, its memory, and what a taken-over one can reach

Attempt 2. Attempt 1 left the code and no report. Its closing of the canvas could be undone in four ways (tried, then repaired), and some of its texts said more than was tested. A reading process now ends by itself, with two named exceptions. **No true memory bound under 512 MB was found.** A taken-over reader can still send out, and what keeps it from the server's files is JavaScript only.

Child ends with its caller: yes, also in an endless loop (gone by pid after the caller got SIGKILL), a second after `maxPageMs`. Two cases stay, and a test states both: a call into native code, for as long as it takes, and a loop in the first part of a callback that Node calls. Smallest cases: `pbkdf2Sync('a', 'b', 2 ** 31 - 1, 64, 'sha512')` and `readFile(path, () => { for (;;); })`. A caller that is there ends both.

Time limit inside the child: yes, with a caller that sets no clock and kills nothing. It reaches a plain loop, one after an `await`, one in a timer, one of promises, one that catches every error, and a job that waits. Not reached: the same two cases.
- Way (a), `timeout` of `node:vm`: around the work alone it does not reach what runs after an `await`, so a hook of `node:async_hooks` runs what waits inside such a script too. It does not stop native code: a call of 3.3 s with a limit of 1 ms was gone after 3.4 s, when it came back, and nothing after it ran (script, not kept).
- It opens nothing new to a taken-over process (`node:vm` was open before). Such code can get around the clock. Cost: no difference that stands out in four test files (49.4 s with it, 49.6 s without).
- Way (b): nothing better found. Way (c), a watching thread: not needed for the loops, not built.

Memory: limit 512 MB, highest 492 MB with nothing holding the caller on purpose, 645 MB with the caller held for 50 ms at a time. Measured, not guaranteed.
- `--max-old-space-size` bounds the heap of JavaScript only. For the rest the caller looks at `/proc/<pid>/status` and ends the process at 471 MB, looking every 25 ms and sooner near that mark. For each millisecond that the caller is held, about 4 MB more. Nobody looks once the caller is gone.
- Peaks (`VmHWM`, sampled every 2 ms) in the last gate run: typed arrays in a loop 471 MB, one large buffer 471 MB, the largest picture 310 MB, a zip that unpacks to its limit 196 MB. Over all runs the first two were between 468 and 492 MB.
- With the caller held (script, 12 runs each): 20 ms at a time, highest 566 MB; 50 ms at a time, highest 645 MB. Beside four busy processes: 478 MB.
- The made-up documents, the 41 attacks (peak 409 MB) and the 1,000 damaged files keep their answers. `maxMemory` and `DOC_LIMITS` are unchanged.

## What a taken-over child can reach

Can it read a key of the server: partly. Every way tried from JavaScript is refused now, but by JavaScript of the entry only. Code that gets around it, or that takes over the canvas's native code, has the rights of the server's user, its files and keys included. That last step was not tried, and whether a document can do it is not known.

Can it read tenant data: partly. It holds the document it is reading. It reaches the database's port and its socket file by the raw handles (connected, no log-in tried); it is handed no password. With the rights named above it could read what the server's user can read.

Can it send out what it read: yes. A made-up secret of 32 bytes, read from a file, arrived whole at a UDP server of the test, by a datagram and as a name in a DNS question. Raw handles and listening are open too. Nothing left this machine.

Tried in a child of the shipped runner, on made-up files:

| | Now | Without what the entry closes |
| --- | --- | --- |
| `Image.src` with a path: a picture | closed | read, 2 by 2 |
| `Image.src`: `.env`, `/proc/<parent>/environ` | closed | no bytes; the error differs from that of a missing file, so it tells that the file is there |
| `Image.src`: a font, `/proc/<parent>/cmdline`, the database's socket, a link | closed | tried; only the kind of error was looked at |
| `registerFromPath`, `loadFontsFromDir` | closed | a font is read |
| `savePng` over a file that exists | closed, file unchanged | overwritten |
| `process.dlopen` of a compiler on the disk (`@swc/core`) | closed | **quoted the made-up key out of the parent's environment** |
| `loadImage` with a path | refused (asks Node first) | |
| `fs` on the parent's `environ`, writing, making a link | refused by Node | |
| open files taken over from the parent | none | |
| `fs` through a link that already lies in a readable folder | **open** (followed); the process cannot make one | |

- `process.dlopen` of a file that the canvas wrote was not tried as such: writing by `savePng` and loading any other path are both closed.
- Four ways to get the closed functions back, all of which worked against attempt 1's code: a setter waiting on `Object.prototype`, keeping the object the canvas fills, replacing `Object.defineProperty`, catching the setter of `src` through `Reflect.apply`. None gives anything now.
- Also refused (script, not kept): WASI, `trace_events`, `process.report`, the inspector, heap snapshots, `loadEnvFile`, `watchFile`, `openAsBlob`, crypto engines, hard links. An SVG picture that names a file or an address opened none (system-call trace, no request arrived).
- The three links in the readable folders that lead outside go to `typescript`, `vitest` and `@types/node`.
- Not known: faults in the canvas or in Node that give native code; fonts with SVG letters; what a hosted machine offers on its inner network.

## Done when

- `pnpm test packages/intake-docs/test/{host,process,imports}.test.ts`: 41 passed. It covers the killed caller, the clock inside, the peaks and each line above, through `nodeRunner`, which is the shipped runner with a test entry.
- **Failed before:** with the entry and host of the last commit, the killed-caller test fails (30 s) and the hook that waits for the inner clock never ends (70 s). With attempt 1's way of closing put back, the test of the four ways fails.
- The test "one in an endless loop STAYS" is turned into its opposite.
- `Memory: limit 512 MB, highest 471 MB (typed arrays in a loop)` is printed by the last gate run.
- `guard`: `nothing out of bounds`. `tests`: exit 0, `Test time: 82.4 s of 100 s for 23 files`.
- `selftest.mjs`: `selftest ok: 193 fixtures of 37 checks`. The tests of the two checks: 79 passed. `typecheck`, `lint`, `check`: exit 0 each.

Verify: exit 0 in 1959.9 s

Checks changed: only the reason of the `host.ts` entry in `tools/checks/egress-allow.json`:

```diff
-    "reason": "the reading process of documents (design part 40 D14; allowed by the owner on 22 December 2026): starts one Node child process from a fixed list of arguments, with an empty environment; host.ts itself makes no call. In the child, Node's permission model refuses JavaScript writing to files, reading others, processes and workers, but not native code (the canvas can write and read files by path); connecting (net, tls, http, fetch, WebSocket) is closed in JavaScript only; UDP (dgram), DNS questions (dns), listening and raw handles stay open"
+    "reason": "the reading process of documents (design part 40 D14; allowed by the owner on 22 December 2026): starts one Node child process from a fixed list of arguments, with an empty environment; host.ts itself makes no call. In the child, Node's permission model refuses JavaScript writing to files, reading others, processes and workers, but not native code; the canvas's own functions that open files by path, loading other native code, and connecting (net, tls, http, fetch, WebSocket) are closed in JavaScript only, so code that gets around it or takes over the canvas's native code has the rights of the server's user, its files and keys included; UDP (dgram), DNS questions (dns), listening and raw handles stay open; memory is looked at from outside and can pass maxMemory while the server is busy (492 MB measured with the server free, 645 MB with it held for 50 ms at a time, of 512); the time limit is counted in the child too, but does not reach native code that does not return"
```

Deviations:
- **C40-1 and 12.TIMP-11 are not added** (the chain session, 24 December 2026). `docs/OPEN_QUESTIONS.md` and `docs/HUMAN_TODO.md` are as committed; the text is below.
- **A second existing assertion changed**, where the brief allows one: TIMPU1S14's "the canvas, native code, writes and reads files anywhere: OPEN". It is closed now, so it could not stay. What it asserted is still tested, in the child whose entry closes nothing.
- **Test bounds that attempt 1 set looser than what they stand for:**
  - Memory: it allowed `maxMemory` + 28 MB. Now each peak may be at most 471 MB plus 8 MB for each millisecond that the test process was held (twice what was measured). While it is held for more than 5 ms this still allows more than 512 MB, because the runner gives no better promise.
  - `process.test.ts`: all killed or exiting callers had a limit of 2 s, so the new clock would have hidden a broken end by the caller or by the closed input. Back to 60 s, but for the loop whose clock is tested (1 s).
  - `imports.test.ts`: `node:vm` and `node:async_hooks` were allowed in all of `src`, now in `clock.ts` only. The entry could name the canvas's file functions anywhere, now only where it closes them.
- **Added test time is about 9 s, 8 s allowed**: 73.6 s in the last review, 82.4 s now (90.8 s in one run today). The total stays under 100 s and no case was dropped.

Skipped: nothing that this step asks for. The check on a deployed preview is 12.TIMP-10, as before.

Design gaps:
- 10.1 and D14 gave the memory limit as if it held; corrected.
- D14 did not say that other native code on the disk could be loaded, nor that the raw handles reach the database; corrected.

Rule 14: no search and no package; the clock and the closing are glue around Node's own modules. No file was copied, so `THIRD_PARTY.md` has no new row.

For the chain session:
1. The memory bound depends on how busy the caller is. A server that is held for 50 ms lets a reader pass 512 MB, so the host needs room above it, or the reader a limit set by the system it runs in.
2. No question about `--allow-worker`: way (a) does the loops. I did not measure whether a watching thread would end the two cases that stay.
3. The question about `doors.ts` stands. It would close UDP, DNS questions and listening in JavaScript only, not the raw handles or native code.
4. Production should not carry compilers or bundlers beside the reader; with the entry's JavaScript got around, `@swc/core` read any file as text.
5. When TIMPU lets the server import the package, `.dependency-cruiser.cjs` must name its entries (line in `autobuild/FINDINGS.md`).

For the owner's question:

> On 22 December 2026 you allowed the program that reads customers' documents to run as a separate process. The text you were shown said this process "has no rights". That said more than is true.
>
> **What it can still do, if a document is made so cleverly that it takes the reader over:**
> - It can send out what it knows over the internet. We tried this with a made-up secret, and it arrived.
> - It knows the document it is reading, so that document could be sent to a stranger.
> - It can knock on the door of our database. It is not given the password.
> - It is kept away from the server's files and keys by our own program code, not by the machine. If a document gets around that code, or takes over the part that draws pictures, it can read what our server can read: files, keys, and with those the data of customers.
>
> **What holds:** in everything we tried, it could not start other programs, and it is handed no keys and no settings. It is ended after 5 seconds a page, also when the server itself was stopped, except in two rare cases while the server is gone. It is ended at about 512 MB of memory, but can go over for a moment when the server is busy (645 MB measured).
>
> **What we saw:** none of the documents we tried did any of this, the 41 built as attacks and the 1,000 damaged ones included. That proves nothing about other documents.
>
> **What was open before this step:** a reader that was taken over could read a key of the server with a tool that lay on the disk (tried with a made-up key), and could read pictures and overwrite files anywhere the server may. Both are closed now, by our own code only. A reader in an endless loop stayed for ever when the server was stopped.
>
> **What moving the reader outside the server would remove** (its own machine or user, no keys, no network):
> - sending out over the internet: removed, if that machine has no network;
> - reaching the database: removed, if it cannot be reached from there;
> - reading the server's files and keys: removed, there are none;
> - too much memory or a reader that stays: it would no longer harm the server;
> - knowing the document it is reading: this stays.
>
> **The question:** may reading documents be switched on for customers with this? Until you answer, it stays off.
