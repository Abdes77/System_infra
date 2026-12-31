# TADRS03 · [free] The frame of the live checks, without a sign-in

## Outcome

Staff will later check each platform once with a real account of our own. The frame for that exists: it prints, sends, reads back, tidies up and writes `live.json`, and it cannot be made to spend. Here it runs against the toy platform with a given token; nothing leaves the machine.

## Read

- `autobuild/handoff/TADR/MERGE-30DEC.md`: what the wires in this checkout have since the merge of `main`; it wins over an older number or name below
- `autobuild/steps/TADR-common.md`; `C req Q41.1502 Q41.1511 Q41.2206 Q41.1103`; the contract of `ApplyStep` in `autobuild/SPEC.md` A1 (`grep -n "export interface ApplyStep" autobuild/SPEC.md`)
- `PS/cases/live.json`, `PS/toy/`, `P/live-file.ts`, `P/raising-list.ts`
- `tools/ads/manager-sign-in.mjs`: how a tool reads TypeScript through `tsx`, takes its arguments, prints and stops (not its sign-in); the head of `tools/test/ads-manager-sign-in.test.ts`

## Owns

- `tools/ads/live/run.mjs`, `tools/ads/live/refusals.mjs`, `tools/ads/live/live-json.mjs`
- `tools/test/ads-live-run.test.ts`, `tools/test/ads-live-toy.mjs`

## Interfaces

```js
// tools/ads/live/run.mjs
/** @returns {Promise<number>} the exit code */
export async function runLive(binding, given)
// binding: { platform, wire: { apiVersion, hosts }, liveFile: <path of live.json>, points, extraFlags, nextStep, raising, speaker }
//   points:     { [id]: { about, money?: true, ask(at): Promise<'confirmed' | 'differs'>, byHand?: true, flag?: string } }
//   extraFlags: { [name]: { about, amount: true } }       a flag that names an amount in minor units
//   speaker:    hears a finished request again: { operation, accountId, objectIds, input }
// given: { argv, token(): Promise<string>, send(request, token): Promise<WireResponse>, now(), print(line), confirmBefore? }
```

**Settled**

- `nextStep` gives steps of the shape of `ApplyStep` as the spec quotes it; the frame uses only `key`, `name`, `operation`, `input`, `objectIds`, `after`, `keep`, `expect`, `raises`, `waitWhen`, `readBack`. Names that come out differently are corrected in TADRS13. **`objectIds` is read by one function** that takes both forms, a text and `{ kind, id }` (TADS plans the second), so that nothing else of the frame knows which it was.
- **One closed list of refusals (`refusals.mjs`), asked twice**: over the step before its request is built, and over what `speaker.hear` reads out of the finished request. A request the speaker cannot hear, or hears as something else than the step says, is refused. Refused are: an operation that is not on `raising`; `setStatus` with `active` on a campaign; a transfer; a budget or end day above what this run made; a cap; every other raising use of an
  operation that `raises`; any request about an object this run or its marker did not make; an account other than `--account`. A point with a `flag` may pass exactly one of these, up to the amount the flag names, and only when the flag is given.
- **It cannot spend by accident**: what is made is made paused, with the smallest budget the platform takes and an end day of tomorrow; the frame never sends a request whose word is `raises` without a flag.
- **That it is paused is not believed** (at TikTok it is itself an open money point): after **each** create its status is read at once. Anything but paused: pause it, remove it, record the point `made_paused` (or the binding's own name for it) as `differs`, stop the run with exit 1.
- The marker of the run is written to the platform with the first object (its name); before that, `.tmp/ads-live-<platform>.json` holds the marker alone, so that the next run finds and removes what a killed one left. What could not be removed is printed with its id and the way to remove it by hand.
- An account with any campaign that does not carry a marker of this tool is refused, unless `--yes-this-account` repeats the id. An empty group the platform made itself does not count.
- **`--record <point>=confirmed|differs`** writes one point and sends nothing; never `everPassed`. `live-json.mjs` writes only `points`, `checkedOn`, `apiVersion`, and `everPassed` true once every id of `money` is `confirmed`; never false again; through `readLive`, sorted as the file was, with the final newline.
- Never printed or stored: the token, any header with it, a name or an id in `live.json`. The token lives in one variable of the process.
- Arguments: `--account`, `--page`, `--send`, `--only <point>`, `--record`, `--results <click id or lead id>` (the point `result_repeat`), `--yes-this-account`, the extra flags. An argument that was not understood is not printed back.

## Done when

- `tools/test/ads-live-run.test.ts` plays every case of `PS/cases/live.json` against the toy: `--send` missing prints and sends nothing; all points confirmed; one differs; a kill (`SIGKILL` of a child) after the first and after the last object, then the next run tidies up; **a toy platform that makes things active**: paused, removed, `differs`, nothing more is made; each forbidden operation, attempted as a step and as a *wire that builds another request than the step says*, is refused
- the output and all files of a run hold no form of the token (searched as in `ads-manager-sign-in.test.ts`)
- the whole test file ends within a minute
- `C quick tools/test/ads-live-run.test.ts PS/`, `C free`, `C scope TADRS03` pass; the run of the packages (`C start TADRS03 packages`; TADR-common, section 3) ended with exit 0
- the report has `Packages: exit 0`, `Rule 14:`, `Provides:`, `For the screens:`, `Refused:` (the closed list as it stands)

## Out of scope

- The sign-in and a real `send` through the gate, `docs/HOWTO.md` (TADRS13); any point of a real platform.

## Review

On Fable at high effort (it limits spending; `autobuild/COORDINATION.md`, section 13), by an agent that did not see the work: try to make it spend. A binding whose `nextStep` lies about a step, a wire that sends another amount, a speaker that throws, a flag with a negative or a huge amount, a marker that somebody else used.
