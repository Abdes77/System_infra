# TSI1S05 review: Registering: the code's versions become rows

No fault found in the code, which is unchanged. One gap in the tests closed. Three orders of events follow the brief and still end in a way staff may not expect; they need a decision before or in TSI1S10.

## Problem fixed

1. **Low (tests that could not fail).** Five conditions of rule 5 could be taken out of `register.ts`, one at a time, with all 39 tests still passing: a parent that is not `kept`, is set aside, or is refused by `checkContent` today; a carried-over version that is there already and was returned, refused or set aside; and `fork` of the carried-over version.
   - Changed: 8 new cases in `packages/server-admin/test/automations/register.test.ts` ("rolled back to a parent that ...", "a carried-over version that was ... does not come back with the next deployment", "... stays a fork ..."). Each of the five faults now fails at least one.

One more fault still passes: leaving out the look at `returnedBases` when an automation has no version in use at all. Nothing in this track makes such a row with a version that is out.

## The brief's question: does the pointer name a text nobody deployed, or swing?

I ran these orders against the database with a throwaway test. None swings: the pointer never went back and forth by itself. In three the outcome is what rule 4, P6 or the contract says, so I changed nothing:

1. **A deployment is rolled back to a text staff had replaced (medium).** Code v0, then A; staff put v0 back, so A is set aside; B is deployed and comes into use; B is rolled back to A. A is in `returnedBases`, so the pointer stays on **B**, which no build has any more. `choose` gives the old build B's text too, because its own base is out. It lasts until staff put another version back or another base is deployed.
2. **Staff put back a version of the code while another base waits (medium).** Staff's S is in use and base B is `ready`. Staff put A (code) back. Only S is the version left, so B is not set aside, and the next tick moves the pointer from A to **B**: staff's choice lasts one tick, and processes with base B run B at once. Setting B aside would stop that, but `putBack` takes only `kept` or `returned`, so staff could then not choose B.
3. **A text staff wrote, once the base, is put back over a newer base (low).** S (origin `staff`) was the base, B followed, staff put S back. `base` names B, so S counts as staff's and the next deployment C stays `ready`. With a version of origin `code` in the place of S, C comes into use.

The other attacks of the brief: a late tick, a build that ticks once an hour, two builds that keep ticking and a clock that stands still move nothing they should not. The rows are locked before they are read, so a put-back between two ticks is seen by the next. A clock that runs more than five minutes ahead of another process of the same build can move the pointer early, to a base that is deployed; I read this from the code and did not run it.

## Left as it is

- A `previous` that staff had set aside is carried over without the mark (a returned one is not carried over). Rule 5 asks for the carry-over, and its hash is not that of the old text.
- After a roll-back and a second deployment of a higher `format`, `previous` names the version of the lower format, not the carried-over one from the first time. A process that cannot read it uses its own base.
- A row held by another process can make the part last up to five seconds longer than its two. The step's report says so.

## Checked

- Rules 1 to 8, contract sections A, D and E, and the three contract additions of the report: each is an addition and has a reason.
- No tenant data is read. Log lines carry the key and an error code; events and audit rows carry numbers and codes, no text of a version.
- `definitions.ts` loads nothing that runs; `packages/automations` is unchanged; no copied file, so no row in `THIRD_PARTY.md`.

## Commands

- `tsi1-checks.mjs tests` with the brief's five files: `102 tests passed in 5 files`, `tsi1 tests ok`.
- `tsi1-checks.mjs split packages/server-admin/test/automations/register.test.ts`: `47 tests passed in 1 files`, `tsi1 split ok`.
- `tsi1-checks.mjs static`: typecheck, lint and check exit 0. `pnpm check:imports`: `imports ok: 4561 files, 23060 imports`.
- Not run, as the common rules say for reviewers: the full `pnpm verify`. The stamp in `TSI1S05.runs.json` is of the code before this review added tests.

Frozen files changed: none.

For TSI1S10:
- Decide orders 1 and 2 above. At the least, `putBack` can tell staff that a waiting base will replace the version they choose.

For the documents:
- Orders 1 to 3 above, as known limits of P6, unless TSI1S10 changes them.
