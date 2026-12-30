# Spec of track TIMPUR: the document reader outside the server

Part 40 (`docs/design/part-40.md`, section 15; it wins over `part-40-documents.md` about where a document is
read). The owner answered D12 on 26 December 2026: "Yes, build and test it" (board order 976). The track builds
everything that can be built without an account: pictures cut in the reader, the reader as a program for a machine
of its own, the server's side that makes such a machine, a stand-in for the machine, and the live trial as a
command. It reads no customer's document: `intake.documents` stays off, and the trial itself is not run.

Step ids `TIMPURS01R` to `TIMPURS13`, with `TIMPURS01A` and `TIMPURS07A` (`TIMPURS01R` takes the place of `TIMPURS01`,
which came back blocked at one check). No migration, online step, procedure, job, screen or feature key. Branch
`claude/final-build-timpur`. Needs only what is in `main` (TIMPU1, TIMPU2). The rules are `autobuild/CHAIN.md` with
the differences of `autobuild/CHAIN_D.md` and `autobuild/CHAIN_C.md` 5 to 9. The chain session of this track is
`session_01Mqro99bdfY6PbkSeyZdbo5`.

## Section 15 against the code and the vendor's pages of 29 December 2026

Code (head `4117a99956`):

- The seam is as 15.1 says: `readDocument` and `drawPage` take a `ReaderRunner`, whose `start` returns at once and
  tells its end through `onEnd`; the job is sent after the entry's `ready`. Two clocks do not fit a machine yet: a
  `maxMs` that runs out before `ready` is told as `time`, a verdict on the document (`parent.ts`), and the 5 s of a
  page begin before the file is sent. Q40.714 repairs both.
- `host.ts` lets the entry read only, and the entry wants a pipe as standard input (`refuseConnect`) and ends with it.
- Nothing outside `packages/intake-docs` calls `processRunner`, `drawPage`, `cutBands`, `wholeImage` or `cropPlace`
  yet; `packages/server/src` imports only types of the package. TIMPU3 and TIMPU, built now, will call the picture
  functions, so the new ones are announced to the chain session before they are built.
- `cutBands`, `wholeImage` and `cropPlace` decode in the caller, behind a strict check of the JPEG's form. That
  check (`checkImage`) walks bytes and decodes nothing, so it can stay on the server.
- The `detail` of a failure and the name and kind of an attachment go through to the caller as the reader wrote
  them (`protocol.ts`, `parent.ts`), against 15.4.

Vendor (its documentation, and its package `@vercel/sandbox` 5.4.1 as published, read, not run):

| Point | What was found | What follows |
| --- | --- | --- |
| Existing package | `@vercel/sandbox`, Apache-2.0, Node 22.19 or later | It is used; no client is written |
| Smallest machine | 1 CPU with 2 GB is allowed; the default is 2 (sandbox/pricing, 16 December) | The cost in 15.7 stands; the size is named in the call |
| Region | default `iad1`, or the project's default; a project can also have failover regions (concepts/regions, 3 December) | Region named and `failoverRegions: []` in each call; the region of the session is checked. Whether an empty list beats the project's setting is not stated: trial |
| Network | `networkPolicy: 'deny-all'` at creation "blocks outbound network traffic, including DNS" (concepts/firewall, 2 December). UDP and raw handles are not named; whether files and commands still pass is not stated | trial |
| Kept disk | `persistent` is true by default. Every method of `Sandbox` starts a new session by itself when the host answers that the machine has stopped (`withResume`), also between our look and our call; the methods of `currentSession()` do not | `persistent: false` in each call; all work goes through the one session that was checked, never through a method of `Sandbox` that resumes |
| Output of a command | comes as **text** in JSON lines: raw bytes would be damaged. It can be asked for again by the command's id, so the host keeps it for a time; for how long, and whether staff of the team see it, is not stated | Answers are never raw bytes on standard output. Two ways are built, the trial chooses (Q40.703) |
| Input of a command | `writeStdin` on a detached command. A request holds at most 1 MB, so the package sends pieces of 512 KiB one after another: 50 requests for 25 MB | the time is tried against `writeFiles`, which sends one packed stream |
| Arguments | the host "can store arguments and return them" (sdk/javascript, 17 December) | the arguments are constant |
| Key | an access token can be limited to one project (accounts/access-tokens, 14 December). Whether such a token may make machines is not stated. The app's own OIDC token belongs to the app's project, so it cannot be used for a project that holds nothing else | trial, first point |
| Key, in the package | without token, team and project the package looks for other keys (the OIDC token, `VERCEL_TOKEN`, a CLI login). A token of three parts with an owner in it is taken for an OIDC token: its team replaces ours and the environment's token replaces it. `VERCEL_SANDBOX_API_URL` sends the key to another host | the adapter passes the three and the host itself, refuses to work with one missing, and refuses a token of three parts |
| Retries | the package tries **every** request three times on a server error, 429 or a broken connection (after 400 and 800 ms), making, starting and uploading included, until the request's signal is aborted. So a lost answer can leave a machine, or two entries in one, and a call under way can go out again after an end | the name is ours; a machine is looked up by it and deleted also after a failed creation; two answers in one machine end it; every call but the making and the deleting carries a signal, and every end aborts it (Q40.704) |
| What the creation answers | three things: `session`, the run that is there (region, network policy, time limit, source snapshot), `sandbox`, the record (persistence, failover, its snapshot, drives, and perhaps a region, policy and time limit of its own), and `routes`. The two can disagree | each fact has one source; where the record names one of the three too, it must be the same (Q40.704) |
| Images | a private registry per project, `vercel vcr build`; `ENTRYPOINT` and `CMD` are not run | the command is named by the runner |
| Time a machine takes to start, shortest time limit, built-in environment variables | not stated | trial |

## Decided here

1. **Two layers.** `packages/server/src/adapters/document-runner.ts` holds every rule of 15.2 to 15.5 and knows a
   small interface, `Machines` (make, run the entry, send, receive, delete). `document-machines.ts` beside it is the
   thin binding to the vendor's package. The stand-in implements `Machines`, so all rules are tested without a host.
   (`adapters/document-reader.ts` belongs to track TAS12: its interface `DocumentReading`. `readingWith(runner)` here gives
   an object of that shape; registering it is a later step.)
2. **The binding is built under the coordinator's ruling** (order 1022 of the board, 29 December 2026, on 15.6): yes to one
   line in `tools/checks/egress-allow.json`, for `packages/server/src/adapters/document-machines.ts` and
   `api.vercel.com` alone, through `@vercel/sandbox`, pinned, with its line in `THIRD_PARTY.md`. Its conditions: each
   machine with `deny-all` network, `persistent: false`, no key and no environment of ours, one file of one reading,
   deleted after it; a test proves that the host is fixed in code and that no setting or tenant value reaches it;
   `script-sandbox` stays untouched; one isolation review on Fable before the merge; the trial with made-up documents
   only, on the team `vanyre-ai`, at trial size, with its cost written down; `intake.documents` off for everybody.
   TIMPURS10 writes the ruling into `docs/DECISIONS.md` before anything else. A condition that cannot be met stops the
   step. No step but the trial command (TIMPURS11) needs the binding, so the track can close without the two.
3. **`host.ts` stays the only file the two process checks allow**, unless TIMPURS09 can take it out of what ships.
   Nothing is ever added to `script-sandbox`.
4. **No fallback.** Without its settings the outside reader is "not available"; nothing falls back to `host.ts`,
   and no missing setting stops an app from starting.
5. **The clocks stay** (`maxPageMs` 5 s, `maxMs` 12 s). `maxMs` begins before the machine is there; the trial
   measures the start and the upload, and a change is decided from those figures, not before.
6. **The end is told when the machine is deleted, or 2 s after the end was decided** (by `kill`, an error or the exit
   code), whichever is first, also while the machine is still being made; the deleting goes on behind it and its
   machine still counts among the 10. So a call takes at most 14 s, inside the 20 s of a job run. A server that is
   frozen or killed then leaves the machine to its own limit of 60 s.
7. **`standard error` goes nowhere in the machine.** A crash of Node can print text of the document there, and the
   host keeps what a command prints.

## Requirements

- **Q40.700 Pictures are cut in the reader.** New in `@erp/intake-docs`:

  ```ts
  type Cut = 'none' | 'bands' | 'whole' | { strips: { from: number; share: number }[] }; // of the turned page, 1 to 20
  drawCuts(input: { bytes: Uint8Array; page: number; width?: number; turn?: Turn; cut: Cut;
    places?: { box: Box; margin?: number }[]; signal?: AbortSignal },                    // at most 20 places
    runner: ReaderRunner): Promise<DrawnCuts>;
  interface DrawnCuts { page: number; turn: Turn; width: number; height: number;  // of the drawn page
    pieces: Band[]; places: { jpeg: Uint8Array; width: number; height: number }[];
    hiddenText: 'none' | 'some' | 'unknown' }                                    // Q40.715
  ```

  `strips` is what TIMPU3 halves a band with. `drawPage` stays: it decodes nothing. The reader draws the page once,
  first says the drawn width and height, then gives each JPEG. The server checks that size (`isDrawable`; never
  wider than asked), works out from it alone which pictures there must be, in which order and how large, refuses
  anything else, runs `checkImage` on each and builds `toPage` itself. `cutBands`, `wholeImage` and `cropPlace` leave
  `src/index.ts`; whichever of TIMPUR, TIMPU3 and TIMPU merges later moves the callers it finds. Target: 0 decodes of
  a picture in the caller's process (the tests make loading the canvas there fail); for every drawable document of
  the package, bands, wholes and places, the same sizes and places as today's functions, and so little difference
  that a shifted cut fails:
  - the mean difference of a picture is at most 4 of 255; at most 6 for pictures of `scan-04`, `scan-06`, `scan-11` and
    `scan-14` turned by 90, named in the test. Today's functions encode twice (92, then 85), the reader once: on pages of
    plain noise that alone goes over 4 (5.76 at most, measured), and nowhere else;
  - for every picture without exception the mean difference over the means of 2 by 2 pixels is at most 2.5 (1.83 at most,
    measured over 607 pictures, 264 of them places). Noise evens out there, a shifted cut does not;
  - a cut moved by 8 pixels is over the limits, on a page of text and on each of the four scans turned by 90 (over both
    limits); there one pixel up or down is over both too.

  (Corrected on 29 December 2026 after TIMPURS01. "At most 4 everywhere" and "one JPEG round" exclude each other.)
- **Q40.715 Whether the drawing shows text that a person may not see** (asked for by TIMPU3, 29 December 2026; the
  ruling of 25 December, that lines perhaps hidden from a person are not sent to the model, holds for pictures too).
  `hiddenText` says of the drawn page: `none`, when it has no text object that D8 calls hidden or doubtful, or when the
  page drawn without all of these is the same, pixel for pixel, at the size that was asked; `some`, when the two
  differ; `unknown` in every other case (too dense, no time left, a font or picture that could not be read, an error).
  A scan with an invisible text layer so gets `none`, and so does a photo. It is worked out in the reader with the
  code that `readPage` uses, inside the page's clock, after the last picture. When the process ends there, the server
  answers with the pictures and `unknown`, so no page fails because of it. The server refuses any other value;
  **whoever sends a picture to the model treats all but `none` as "hold back"**. Nothing is left out of the drawing.
  - *Letters that say they are blanks* (review of TIMPURS01R): a letter whose text is white space or of no width, but which
    paints something, counts as hidden or doubtful by the same limits; where that cannot be told the page gets
    `unknown`. Reading may go on skipping such letters.
  - *What it does not say:* it is about text objects only, and by the limits of D8: text just over them counts as seen. Faint writing inside a scanned picture or drawn as lines
    is not found by it, and no caller may claim more.
  - *What a lie costs:* a reader that was taken over can say `none` of any page. It wins nothing by it: the same reader
    can already send a picture of its own making with any text in it (15.4). What bounds both is the same: the model has
    no tools, its answer is rows in a preview, and a person confirms. The fact may therefore only hold a picture back or
    let pass what could be sent without it; it never makes a document "safe".
  - Target: each form of D8 (switched-off layer, modes 3 and 7, opacity, small, outside, near-white, covered, unseen)
    has a case; 0 pages with a trace of such text at the drawn size get `none`; each scan and photo of the package's
    documents that has no such trace gets `none`; a page over the time gets `unknown`.
- **Q40.701 Nothing of the reader's own words goes on.** A `detail` is kept only when it is one of the package's own
  fixed values; any other is dropped. An attachment's name is cleaned by the server (no path, control or direction
  characters, at most 200 characters) and its stated kind is always replaced by
  `application/octet-stream`: the server judges no bytes here, the upload path does (Q40.471). Target:
  0 of the hostile cases reach a result, an error or a log line.
- **Q40.702 The entry works in a machine.** One program, one job, then it ends. It takes the job from standard input
  or, in the other way, from one file that grows, and gives its answer while it works. It starts with the flags
  `host.ts` gives and no others but these for the way with files: reading and writing in one empty folder for answers,
  reading one path for the job. All it closes today stays closed: without a pipe as standard input it closes `connect`
  on the class of Node's sockets itself, and it ends after its one job, not with standard input. Target: every
  document of the package read this way gives the result it gives through `host.ts`; every other write, read,
  connection and native module that is refused today is refused in both ways. In a machine the entry's own clock ends
  it with a signal that does not read as "memory full": SIGALRM, exit code 142; through `host.ts` it stays SIGKILL.
- **Q40.703 Two ways for the answer**, chosen by one setting of the runner: (a) `files`: numbered files, each moved
  into place when whole, that the runner fetches in order; (b) `stream`: lines of base64 on standard output. The
  default is `files`, because what a command prints is kept by the host. In both, a finished page reaches the server
  before the next is finished. **The runner counts bytes as they arrive**, reads files as a stream, and deletes the
  machine at `MAX_ANSWER` (a third more in base64), also while the reader's listener is paused; that end is `memory`,
  the same code for the caller as through `host.ts`. Target: 25 pages give 25 fresh page clocks; an answer cut at page
  n keeps the n finished pages; an endless file, an endless line and a paused listener each end the machine with at
  most 200 MB more held by the server than before.
- **Q40.704 The runner** (15.2). Every call to make a machine carries: a name from `newId()`, the region (`fra1`; a
  tenant's region without a match is refused), no failover, `deny-all`, `persistent: false`, no source, snapshot,
  drive, port, tag, credential or environment variable, 1 CPU, 60 s. It refuses to start when any is missing or
  different. Before the file is handed over it reads back what the host answered, not the package's getters (which put
  a default in the place of what is missing): from the session region, network policy, time limit and source snapshot;
  from the machine's record persistence, failover, current snapshot and drives; from the answer the ports. A wrong or
  missing one deletes the machine, and so does a record that names another region, policy or time limit than the
  session. Any end deletes it: a finished job, an error, a signal, a clock, a failed creation. A clock that fires
  while the machine is being made waits for the making to settle, then deletes by name, and once more after "not
  found"; a making that never settles is given up after 60 s. Starting, uploading, sending, looking, reading and
  waiting take an `AbortSignal`, which every end aborts before the deletion: only that stops the package's own second
  and third try. A delete that fails is tried again twice within 10 s by the runner, then counted and logged by the
  machine's id alone. Target: 0 machines left in the stand-in after every test, but those whose deleting was made to
  fail; 0 requests with the file before the checks; no call after an end but the deleting, also when the end comes in
  the middle of an upload, in both ways.
- **Q40.705 One machine for one job** (15.3). A second job on a machine is refused; a page ended for time goes on in a
  new machine. At most 10 machines at a time in one process of ours (a setting); one more is "try again later".
- **Q40.706 The end is told truly.** Three reasons. `memory`: exit code 134 (Node's own end) or 137 (the system's), or
  the runner's own size limit, paused or not. `lost`, new in `ReaderProcess.onEnd`: the machine or the way to it
  failed (making, starting, uploading, looking, reading, waiting, or a rest that does not come in 2 s after the exit);
  it says nothing about the document. `ended`: every other exit code, 142 (the entry's own clock) included, and what
  the runner ended itself. The runner alone says `lost`; a rejected `send` by itself does not, because a crashed
  process of `host.ts` rejects it too. Target: each has a case with the stand-in, and `lost` one for each kind;
  whether the host reports them so is a point of the trial.
- **Q40.707 Tenant isolation** (15.5). Tenants A and B each read documents with a marker of their own at the same time,
  with failures and restarts between. A reader that lies (names another job, answers twice, answers late, sends too
  much) changes only its own. Target: 0 markers of one in a result, row, log line or error of the other, in 200 jobs.
- **Q40.714 Clocks that know a machine** (`parent.ts`, for every runner). A `maxMs` that runs out before the process
  was ever `ready`, with no page kept, rejects as "not ready" (try again later) and is no `time`; the same for `lost`.
  **With pages kept nothing rejects**: `lost`, a `start` that throws (all 10 at work) and an end before `ready` give
  the pages with `resume`, and no page is counted as ended for it. The clock of a page begins when the file is handed
  over; the handing over is bounded by `maxMs`. Target: a runner that is never ready rejects; one whose upload takes 6
  s of `maxMs` still reads; a page ended for time and then a full pool gives the pages; the tests of the package pass
  with none changed but where a case names the old order.
- **Q40.708 Nothing of a tenant leaves with the job.** The job holds task, limits, `hint`, `resume`, page and cutting,
  and the bytes. No tenant, project, person, file name or address is in it, in the machine's name, in the command or
  in a log. Target: 0 in everything the stand-in was given.
- **Q40.709 The reader's image.** One script writes the folder the image is made of: `src/` of the package, its
  production packages for Linux on amd64, a `Dockerfile` with a fixed base, and the constant argument list the
  runner starts the entry with (made from the same rule as `readablePaths`). Nothing else of ours: a list of what may
  be in it, checked by a test, and a search for keys, `.env` files, other workspace packages and tests. The entry
  runs from that folder alone, outside the repository. Its size is reported.
- **Q40.710 The stand-in** is test code: it starts the entry of the image folder as a process, keeps the calls it was
  given, and can be late, silent, double, wrong in region, policy or time limit (also with record and session that
  disagree), out of memory, unable to delete, made only after the call for it was given up or never, try a failed call
  again as the package does, and answer a start with an error although it was done. No file that ships imports it.
- **Q40.711 The binding** (decision 2). `document-machines.ts` uses the vendor's package with the three
  credentials given in the call. The host is a constant in the code: no setting, tenant value, option or environment
  variable reaches it, and a test proves that for each. Settings: `DOCUMENT_READER_TOKEN`, `DOCUMENT_READER_TEAM_ID`,
  `DOCUMENT_READER_PROJECT_ID`, `DOCUMENT_READER_IMAGE` (with its digest); it refuses the ids of the app's own hosting
  projects. All work goes through `currentSession()`. No error holds the token, a body or an answer. Tested against a local server that speaks the vendor's
  requests: what goes over the wire equals Q40.704, and no other host is asked, also with the environment
  variables the package reads (`VERCEL_SANDBOX_API_URL`, the OIDC and token variables) set to lead elsewhere. Tests hand
  in a `fetch` that takes the requests for the fixed host to the local server; there is no other way to it.
  One machine takes one file and one command. A 410 while the file is sent gives no new session and no second try.
- **Q40.712 The live trial is a command** (`pnpm reader:trial`), ready to run and not run. It is a program of
  its own outside everything that ships (`tools/reader-trial/`), calls the binding directly, sends its probes as files,
  and never makes a machine with an open network: the control of point 4 runs on the computer that starts the trial.
  It makes at most 20 machines in one run (counted in code, the 21st is refused), checks first that the project belongs
  to the team `vanyre-ai`, and refuses the projects `vanyre-erp-client` and `vanyre-erp-admin`. Without its settings it
  says what is missing and exits 2, having made nothing. It uses made-up documents only, deletes what it made, and
  writes one report with pass, fail or "not tried" for each point below, the number of machines and
  the cost calculated from it; one fail or "not tried" makes it exit 1.
- **Q40.713 Documents.** `docs/HUMAN_TODO.md` (12.TIMP-11 is answered, 12.TIMP-12 is point 13 of the trial; the trial is
  no work for the owner and is not listed there; the hand-over holds its command and what has to be there first),
  `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, `docs/DECISIONS.md`, `docs/BUILD_REPORT.md`, `.env.example`, and the lines of
  the two designs that this track makes untrue. None claims that a document is safe because it was read.

## What the live trial needs, and what it tries

The trial is Claude's work, not the owner's, and is not run by this track, which makes no project, token or live call.
What has to be there first: an empty project of its own in the team `vanyre-ai` (plan Pro, `docs/ACCOUNTS.md`); a token
limited to that project; the image pushed to that project's registry; a second empty project in the team (point 1); a
public address of ours that listens on TCP, UDP and DNS (point 4); the project's region setting changed for point 6 and set
back. Never `vanyre-erp-client` or `vanyre-erp-admin`, in either place. Made-up documents only.

Size: at most 20 machines in one run, 19 planned (last column). Cost: a machine for one minute is at most 0.0041 US dollars
(15.7), so a run is at most about 0.10, calculated; the report says the number, the seconds and the calculated cost.
So few machines give no share of a hundred: times are told as lowest, middle and highest.

| # | Point | Passes when | Machines |
| --- | --- | --- | --- |
| 1 | The project's own token | it makes and deletes a machine there, and is refused for another project of the team | 2 |
| 2 | Files and commands with the network closed | a 25 MB document goes in by each of the two ways, and its answer comes back equal to the expected answers kept with the package | 2 |
| 3 | What is in the machine | no variable, token, file or metadata address of our account; only the image and the one file | 1 |
| 4 | Ways out | TCP, UDP, DNS and raw handles, by name and by address, IPv4 and IPv6, reach nothing: a listener of ours sees 0 arrivals from the machine, and the same tries from the computer that starts the trial arrive. A way whose control does not arrive is "not tried" | with 3 |
| 5 | Ways in | no port is open, no public address answers | with 3 |
| 6 | Region | the session is in `fra1`, also when the project is set to another region and failover | 1 |
| 7 | Its own end | with the server killed, the machine is gone by its time limit and 10 s | 1 |
| 8 | Traces | markers of a document, plain and in base64, on standard output, standard error and in an error, are in no log, dashboard export or command history that the token or the team's account can read, during the run and after the deletion | 2 |
| 9 | After the deletion | no machine, session, snapshot, drive or file is listed | all |
| 10 | `files` or `stream` | each finished page arrives within 1 s; the way that leaves no trace under 8 is chosen; none does: fail | with 8 |
| 11 | The next machine | finds no marker of the one before in memory or on disk: 4 machines one after another, 3 pairs. Few pairs show a leak that is always there, not a rare one; the report says so | 4 |
| 12 | Time | lowest, middle and highest of every start to `ready` in the run and of the uploads by standard input and by file; the highest time of a page on 1 CPU is under 5 s, and start, upload of 5 MB and 25 pages together stay within `maxMs` each time (2 runs for each way) | 4 |
| 13 | Limits of time and memory | the endless document ends after 5 s without a page, the one that fills memory ends and is told as `memory`, and both machines are gone | 2 |

The parts of 8 that only a person signed in to the dashboard can see are listed by the command as steps for Claude
in the browser, and stay "not tried" until they are written into the report.

## What stays off

`intake.documents`, for everyone, during and after this track. No running server uses the runner: nothing calls it,
and its settings are unset. Until the trial has passed whole a document
answers `reading_off`. The key is switched on only then, as a step of its own.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KIMP60 same answer outside | 100 % of the package's documents give the same `ReadDocument` through the stand-in as through `host.ts` | `packages/server/test/adapters/document-runner*.test.ts` |
| KIMP61 pictures decoded on the server | 0 | the tests of Q40.700 |
| KIMP62 machines left behind | 0 after 200 jobs with errors between | the tests of Q40.704 |
| KIMP63 markers crossed between tenants | 0 in 200 jobs | the test of Q40.707 |
| KIMP64 the image | size reported; 0 files outside its list | the test of Q40.709 |
| KIMP65 worst time of a call | at most 14,000 ms with the slowest stand-in, on fake timers | the tests of decision 6 |
| K1 | 0 leaks, unchanged | `pnpm verify` |

## Independent reviews

Every build step is reviewed by an agent that did not see the work. TIMPURS12 is the review of the whole, with attacks,
as the rules ask for a change to isolation; it runs on Opus at high with a line in `autobuild/FABLE_OWED.md`.
**Still owed before the merge:** the isolation review on Fable, once, which order 1022 requires. The chain session starts
it, no step of this track.

## What other tracks have to know

- TIMPU3 (Q40.450 to Q40.452) and TIMPU (Q40.476): call `drawCuts`, not `cutBands`, `wholeImage` or `cropPlace`, and
  send no picture of a page to the model whose `hiddenText` is not `none`.
- TAS12 (`adapters/document-reader.ts`, `registerDocumentReading`): `readingWith(runner)` in `document-runner.ts` gives an
  object with `read` and `drawPage`. One object serves one region. A call takes up to 14 s. `drawPage` says nothing about
  hidden text: a picture that goes to a model comes from `drawCuts`. Registering it waits for the trial.
- TIMPU (Q40.482) and TIMPU3 (Q40.457): section 15.9 puts the parsers and the canvas into the reader's image
  (Q40.709 here), no longer into the server's build; their proof from the server's build falls away.
- TIMPU: no running server calls `processRunner`; without an outside reader a document waits ("not available").

## Reading of this spec

29 December 2026, one agent on Opus at high that had not written it: 15 findings (8 MUST, 7 SHOULD), all taken in.
Q40.715 was added later that day; the review of TIMPURS01R reads it. Later the same day: the comparison of Q40.700
corrected, and decision 2, Q40.711 to Q40.713 and the trial brought in line with order 1022.

## Frozen clauses changed

None expected. A contract test that must change follows `CLAUDE.md`.

## Out of scope

The job that calls the reader (TIMPU); rows out of pictures (TIMPU3); any account, key, deployment or live run;
reading in another region than `fra1`; the browser's own decoding of a page picture (15.4 says what bounds it).

## Step outline

| Step | Title | Kind | Build | Review | Needs | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TIMPURS01R | Pictures cut in the reader: the finished work of TIMPURS01, with a comparison that can be met | build | opus, high | opus, high | - | Q40.700 |
| TIMPURS01A | Whether the drawing shows hidden text (until then `hiddenText` is `unknown`) | build | opus, high | opus, high | S01R | Q40.715 |
| TIMPURS02 | The reader's own words | build | sonnet, medium | opus, high | S01A | Q40.701 |
| TIMPURS03 | Clocks that know a machine | build | opus, high | opus, high | S02 | Q40.714 |
| TIMPURS04 | The entry for a machine, both ways of answering | build | opus, high | opus, high | S03 | Q40.702, Q40.703 (the entry's half) |
| TIMPURS05 | The image folder | build | sonnet, medium | opus, high | S04 | Q40.709 |
| TIMPURS06 | `Machines` and the stand-in | build | opus, high | opus, high | S05 | Q40.710 |
| TIMPURS07 | The runner: start, checks, both ways of answering | build | opus, high | opus, high | S06 | Q40.703, Q40.704 (first half), Q40.708 |
| TIMPURS07A | The runner: every end, the pool, 200 jobs | build | opus, high | opus, high | S07 | Q40.704 to Q40.706 |
| TIMPURS08 | Two tenants and a reader that lies | test | opus, high | opus, high | S07A | Q40.707 |
| TIMPURS09 | `host.ts` out of what ships, when no caller of `processRunner` is in `main`; else the reason why not | build | opus, high | opus, high | S07A | decision 3 |
| TIMPURS10 | The binding | build | opus, high | opus, high | S07A | Q40.711 |
| TIMPURS11 | The trial command | build | opus, high | opus, high | S10 | Q40.712 |
| TIMPURS12 | Harden: independent review with attacks | harden | opus, high | opus, high | S08, S09 | all that is built |
| TIMPURS13 | Acceptance and documents | accept | sonnet, medium | opus, medium | S12 | Q40.713 |

TIMPURS12 comes after TIMPURS10 and TIMPURS11 so that its attacks cover them, but does not need them: when one of the two
stops at a condition of the ruling, the rest of the track goes on without it.

All tests of the track together should add at most 120 s to `pnpm verify`, measured alone; each step has its share. A
target of a requirement that does not fit wins over the budget. That is so for Q40.700: its comparison takes about 36 s,
and the shares add up to 146 s.

The gate of a build step is its own tests with typecheck, lint and check, and the builder's line `Verify: exit 0`
(`autobuild/CHAIN_C.md`, difference 8). The full `pnpm verify` is in TIMPURS13 and at closing.
