# TAS1S11a · The browser side: the runner and the typed parts

Covers Q46.40. Build: sonnet, medium. Needs: TAS1S02b.

## Outcome

Two files in `packages/runtime/src/assistant/`, without any look and without React state. The real client is wired in TAS1S11b.

**`runner.ts`**

```ts
export interface AssistantPort {              // the shapes are those of @erp/api-contract, schemas/assistant.ts
  send(input: AssistantSend): Promise<AssistantTurn>; continue(input: { turnId: string }): Promise<AssistantTurn>;
  turn(input: { turnId: string }): Promise<AssistantTurn>; cancel(input: { turnId: string }): Promise<AssistantTurn>;
  confirm(input: { proposalId: string; cardHash?: string }): Promise<{ typeId?: string }>; dismiss(input: { proposalId: string }): Promise<unknown>;
  changed(typeIds: readonly string[]): Promise<void>;   // the queries of these types are read again
}
export function createAssistantRunner(port: AssistantPort, o: { newId(): string; onTurn(turn: AssistantTurn): void; wait?(ms: number): Promise<void> }): AssistantRunner;
export interface AssistantRunner { send(q: Omit<AssistantSend, 'turnId' | 'spoken'> & { spokenPart?: boolean }): Promise<AssistantTurn>; goOn(turnId: string): Promise<AssistantTurn>; cancel(turnId: string): Promise<AssistantTurn>;
  confirm(p: { proposalId: string; cardHash?: string }): Promise<void>; confirmAll(list: readonly { proposalId: string; cardHash?: string }[]): Promise<{ failed?: string }>; dismiss(proposalId: string): Promise<void>; heard(seq: number): void }
export function speakable(turn: AssistantTurn): string[];
```

- `send` makes the turn id once and keeps it for its own retries: after a lost connection it asks `turn` with the same id, and sends again with the same id only when the server does not know it. While the state is `working` it goes on at once, at most **6** times.
- **An answer with `retryAfterMs` waits that long and is not one of the 6** (P1): another call holds the turn, 3 other turns of this user are being worked on, or the provider or the database is busy. All such waits together last at most 60 seconds.
- **When it gives up** (6 used, or the waits are over) it calls `cancel` and answers what that gives, so that nothing saved stays untold (P3).
- `cancel` stops the going on, whatever is under way; a turn that ends after the cancel is not reported as an answer.
- `confirmAll` in the order given, one after the other, stops at the first refusal and names it.
- After an answer with a confirmed proposal, and after `confirm`: `changed` with the types touched, once.
- **What was heard**: `heard(seq)` is called by the voice track when the `statement` of the answer `seq` was **played to its end**, never at its start, nor when it was stopped or skipped. When the message has a spoken part, `send` adds `spoken: { heardSeq }`: the highest `seq` told, or null. Without a voice track it stays null, and a spoken "yes" is answered "press Confirm".
- `speakable`: the texts of the answer in order, then the server's `statement` **last and never shortened** or joined to another text.

**`typedParts.ts`** follows an input field and says which parts of its text the user typed:

```ts
export const TYPED_INSERT_MAX = 30;
export function createTypedParts(initial?: string): { input(e: { inputType: string; data: string | null; before: string; after: string; start: number }): void; spoken(from: number, to: number): void;
  snapshot(): { text: string; typed: { from: number; to: number }[]; spokenPart: boolean }; reset(text?: string): void };
```

- Only `insertText` and `insertCompositionText` of at most 30 characters at a time count as typed. Everything else that adds text does not: `insertFromPaste`, `insertFromDrop`, `insertReplacementText`, `insertFromYank`, autofill (a change without an input event or with `insertFromAutofill`), a keyboard's clipboard (a long `insertText`), `historyUndo` and `historyRedo` that bring text back, an unknown type, and any change where the text differs from what the event says. Text the field starts with (an address, a share, a draft, a template) is never typed.
- Edits keep the marks: a deletion shortens or splits a part; pasted text in the middle of a typed part splits it; typing inside pasted text gives a part of its own. A composition that replaces its own text counts once, at its final length.
- `spoken` marks text heard by the microphone (TAS3) as typed. Parts are in order, neighbours joined; more than 200: none at all (when in doubt nothing counts).
- `snapshot` gives text and marks **of the same moment**; the caller reads the place with it.

## From the second review of the tables

- The database takes at most 200 typed ranges. Ranges that touch or overlap are sent as one, so that a long message typed through an input method (Japanese, Chinese, Arabic composition) stays under it; more than 200 after that: `typed` is left out, so everything asks. A test with 500 compositions in a row gives one range.

## Read

- `packages/runtime/src/assistant/files.ts` (the pattern: a narrow port, loaded only when used) and its test; `packages/runtime/src/data/keys.ts` (`typeKey`); `packages/api-contract/src/schemas/assistant.ts`

## Owns

- `packages/runtime/src/assistant/{runner,typedParts}.ts`; new `packages/runtime/test/assistant/{runner,typed-parts}.test.ts`

## Do not change

- `packages/runtime/src/index.ts` and the size of the app's start (S11b loads it lazily); `files.ts`.

## Done when

- With a scripted port: done at once; six times `working`, then `cancel`; **a held turn waits and is not counted**; a lost connection before and after the server took the message; cancel during each wait; `confirmAll` refused in the middle; `changed` called once with the right types; `speakable` with a long statement; `heardSeq` null, equal and older, and no `spoken` in a message that was typed whole
- At least 40 cases of typed parts: each input type above, 30 and 31 characters, emoji and combining marks, right-to-left text, undo of a deleted paste, cut, paste into the middle, a composition (Japanese, Swedish dead keys), select all and type, a field that starts with text
- 1,000 random sequences of edits: no character that was not typed is ever inside a part
- The commands below pass and the report has its `Verify: exit 0` line

## Commands

Start the database first: `pg_ctlcluster 16 main start`. While you work run only this step's own tests, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (the gate
runs them again). Last, when every file is final, one full `pnpm verify` to its end, in the background, nothing edited and nothing else running meanwhile (17 to 27 minutes):

```sh
mkdir -p .tmp/tas1; cat > .tmp/tas1/verify.sh <<'SH'
L=.tmp/tas1/verify-$1; rm -f $L.log; s=$(date +%s)
pnpm verify > $L.log 2>&1; c=$?
echo "VERIFY-END exit $c in $(( $(date +%s) - s )) s" >> $L.log
SH
nohup setsid bash .tmp/tas1/verify.sh TAS1S11a > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tas1/verify-TAS1S11a.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tas1/verify-TAS1S11a.log
```

Repeat the last line until `VERIFY-END` shows. Only `exit 0` counts; more than 1,000 s is no failure of this step. After a later edit of code run it again: the gate refuses a log older
than a changed file. A red test caused by an earlier step of this track is repaired here (unless its file is protected) and named under `Deviations:`; one that has nothing to do with the track and is
red twice is `STATUS: BLOCKED` with its name. Report lines the gate looks for stand alone, from the first character: `Verify: exit 0 in <n> s`. The report also has `Rule 14:` and `Reuse:`.

## For the reviewer

You did not see the work. Try to get pasted text marked as typed: that is what would let a copied text save something. Check that a retry can never make a second turn. If you change a file, run this step's tests and the three `node tools/verify.mjs --only …` phases until they pass; not the full `pnpm verify`.
This replaces reviewer rule 4 and the line of your prompt about keeping `pnpm verify` passing: the full run is the builder's, in its log, it takes 17 to 27 minutes (not four), and the acceptance
step runs it once more on the final code. Flag as MUST a second implementation of something the repository already has.

## Out of scope

The real client and the lazy loading (S11b); a panel, a button, a field (TAS7); sound (TAS3).

## Rules for this step

- **Rule 14 and 15:** refreshing goes through `@tanstack/react-query` (installed); input events are the browser’s own. Look for an installed package before writing any other helper. Copy nothing from Twenty, NocoBase, ERPNext, Odoo, Budibase, ToolJet, Plane, Midday, IDURAR, Directus, HyperFormula, Teable, Baserow, Dub, Medusa or n8n; allowed: MIT, MIT-0, Apache-2.0, BSD, ISC, Unlicense, PostgreSQL. A copied file gets a row in `THIRD_PARTY.md`.
- Tenant data only through `getTenantDb`; writes only through `commitChange` (at least one event); records only through the caller's store; ids from `newId()`; no model call inside a transaction; no `eval`.
- No screens (TAS7 builds them). Never raise a limit, skip or loosen a test or a check. No text of a user, a record or a model in a log, an error text or an audit row.
- Nobody can be asked. An open point takes the simplest safe reading (in doubt: ask the user, do not save) and one line `- TAS1S11a: ...` in `docs/DECISIONS.md` under `## Final build, track TAS1` (add the heading at the end of the file when it is missing). Write at least one, for the choice that mattered most.
- Marks like (S3) or (P7) name points of `autobuild/reviews/TAS1-security-reading.md` and `TAS1-turn-protocol.md`: background only, the brief says what to do. Stop every server and program you started.
