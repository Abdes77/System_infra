# TBLK3S04 · Asking first: review

No frozen contract file changed, neither by the step nor here. `autobuild/steps/tblk3.sh` and `autobuild/steps/tblk3-main-shell` are as they were.

## Found and repaired

Each has a test in `packages/runtime/test/modules/confirm.test.tsx` that failed before the repair. The repairs are in `packages/runtime/src/render/OperationQuestion.tsx`.

1. **Serious, not reachable before TBLK5: a name taken over from a colleague.** When a block hands over a row with its view, the question named a person by the title of that row alone ("Remove Ada?"), with only the id in the row below. A person chooses that name, so somebody who calls himself like a colleague could not be told from her. Now the address from `members.list` stands beside the name in the question and in the row, else the id, as it does for a name that is looked up. The builder's case "names it when the block says which view the row came from" expected the old words; its expectation is corrected, not loosened. Cases for a person without the right to read the members, and for a thing no lookup knows, are added.
2. **Medium: a second Enter said yes unseen.** An operation that is not `danger` opens with the focus on its button. A page can bind an operation to `saved` of a form, and an impatient second Enter then answered a question nobody had seen. The held key and the second click of a double click were already handled. Now a key counts only 500 ms after everything can be read (names and preview there). Mouse clicks are not held back. In the tests of this file a click moves the clock ahead; the new case does not.
3. **Low: two roles that look the same.** Ids were shown only for names that are equal to the letter. "Sales team" and "Sales  team" with a second space or an invisible character looked alike without an id. They are now compared by how they look.
4. **Low: a repeated React key** for a value whose nested parts bear one label; React may leave out such a part when it draws again.

Two lines in `docs/DECISIONS.md` (1 with 3, and 2).

## Left as it is

- **A preview may be some minutes old.** `useModuleRow` answers from the cache while it reads again, and its state does not say so, so the button works beside an old preview. The brief asks for exactly this hook and no operation has a preview yet. The step that declares the first `preview` should settle it (a member in `ModuleOneState` that says it is being read again).
- **For TBLK3S09:** an operation that gives access should declare `tone: 'danger'`, so that the focus starts at *Cancel*. Repair 2 covers half a second and no more.
- **For later browser tests:** one that answers the question with the keyboard has to wait half a second; a click does not.
- Nobody has looked at the window in a real browser: no operation of the catalogue opens it yet.

## Looked for and not found

- A path from a press to `api.call` without the question on a page that is not ours: the button, a block's `run`, a `run` kept from before, the form, a refusal and the form again, *Try again* (only what was already confirmed), a second press while a question stands.
- A difference between what is shown and what is sent: both come from one copy made after the form; args that are not declared are dropped before both.
- `ours` or `quiet` from data: `quiet` comes from the catalogue only; `ours` is set nowhere yet, and no configuration is spread into the object it is read from.
- Words of the page in the question: event, variables, address and labels reach it only as the value of an arg.
- An id in other spelling (upper case): it is shown as not readable, and the server refuses it for members.

## Commands, on the code as it is now

- `pnpm test packages/runtime/test/modules/confirm.test.tsx`: 60 cases, all pass in the whole run below.
- `tblk3.sh static`: typecheck, lint and check exit 0.
- `tblk3.sh tests` with the paths of the brief: 947 files, 23,957 tests passed, `RUN-END exit 0`; `tblk3.sh ran tests` exit 0. It holds the tests of the blocks, the registry, the views and the catalogue.
- `tblk3.sh shell`: 329.82 kB, at most 330.14.
- `node tools/checks/module-catalogue.mjs`: ok.
- **`tblk3.sh whole TBLK3S03`: exit 1.** It says that no whole run of TBLK3S03 was started or that it was cancelled, and that pull request 364 has a conflict with `main`, so GitHub starts none. A reviewer starts no run: the orchestrator has to merge `main` and publish before the gate.
- Not run, as the brief says: `pnpm verify`.
