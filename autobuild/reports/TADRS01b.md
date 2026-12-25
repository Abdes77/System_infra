STATUS: DONE

# TADRS01b: cases first (accounts, managed accounts, whose account, switching off)

84 cases: `connected.json` 17, `managed.json` 28, `attacks.json` 28, `switching-off.json` 11. No case has been played: there is no runner before TADRS06c, so what is proven here is their form and their coverage, not that any code behaves so.

## Done when

1. **`PS/cases.test.ts`**: `pnpm test PS/cases.test.ts`, 85 tests passed. Every file is read. 33 spoiled cases are each refused with file, case and member, among them an unknown word, a missing member, a case without `about` and needs that are no name of `WireOperations`, `WireManager` or an `extra:`; an id twice (in one file and in two) is refused as well. `casesFor` lists for a toy kit what it leaves out and everything it lacks; played and left out add up to all cases.
2. **Every point has a case**: the table `POINTS` in the test names each point of Q41.1505, Q41.1506, Q41.1509 and Q41.1517 and the cases that hold it; one test for each point, with its name. Q41.1506, Q41.1509 and Q41.1517 have no numbered points, so theirs are named in the words of the spec and the brief.
3. **`C quick PS/`**: typecheck, lint, check exit 0; 167 tests passed. **`C types`**, **`C free`**, **`C scope TADRS01b`**: ok.
4. **Full verify** (`C start`, `C wait`): exit 0 after 3,130 s; 2,488 test files passed and 34 skipped, 110,690 tests passed and 63 skipped. This step skips none.

Verify: exit 0

Rule 14: the reader's form is written with `zod`, which is installed and already used by the server; nothing else generic in this step, nothing copied

Provides:

- `PS/cases.ts`: `interface SharedCase`; `sharedCases(file?: string): readonly SharedCase[]`; `casesFor(kit: SpeakerKit): { play: SharedCase[]; leftOut: { id: string; lacks: string[] }[] }`; types `World`, `Doing`, `Expected`, `End`
- also there: `parseCases(files: ReadonlyMap<string, string>): Map<string, SharedCase[]>` (the reader over given texts, for tests), `caseFiles(): string[]`, and the word lists, each word with its meaning: `FATES`, `CLASSES`, `SWAPS`, `ACCOUNT_STATES`, `STATUSES`, `ACCESS`, `STAGES`, `ACTIONS`, `JOBS`, `LEVELS`, `FEATURES`, `ANSWERS`, `WANTED`, `REASONS`, `CHANGE_STATES`, `ALARMS`, `TASKS`, `TASK_ANSWERS`, `RAISING`
- `PS/cases/connected.json`, `managed.json`, `attacks.json`, `switching-off.json`
- For TADRS06c: what holds for every case stands once, in the head of `cases.ts`. The most important: a case with `swaps` is played without them first; if no request then names what is to be swapped, the case is left out and listed; a swap, fate or broken page that met no request is a finding.
- For TADRS01c and 01e: a new word is a line in its list; `set_account_cap` is left out of `ACTIONS` for TADRS02g.

Not clear in the spec:

- **An identity that another tenant holds.** The brief ends every attack with an alarm; TADS Q41.1121 and TADM Q41.1230 only answer `account_in_use`. The three `identity_claimed_*` cases expect that answer (for the managed one: the wish waits for its identity) and no alarm `wrong_account`.
- **Places and wrong kinds.** The door calls places constants and sees no kinds, so a foreign place, and our own id under another kind, are swapped in the binding's input only. That the core compares the kind of an id is my reading of Q41.1519, point 1; it names a source for each id, not its kind.
- **Another tenant's campaign or lead in our list.** The core can only see it when the platform's answer says whose it is. The cases expect an alarm and nothing stored. A platform whose answer does not say it will be red here; TADRS04 or TADRS06c has to judge that.
- **A list of accounts or identities that breaks off.** The spec names no code for the procedure; the word is `try_again`, an error and never a shorter list. Refusals without a code in the spec are `refused`.
- **A look before creating that breaks off.** TADM Q41.1223 says it is read to its end; I read it as: nothing is made and the wish stays `ready`.
- **An account that appears on two pages** is listed once, from "listed once" in Q41.1505.
- **TikTok and `payable`.** TADM opens a TikTok account without it, so those four cases have `notAt: ['tiktok']` and are listed as left out there.
- **`refusedAt: ['linkedin']`.** No other wire has an audience search. The case is played elsewhere too, but its answers, requests and alarms are judged at LinkedIn only.
- **A limit reached in a read-only stage.** TADS also stops such a tenant because it is unpaid (Q41.1143), so these two cases cannot tell which of the two paused the campaigns. They do prove that no budget, end day or bid was changed.

Deviations:

- About 1,210 lines of code and tests instead of about 770 (`cases.ts` 843, `cases.test.ts` 365). About half of `cases.ts` is the word lists with a meaning for each word, which the brief asks for. The JSON comes on top.
- `requests` is null in most cases: only the making of an account and the request for a page have an order that is not the binding's own. `requests` judges the operations it names; everything else stands in `end.sent` (`docs/DECISIONS.md`).
- Words added beyond the brief's list: doings `job`, `search`, `spends`, `staff_answer`, `opening`, `start`, `feature_on`, `unseal`; in the world `swaps`, `lists`, `newAccounts` and `notAt`.
- Of the cases that Q41.1519, point 1 lists for the core, only the two swapped composed ids are here (`22~77`, and a campaign with another's budget). Not covered by this step: a swapped budget with this run's read, two composed ids in one change, and `paced` between a read and a change.
- The JSON was written out with a throw-away script outside the repository, to avoid typing each world many times. Every amount, date and count in it was typed by hand; none was computed.

For the screens: none

Skipped: none
