# TPO12: what every step shares

Track TPO12 builds `packages/posts-wire-google` (`@erp/posts-wire-google`): pure functions that turn a post into requests to Google Business Profile and read the answers. It opens no connection and holds no token. Nobody uses the package yet.

**This file replaces three things said elsewhere:** builder rule 7 and reviewer rule 4 of `autobuild/RULES.md`, and the sentence of your prompt about keeping `pnpm verify` passing. Who runs the full verify stands in section 4.

**Which text wins:** the types of `packages/posts/src/wire.ts` (track TPO9; nothing in `packages/posts` is changed but by TPO12S01b, by TPO12S02c and by merges of TPO9, the last one TPO9S09c, `ec29d6a12`); then `docs/research/posting-google.md`; then your brief; then this file; then `autobuild/SPEC.md` (its step outline is replaced by `plan.json`). Name each real conflict under `Deviations:`.

## 1. Rules

- **The package.** `src` is pure: no `node:` module, connection, clock, chance, process, locale or changing module state; `Date` stands in `src/time.ts` alone. Imports: relative ones with `.ts`; from `@erp/posts` types, and the values `NO_ACCOUNT_FACTS` and `normalText`. Erasable TypeScript only (plain `node` runs it). Held by `test/pure.test.ts`.
- **What a reader believes.** `errorOf` is asked first. Only statuses, states and codes that are named are believed, and of all statuses 200 alone is a success. No id, half a body, another 2xx, a 5xx, 408 or 3xx: `unclear`. A reader never throws; unknown members are ignored. A builder throws a `TypeError` for an input no caller may give.
- **Nothing of Google's or the customer's words** goes into an error, a code or a thrown text: no message, address, page token, text, id. Codes come from the closed list `CODES` of `src/errors.ts`, `^[a-z][a-z0-9_]{0,39}$`; a `TypeError` has fixed words.
- **Ids.** `Id` is `^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$` (so neither `-`, Google's sign for "all", nor `..`, `%`, `:`). An account is `accounts/<Id>` (`parentExternalId`), a place `locations/<Id>` (`externalId`, never with the account in front: one place can be reached through two accounts), a post `accounts/<Id>/locations/<Id>/localPosts/<Id>` (Google's `name`).
- **Every address of a post** is built from the channel's own `parentExternalId` and `externalId`, and the last part of the post's id. A post of another place, or a missing parent: `TypeError`. In an answer or a list, a post of another place is `unclear`. The account in Google's `name` may differ (a place can move); the place may not.
- The words `company`, `contact`, `deal` stand in no identifier and no string of `src` (`no-crm-code`); comments may have them.
- Every test file begins with `// @vitest-environment node`. No test over 5 s, none reads `autobuild/` or `docs/`, no skip, no retry.
- `packages/posts/test/walk/google.ts` is a walk through the types, **not a pattern**: it drops the second page of accounts, a place without a readable name and the hours of a `schedule`, takes posts of other places, makes a whole list unreadable for one post that is `SCHEDULED` or without a state, and reads a missing `summary` as null.
- **A wire is made of plain objects**: `google` is an object literal whose members are plain functions that never use `this`; no class, no `#private` member, no `Proxy`. The cases of `@erp/posts/stand-in/contract` make a new object from the wire to watch its readers, and private members would fail there.
- `docs/DECISIONS.md` (2 MB: `tail -n 20`, never open it whole): lines only at its very end, each beginning `- TPO12S<nn>: `, at least one per step.
- No screen, migration, feature key or procedure in this track. Where your brief asks for no search, the report says `Rule 14: nothing generic in this step`.

**Network.** Google's documentation opens from this container since 24 December 2026: `developers.google.com`, `support.google.com`, `docs.cloud.google.com`, `google.aip.dev`. Only documentation is read, and only by TPO12S01, by TPO12S06a for the facts its brief names, and by a reviewer who checks a fact (`node autobuild/steps/tpo12-checks.mjs page <address>`). Never call an interface of Google (`*.googleapis.com`), make an account or use a credential.

## 2. Files

    src/index.ts        exports exactly `google`, a `PostWire` (from TPO12S05 on; `export {}` before)
    src/constants.ts    the three hosts            src/json.ts time.ts read.ts request.ts    TPO12S02        src/errors.ts    TPO12S02b
    src/accounts.ts account-of.ts post.ts   TPO12S03       src/look.ts change.ts   TPO12S05
    test/recorded/<key>/{request,answer*,error*}.json      one folder for each of the 11 keys
    test/pretended/google.ts    TPO12S06a      test/pretended/caller.ts    TPO12S06a2

The keys: `accounts`, `places`, `place`, `post.standard`, `post.call`, `post.offer`, `post.event`, `look.one`, `look.list`, `edit`, `remove`.

## 3. Recorded answers (the KPI TPO12-K1)

A step that builds a request adds, in `test/recorded/requests.ts`, `{ build, read, needs, emptyIs?, emptyOnly? }`, takes the key out of `test/recorded/open.json`, and writes the files of `test/recorded/<key>/`:

- `request.json`: `{ "page", "read", "confirmed", "note", "request": { "method", "host", "path", "query", "headers", "body" } }`; `headers` holds every header but `authorization`, for the run compares them exactly and looks for the token itself: `x-goog-api-format-version` always, `content-type` with a body.
- `answer.json` (the ordinary good answer), `answer-<case>.json`: `{ "page", "read", "confirmed", "note", "answer": { "status", "headers", "body" or "text" }, "value" }`; `value` is what the reader returns as `value`.
- `error-<case>.json`: the same with `"error"`, the `WireError` expected. At least one a key.

Where `page`, `read` and `confirmed` come from, all in `docs/research/posting-google.md`; false needs a `note`:

- `request.json`, `answer.json`: the key's section. **`place` has none until TPO12S06a writes it**: until then page and day come from the brief of TPO12S03, and its `request.json` and `answer.json` are `false`. `error-<case>.json`: **the row of that answer in `## Errors`, never the key's section**; an answer without a row is `false`.
- `answer-<case>.json` is a variant we made up: always `false`, with a note that says what is made up. The run refuses `true` there.
- Mode `step` of the check script compares them (the tests of the package may not read `docs/`). `request.json` and `answer.json` say exactly what the key's section says, page, day and `confirmed`, so a `false` beside a section that says yes fails too; without a section they are `false`. An `error-<case>.json` fails with a `true` that its row does not have, or with another page.

Ids and texts are invented. **Write the file from the research page first, see the test fail, then write the code.** The run (`test/recorded/run.ts`) besides tries every good answer with unknown members, `answer.json` without each member of `needs`, and the broken answers of section 1. Every good answer has the status 200, every code stands in `CODES`, and a body is written as `JSON.stringify` writes it. `emptyIs` is what the body `{}` is read as, for two keys: `remove`, where Google documents it, and `places`, an account without any. It counts when the member is there (`Object.hasOwn`), for at `remove` its value is null; without it `{}` must be `unclear`. `emptyOnly: true`, for `remove` alone, says that only the empty object is the good answer: there the same answer with unknown members must be `unclear`. **The run cannot see a builder that writes the recorded address as a fixed text**: your own test asks each builder with an account, a place and a post that are not those of the recorded files. **After TPO12S02 only TPO12S02c, TPO12S06a and TPO12S06b may change the run** (`run.ts`, `run.test.ts`, `keys.ts`, `recorded.test.ts`), and only to make it stricter.

## 4. The gate, and the full verify

The gate runs, in this order: `node autobuild/steps/tpo12-checks.mjs verified <the step before yours in plan.json>`; `node autobuild/steps/tpo12-checks.mjs step <your step>` (your test files with their least number of tests and the names your brief puts in square brackets, all of the package's in 30 s, `open.json`, the marks of the recorded files, your line in `docs/DECISIONS.md`); `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. Run all but the first before you report. While working: `pnpm test packages/posts-wire-google`; `pnpm exec biome check --write packages/posts-wire-google`.

**Every step gets a full `pnpm verify` with exit 0, and the session runs it, not you**: on the step's build commit, in a clean worktree, while the review runs. It writes `autobuild/reports/<step>.verify.md`, which no builder and no reviewer writes or changes; that of TPO12S08 is written by the check script (below), never by hand. One block a run, the newest last:

    Commit: <the commit it ran on>
    Start: <UTC>
    End: <UTC>
    Verify: exit <n>
    Red: <file>, "<test>"          one line for each red test, if any

`verified <step>` believes the last block alone: `Verify: exit 0`, on the build commit of the step (`<step>: <title>`) or, after a repair, on a later commit of this branch that holds it; then the red run of the build commit stands above it. A red run stops the line until its cause is repaired, or, for a test that is not ours, until a new run is clean. A mistake of yours in it comes back to you: repair the code; never loosen a test, raise a limit, skip or retry. A review's changes are covered by the run of the next step.

**TPO12S08 alone also runs it itself**, last, when its work is complete, through the mode `run`: it starts `pnpm verify` and writes the block in `autobuild/reports/TPO12S08.verify.md` when it has ended, with one line more, `Tree: <hash>`: everything outside `autobuild/` as it was at the start. Its `Commit:` is the one the work stands on, for the work itself is not committed yet. `verified TPO12S08` believes the last block only when that hash is still the one of the working tree, or, once the build commit exists, of that commit: a file changed after the run needs a new run. About 42 minutes measured; five waits of 580 s are normal; a hang is a log that has not grown for 10 minutes; run nothing beside it, and change no file but the report afterwards:

    pg_ctlcluster 16 main start; mkdir -p .tmp; rm -f .tmp/tpo12-verify.log
    nohup node autobuild/steps/tpo12-checks.mjs run TPO12S08 >/dev/null 2>&1 &
    timeout 580 sh -c 'until grep -q "^TPO12-EXIT" .tmp/tpo12-verify.log; do sleep 5; done'; tail -n 5 .tmp/tpo12-verify.log    # repeat until it prints TPO12-EXIT

Red by this track: repair the code, run again. Only tests **outside** the track red: run each alone, then the full verify once more; still red: `STATUS: BLOCKED`, with both runs under `Finding for the keeper:`. A reviewer of TPO12S08 who changes code says so: the session's run at the closing covers it.

## 5. Reviewers

You did not see the work: judge the diff, not the builder's reasons.

1. Run the step's gate commands. **No full `pnpm verify`**: the session runs one on the build commit while you review, so the machine is busy; a test that fails on time alone is run again by itself before you call it a finding.
2. **Try to break the tests.** Change the code in at least five places where a mistake would hurt (a class of an error, a member that must be there, a state, a comparison of ids), one after the other, see a test fail each time, restore the file (`git diff` proves it). A change no test notices is a finding: add the test.
3. Follow each new operation to its callers: the member of `PostWire`, `test/recorded/requests.ts`, `accountOf`, the live tool once it exists.
4. Compare each recorded file with its section or its row in `## Errors`: shape, page, day, `confirmed`. A `confirmed: true` for something no page showed is a MUST.
5. Look for a second copy of something the package or `@erp/posts` already has.
6. The report lists what you ran, which places you changed and which test failed for each, and which files you read.
