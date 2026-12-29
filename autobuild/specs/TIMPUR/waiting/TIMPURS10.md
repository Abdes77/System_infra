**The orchestrator starts this step only after the coordinator's ruling on a line in `tools/checks/egress-allow.json`.** Builder: when docs/DECISIONS.md has no line that begins `- TIMPUR ruling:`, write `STATUS: BLOCKED` and `no ruling` into your report, change nothing else, and stop. Never write that line yourself.

# TIMPURS10 · The binding

## Outcome

`document-machines.ts` implements `Machines` with the vendor's package `@vercel/sandbox`, and a local server proves what goes over the wire, to one host only. (Q40.711)

## Read

- The ruling: `grep -n '^- TIMPUR ruling:' docs/DECISIONS.md`. It wins over this brief where they differ
- autobuild/SPEC.md: the table of the vendor, decisions 1, 2 and 4, Q40.704, Q40.711
- packages/server/src/adapters/{document-reader,hosting}.ts, autobuild/reports/TIMPURS06.md, TIMPURS07.md and TIMPURS07A.md, tools/checks/pins.mjs (`allowedMajor`), pnpm-workspace.yaml (`catalog`, `overrides`), .env.example (the lines `HOSTING_`)
- After installing: the package's own `dist/*.d.ts` and sources, as the last word on the facts below

## Owns

- packages/server/src/adapters/document-machines.ts, packages/server/test/adapters/document-machines.test.ts, test/adapters/machines/vendor-server.ts (new)
- pnpm-workspace.yaml (one line of the catalog), packages/server/package.json, pnpm-lock.yaml, tools/checks/pins.mjs (one line with step and licence), tools/checks/egress-allow.json (**one entry, for `packages/server/src/adapters/document-machines.ts`, with the ruling's words**), .env.example
- docs/DECISIONS.md (your lines)

## Do not change

- Not yours, whatever you find there: `packages/intake/**`, `docs/contracts/**`, `**/test/contract/**`, `apps/**`, `templates/**`, the designs, and everything under `autobuild/` but your report. No migration, online step, procedure, job, screen or feature key. `intake.documents` stays off, and nothing in a running server calls the runner.
- **Nothing is ever added to `tools/checks/script-sandbox.mjs`** or to `tools/checks/egress-allow.json`, except what this brief names. A check that refuses your code is right: change the code.
- A test, check or limit is never weakened, skipped, retried or special-cased to get a pass. An older case may change only where this brief names it; list each under `Tests corrected:` with the reason.
- No key, account, paid machine, deployment or live call; no test calls a vendor.
- The rules of `document-reader.ts`: a point where the vendor does not fit goes into the report. No app loads the binding, no missing setting stops an app from starting, and the settings are read when asked, never at load.

## Interfaces

- `machinesFromEnv(env = process.env): Machines | null` and `vercelMachines(settings & { baseUrl?, fetch? }): Machines` (the last two members for tests only). Settings: `DOCUMENT_READER_TOKEN`, `DOCUMENT_READER_TEAM_ID`, `DOCUMENT_READER_PROJECT_ID`, `DOCUMENT_READER_IMAGE` (must end with `@sha256:` and 64 hex digits).
- `null` ("not available") when one is missing or empty, when the image has no digest, when the token has three parts divided by dots, or when the project's id is one of the app's own: every variable whose name begins `HOSTING_PROJECT_ID` or `HOSTING_PORTAL_PROJECT_ID`. `documentReaderProblem(env)` says which, by the variable's name, never by its value.
- **Pinned as the repository does it**: `'@vercel/sandbox': 5.4.1` in `catalog:`, `catalog:` in package.json, the major in pins.mjs with a comment; `pnpm check:licences` over all it brings (its direct dependencies were Apache-2.0, MIT and ISC on 29 December 2026). Builder rule 14: no client of our own is written.
- **`make`**: `Sandbox.create` with token, team, project, `baseUrl: 'https://api.vercel.com'`, the image, a `fetch` of ours, and the request: `name`, `region`, `failoverRegions`, `networkPolicy: 'deny-all'`, `persistent: false`, `resources: { vcpus: 1 }`, `timeout`, `ports: []`. No source, env, tags, mounts, credentials or snapshot. Then everything goes through the one `sandbox.currentSession()`.
- **The facts** come raw from the host's answer to the creation, which our `fetch` keeps for this call; never from the package's getters, which put a default in the place of what is missing (`iad1`, `[]`).
  - from `session` (what runs): `region`, `networkPolicy` (its `mode`), `timeout`, `sourceSnapshotId`;
  - from `sandbox` (the record): `persistent`, `failoverRegions`, `currentSnapshotId`, `mounts`, and into `recorded` its own `region`, `networkPolicy` and `timeout`, which may be absent;
  - from the answer: `routes` (the number of ports).
  What is absent is `null`; only for `sourceSnapshotId`, `currentSnapshotId`, `mounts` and `routes` does an absent member of an otherwise whole answer mean "none".
- **The signal** of each call goes into the package's own `signal` option (it has one at every method used here), which also stops its retries.
- **That `fetch` also refuses** every address whose origin is not the given one, and every redirect.
- `start`: `session.runCommand` detached, with `stdin: true` for `input`; output by the command's `logs()`, `ended` by `wait()`. `putFile`: `session.writeFiles`. `openFile`: `session.readFile`, null for 404. `remove`: `Sandbox.get({ name, resume: false })` and `delete()`, or what of the package deletes by name without resuming; 404 is "not found".
- **Errors**: our own, with a fixed word and the HTTP status, nothing else: no message, `cause`, body, address or token of the package's `APIError`.

## Facts of `@vercel/sandbox` 5.4.1 (read as published, not run)

- Requests, each with `?teamId=` and `Authorization: Bearer`: create `POST /v3/sandboxes` (answer `{ sandbox, session, routes }`; `networkPolicy` is `{ mode: 'deny-all' }`; in `session` `region` and `timeout` are always there, in `sandbox` `persistent`); command `POST /v2/sandboxes/sessions/{id}/cmd` with `{ command, args, cwd, env, sudo, attachStdin, timeout }`; wait `GET .../cmd/{cmdId}?wait=true`; logs `GET .../cmd/{cmdId}/logs`, `application/x-ndjson`, lines `{"stream":"stdout","data":"text"}`; stdin `POST .../cmd/{cmdId}/stdin` `{ data (base64), offset, close }` in pieces of 512 KiB, the first without data to learn the offset; files `POST .../fs/write` (a gzipped tar, `x-cwd: /`, whole in memory first) and `POST .../fs/read` (404: none); get and delete `/v2/sandboxes/{name}?projectId=`.
- **Methods of `Sandbox`** (`runCommand`, `writeFiles`, `readFile`, `mkDir`, `snapshot`, `extendTimeout`, `updateNetworkPolicy`, ...) resume a stopped machine by themselves on 410 or 422 (`GET ...&resume=true`) and try again: never use one. The methods of `currentSession()` do not. Not used either: `getOrCreate`, `fork`, `stop`, `Symbol.asyncDispose`.
- **Every** request is tried three times on 429, 5xx and network errors (after 400 and 800 ms, or as `Retry-After` says), creating, starting and uploading included, until its `signal` is aborted: hence the name of ours, the entry's `begun`, and the signals of the interface.
- With all three credentials missing it looks for others (`VERCEL_OIDC_TOKEN`, `VERCEL_TOKEN`, a CLI login). With the vendor's own address a token of three parts with `owner_id` in it is taken for an OIDC token, and team and token are replaced; with another address that step is left out. `VERCEL_SANDBOX_API_URL` counts when `baseUrl` is not given.
- `fetch` in the parameters is used for every request; the package hands it a `dispatcher` of its own `undici` 8. Node's built-in `fetch` may not take that: find out, and leave the member out if so.

## Tests

`wire:` at least 24 against `vendor-server.ts` (a local HTTP server that speaks the requests above and keeps them), none to a vendor:
- the body of the creation is exactly Q40.704 (every key; no other); the paths and the order of a whole job in both ways through `outsideReader`, one document read by the entry of the image folder behind the server;
- each fact absent, wrong, right, each from its own object; `sandbox` and `session` that disagree on region, policy and time limit: refused, 0 requests with the file; an answer without `region` is refused (so the default getters are not used);
- `kill` in the middle of an upload that the server answers with 500, in both ways: no request after it but the deletion;
- 410 and 422 while the file is sent, while it is read and at the start: no `resume`, no second session, no second upload; 404 for a file and for a deletion; 500 three times; a creation whose answer is lost: deleted by name;
- **no other host**: with `VERCEL_SANDBOX_API_URL`, `VERCEL_OIDC_TOKEN`, `VERCEL_TOKEN`, `VERCEL_TEAM_ID`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID` and `DEBUG_FETCH` set to lead elsewhere, a second local server gets 0 requests and the given token is the one sent; the same with the **vendor's own address and a `fetch` of the test** that answers itself; a redirect is not followed;
- settings: each missing, a token of three parts, the app's own projects with every suffix, an image without a digest;
- errors, their stacks and causes, and the console hold no token, body or answer (markers); loading the file reads no variable and calls nothing.

- **Slow machines.** A test that starts processes gets a limit of its own (70 s, as `SPAWN_TIMEOUT` in packages/intake-docs/test/host.test.ts) and reads with `limits: PATIENT` (test/attacks.ts: 60 s for both clocks), unless the clock itself is what it tests. At most **4 real readers at once** in a file; whatever needs more uses made programs.
## Working on this machine

- **A session may be cut off about every hour.** Begin with `git status --short`: what an earlier one left under "Owns" is yours, go on from it. Write each file as soon as it is thought through; keep nothing finished only in your head.
- `pg_ctlcluster 16 main start && pnpm db:setup` before any test. Run narrow checks at the same time in one call (`a & b & wait`, each with its own log and exit code) when they share no database or port: lint and check together, then typecheck, then the test files; files that start reading processes one after another, because each already uses the 4 CPUs.
- This step's checks (never edit autobuild/plan.json): `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPURS10').checks)console.log(c.cmd||c)"`
- **The full verify comes last and once**, after the narrow checks pass: `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpurs10-verify.log 2>&1 &`, then repeat `timeout 540 sh -c 'until tail -n 1 .tmp/timpurs10-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing meanwhile. Only when the log ends with `exit 0` the report gets the line `Verify: exit 0`. A failing test of this track: repair the code and run it whole again. One elsewhere: run it alone; when it passes, run the whole again and name it under `Verify notes:`; when it fails alone, report `STATUS: BLOCKED`.
- Under `autobuild/` write only `autobuild/reports/TIMPURS10.md`. Decisions, also every place where you leave this brief, go at the very end of docs/DECISIONS.md (over 2 MB: never open it whole), under `## Final build, track TIMPUR`, one line each, starting `- TIMPURS10:`.
- A test with a time limit that fails is run once more alone: if it passes, its figure goes under `Time notes:`; if it fails alone, the code is too slow. The limit is never raised.
- **Time budget:** the whole track may add 120 s to `pnpm verify`, this step 3 s: the wall time of its new test files run alone (of an older file that grew, the difference). Where the start of a process is not what is tested, one process serves many jobs (packages/intake-docs/test/kept-runner.ts). The figure goes under `Seconds added:`. Where a target of this brief does not fit into it the target wins, and the report says so.
- Stop every process you started, by its own id. Reviewer: do **not** run the full `pnpm verify`; after a change run this step's checks.

## Done when

- `wire:` passes with the count above; 0 requests to any host but the local ones
- egress-allow.json has exactly one new entry, with the ruling's words; script-sandbox.mjs is unchanged
- `pnpm check:licences`, typecheck, lint and check pass; `Verify: exit 0` after a full verify
- `.env.example` names the four settings, empty, with what they are and that nothing uses them yet
- the report has `Interface:`, `Ruling:` (quoted), `Licences:`, `Wire:` (the creation's body) and `For the live trial:` (what only the host can show)

## Out of scope

- Any real call, account or token; pushing the image; the trial (TIMPURS11, TIMPURS11A).
