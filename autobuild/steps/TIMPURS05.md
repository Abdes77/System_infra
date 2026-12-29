# TIMPURS05 · The image folder

## Outcome

One script writes the folder the reader's image is made of: our entry, the packages it needs, a fixed base, nothing else of ours. The entry runs from that folder alone, and the command that starts it is a constant that a test holds against the folder. (Q40.709)

## Read

- autobuild/SPEC.md Q40.709, decision 7, the table's rows on arguments and images
- packages/intake-docs/src/process/host.ts (`readablePaths`, `findPackage`, `isShared`), src/process/{flags,entry}.ts, packages/intake-docs/package.json
- packages/intake-docs/test/host.test.ts (the cases of `readablePaths` and of the exports), test/packages.test.ts, test/machine-runner.ts

## Owns

- packages/intake-docs/tools/make-image.mjs (new), packages/intake-docs/src/process/{reads,machine,machine-reads}.ts (new), src/process/host.ts (`readablePaths` moves to reads.ts and is exported again from here), src/process/place.ts (new) and the one line of src/process/parent.ts that names the entry, packages/intake-docs/package.json (one export)
- packages/intake-docs/test/image.test.ts (new); test/host.test.ts (the list of exports: one line more), test/imports.test.ts (only if reads.ts needs naming)
- docs/DECISIONS.md (your lines)

## Do not change

- Not yours, whatever you find there: `packages/intake/**`, `docs/contracts/**`, `**/test/contract/**`, `apps/**`, `templates/**`, the designs, and everything under `autobuild/` but your report. No migration, online step, procedure, job, screen or feature key. `intake.documents` stays off, and nothing in a running server calls the runner.
- **Nothing is ever added to `tools/checks/script-sandbox.mjs`** or to `tools/checks/egress-allow.json`, except what this brief names. A check that refuses your code is right: change the code.
- A test, check or limit is never weakened, skipped, retried or special-cased to get a pass. An older case may change only where this brief names it; list each under `Tests corrected:` with the reason.
- No key, account, paid machine, deployment or live call; no test calls a vendor.
- No registry, account or push; no image is built here (this machine has no Docker daemon). The folder is made and run as files.

## Interfaces

- **`node packages/intake-docs/tools/make-image.mjs <folder>`**, and `makeImage(folder): { files: number; bytes: number }` for tests. The folder must be absent or empty, else it stops; it never deletes. Linux on x64 with glibc only, else it stops and says so (the native part of the canvas is that of the machine it runs on). It uses the network for nothing. It prints the number of files and the size, uncompressed.
- **What it writes:**
  - `Dockerfile`: `FROM --platform=linux/amd64 node:22.24.0-bookworm-slim@sha256:c88745c2d38bc82ba20d2bdfdb18423b1d2b8968dbcfc6dbae140044ed14b31e` (the digest Docker Hub gave for this tag on 29 December 2026), `COPY reader /reader`, the folders `/job` and `/answers` made empty and open to write for every user (the host starts commands as a user of its own choice), `WORKDIR /reader`, `USER node`. No `ENTRYPOINT` or `CMD`: the host does not run them. No `RUN` that fetches.
  - `reader/src/**` without `src/testing`; `reader/package.json` made anew with name, version, `type`, `dependencies` only (no scripts, no development packages, so no name of a workspace package);
  - `reader/node_modules`: the packages `readablePaths` names, in the layout pnpm uses (`.pnpm/<package>@<version>/node_modules/...` with relative links), so that two versions of one package stay apart and the same rule reads the new folder. Of the canvas's native parts only `linux-x64-gnu`, not `musl`. (`pnpm deploy --legacy` was tried and does not fit: it resolves the development packages again from the registry and leaves the lockfile aside.) Real files, no link that leaves the folder, modes 644 and 755, a fixed order.
- **`reads.ts`**: `readablePaths(own)` unchanged. **`machine-reads.ts`**: the generated constant, the sorted paths for the root `/reader`; made by the script with `--write-reads`, never by hand, with that said in its first line.
- **`machine.ts`**, the new export `./machine` of the package (free of the canvas and of `node:child_process`; the server loads it):

```ts
export const MACHINE = { root: '/reader', node: '/usr/local/bin/node', job: '/job/in', answers: '/answers' } as const;
export { ENTRY } from './place.ts'; // new URL('./entry.ts', import.meta.url), the very one parent.ts hands to a runner
export function machineCommand(way: Way): { cmd: string; args: string[] };
export { LineDecoder } from './lines.ts'; export { MAX_ANSWER } from './protocol.ts'; export type { Way } from './flags.ts';
```

- **The command** is `/bin/sh` with the arguments `-c`, one constant text, `reader`, then `node`, the flags of `entryFlags` (heap 384 MB), `/reader/src/process/entry.ts` and the way with its paths. The text for `files` is `exec env -i "$@" </dev/null >/dev/null 2>&1`, for `stream` `exec env -i "$@" 2>/dev/null`. So the environment is empty whatever the host puts there, nothing a crash prints is kept by the host (decision 7), and the exit code is Node's own (tried: 134 when the heap is full and for `abort`). Nothing of a job is in it: the function takes only the way.

## Tests

The test takes the script by `import` with the line `// @ts-expect-error plain Node script without declarations` above it, as packages/server/test/settings-module/docs.test.ts does.

`image:` at least 15, one folder made once for the file under `tmpdir()` and removed at the end:
- the list of what may be in it, by pattern, checked for every file and link: anything else fails, and a file added on purpose (`.env`, `x.test.ts`, `src/testing/a.ts`, a package not needed, `.npmrc`, a key file) is found by the same function;
- a search through all text of ours in it for `.env` files, private keys, tokens (reuse a pattern list of the repository if there is one), `@erp/` as a package, `test/`; no link leaves the folder. In files of `src/` comments are taken out before the search, and one line is allowed: the erased type line of table.ts, by the rule `TABLE_TYPES` of test/imports.test.ts (`import type`/`export type { ... } from '@erp/intake';`, gone when Node runs the file). Everything else is a hit; prove it with a plain import of `@erp/intake` and with a key in a string;
- the committed `machine-reads.ts` equals what the rule gives for the folder, with a message that names the command to run;
- `ENTRY` is what `parent.ts` hands to a runner (a made runner looks at it), and is not a second constant;
- `machineCommand` for both ways: the exact list of flags, and that it is the same twice;
- **the entry runs from that folder alone**: started from a copy outside the repository with the machine's own arguments (root, job and answer paths replaced by the test's), in both ways, for one document of each format, a scan drawn with `drawCuts`, and a PDF with standard fonts: same results as `nodeRunner`. The process may read nothing of the repository (its flags prove it);
- `env` and standard error: with `SECRET=marker` in the environment of the shell the entry sees an empty one; a heap overflow gives exit code 134 and no byte on any output;
- the `Dockerfile` has the digest, no `ENV`, `ARG`, `ADD`, secret or `RUN` with an address in it;
- a line `KIMP64: <files> files, <MB> MB, 0 outside the list` is printed.

- **Slow machines.** A test that starts processes gets a limit of its own (70 s, as `SPAWN_TIMEOUT` in packages/intake-docs/test/host.test.ts) and reads with `limits: PATIENT` (test/attacks.ts: 60 s for both clocks), unless the clock itself is what it tests. At most **4 real readers at once** in a file; whatever needs more uses made programs.
## Working on this machine

- **A session may be cut off about every hour.** Begin with `git status --short`: what an earlier one left under "Owns" is yours, go on from it. Write each file as soon as it is thought through; keep nothing finished only in your head.
- `pg_ctlcluster 16 main start && pnpm db:setup` before any test. Run narrow checks at the same time in one call (`a & b & wait`, each with its own log and exit code) when they share no database or port: lint and check together, then typecheck, then the test files; files that start reading processes one after another, because each already uses the 4 CPUs.
- This step's checks (never edit autobuild/plan.json): `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPURS05').checks)console.log(c.cmd||c)"`
- **The full verify comes last and once**, after the narrow checks pass: `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpurs05-verify.log 2>&1 &`, then repeat `timeout 540 sh -c 'until tail -n 1 .tmp/timpurs05-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing meanwhile. Only when the log ends with `exit 0` the report gets the line `Verify: exit 0`. A failing test of this track: repair the code and run it whole again. One elsewhere: run it alone; when it passes, run the whole again and name it under `Verify notes:`; when it fails alone, report `STATUS: BLOCKED`.
- Under `autobuild/` write only `autobuild/reports/TIMPURS05.md`. Decisions, also every place where you leave this brief, go at the very end of docs/DECISIONS.md (over 2 MB: never open it whole), under `## Final build, track TIMPUR`, one line each, starting `- TIMPURS05:`.
- A test with a time limit that fails is run once more alone: if it passes, its figure goes under `Time notes:`; if it fails alone, the code is too slow. The limit is never raised.
- **Time budget:** the whole track may add 120 s to `pnpm verify`, this step 5 s: the wall time of its new test files run alone (of an older file that grew, the difference). Where the start of a process is not what is tested, one process serves many jobs (packages/intake-docs/test/kept-runner.ts). The figure goes under `Seconds added:`. Where a target of this brief does not fit into it the target wins, and the report says so.
- Stop every process you started, by its own id. Reviewer: do **not** run the full `pnpm verify`; after a change run this step's checks.
- `Existing code:` in the report (rule 14): for each general piece, what the repository, the installed packages and npm already have, and why it was taken or not.

## Done when

- `image:` passes with the count above; host.test.ts passes with only the new export added to its exact list
- 0 files outside the list; the size is printed and in the report
- `@erp/intake-docs/machine` loads while the canvas and `node:child_process` cannot be loaded (a case)
- typecheck, lint and check pass; `Verify: exit 0` after a full verify
- the report has `KIMP64:`, `Interface:`, `Existing code:` and `When a package changes:` (the command that makes machine-reads.ts anew)

## Out of scope

- Building or pushing the image, the registry, the server's side.
