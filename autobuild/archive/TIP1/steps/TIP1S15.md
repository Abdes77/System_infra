# TIP1S15 · The runner of the industry figures

## Outcome

`node tools/kpi/industry.mjs --only KIP<n> --gate` finds the figure's own file by itself, judges it and writes it down, so every track of part 48 adds one file and touches no shared list. No
figure exists yet. (Q48.104, Q48.110: the ground for KIP1 and KIP2)

## Read

- tools/kpi/lib.mjs (`record`, `writeReading`, `kpiVerdict`, `isMain`, `repoRoot`); tools/kpi/k3.mjs: `stepTag` (line 163) and `logRow` (line 202); tools/kpi/experiment-rules.mjs lines 28 to
  110 (`parseArgs`, `keep`); tools/kpi/test/experiment-rules.test.ts
- docs/design/part-48.md section 9: the table KIP1 to KIP14; docs/KPI_LOG.md lines 1 to 10

**What this step must know.** It needs nothing of `packages/industry-packs` and imports nothing of it. The tracks TIP1 to TIP12 each add their figures later: some run in plain Node, others
need a database, a browser or TypeScript of the server and start a child process for it, as other files of `tools/kpi` do. The specs fix the command `node tools/kpi/industry.mjs --only KIP1
--gate`. Several figures have two or three targets of different kinds: KIP9 "exactly 50; at most 60 s", KIP10 "at least 95 %; 0; 0", KIP3 "at most 1.25 times; at most 200 ms; 0 bytes and 0
queries". KIP13 and KIP4 are built by one track and widened by another later, in the same file.

## Owns

- tools/kpi/industry.mjs, tools/kpi/test/industry.test.ts, tools/kpi/test/industry-files.test.ts, tools/kpi/test/industry-fixtures/**; DECISIONS lines (section `## Final build, track TIP1`
  at the end of the file; make it when step TIP1S01 has not yet)

## Do not change

- tools/kpi/lib.mjs, k3.mjs and every other KPI tool; autobuild/kpi.json and docs/KPI_LOG.md (nothing is measured here, tests write into temporary folders); package.json.

## Interfaces

**A KPI file** is `tools/kpi/industry/KIP<n>.mjs` (`^KIP[1-9][0-9]{0,2}\.mjs$`), plain JavaScript for Node, with these exports and no work at import:

```js
export const id = 'KIP10';                  // equal to the file's name
export const track = 'TIP10';               // ^[A-Z][A-Z0-9]{1,9}$; the reading is stored as 'TIP10-KIP10'
export const title = 'Codes read from pictures';
export const figures = [                    // 1 to 8, the first is the reading's main value; keys unique, ^[a-z][A-Za-z0-9]{0,39}$
  { key: 'read', says: 'pictures read', atLeast: 95, unit: '%' },       // exactly one of atMost, atLeast, exactly: a finite number
  { key: 'wrong', says: 'read wrongly', atMost: 0 },                    // unit may be missing
];
export async function measure({ root, quick, log }) {                   // log(line) prints; quick: a small run for repairing
  return { values: { read: 97.5, wrong: 0 }, detail: '60 pictures, seed 48' };   // or { notMeasured: 'why' }; or it throws
}
```

Helpers of a figure stand in a folder of their own, `tools/kpi/industry/<name>/`. Whoever widens a figure adds an entry to `figures`; the file stays the one of its `id`, **and `track` stays
the track that made it**: KIP4 is `TIP8-KIP4` also when TIP4 measures it, KIP13 is `TIP11-KIP13` also in TIP12, and the plan of the second track names that id. The column "Step" of the log
says who measured.

**The runner judges, never the file.** A figure is met when its value is a finite number inside its target. **Everything else is a miss**: a value that is missing, `null`, `NaN`, a text; a
key in `values` that no figure declares; an answer that is no object; `notMeasured`; a throw or a rejected promise. **A file that ends the process is a miss too.** Setting `process.exitCode
= 1` first does not help, `process.exit(0)` overrides it (tried on this Node). So the runner registers **one `process.on('exit', (code) => …)` handler before it imports the first KPI file**.
The runner's own result starts at 1 and becomes the final one only when `main` has its answer; the handler sets `process.exitCode = result === 0 ? code : result`, so it never turns a crash
after the verdict into 0. While a figure is being measured and has no verdict, the handler **writes its reading there and then** (all writes of lib.mjs and k3.mjs are synchronous), unless
`--no-write` or `--quick` is given: `value` null, `pass` false, detail "ended without an answer", and the row of the log. A file that ends the process **while it is imported** has no known
`track` yet: a sentence on stderr and exit 1, nothing is written. The handler covers `process.exit(0)` inside `measure` and a promise that never settles, because Node ends then and the
handler runs: a stored `pass: true` of an earlier run is replaced there, never left standing.

**Options.** `--only KIP1` or `--only KIP1,KIP2` (in the given order, one after the other); `--gate`; `--no-write` (**the full measurement, judged as ever, but nothing is written**; allowed
with `--gate`: the gates of steps use it, so that a gate changes no file); `--quick` (a small run for repairing: prints, writes nothing, not together with `--gate`); `--list` alone prints
id, track, title and targets. A run without `--only` and without `--list`, an unknown option, a value missing, an id twice, an id whose form is wrong, **an id without a file** ("no file
tools/kpi/industry/KIP99.mjs; there are: …"): a sentence on stderr and **exit 1, with or without `--gate`**, before anything is measured. `measure` that throws or answers something
unreadable: exit 1 with or without `--gate`. A plain miss: exit 1 with `--gate`, else 0, as `gateExit` does.

**The folder is checked at every run**, before anything is imported: each file directly in it must have the name above (so `kip1.mjs`, `KIP01.mjs`, `KIP1.ts`, `KIP1-old.mjs` fail by name),
and two names that differ only in case fail. Folders in it are not looked into. A missing folder counts as empty. Only the files asked for are imported (`import(pathToFileURL(…))` of a name
that passed the check, from this one fixed folder), so a broken file of another track does not stop yours. After the import the exports are checked, every fault at once: a wrong or missing
one is exit 1, and `id` must be the file's name, so one id can never have two files. **`industry-files.test.ts`** imports every file that is there and checks the same contract, and that no
id stands twice: every later KPI file joins by itself; with an empty folder it passes and says so.

**The reading** goes through `record(...)` of lib.mjs into autobuild/kpi.json under **`<track>-<id>`** (COORDINATION.md: ids two tracks could both pick carry the track id): `value` the first
figure's (null when not measured), `target` made from `figures` ("pictures read at least 95 %; read wrongly at most 0"), `pass`, `detail` with every figure's value, then the file's `detail`.
A row of docs/KPI_LOG.md through `logRow`: `| <day> | <step> | <track>-<id> | <figures> | target met, or target missed: which; <detail> |`, bars and line ends taken out of texts. The step is
`INDUSTRY_STEP`, else `stepTag(root)` (the step of the run, else `manual`). A miss, a throw and `notMeasured` are written down too (`pass: false`), never as a pass.

`export async function main(argv, { root, folder, out, err, step, day })` answers the exit code and touches no global but that handler and the exit code; the last lines call it when
`isMain(import.meta.url)` (look how the neighbours write it). The header comment holds the contract above in full, for whoever writes the next file: `docs/HOWTO.md` follows in TIP1S14.

**Tests** (`industry.test.ts`, on `tools/kpi/test/industry-fixtures/<case>/KIP<n>.mjs` and temporary roots; at least two run the real command as a child process): a good file with one and
with three figures, each of the three kinds of target at its limit and just past it; every option fault; every folder fault; every export fault; every kind of miss above, **`process.exit(0)`
inside `measure` and a promise that never settles**, the same two at the top level of the file (during the import: exit 1, a sentence, nothing written), and an error thrown by a timer after
a good answer (exit 1), each as a real child process; the two inside `measure` start from a stored `pass: true` and must leave `value: null, pass: false`, a row, and exit 1 (with `--gate`,
and the same with `--no-write` where the files stay as they were); the reading and the row as written, other entries of kpi.json kept; two ids at once where the first misses; `--quick` and
`--no-write` write nothing, and `--no-write --gate` still exits 1 on a miss. Rule 14: nothing generic is built; no search.

## Working on this machine

- `pg_ctlcluster 16 main start` first (the test runner needs the database although this package does not).
- Print this step's own checks and repair until they pass; those that read your report or the log come last: `node -e "for(const c of
  require('./autobuild/plan.json').steps.find(s=>s.id==='TIP1S15').checks)console.log(c.cmd||c)"`
- **Full verify, last.** It takes 20 to 60 minutes in this container and the gate does not run it for this step; it reads your report line and the last line of this step's own log. In the
  background: `mkdir -p .tmp && rm -f .tmp/tip1s15-verify.log && nohup sh -c 'pnpm verify; echo "TIP1S15 verify exit $?"' > .tmp/tip1s15-verify.log 2>&1 &`, then wait with calls under ten
  minutes, repeated until the last line is there: `timeout 540 sh -c 'until tail -n 1 .tmp/tip1s15-verify.log | grep -q "^TIP1S15 verify exit "; do sleep 10; done'`. Change nothing
  meanwhile. Only when it is `TIP1S15 verify exit 0`, write `Verify: exit 0` on a line of its own in the report, and `Verify time: <seconds> s`. Never write that log by hand.
- **When it fails.** A failing test of this track: repair the code, then run it again. A failing test elsewhere: run its file alone. If it passes alone, **one second full run at most, never
  until green**; if it fails alone, or the second run fails too, report `STATUS: BLOCKED`. **One cause is known**: `packages/db/test/id/id.test.ts` sets the clock to the year 2103; a red
  only in a test that compares ids or their times, green alone, comes from it: record it with this cause and run once more (that is the second run). In every case the test's name, its error
  and both results stand under `For the chain session:` in the report as a finding with an id `TIP1-F15-1`, `-2` … (a test that fails now and then is a finding for the keeper). Never a skip,
  a retry, a raised limit or timeout, a loosened test or check.
- Under `autobuild/` write only `autobuild/reports/TIP1S15.md`. A line `Rule 14:` in it says what was searched and used (or "nothing generic, no search").
- Decisions go into `docs/DECISIONS.md` under `## Final build, track TIP1` at the end of that section, one line each, starting `- TIP1S15:`; also every choice no brief settles.
- Test titles named here are the text of the `it`, not of its `describe`; counts are minimums. `await fc.assert(...)` (the lint refuses it without `await`).
- Where this brief and `docs/design/part-48.md` differ, this brief holds; name the difference in the report.
- Reviewer: do **not** run the full `pnpm verify`, whatever your general instructions say; after a change run this step's checks.

## Done when

- `industry.test.ts` passes with titles starting `args:` (8), `folder:` (6), `contract:` (8), `judge:` (12), `written:` (8), `command:` (8); `industry-files.test.ts` with one starting
  `files:`; nothing skipped
- `node tools/kpi/industry.mjs --only KIP999`, `--only KIP999 --gate`, `--gate` alone and no option at all each exit 1 with a sentence
- autobuild/kpi.json and docs/KPI_LOG.md are unchanged
- the report has a line `For the other tracks:` with the contract in five lines
- `pnpm verify` exits 0 (run by you as above; the report has `Verify: exit 0`)

## Out of scope

- KIP1 and KIP2 (TIP1S13) and every other figure; an acceptance suite; limits of time for a figure.
