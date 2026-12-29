# TIMPURS02 · The reader's own words

## Outcome

No text a reader makes up reaches a result, an error or a log as a `detail`, an attachment's name or its kind. (Q40.701)

## Read

- autobuild/SPEC.md Q40.701; docs/design/part-40.md 15.4
- packages/intake-docs/src/process/{protocol,parent}.ts (`notice`, `MessageReader`, `failed`, `MAX_DETAIL`), src/types.ts, src/kind.ts lines 135 to 160 (`markOf`, `decodeText`), src/pdf/runs.ts lines 244 and 325 (`DENSE`), src/pictures/errors.ts (`NO_SUCH_PAGE`)
- packages/server/src/files/detect.ts lines 88 to 125 (`UNSAFE_CHARS`, `cleanFileName`: the rule for names, copied and not imported, because this package imports no workspace package)
- packages/intake-docs/test/{parent,email,shapes,damaged}.test.ts at the places named below, test/damaged-tasks.ts, test/watch.ts

## Owns

- packages/intake-docs/src/details.ts, src/names.ts (new); src/process/{protocol,parent}.ts; src/kind.ts, src/text.ts, src/html.ts, src/pdf/runs.ts, src/pictures/errors.ts, src/types.ts (constants and comments only)
- packages/intake-docs/test/words.test.ts (new); the cases named under "Tests"
- packages/server/test/intake/documents/names-agree.test.ts (new)
- docs/DECISIONS.md (your lines)

## Do not change

- Not yours, whatever you find there: `packages/intake/**`, `docs/contracts/**`, `**/test/contract/**`, `apps/**`, `templates/**`, the designs, and everything under `autobuild/` but your report. No migration, online step, procedure, job, screen or feature key. `intake.documents` stays off, and nothing in a running server calls the runner.
- **Nothing is ever added to `tools/checks/script-sandbox.mjs`** or to `tools/checks/egress-allow.json`, except what this brief names. A check that refuses your code is right: change the code.
- A test, check or limit is never weakened, skipped, retried or special-cased to get a pass. An older case may change only where this brief names it; list each under `Tests corrected:` with the reason.
- No key, account, paid machine, deployment or live call; no test calls a vendor.
- What an honest reader's result holds stays the same, but for the kind of an attachment.

## Interfaces

- **`details.ts`**: the package's own fixed values, each only in its own place:
  - notice `encoding_guessed`: `utf-8`, `utf-16le`, `utf-16be`, `windows-1252` (what `decodeText` can give);
  - notice `hidden_unsure`: `DENSE` ("page too dense to check for hidden text");
  - failure `empty` of a drawing: `NO_SUCH_PAGE`.
  The readers take the values from here, so a new one cannot be used without being listed. Search `src/` for every other `detail:` before you believe this list, and add what an honest reader really gives.
- A `detail` that is not a string stays a `ProtocolError`. A string that is no value of its place is **dropped**: the notice or the failure stays, without `detail`. It is dropped where the message is read (`MessageReader`), before notices are added up, so that 1,000 invented ones are one notice and take no memory. `MAX_DETAIL` goes when nothing uses it any more.
- **`cleanAttachmentName(name: string): string`** in `names.ts`: the rule of `cleanFileName` (NFC; the last part behind `/` or `\`; no control character and no mark that turns the direction; no spaces and dots at either end; the extension is kept when the name is cut) with at most **200** characters instead of 255, and besides no lone half of a surrogate pair. A name of which nothing is left is `''`. **A name is cut to a fixed length before any other work** (the frame allows 1 MiB): only its last 4,096 characters are looked at, so the cost does not grow with what came.
- `mediaType` of every attachment is `application/octet-stream`, whatever the reader said (still a string, else a `ProtocolError`). The comment at `DocAttachment` says that the kind is never the sender's, and that the upload path judges the bytes (Q40.471).
- Error messages of `ProtocolError` and `FrameError` hold only the fixed names they hold today, never a value that came. Read each `wrong(...)` and each `throw` once with that question.

## Tests

`words:` at least 12, against `openReader` with a made runner (see parent.test.ts) and one real process whose tasks lie:
- a marker as `detail` of each notice code and of each failure code, `DENSE` in the wrong place, a fixed value with a space behind it, 500 characters, an object: the marker is in no result (`JSON.stringify`), no error (message, stack, cause) and no line of the console (spies on every method);
- the four encodings, `DENSE` and `NO_SUCH_PAGE` in their places go through;
- names: `../../etc/passwd`, `C:\\x\\y.csv`, NUL, CR LF, U+202E, U+2066, 5,000 characters with an extension, only dots, only marks, a lone surrogate; 1,000,000 characters: no time limit, but a proof that the cut comes first (what lies before the last 4,096 characters changes nothing, and `normalize`, watched by a spy, never gets a longer text);
- kinds: `text/html`, a marker, one with a line break: always `application/octet-stream`.

`agree:` (server, at least 2): on the same list of names, and on 2,000 generated ones with a fixed seed, `cleanAttachmentName` equals `cleanFileName` wherever that gives at most 200 characters and the name has at most 4,096 characters and no lone surrogate.

**Older cases that name the old rule**, to be made stricter, never looser: parent.test.ts 493 to 500 and 903 to 907 (a `detail` of `'x'` repeated: now dropped), 921 to 943 (`detail: 'other'` and numbers tell notices apart: use other pages or real values so that the adding up is still tested as hard), 629, 647, 665, 699 (`mediaType: 'b/c'`); email.test.ts 434, 458, 484 and shapes.test.ts 124 (the kind of an attachment). `damaged-tasks.ts` tells unexpected errors through `detail`, which no longer comes through: tell them the way `no-network.ts` does, by a frame of their own that the test's runner takes out and keeps (`watch.ts` shows how), so that damaged.test.ts goes on failing on every unexpected error. Prove it: with an error thrown on purpose in the task the test's check still sees it.

## Working on this machine

- **A session may be cut off about every hour.** Begin with `git status --short`: what an earlier one left under "Owns" is yours, go on from it. Write each file as soon as it is thought through; keep nothing finished only in your head.
- `pg_ctlcluster 16 main start && pnpm db:setup` before any test. Run narrow checks at the same time in one call (`a & b & wait`, each with its own log and exit code) when they share no database or port: lint and check together, then typecheck, then the test files; files that start reading processes one after another, because each already uses the 4 CPUs.
- This step's checks (never edit autobuild/plan.json): `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPURS02').checks)console.log(c.cmd||c)"`
- **The full verify comes last and once**, after the narrow checks pass: `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpurs02-verify.log 2>&1 &`, then repeat `timeout 540 sh -c 'until tail -n 1 .tmp/timpurs02-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing meanwhile. Only when the log ends with `exit 0` the report gets the line `Verify: exit 0`. A failing test of this track: repair the code and run it whole again. One elsewhere: run it alone; when it passes, run the whole again and name it under `Verify notes:`; when it fails alone, report `STATUS: BLOCKED`.
- Under `autobuild/` write only `autobuild/reports/TIMPURS02.md`. Decisions, also every place where you leave this brief, go at the very end of docs/DECISIONS.md (over 2 MB: never open it whole), under `## Final build, track TIMPUR`, one line each, starting `- TIMPURS02:`.
- A test with a time limit that fails is run once more alone: if it passes, its figure goes under `Time notes:`; if it fails alone, the code is too slow. The limit is never raised.
- **Time budget:** the whole track may add 120 s to `pnpm verify`, this step 2 s: the wall time of its new test files run alone (of an older file that grew, the difference). Where the start of a process is not what is tested, one process serves many jobs (packages/intake-docs/test/kept-runner.ts). The figure goes under `Seconds added:`. Where a target of this brief does not fit into it the target wins, and the report says so.
- Stop every process you started, by its own id. Reviewer: do **not** run the full `pnpm verify`; after a change run this step's checks.
- `Existing code:` in the report (rule 14): for each general piece, what the repository, the installed packages and npm already have, and why it was taken or not.

## Done when

- `words:` and `agree:` pass with the counts above; every older test of the package passes
- 0 hostile words reach a result, an error or a log line
- every changed older case is under `Tests corrected:` with old rule, new rule and why it is not weaker
- typecheck, lint and check pass; `Verify: exit 0` after a full verify
- the report has `Interface:`, `Fixed details:` (the whole list with the place of each) and `Tests corrected:`

## Out of scope

- Judging attachments (TIMPU, Q40.471); the text of lines and cells, which is a document's own.
