# TBLK4S07 · A company's own version of a page

## Outcome

A company, or the template it runs on, can put its own page in the place of a shipped one, at the same address and behind the same door. Whoever may change settings always sees that it was changed and can always open the original. This step decides who sees which page; it is read again on Fable (TBLK4S12b).

## Read

- autobuild/SPEC.md Q60.65; docs/design/part-60.md 4.7 and section 5 (the rows "a company's own version …" and "*Make it ours* …"); docs/design/part-60-review.md M2, M3
- packages/runtime/src/standard/** and test/standard/** (TBLK4S06); packages/runtime/src/render/{context,reach,location,PageView}.ts(x)
- apps/client/src/{screens.tsx,gate.ts}; packages/config/src/resolve.ts lines 730 to 800 (which pages a person's configuration holds); docs/contracts/configuration.md 1.4

## Owns

- packages/runtime/src/standard/**, packages/runtime/test/standard/**; texts in `modules`, part `page`; docs/DECISIONS.md

## Do not change

- packages/runtime/src/render/reach.ts and every page of today; docs/contracts/**, packages/*/test/contract/**; autobuild/steps/tblk4*

## Interfaces

**Which page.** In the configuration resolved for this person: the page with key `x_std_<name>`, else `std_<name>`, else the shipped one. `x_…` keys belong to the company, others to a template or pack (contract 1.4). Only `config.pages` is asked, never the personal layer beside it. A page the resolver left out for this person (its roles, a hidden field) is not there: they get the next one. `?standard=1` gives the shipped page in every case; opening a drawer keeps it in the address.

**The door.** Nothing here opens or shuts a page: the route's own rule (`gateOf`, the entry's feature and right) has let the person in before `StandardPage` is drawn, in all three cases, and the procedures decide about data. No member of the page, of its key or of the address is read as a right.

**Around it, outside the page,** so that no configuration can take it away, cover it or word it:
- above a company's or template's version, for a person whose `me` has the grant `customize`: "Changed by your company. Show the original", a link to the same address with `standard=1`
- on the original, while an own version exists: "This is the original. Show your company's version"
- when the own version does not pass the schema (a page of an older or newer format): the shipped page, with "Your company's version of this page could not be shown" for the same people

**Drawn how.** An own version is a page of the company: `ours` is absent, for it and for everything opened from it, also for a drawer of the shipped file whose id it names: its author chose what is handed to it, so TBLK3 asks before an operation runs. **A drawer or dialog of the shipped file is `ours` only when an action of a shipped page opened it in this visit** (the tree's own `navigate` remembers what it opened, with its parameters; another parameter or a new load is something else): from a link, a cold address, a step back into another visit or a page of the company the parameters come from the address, so anybody may have chosen them, and it is not. This narrows what TBLK4S06 set. Its blocks need their feature keys (`blocks.general` too). Its own drawers need not be reachable from the menu: `StandardPage` works out what the page's actions open (`actionTargets`), then what those pages' actions open, until nothing new is found, and adds that to `openable` in its own tree only; the page does not become openable at `/p/<id>` by it. The shipped file's drawers stay reachable by id.
**Params** come from the route for all three. A parameter the own version does not declare is not handed on; one it declares and the route does not know is null.

## Done when

- packages/runtime/test/standard/own-version.test.tsx: `x_std_` before `std_` before shipped; the same three with `?standard=1`; roles that hide the page from this person; a personal page with such a key changes nothing
- the line: with and without `customize`; it is there with a page whose blocks try to hide it (a full-height text, a title with the same words), in a drawer, after a change of language
- a version that does not parse, and one that parses with a block nobody knows
- `ours` in all seven combinations of page and drawer (shipped or own page; its own, the file's or the app's drawer)
- the company's drawer reached only from the own version opens, and so does the dialog that only this drawer opens; each is drawn once, and `/p/<its id>` still says "Page not found"
- a shipped drawer: opened by a button of the shipped page it is `ours`; the same address opened cold, by a link in a text, by a page of the company, or with one parameter changed by hand, it is not
- the report has `Shell:` (before, after) and `Door:` with the line that lets a person in, for each of the three cases
- the gate's commands exit 0

## Commands

While you build, run this step's own tests: `pnpm test <files>` (add `VITEST_MAX_WORKERS=2` beside anything else). `pg_ctlcluster 16 main start` first if PostgreSQL is down. Give long calls `timeout: 600000`; what takes over nine minutes: `bash autobuild/steps/tblk4.sh run <name> '<command>'`, the same call again while it answers 3.
Last, when every file is final: this step's tests once more, then `bash autobuild/steps/tblk4.sh static` (typecheck, lint, check). The gate then runs them beside all tests of the packages this step touches and of those that use them (`tblk4.sh gate packages/blocks packages/blocks-staff packages/runtime packages/builder packages/site apps/client apps/admin apps/workspace packages/i18n packages/ui and the tests elsewhere that read the text catalogs`), so `grep -rl` who imports or lists what you changed and run those first. **You do not run `pnpm verify`.**
Never together: two commands of the browser stack (`test:e2e`, `test:a11y`: ports and database), two that write `apps/client/dist` (`tblk4.sh shell`, `bundle:report`, `kpi:k6`). Never raise a limit, never skip, loosen or narrow a test or a check.
In the report a line named above (`Shell:` and the like) starts at the first column, without markup; also `Rule 14:` (what existing code was used or searched) and `NOT FROM BLOCKS:` (or none).
The repository is public: a fault you find in code `main` already has, in permissions, sign-in, isolation or money, gets only number, area and severity in a file; the way to it goes into your last message as `PRIVATE FINDING`.

## For the reviewer

You did not see the work. List the combinations of page, key, right, `?standard=1` and drawer yourself, before you read the tests, and compare. Can the author of a page make the line go away or word it? Is anything in the page read as a right?
You never run the whole verify and never wait for one. If you changed a file: this step's tests, then `bash autobuild/steps/tblk4.sh static` until it passes.

## Out of scope

- The builder (S08); the first real page (S09); reading `ours` before an operation (TBLK3).

## Agreed with the chain session on 1 January 2027

- A person's own arrangement of a page (part 47) is drawn inside that page's `RuntimeCtx`, so it stands inside `ours` once a shipped page sets it. Today it can only reorder, hide and add own fields, and nothing follows from that. Condition, to be written where `ours` is defined: if such an arrangement can ever hold an action, `ours` must not reach it. Keep that condition true here as well.
