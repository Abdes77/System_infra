# TIMPU2S08D · The reading process reads only the packages it needs

## Outcome

The process that reads a document can no longer read `packages/intake` (nor `@erp/money` behind it, nor `vitest`, `typescript` or any other development package) through the links in `packages/intake-docs/node_modules`. It reads there only the packages under `dependencies` and what these need. (Open finding of the review of TIMPU2S08Ba: Node's permission check follows a link that lies in a folder the child may read.)

## Read

- packages/intake-docs/src/process/host.ts: the head comment, `OWN`, `findPackage`, `readablePaths`, `childRunner`
- packages/intake-docs/test/host.test.ts: the tests around lines 345 to 420 and 535 to 660; packages/intake-docs/test/process.test.ts around line 170; packages/intake-docs/test/process-tasks.ts, node-runner.ts
- autobuild/reports/TIMPU2S08Ba.review.md, the finding "the reading process can read `@erp/intake` by its link"

## Owns

- packages/intake-docs/src/process/host.ts
- packages/intake-docs/test/host.test.ts, and the task files of that folder where a new case needs one
- docs/DECISIONS.md

## Do not change

- Everything else in packages/intake-docs (`package.json`, the other files of `src/process`, the entry, the fixtures), packages/intake, packages/server, tools, pnpm-lock.yaml, .dependency-cruiser.cjs. No flag of the child is removed or added other than `--allow-fs-read`.

## Interfaces

- `OWN` loses `node_modules`. In its place the child may read, in the package's own `node_modules`, exactly the entry of each package that `readablePaths` follows from there (`dependencies`, `optionalDependencies`, `peerDependencies`; a scoped one as `node_modules/<scope>/<name>`), never the folder itself, never a scope's folder, never `devDependencies`.
- A path of `--allow-fs-read` must not allow a neighbour whose name begins the same (`fflate` and `fflate-x`): prove how Node treats the path you give, for a file, a link to a folder and a name that is a prefix of another.
- If a package is found as a real folder inside the package's own `node_modules` (an install without links), the folder around it must not come back as a whole through `paths.add(found.slice(...))`. Say in a comment what happens then; it must stay as narrow as with links.
- The folders in the store (`node_modules/.pnpm/<x>/node_modules`) stay as they are: they hold the package and what it needs.
- What the child reads for a real document stays: every format is read as before, from the same dependencies, with the same results and limits.
- Correct the head comment and the comment of `readablePaths` where they no longer say what is true.

## Tests (packages/intake-docs/test/host.test.ts)

- In a real child started with the runner's own flags: refused with `ERR_ACCESS_DENIED` are a file by the path `node_modules/@erp/intake/...`, one of `@erp/money` behind it, one of `vitest` and one of `typescript`, the listing of `node_modules` and of `node_modules/@erp`; readable is one file of each of the eight dependencies by its link. The test fails if a named file is missing on the disk, so that a refusal is never a missing file.
- The list of flags: no path is the package's `node_modules` or a scope's folder in it, and none leads by `realpath` into packages/intake. No name of `devDependencies` is in it.
- The existing case that expects `['src', 'package.json', 'node_modules']` is made stricter: the exact own paths. No other expectation of an existing test changes, and none is loosened.
- Show that the new cases fail with the code of before (put `host.ts` back for one run, then the new one); write the output's first lines in the report.

## Working on this machine

- Begin with `git status --short`: what an earlier session left under "Owns" is yours.
- `pg_ctlcluster 16 main start && pnpm db:setup` before any test. Run narrow checks at the same time in one call when they share no database or port.
- This step's checks (never edit autobuild/plan.json); those that read your report come after it:
  `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPU2S08D').checks)console.log(c.cmd||c)"`
- **Full verify**, last and once, after your own checks pass (49 minutes on this machine with 4 CPUs; the gate does not run it):
  `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpu2s08d-verify.log 2>&1 &`, then, repeated until it ends,
  `timeout 540 sh -c 'until tail -n 1 .tmp/timpu2s08d-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing meanwhile. Not again when that log ends with `exit 0` already and no file you own is newer.
  Only then write `Verify: exit 0` on a line of its own in the report. A failing test of this track: repair the code. One elsewhere: run its file alone; if it passes, run the whole again and name it under `Verify notes:`; if it fails alone, report `STATUS: BLOCKED`. Never a skip, a retry, a raised limit, a loosened test.
- Under `autobuild/` write only `autobuild/reports/TIMPU2S08D.md`. Decisions go at the very end of docs/DECISIONS.md (over 2 MB: never open it whole), one line each, starting `- TIMPU2S08D:`; one of them says that the open point of TIMPU2S08Ba is closed and names host.ts.
- Reviewer: do **not** run the full `pnpm verify`; after a change run this step's checks. This file guards the process that reads strangers' documents. Try from inside a child, by every path (link, real path, `..`, a neighbour with the same beginning, a scope's folder), to read what is not under `dependencies`; and look for a document format that no longer reads.

## Done when

- the tests above pass; `pnpm verify` exits 0 (the report has `Verify: exit 0`)
- the report has `Readable before:` and `Readable after:` (the own paths of both lists), `Failed before:` (the new cases against the old code), `Tests corrected:` and `Frozen: none`

## Out of scope

- The other limits the head comment of host.ts names (native code, sockets, memory), `doors.ts`, using the process in a running server.
