# TAB1S02 · Stories first: 30 stories of a test's life

## Outcome

`packages/server-admin/test/experiments/stories/` tells what must be true of a test in both homes, before either
home exists: 30 stories, each written against a small interface (`StoryHome`), not against SQL. A reference home
that lives in memory passes all of them, so the stories are known to be satisfiable and the gate stays green
from this step on. TAB1S05 (platform), TAB1S06 (tenant) and TAB1S07 (units) each connect their home and
**may not edit the stories**: what you write here is their specification.

## Read

- autobuild/steps/TAB1-common.md
- packages/experiments/src/{types,check,draw,state}.ts (made by TAB1S01)
- packages/ledger/test/ (one file of your choice: how cases are kept apart from the test that runs them)

## Owns

- packages/server-admin/test/experiments/stories/** (`home.ts` the interface, `life.ts`, `index-row.ts`, `units.ts`
  the stories, `tell.ts`, `input.ts` a valid `TestInput` maker) and `packages/server-admin/test/experiments/memory-home.ts`, `stories.test.ts`

## Interfaces

```ts
export interface StoredTest { id: string; kind: string; subject: string; name: string; state: TestState; rev: number;
  versions: readonly TestVersion[]; stages: readonly Stage[]; goals: readonly Goal[]; minDays: number; maxDays: number;
  outcome: Outcome | null; outcomeCode: string | null; startedAt: string | null; intakeUntil: string | null; endedAt: string | null }
export interface StoryHome {
  name: 'memory' | 'platform' | 'tenant'; scope: Scope;
  /** The stand-in kind of this home, which passes its own gate; a registered kind without one; the watched-by-kind stand-in. */
  kind: string; kindWithoutGate: string; kindWatchedByKind: string;
  create(input: TestInput): Promise<string>;                          // the test id
  replace(id: string, rev: number, input: TestInput): Promise<void>;  // a draft, as a whole
  start(id: string, rev: number, now: Date): Promise<void>;
  setShares(id: string, shares: Stage['shares'], now: Date): Promise<number>;   // the stage number
  stop(id: string, why: { outcome: Outcome; code: string }, now: Date): Promise<void>;
  read(id: string): Promise<StoredTest | null>;
  events(id: string): Promise<readonly { event: string; origin: string }[]>;    // oldest first
  /** While `fn` runs, the process dies after its first write: the second write statement fails and the transaction is lost. */
  killedAfterFirstWrite(fn: () => Promise<unknown>): Promise<void>;
  /** Straight at the stored row, past the store, in the app role a program would have (never the owner). */
  tamper(id: string, what: 'kind' | 'subject' | 'goals' | 'ref' | 'content' | 'event_update' | 'event_delete'): Promise<'refused' | 'changed'>;
  indexRow?(id: string): Promise<{ state: string; outcome: string | null; rev: number } | null>;
  /** While `fn` runs every write of the index row fails. */
  withoutIndex?(fn: () => Promise<unknown>): Promise<void>;
  repairIndex?(): Promise<void>;
  putIndexRow?(id: string, state: string, rev: number): Promise<void>;
  /** Draws (newest stage, or `stage`) and notes; `draw` forces another drawn version. Null: not open for new units. */
  note?(id: string, unit: string, o?: { stage?: number; draw?: Draw; before?: string; userId?: string }): Promise<Draw | null>;
  unitRow?(id: string, unit: string): Promise<(Draw & { counted: boolean; userId: string | null }) | null>;
}
export interface Story { id: string; group: 'life' | 'index' | 'units'; title: string; not?: readonly StoryHome['name'][]; run(home: StoryHome): Promise<void> }
export const STORIES: readonly Story[];
/** Registers `it('<home> <id>: <title>')` for every story of the groups the home has. */
export function tellStories(home: () => StoryHome, name: StoryHome['name'], groups: readonly Story['group'][]): void;
```

A refusal is an error with a `code`; the stories compare the code. Codes: `invalid`, `unknown_kind`, `no_guard`, `subject_busy`, `changed_since`,
`wrong_state`, `no_apply`, `version_dropped`. Event names: `created`, `replaced`, `started`, `stage`, `stopped`. `rev` starts at 1 and every move adds 1.
Each story makes subjects of its own (`newId()`), so files run beside each other; times are relative to the real clock, because the database
functions use the database's clock.

**life** (all homes): **ST01** a new test is a draft, rev 1, one event `created`, stage 1 with the shares. **ST02** a second create with the same `key`,
even with another content, answers the first test and changes nothing. **ST03** two creates at once with one key: one test, one event. **ST04** a draft
is replaced as a whole: nothing of the old content is left, rev + 1, event `replaced`. **ST05** a replace with an old rev: `changed_since`, nothing
changed. **ST06** the start with the rev that was seen: `running`, stage 1 begins at `now`, `intakeUntil` = `now` + `maxDays` days, event `started`.
**ST07** a draft replaced between the look and the start: the start refuses `changed_since`, still a draft. **ST08** two starts at once: one event
`started`, the other call refuses (`changed_since` or `wrong_state`). **ST09** a second test of one subject cannot start (`subject_busy`); after the first is
stopped it can. **ST10** two tests of one subject started at once: exactly one runs. **ST11** after the start `replace` refuses `wrong_state`, and
`tamper` with kind, subject, goals, ref and content is `refused`. **ST12** a grown share is stage 2 with its own start; stage 1 is untouched; event
`stage`; a draw that names stage 1 answers as before. **ST13** shares that break a rule (sum, `a` below 1,000, a challenger above `a` for the engine-watched kind,
a version that is not there) refuse `invalid`: no stage, same rev; the kind that watches itself may give a challenger more than `a`. **ST14** a version whose share becomes 0 is
dropped: its part goes to `a`, `droppedAt` is set, and a later stage that gives it a share again refuses `version_dropped`. **ST15** two `setShares` at once: the stage
numbers are 1, 2 (, 3) without gap or double, one event per stage that stands. **ST16** a stop: `ended`, outcome `stopped`, `endedAt`, event; a second
stop refuses `wrong_state`; a draft cannot be stopped (`wrong_state`). **ST17** `stop` with the outcome `applied` refuses `no_apply` and the test runs on. **ST18** an unknown
kind refuses at create (`unknown_kind`); a kind without a gate of its own refuses at the start (`no_guard`) and stays a draft. **ST19** killed after the first write
of a start, a new stage and a stop: test and events are as before, and the same call then works. **ST20** events cannot be updated or deleted; they are in order
and name their origin.
**index** (not platform): **ST21** after each move the index row has the state, outcome and rev of the test. **ST22** when the index row cannot
be written the move stands; `repairIndex` writes it; a lower rev never overwrites a higher one.
**units**: **ST23** a unit noted twice has one row and the same answer. **ST24** the stored row wins over another draw. **ST25** 300 units keep their version over three
stages with growing shares, and new units follow the new shares. **ST26** a unit drawn in stage 1 and noted after stage 2 began is stored with stage 1 and
its version. **ST27** one unit noted ten times at once: one row, one answer. **ST28** a draft, a test after its last day of intake and an ended test take no new
unit (null); a unit that has a row keeps its answer while the test is open. **ST29** (not tenant) the person of a visitor gets the visitor's version, stage and share; the visitor's row
names the person and is no longer counted, the person's is. **ST30** (not tenant) a second person with the same visitor is drawn anew; the visitor's row still names the first.

`memory-home.ts` is a reference for the stories only (`packages/experiments` for check, draw and state; plain maps; a promise queue as transaction). Keep it under about 250 lines.

## Done when

- `node autobuild/steps/tab1-checks.mjs told memory life,index,units packages/server-admin/test/experiments/stories.test.ts` passes: 30 stories
- `stories.test.ts` also proves that the stories bite: six faulty copies of the memory home (draws again instead of reading the stored row; a start that ignores rev; an event
  written before the state and kept after a kill; a second open test of one subject; a stage that moves stage 1; an index row overwritten by a lower rev) each fail at least one story named in the test
- no story reaches past `StoryHome`; no `skip`, `todo` or `only`
- the three phases exit 0; the report has `Rule 14:`, `Settled details:`, `For later steps:` (what an adapter must do for each member of `StoryHome`)

## For the reviewer

Read each story as the specification it becomes: would a correct home fail it (too strict, or dependent on time or order), would a wrong home pass it? Repair the story, not the memory home
alone. After this step the files are frozen, so an error here blocks three steps.

## Out of scope

- Any SQL, table, server code or adapter of a real home; figures, winners, the guard; reading open tests and switches (their own steps test them).
