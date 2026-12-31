# TIMPVWS06a · Screen: connect a platform (needs TIMPSC in `main`)

## Outcome

Who starts a new import chooses between files and a connected platform, connects the platform with a token or by signing in there, and has an import made from it. Who may not use connections is told so, and whom to ask.

## Read

- autobuild/SPEC.md: Q40.347, "Screens", "Decisions taken by default"
- `autobuild/RULES.md` rules 16 and 17; docs/REQUIREMENTS.md sections 4.2 and 23; the look of autobuild/designs/vanyre/BRIEF.md (boards 13, 21 v2, 25, 28)
- TIMPSC as it is in `main`: autobuild/specs/TIMPSC/SPEC.md sections 3, 4 and 6 (page, frame, steps, texts, first load) and what its archive under autobuild/archive/TIMPSC/ says of words and pictures (`steps/_common.md`). **The merged code is right where a name here differs**
- apps/client/src/views/settings/data-imports/{List,Options,Frame}.tsx, steps.ts, refusals.ts, queries.ts; views/settings/connections.tsx (`secretsForCreate`, its form), oauth-accounts.tsx (`ConnectButton`, `AccountState`, `useOAuthReturn`), parts/**
- packages/api-contract/src/contract/connections.ts and contract/intake/sources.ts; packages/server/src/connectors/types/*.ts of the eight sources' connectors: which take a pasted token, which are signed in to; connectors/oauth/callback.ts line 66 (the browser always comes back to `/settings/connections`)
- For the help texts: docs/design/part-40-vendors/{pipedrive,monday-com,notion,airtable}.md, the parts on sign-in; docs/HUMAN_TODO.md, the lines of TIMPV1, TIMPVD, TIMPVN, TIMPVA

## Owns

- `data-imports/source/Connect.tsx` with what it needs beside it (new); lines in `List.tsx` or `Options.tsx` (the choice), `refusals.ts`; `connections.tsx` and `oauth-accounts.tsx`: exports, and the way back (below)
- `connectors.importHelp.<connector>` and `dataImports.source` in the catalog; `apps/client/test/data-imports-connect.test.tsx` (new), `data-imports-fakes.ts`; e2e/pictures/timpvw.shots.ts (new; pattern: timpsc.shots.ts); tools/e2e/reset.mjs: the keys of Pipedrive for `gallery`

## Do not change

The server and the contract, the sign-in and its callback above all: what is missing there ends the step with `STATUS: BLOCKED`. `Frame.tsx`, `steps.ts` and `active-run.ts` (S06b). What `/settings/connections` does today.

## Interfaces

- **The choice** "Files" or "A connected platform" stands in "Start a new import" only when `intake.sources.list` answers a platform; otherwise the dialog is TIMPSC's as it was. Without `config.edit.workflows` (`me.grants`) the platform is shown, not offered, with one sentence whom to ask; `sources.list` is then the only call.
- **The platform**: one of `sources.list` by its name in the catalog; then one of the person's workspace's connections of its connectors (`connections.list`, active ones), or a new one.
- **By token** (the connector has secrets and no sign-in): the field is `type="password"`, without the browser's own filling in, and keeps its value in the state of the open form only. Beside it the help of the vendor: where the token is found there, that it can also write, and that this app only reads. Then `connections.create`, `connections.test`; a refused token says so at the field and lets the person give another (`connections.update`), without a second connection.
- **By sign-in**: `connections.create`, then the button of `oauth-accounts.tsx` (exported, not copied). "Sign in again" for a connection whose status says that the vendor refused.
- **The way back.** The browser returns to `/settings/connections`. Before it leaves, the page puts `{ source, connectionId, projectId?, at }` into `sessionStorage`: ids only, never a name or a token. The page of connections shows "Go on with your import" when the sign-in just finished is that connection and `at` is under 30 minutes old; the link opens the import, or "Start a new import" at this platform. Used, too old, another user or signed out: it is removed. A failed sign-in keeps its own message there, with the same link.
- **Then** name and options as TIMPSC asks them, and `intake.sources.create`; the page opens the new import at its first step. Each refusal has its text (`connection_unusable`, `unknown_source`, `too_many_projects` as TIMPSC shows it).
- **Rules of the page** (TIMPSC's, they hold here): loading, empty, error with "Try again", no permission; from 360 points wide; keyboard and screen reader; `start/end`; colours from tokens; texts in `packages/i18n/locales/en.json` and `pnpm i18n:test-language`; a write after a wait through `ownWork()`; an answer for another user shows and keeps nothing; the two shared query keys and no others for the same answers; only the frame's `useActiveRun` follows a run. Names from the platform are drawn as text, never as markup or a link, and go into no address, log or stored browser data. A code is a text of ours, an unknown one the general one.
- **Late code**: nothing new reaches the first load. `pnpm bundle:report` before and after: the shell grows by at most 0.3 kB and stays under its limit (`First load:` in the report); this step's chunk is at most 20 kB gzip.
- **Blocks first**: no block can read a module's data or run its operation until TBLK2, 3, 5 and 6 are in `main`. Look first: with them there, build it as a configured page and say so. Else the report has `NOT FROM BLOCKS: <screen>: <reason>, later TBLK12` for each screen, and its line in `blocks-first-allow.json` when that file is there. No new part of `@erp/ui`.

## Working on this machine

- 4 processors, 15 GB, one PostgreSQL for all worktrees (`pg_ctlcluster 16 main start` first). **Tests run only through the gate**, which waits until no other test run
  is at work: `node autobuild/steps/timpvw-gate.mjs tests [--slow] <files or folders, comma between> 1`; other commands that test: `node autobuild/steps/timpvw-gate.mjs locked <command>`. When it says that nothing was run,
  start it again. Never `pnpm test` by hand, never `--project`. No foreground command over ten minutes: start it detached and read its log. A script you write to measure ends within about a minute.
- Format with `pnpm exec biome check --write <paths>`. `node autobuild/steps/timpvw-gate.mjs static` runs typecheck, lint and check. **While a whole run is at work** (`/tmp/timpvw-<group>-verify.log` without a last line `exit <n>`) no tests, typecheck, lint or `static` beside it: its time tests go red.
- **No whole run.** Neither builder nor reviewer starts `pnpm verify`: the track session does, on the commit that holds this step with TIMPVWS06, TIMPVWS06b, TIMPVWS06c.
- Lines for `docs/DECISIONS.md` go into a section of their own, "## Final build, track TIMPVW", before the last section of the file, never at its end; each line begins with the step's id.
- A test that changes something process-wide (environment, a registry, module mocks) undoes it at its end. Never touch `tools/test/count-baseline.json`. Never weaken a test or a check.
- Only the fakes: no live account, no real address, no secret. The repository is public: comments and reports describe no attack step by step.
- The report `autobuild/reports/TIMPVWS06a.md` has `Rule 14:` (what of this repository was looked for and used), `Deviations:` and `Skipped:` ("none" is an answer).
- **Reviewer:** for each refusal take its check out once, see its test fail, put it back. After a change: the tests of "Done when" and `static`; the review names every file changed.

## Done when

- `data-imports-connect.test.tsx` passes with `kinds:` (with and without a platform switched on), `token:` (help shown, refused, given again), `sign in:` (code flow, a connection there already, a refusal of the start), `coming back:` (a new import, one that exists, too old), `again:`, `no right:`, `secret:` (the token is in no query, mutation cache, storage, address or console after sending, closing and failing), `other user:` (a late answer after another sign-in)
- Each connector with a pasted token has its help text in both locales, true to the vendor note; TIMPSC's tests and those of the two pages pass, changed only where this brief changes the page
- `node autobuild/steps/timpvw-gate.mjs locked pnpm test:pictures timpvw` passes; builder and reviewer looked at each picture beside its board (`Pictures:`)
- `static` exits 0; the report has `NOT FROM BLOCKS:` and `First load:`

## Out of scope

Choosing what to import, starting, progress (S06b); the browser walk (S06c); removing connections.

## Note for the reviewer

Independent, as every change after S07. Look for the token in anything that outlives the form, and for a way to be led to an address that is not the vendor's or not ours.

## Order 507 (holds for every screen of a platform)

- Uploading the customer's own export is the first way offered, always; a platform comes after it.
- A way in by a pasted token has its own feature key, off. No screen offers it where the vendor's terms forbid it or are unclear (`docs/HUMAN_TODO.md`, 12.TIMP-1, and the vendor notes): not even with the key on. Which entries may be offered is one list in the code, by connector, each with the terms it rests on; an entry that is not in it is shown nowhere. Tests hand in a list of their own; the browser walk uses a connection that is there already.
