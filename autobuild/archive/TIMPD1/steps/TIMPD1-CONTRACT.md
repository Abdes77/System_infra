# TIMPD1 · What all steps share: working rules, types, signatures, the rules as data

Steps: S01, S01b, S02 to S06; "S01" means both of the first two unless a brief says otherwise. Every brief says which sections to read. The design is `docs/design/part-40-changes.md`
("the design"); `autobuild/SPEC.md`, "Corrections of the design review", corrects it, and those
corrections are worked in here; where the design leaves a gap, C7 settles it. Section numbers here are `C1` to `C7`.
The design calls this track's two KPIs KIMP30 and KIMP31; their ids are now **KIMP50** (matching, pure half) and **KIMP51** (nothing lost).

## C1. Working rules of every step

**Ground.** Product code only in `packages/server/src/intake/decide/`, tests only in
`packages/server/test/intake/decide/`, plus this track's own lines in the documents the brief names. Nothing
else changes: not `packages/server/src/inbox/leads-resolve.ts`, no package entry (`src/index.ts`), no
`package.json`, no list, no other folder under `intake/`. Never import or create `@erp/intake`,
`@erp/intake-files` or `@erp/intake-docs`. No migration, feature key, procedure, job or screen. If a check really
asks for a line in a shared list, that one line is allowed: name it under `Deviations:`. (Only S04 may need one, in `vitest.config.ts`: its brief says when.
no check of this repository objects to code nothing imports yet, and `tools/checks/layout.mjs` and
`.dependency-cruiser.cjs` know packages, not folders inside `packages/server`.)

**Words.** `deal`, `contact`, `company`, `companies` are refused as identifiers and in strings of `src` files
(`no-crm-code`; comments are not read). The tests of this track do not use them either: write "person",
"organisation", "business".

**Time.** Slow commands should finish sooner without dropping any test or check:

- Independent parts run at the same time in one call: typecheck, lint, check and the step's own tests, as
  far as the 4 CPUs and 15 GB bear it. For example
  `(node tools/verify.mjs --only typecheck > .tmp/timpd1/t.log 2>&1; echo typecheck $?) & (pnpm exec biome check . > .tmp/timpd1/l.log 2>&1; echo lint $?) & wait`.
  Give each its own log; `tools/verify.mjs` empties `.tmp/verify`, so never start two of it at once
  beside a run whose report you still need: `pnpm typecheck`, `pnpm lint` and `pnpm check` are the same phases without that (the gate
  runs the three side by side, about 2 minutes; the tests run apart from them).
- A full `pnpm verify` runs alone, in the background, with the commands below (it takes 950 to 1,350 s here).
- A script written to check or measure something finishes in about a minute, unless a reliable answer needs longer.
- The speed test (Q40.614) is not run beside other heavy work, or its reading is unreliable.
- While working, run the track's tests without the database setup (1 s instead of 27 s) with the config the
  plan's check writes to `.tmp/timpd1/plain.config.mjs`:
  `pnpm exec vitest run --config .tmp/timpd1/plain.config.mjs`. Its content is one line:
  `export default { root: process.cwd(), test: { include: ['packages/server/test/intake/decide/**/*.test.ts'], environment: 'node', fileParallelism: false } };`
- The commands of your gate: `node -e 'for (const c of require("./autobuild/plan.json").steps.find((s) => s.id === "<step id>").checks) console.log((c.cmd ?? c) + "\n")'`.

**A full verify and its report line** (steps S02 to S06). Run it last, when every other "Done when" item passes; again only if a file under
`intake/decide` changed after it. Exactly these commands, from the repository root, with your step id in place of `<id>`:

1. Start it (returns at once): `pg_ctlcluster 16 main start; mkdir -p .tmp/timpd1; rm -f .tmp/timpd1/verify-<id>.*`, then
   `setsid sh -c 'pnpm verify > .tmp/timpd1/verify-<id>.log 2>&1; c=$?; cp .tmp/verify/vitest.json .tmp/timpd1/verify-<id>.json; echo $c > .tmp/timpd1/verify-<id>.exit' > /dev/null 2>&1 < /dev/null &`
2. Wait, each call under 10 minutes (tool timeout 600000 ms); repeat it until it prints the exit code. Run nothing else meanwhile:
   `timeout 540 sh -c 'until [ -f .tmp/timpd1/verify-<id>.exit ]; do sleep 5; done; cat .tmp/timpd1/verify-<id>.exit; tail -n 5 .tmp/timpd1/verify-<id>.log' || echo still running`
3. Code 0: the report `autobuild/reports/<id>.md` has **exactly one** line that begins with `Verify:`, and it is `Verify: exit 0`, letter by letter. Time and counts go on another
   line: `Verify time: <s> s, <files> files, <tests> tests`. The gate reads the copy and the exit code, and wants the copy newer than every file
   of the track.
4. Not 0: a red test of this track is repaired in the code, never by touching a test, and verify runs again. When every red test is outside
   `intake/decide` and passes alone (`pnpm test <file>`), run the whole verify again, at most **three full runs** in all, and list every red test
   under `Red in a full run:` (run, file, test, "passes alone"). `Verify: exit 0` still needs a run that exited 0. After three red runs, or when a foreign
   test fails alone too: `STATUS: BLOCKED` with the list.
5. Over 1,000 s is no failure of this run: it has no limit here (`autobuild/CHAIN_C.md`, difference 5). No limit is raised, no test removed,
   skipped or loosened.

**The reviewer** of S02 to S06: who changed no file under `intake/decide` and finds the copy runs no full verify. Who changed one, or finds no copy or one
older than a file of the track, runs it once as above and refreshes the copy and the line in the step's report. Try out a broken rule on a copy under `.tmp/timpd1/`, so the
files of the track keep their time.

Stop every process you started before you finish. Reports never go to other `.md` files.

## C2. The files

| File | Step | Holds |
| --- | --- | --- |
| `src/intake/decide/types.ts` | S01 | every shared type (C3); no runtime code. **The one agreed set of types of S02, S03 and S04** |
| `src/intake/decide/keys.ts`, `candidates.ts` | S02 | `matchKey`, `isMatchType`, `keyHash`; `matchRows` |
| `src/intake/decide/fields.ts` | S03 | `fieldHash`, `decideField`, `decideRecord` |
| `src/intake/decide/gate.ts`, `compare.ts` | S04 | `judgeRun`, `GATE_LIMITS`; `compareObject`, `MAX_MONEY_FIELDS` |
| `test/intake/decide/fixtures/*.ts` | S01 (first step) | made-up address books, near pairs, seeded generator |
| `test/intake/decide/cases/*.ts` | S01: keys, candidates, fields; S01b: gate, compare | the expected answers as data |
| `test/intake/decide/suites/*.ts` | the same | functions that register the cases against an implementation given as an argument |
| `test/intake/decide/fixtures.test.ts`, `pure.test.ts` | S01 | green from S01 on |
| `test/intake/decide/{keys,candidates}.test.ts` | S02 | call the suites with the real functions |
| `test/intake/decide/fields.test.ts`, `history.ts` | S03 | the same, and the model of KIMP51 |
| `test/intake/decide/{gate,compare,speed}.test.ts` | S04 | the same, and Q40.614 |

(`src` and `test` are those of `packages/server`.) The five functions files import each other never, `types.ts`
only as types, and outside this folder at runtime only `../../inbox/leads-resolve.ts` (keys), `node:crypto` (the named
imports `hash` and `createHash` and nothing else), `@erp/workflow/canonical` and `sameValue` of `@erp/settings-registry`. Relative imports end in `.ts`; type-only imports use `import type`.

## C3. `types.ts`, word for word

The first five are the design's 4.2. `Stored` uses `@erp/records/model`, the browser-safe entry that exports the same
`FieldValue` as `@erp/records`. Give each exported type a short doc comment.

```ts
import type { FieldTypeKey, FieldValue, Money } from '@erp/records/model';

export type Stored = FieldValue | null; // null: no value
export type Wins = 'source' | 'here' | 'ask';
export interface FieldFacts {
  fieldId: string; required: boolean; wins: Wins | null;
  source: { read: true; value: Stored } | { read: false };
  here: Stored; base: string | null; // fieldHash, or null: not known
}
export type FieldAnswer = { fieldId: string; does: 'same' | 'take' | 'keep' | 'ask'; base: string | null;
  differs: boolean; cleared: boolean; filled: boolean; issue: 'required_empty' | null };
export interface RecordAnswer { outcome: 'update' | 'same' | 'conflict'; answers: FieldAnswer[] }

export type MatchType = Extract<FieldTypeKey, 'email' | 'phone' | 'url' | 'text' | 'number'>;
export interface MatchInput {
  rows: readonly { rowNo: number; keys: readonly (string | null)[] }[]; // one per match field, in order
  holders: readonly ReadonlyMap<string, readonly string[]>[]; // per field: key hash -> record ids
  taken: ReadonlySet<string>; // linked already, by D7
}
export type RowMatch = { found: 'none' } | { found: 'one'; recordId: string; by: number }
  | { found: 'several_records'; recordIds: string[] } | { found: 'several_rows'; recordId: string };

/** What a run would do to one object. A caller may count the last 24 hours together with the run. */
export interface GateObjectCounts {
  object: string;
  links: number;    // links the object had before the run
  updates: number;  // records that would change
  creates: number;  // new records
  values: number;   // field values the run would write, those it empties included
  cleared: number;  // of `values`, those it empties
  rows: number;     // rows read
  problems: number; // rows with a problem
}
export interface GateCounts { objects: readonly GateObjectCounts[] }
export interface GateFacts {
  openHolds: number; // open holds the project would have after the run
}
/** Reasons in the counts. `plan_changed`, `needs_new` and `quota_exceeded` are asked by the job (TIMPD). */
export type GateReason = 'many_updates' | 'many_cleared' | 'many_new' | 'many_problems' | 'many_questions';
export type GateAnswer = { go: true } | { go: false; reasons: GateReason[] };

/** One money field of one row; `open`: the field was kept here or is asking. */
export interface MoneyPair { source: Money | null; here: Money | null; open: boolean }
export interface CompareRow {
  link: 'here' | 'away' | 'none'; // linked and here; linked and not here for this person; no link
  held: boolean;                  // an open hold: ambiguous_match, several_rows, suggested or retry
  skipped: string | null;         // the reason code of a skip
  money: readonly MoneyPair[];    // one per entry of `moneyFieldIds`, in that order
}
export interface CompareInput {
  read: number; // rows the run read in the source, counted by the reader
  rows: Iterable<CompareRow>;
  moneyFieldIds: readonly string[]; // at most 10
  vendorCount: number | null; goneThere: number; onlyHere: number; openFields: number; // shown as given
}
/** Shown as numbers; whether sums are equal is decided on the exact ones. */
export interface MoneySum { currency: string; source: number; linked: number; here: number }
export interface ObjectComparison {
  read: number; linked: number; notHere: number; held: number;
  skipped: Record<string, number>; unexplained: number;
  vendorCount: number | null; goneThere: number; onlyHere: number; openFields: number;
  money: { fieldId: string; open: number; sums: MoneySum[] }[];
  /** `unexplained` is 0, and for every money field the sums of the linked rows are equal on both sides in every
   *  currency or at least one linked row has the field open. The sum of the whole source is shown, not compared. */
  agrees: boolean;
}
```

## C4. Signatures

```ts
// keys.ts
export function isMatchType(fieldType: FieldTypeKey): fieldType is MatchType;
export function matchKey(fieldType: FieldTypeKey, value: Stored): string | null;
export function keyHash(projectId: string, key: string): string;
// candidates.ts
export function matchRows(input: MatchInput): Map<number, RowMatch>;
// fields.ts
export function fieldHash(projectId: string, fieldId: string, value: Stored): string;
export function decideField(projectId: string, f: FieldFacts): FieldAnswer;
export function decideRecord(projectId: string, fields: readonly FieldFacts[]): RecordAnswer;
// gate.ts, compare.ts
export function judgeRun(counts: GateCounts, facts: GateFacts): GateAnswer;
export function compareObject(input: CompareInput): ObjectComparison;
```

**`matchKey`** (D3), never throws, `null` for `null`, for a value of another JavaScript type and for every type
that is no match type:

| Type | Key |
| --- | --- |
| `email`, `phone` | `normalizeEmailKey(value)`, `normalizePhoneKey(value)` of `leads-resolve.ts` |
| `url` | `new URL(value.trim())`, only `http:` and `https:`; `host` (lower case, with a port that is not the default) without one leading `www.`, then `pathname` without its last `/`. No scheme, user or fragment. An address with a query (`search` not empty) has no key: `null` (C7.12). The path keeps its case. `https://WWW.Example.com/Team/#x` is `example.com/Team`; `…/profile.php?id=1` is `null`; `http://example.com/` is `example.com` |
| `text` | `normalize('NFC')`, `toLowerCase()`, every `/\s+/` one space, trimmed; fewer than 3 characters (code points) is `null`. Accents and hyphens stay |
| `number` | `String(value)` of a finite number (`-0` is `0`) |

**`keyHash`**: 64 hexadecimal characters, SHA-256 of `projectId + '\n' + key` (design section 3, `key_hash`).
**`fieldHash`**: the first 16 hexadecimal characters of the SHA-256 of
`projectId + '\n' + fieldId + '\n' + canonicalJson(value)`; `null` is a value like another there.

**`matchRows`** (4.2, D7, corrected by the design review). For one row, field by field: the *holders* of field `i` are the ids under its key,
each once, those in `taken` included; the *free* ones are the holders not in `taken`. A `null` or missing key has no holders. A field with
no free holder says nothing (no holder, or all taken): the next one is asked. A field is *unclear* when it has two or more holders and at
least one is free. `by` is the first field with a free holder; no such field is `none`. Take the free holders of `by` and of every later
field together. `one` when that is one id and neither `by` nor a later field is unclear; else `several_records` with those
ids, sorted (it can be a single id: a key held by a taken and a free record never links to the free one). Then a row with `one` becomes
`several_rows` with the same `recordId` when that record is also a free holder of any key of any other row, whatever that other row's own answer is. (Count per record
the rows that have it among their free holders; no loop of rows over rows.)
Every row has an entry; the map's order is that of `rows`. Nothing depends on the order of rows or of holders.

**`judgeRun`** (D13). Reasons come once each, in the order of `GateReason`. `>` is "more than"; compare in whole numbers
(`updates * 4 > links`), never with a fraction. The numbers are named members of an exported, frozen `GATE_LIMITS`.

| Reason | Holds when | Judged for |
| --- | --- | --- |
| `many_updates` | `updates > 200` and `updates * 4 > links` | any one object |
| `many_cleared` | `cleared > 50` and `cleared * 10 > values`, **or** `cleared >= 10` and `cleared * 2 > values` | any one object, and all objects added up |
| `many_new` | `creates > 500` and `creates * 4 > links` | any one object |
| `many_problems` | `problems > 50` and `problems * 5 > rows` | any one object, and all objects added up |
| `many_questions` | `openHolds > 20000` | the project |

**`compareObject`** (5.4). Each row falls into the first group that fits: `link: 'here'` is `linked`; `link: 'away'` is
`notHere` (deleted here and not readable by this person are not told apart); `held`; `skipped` under its reason (keys sorted); none. `unexplained = read - (linked + notHere + held + all
skipped)`, signed, never rounded or cut. Money per field, currencies sorted: `source` adds up every row, `linked` and `here`
only the rows with `link: 'here'` (source value, value here); `open` counts those rows with `open: true`. Add with `bigint`, decide
equality on the `bigint` sums, and only then give whole minor units as `number` (two sums past 2^53 that differ by 1 do not agree). A currency with no amount in any of the three is left out. A field agrees when `linked`
equals `here` in every currency, or `open > 0`. `agrees`: `unexplained === 0` and every field agrees. More than `MAX_MONEY_FIELDS` (10) ids, or
a row whose `money` has another length, is a `RangeError`: the caller's mistake, not data.

## C5. The table of D5 as data

Judged from the top; the first line that fits answers. "Equal" is `a === b || sameValue(a, b)` (`@erp/settings-registry`); "changed" compares
`fieldHash` with `base`. `src` in the last column: `fieldHash` of the source's value; `was`: the `base` given.

| # | When | `does` | `base` |
| --- | --- | --- | --- |
| 1 | `source.read` is false | `keep` | was |
| 2 | source equals here (both empty too) | `same` | src |
| 3 | source empty, `required` | `keep`, `issue: 'required_empty'` | src |
| 4 | base known, source is the base | `keep` | was |
| 5 | base known, source is not the base, here is the base | `take` | src |
| 6 | base known, neither is the base, `wins: 'source'` | `take` | src |
| 6 | the same, `wins: 'here'` | `keep` | src |
| 6 | the same, `wins: 'ask'` or `null` | `ask` | was |
| 7 | base not known, source empty | `keep` | src |
| 8 | base not known, here empty | `take` | src |
| 9 | base not known, both filled, `wins: 'source'` | `take` | src |
| 9 | the same, `wins: 'ask'` | `ask` | was (`null`) |
| 9 | the same, `wins: 'here'` or `null` | `keep`, `differs: true` | src |

Flags: `differs` is true only in the last line; `filled` is `does === 'take'` and here empty; `cleared` is `does === 'take'` and source
empty; `issue` is `null` but in line 3. `wins` changes nothing outside lines 6 and 9. `decideRecord` gives the answers in the order of the
fields; `update` when at least one takes, else `conflict` when at least one asks, else `same` (no field at all is `same`).

The cases of `cases/fields.ts` hold every line with each of the four `wins` values, `required` true and false, and the
base known and not known, wherever the line allows the combination, 120 cases at least:

| Line | Combinations |
| --- | --- |
| 1 | 4 `wins` × 2 `required` × base known / not |
| 2 | the same, once with equal values and once with both empty |
| 3 | `required`, 4 `wins`, base known (that of a filled value) / known (that of the empty value) / not |
| 4 | 4 `wins` × 2 `required`, here changed and here emptied; source and base empty with `required` false |
| 5 | 4 `wins` × 2 `required` filled to filled, and empty here with the base of the empty value; emptied there with `required` false |
| 6 | 4 `wins` × 2 `required` both filled, and here emptied; emptied there with `required` false |
| 7 | 4 `wins`, `required` false |
| 8, 9 | 4 `wins` × 2 `required` |

## C6. KIMP51, "nothing lost": the model

`history.ts` plays seeded histories of one record with 4 fields: a person types or empties a value here; the source changes or
empties one; a run (each field unreadable with a chance of 1 in 10); a base is lost (design D12, "Before the first page"); a person
decides an open question (`source` or `here`, used as the field's `wins` in the next run that reads it, and once only). The plan itself says no `wins`. A field starts as created by the
import (both sides equal, base known) or as a first match (any two values, no base). Values cover text, number,
boolean, money (members in both orders) and lists. Each history ends with one more run. An option starts all fields as first matches.

The model keeps what really happened in plain values, not hashes, and asks no function under test. Per field:

- `seen`: the source's value at the last run that read the field and did not ask; a first match has none.
- `touched`: the value here is a person's. True from the start for a filled value of a first match, and from every edit here, emptying included.
- whether its base was lost or never known; whether it was required and read empty.
- the pending decision. An edit here drops it (the question it answered is gone).

`touched` and the other reasons are reset only by a run that read the field and found both sides equal, or took it; never by an edit that happens to make
them equal. The model reports:

- `losses`: a `take` over a `touched` field whose value here is not equal to `seen`, filled or emptied by the person. Exempt are only a take by a
  standing decision `source`, and line 8: the person emptied the field, its base is not known, and the source fills it (counted as `refilled` and
  said in the KPI line). A take after the decision `here` is a loss. Target 0.
- `unexplained`: a field that differs at the end without one of the reasons `touched`; base lost or never known;
  unreadable in the last run; required and read empty. Target 0. For histories in which
  nobody touches the field here, that is KIMP51's "with nothing asking, both sides are equal at the end".

10,000 histories, one seed, counted in one pass (about half a second), with floors so that it cannot pass empty: at least 5,000 takes,
1,000 asks, 200 takes by a decision, 300 refilled, 5,000 fields equal at the end of a run that differed before. (The planner's throw-away trial of this model
and of C5 gave 0 losses and 0 unexplained, with 13,788 takes, 8,533 asks, 392 by decision and 720 refilled in 0.4 s; each wrong rule of S03's brief was caught. It is not in the tree.)

## C7. What the design leaves open, and how it is settled

S01 writes each as a `- TIMPD1S01:` line in `docs/DECISIONS.md`; code comments name the rule, not this file.

1. **Equality of stored values.** The spec says to reuse that of `@erp/records`, but its `sameValue` (`store/merge.ts`) is exported from no
   entry of the package, and this track may not change it. `sameValue` of `@erp/settings-registry` is the same comparison (`canonicalJson` on both sides), exported and allowed for
   `packages/server`: import it. Its `hashValue` is not used: it is not bound to project and field, and its SHA-256 in JavaScript is too slow for Q40.614.
2. **Further match fields.** D2 asks them "when the first gives no holder"; 4.2 also lets them contradict. 4.2 is the exact text: a later field that names
   any other free record makes `several_records`, also when it names the first record too (D7: never one of two). The same holds
   for a later field that is unclear in the sense of C4: the answer must not depend on which of its holders was linked first.
3. **Rows that share a record.** 4.2 marks rows that *got* the same record; D7 holds "all" rows that share the key of one record. A row
   whose own answer is `several_records` would hide that sharing, and one of two people would get the record. So every free holder of every key of the other rows counts.
4. **For TIMPD2:** `matchRows` must see all rows of an object without a link in one call. Design 5.1 speaks of 1,000 rows at a time: two rows with one key in two
   slices would both get the record. The doc comment of `matchRows` says it.
5. **`one` is a proposal.** `matchRows` never says `suggested`. TIMPD2 does: when `by` is the field that names a record (D4), and in an unseen run for **every** `one`,
   whatever the field (reviewed design D13: a first match nobody looks at would let a stranger steer a record). One row and one record that share a `info@` address
   look like one person to any rule; only a person can tell. The doc comment of `matchRows` says it.
6. **Scope of the gate.** `plan_changed`, `needs_new` and `quota_exceeded` are asked by the job, not by `judgeRun` (reviewed design D13): for TIMPD. D13 ties updates and new records to "the object's links", and says nothing for emptied values and problems. Both are judged per object and
   for the run, because one large healthy object would hide a small one that is suddenly empty. It can only stop more.
7. **Line 3 moves the base** (as the table says), so a required field that was empty there and is filled again later counts as changed on both sides and
   asks, although nobody touched it here. Nothing is lost; a person is asked once. For the chain session.
8. **Money in the comparison.** "Agrees" compares the linked rows on both sides; the sum over all rows of the source is shown beside it, so that a
   skipped row with an amount is seen and is not taken for an error of the linked ones.
9. **Speed.** "Deciding" is `matchRows` plus `decideRecord` with keys already hashed (the phases `keys` and `holders` make them). Making phone keys takes about 1.2 s per 100,000 in
   `libphonenumber-js` alone; it is measured and printed, not limited.
10. **`matchKey`** of a type that cannot be a match field is `null`; `isMatchType` is the question for `match_type_not_supported`. A port that is not the default stays in the key of a web address.
11. **Tests first without a red tree.** See TIMPD1S01, "How the cases fail first".
12. **A web address with a query has no key.** A departure from D3, which leaves the query out: `profile.php?id=1` and `profile.php?id=2` would become one key and two people one
    record. Keeping the query would instead make tracking parameters part of the key. `null` asks nobody and joins nobody; the preview counts it as `noKeyHere`. For the chain session: D3's table needs this line.
