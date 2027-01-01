# TBLK3S06b · When what follows an operation leads to a page that is not there

## Outcome

`resolveConfig` takes out of a person's pages every action that leads to a page this person does not get (main, `closePages`). The action `runOperation` can lead to a page as well, by its `then`. When that page is not there for the person, only the `then` goes: the operation still runs, and the button stays.

## Read

- autobuild/SPEC.md Q60.40; docs/design/part-60.md section 4.4
- docs/contracts/configuration.md 5.6 (from "Last, when §5.9 has cleaned the pages") and 2.7; docs/HOWTO.md "How to change a frozen contract"
- packages/config/src/page-rest.ts, whole; where packages/config/src/resolve.ts calls `closePages` (two places: `resolveProposed` and `resolveConfig`)
- packages/config/test/resolve-emptied-pages.test.ts, whole (the cases, `closePages`, the slow model); packages/config/test/contract/resolve.test.ts "the action runOperation"; packages/blocks/test/page-rest.test.ts
- packages/runtime/src/render/reach.ts (`actionTargets`) and packages/config/src/format/refs.ts: they look inside `then` already

## Owns

- packages/config/src/page-rest.ts (and its words at the head); packages/config/test/resolve-emptied-pages.test.ts (cases and the model; nothing that is there asks less)
- docs/contracts/configuration.md 5.6, one sentence; tools/contract-frozen.json; docs/DECISIONS.md

## Do not change

- packages/config/src/resolve.ts beyond a comment, packages/config/test/contract/**, packages/blocks/**, packages/runtime/**. If one seems needed, that is a finding.

## Interfaces

**The rule.** For an action `runOperation` whose `then` is an `openPage`, `openDrawer` or `openModal` with a `pageId` that names no page that is left:
- the action is given without the member `then`, everything else of it as stored; `do`, `operation`, `args` and `ask` stay, and so does the event in `on`;
- its node stays, also a `button` that has only this `click`, with everything under it, and the page has lost no node by it;
- it is repeated with the rest of 5.6: a page that goes later takes the `then`s that lead to it too, and a node that goes anyway goes as today.
A `then` that is a `setVariable`, or that leads to a page that is left, stays as it is. What is stored is never changed, an untouched page and every untouched part of a changed one are the same objects, and each action is still read once, so the work stays linear. `closePages` keeps its signature. No exception for an operation nobody knows: its name is not read here.

**The clause.** In 5.6, after the sentence part that ends "…that loses its `click` so is removed with everything under it;", new words with this meaning: a `runOperation` action whose `then` names such a page loses only its `then`; the action, its event and its node stay. Then `pnpm contract:record`, its line at the end of docs/DECISIONS.md with clause "5.6, the `then` of a `runOperation` action (part 60)", the reason and `review: autobuild/reports/TBLK3S06b.review.md`.

## Done when

- resolve-emptied-pages.test.ts: each of the three ways in a `then`, on a button and on the `rowClick` of a list; the same with a page that is left, with a `setVariable`, without a `then`; two events of one node, one with a `then` that goes and one plain action that goes; a page whose only block is such a button stays with its menu entry and as home page; a chain: a page that goes only because of another takes the `then` that leads to it; every reason of "the page is not there by …" once; `closePages` alone: the same objects, nothing given changed, a long chain; the page that went is named nowhere in the answer (`forClerk` looks)
- the slow model knows the new shape (a button that runs an operation and then leads to a page), with a count that shows the stacks made are no idle ones; 400 runs as today
- each rule broken alone makes a case red: the `then` left in, the whole action taken, the button taken, the page counted as having lost a node
- the frozen tests and packages/blocks/test/page-rest.test.ts pass unchanged; `node tools/checks/frozen.mjs` passes
- `tblk3.sh whole TBLK3S06b` after the review; `static`, `tests` and `shell` exit 0

Biome refuses an object literal with a member `then`: the comment for it stands in packages/config/test/contract/resolve.test.ts.

NOT FROM BLOCKS: none: no screen.

**Existing code first** (builder rule 14): `closePages` and its tests; no search. The report says it in the line `Rule 14:`.

## Commands

`bash autobuild/steps/tblk3.sh static`: typecheck, lint and check, whole, at the same time (about four minutes, less when only few packages changed).
`bash autobuild/steps/tblk3.sh tests packages/config packages/api-contract packages/api-contract-admin packages/print packages/site packages/ui packages/blocks packages/blocks-staff packages/runtime packages/builder apps/admin apps/client apps/portal packages/server/test/procedures packages/server/test/permissions packages/server/test/crm-pages.test.ts`: every test of the packages in the browser that use this one, and the nearest of the server; the rest of packages/server and packages/server-admin is in the whole run.
`bash autobuild/steps/tblk3.sh shell`: the size of the first load.
**First load** (after the merge of main a41261b5da): main 327.81 kB, this branch 329.40 kB, limit 329.81 kB, which is never raised. 0.41 kB is left for all steps together. The browser resolves no configuration at the start, so page-rest.ts is not expected in it: say what you found.
While you build, run only this step's own test files (`pnpm test <file>`); before the report both commands above, one after the other, and every command under "Done when" once more. Give long calls `timeout: 600000`. `tests` takes longer than one call may: `bash autobuild/steps/tblk3.sh run tests 'bash autobuild/steps/tblk3.sh tests <the paths above>'`, given again until it shows `RUN-END`; the same for anything else that takes over nine minutes.
Never at the same time: `static`, `tests`, a browser suite, `pnpm bundle:report` and a kpi command; they share four CPUs, the test database, ports or `apps/client/dist`. PostgreSQL down: `pg_ctlcluster 16 main start`.
A script you write to check something ends within about a minute, unless a sound result needs longer (say why). Never raise a limit, and never skip, loosen, narrow or repeat less of a test or a check.
**Nobody in this step runs `pnpm verify`.** **This step carries the whole run of TBLK3S04, S06 and S06b**: after the review the orchestrator gives `tblk3.sh publish TBLK3S06b`, waits with `tblk3.sh await TBLK3S06b` and only then gives the gate, which asks for it, because packages/server and packages/server-admin read the configuration through this package, and their tests are two thirds of all.
A line the gate looks for in the report starts at the first column, without markup.

## For the reviewer

You did not see the work. You are also **the independent reviewer of the frozen contract**: your report lists by full path `docs/contracts/configuration.md`, and says whether the new sentence and the code say the same and that no other word of the clause changed. If you change it, run `pnpm contract:record` again and correct the hash in its line. Is there a document for which a person is still told of a page they do not get, or loses an operation, a button or a page because of this step? Does the slow model decide by itself, or does it copy the code? Changes of an earlier try of this review may be committed already: read `git log -p <the commit under review>..HEAD -- packages apps tools e2e docs` too.
You never run the whole verify and never wait for one. If you changed a file: this step's tests, then `tblk3.sh static` and `tblk3.sh tests` with the paths above, until they pass.
A fault that `main` has too goes into no file and no commit (the repository is public): name it in your last message to the orchestrator only.

## Out of scope

- Whether the button is drawn (TBLK3S06); a page that only `then` opens in the browser (reach.ts has it since TBLK3S02b); shared links, which leave the action out.
