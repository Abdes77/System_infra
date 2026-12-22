STATUS: DONE

# TIMPU1S01B · The reading process: its entry, the parent's side, and a runner for tests

## Done when

- **`parent.test.ts`**, made-up runner and fake timers, no process: 79 tests pass in about 1.4 s, 1.8 s inside the full verify (limit 2 s). It has a case for each rule of `parent.ts`: when the clocks start and start again, `maxPageMs`, `maxMs`, `signal`, opening, ended pages by time, memory and crash, the other formats, a `start` that throws.
  - Count over calls at the default limits: call 1 takes 12,000 ms and gives two `page_unread` pages with `ended: 2`; call 2 answers `time` after its first page.
  - Frames: cut at every byte and one byte at a time, too long, not JSON, 40 wrong answers, after the end. Parts joined, over pages too.
  - 1,000,000 cells offered: 500,000 kept, one `text_cut` with `count: 500000`. This case fakes only the clocks and checks that the real event loop turned at least once for each of over 200 frames.
- **`process.test.ts`** with `node-runner.ts` and `process-tasks.ts`: 6 tests pass in about 3.1 s, 4.0 s inside the full verify (limit 8 s).
  - Ended: an endless loop; typed arrays and heap past `maxMemory` 160 MB; the heap limit of V8 itself (40 MB); a crash.
  - Refused with `ERR_ACCESS_DENIED`: writing (package folder, `/tmp`), reading `/etc/passwd`, `.env.test` and the root `package.json`, starting a process or a worker. Code from a string: `EvalError`. `fetch`, `WebSocket`, `EventSource`: throw, and cannot be set again. The environment is `{}`.
  - No process left, by pid: after `close`, after a caller that exits while a document loops, and after a caller that is killed while the process waits for a job.
- **Inside the process**: `clean-01.pdf` opened with `pdfjs-dist` and drawn with the canvas (its text and more than 1,000 dark pixels), `clean-07.docx` parsed with `officeparser`.
- **Printed**: `Speed start: 134 ms` (112 to 164 ms alone, 213 ms inside the full verify).
- under-load: packages/intake-docs/test/process.test.ts "in an endless loop, at the limit of a page; a new one reads on": 20/20 passed, max 2029 ms, median 1740 ms
- **Gate commands**, each exit 0: `guard` (nothing out of bounds), `tests` (Test time: 6.6 s of 100 s for 7 files), `verify --only typecheck`, `lint`, `check`. `check` failed once before that, on the word `import()` in a comment of `entry.ts`; the comment was reworded, the check was not touched.

Verify: exit 0 in 1527.8 s

The under-load run came before that change of a comment; nothing else changed after it. The full verify and the last run of the gate commands came after it.

Measured by hand, not a test: a real process that offers 1,000,000 cells takes 875 ms, holds the caller's event loop at most 9 ms, and leaves the caller at 184 MB. The brief's measurement of a text table sent at once was 1,179 ms and 441 MB.

Design gaps:

- `MAX_CELLS`: 500,000 cells of tables per document, over all calls; the rest is left out with `text_cut`. 10.1 has no such limit.
- `MAX_ITEMS`: 500,000 lines, attachments and column names per call, the same way. A text of 5,000,000 characters in very short lines reaches it before `maxChars`.
- `MAX_COLUMNS`: 500 columns in a found table. A wider one must be given as lines by its reader; `partMessages` throws for it, and the document would then be `corrupt`.
- `node:net`: Node's permission model does not refuse a socket (tried here: a connection from under `--permission` answers `ECONNREFUSED`, so it was attempted), and the entry cannot close it. Only `fetch`, `WebSocket` and `EventSource` are closed.
- A caller that is killed, not one that exits, leaves a process that is in an endless loop. Node has no means against it; a production runner needs the system's help (TIMPU1S14).
- A page not read has the size 0 by 0, since nobody measured it.
- 10.1 does not say what a crash while opening a PDF is: `corrupt` here. Time and memory there are `time`.

Deviations:
- `packages/intake-docs/src/types.ts` is not under "Owns" but changed, in comments only: the brief puts what a runner must do in the comment of `ReaderRunner`. `onEnd` is now described more exactly (after the last `onData`; after `kill` also while the output is paused).
- `run` also rejects when a process ends before it said `ready`: it had no document yet, and a wrong installation would otherwise call every document corrupt.
- The table of tasks in `entry.ts` is empty, as the brief says; until TIMPU1S04 a job answers `unknown_format`. Tests bring their own tasks through `serve`.

For the next steps (how a task uses the process):
- TIMPU1S04: `TASKS.read = async () => (await import('../core.ts')).readHere` in `entry.ts`. A task gets `{ bytes, hint, resume, limits }` and `emit`; it returns nothing when done, or `{ code, detail? }`.
- Wait for every `emit` call. First `emit.format`. `emit.part` takes any size and cuts it itself. More rows of a table: the same `number`, `continues: true`, equal `columns`.
- PDF: `emit.page(null, { page, pages })` when open, then `emit.page(page, { page: page + 1, pages, rest? })` for each page. Stop after `limits.pagesPerCall` pages (already lowered to what is left of the call). What is given after the last `page` counts only when no page is left.
- `resume.broken`: the page before was not read, so an open table ends. `resume.rest` with `page` above `pages`: give what waits, then return.
- Without pages: one `emit.page(page, null)`. An attachment's name must stay far under 1 MB.
- `readState` in `protocol.ts` checks a `resume` already; `run` uses it.

Rule 14: nothing searched or added. The pattern of the runner is this repository's `packages/script-sandbox/src/local.ts`, as the brief says; no file was copied, so `THIRD_PARTY.md` has no new row. The frames and messages are this package's own contract and small.

Skipped: none.
