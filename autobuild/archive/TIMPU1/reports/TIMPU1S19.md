STATUS: DONE

# TIMPU1S19 · What we tell the owner about the reading process, word by word

D12, 12.TIMP-9 and the places that repeat them now say what was tried, what was only thought through and what nobody tried. No code, test or check changed. The question, what a yes means, the cost, the default and the count of open questions stand word for word.

Sentences: 101 in the tables: 49 tried, 14 reasoned, 9 not tried, 29 not a claim. D12 has 51, 12.TIMP-9 3, 12.TIMP-11 7, elsewhere 40.

Nothing uses it: searched in the code; no running server was looked at.

```
$ git grep -nE "(from|import|require)\s*\(?['\"][^'\"]*intake-docs|\"@erp/intake-docs\"|intake-docs/(process|testing)|processRunner|childRunner" -- apps packages templates tools '*.json' '*.cjs' '*.yaml' ':!packages/intake-docs' ':!autobuild'
(printed nothing, exit 1)
```

The same command without `':!packages/intake-docs'` prints 33 lines, so the pattern does find uses. `git grep -n 'intake\.documents' -- apps packages templates tools` prints nothing either: the switch does not exist in the code yet. `git log origin/main -- packages/intake-docs` is empty: the code was never in `main` before this branch.

## The tables

S14 to S18 are the reports `autobuild/reports/TIMPU1S14.md` to `TIMPU1S18.md`, "review" their `.review.md`. The tests are in `packages/intake-docs/test/`. Where a sentence has parts of different kinds, the kind is that of its main part and the last column names the others.

### D12, `docs/OPEN_QUESTIONS.md`

| | Sentence begins | Kind | Shown by |
| --- | --- | --- | --- |
| 1 | **May a separate small machine (or a separate user on a | not a claim | the question itself, unchanged |
| 2 | (Asked anew on 24 December 2026; it replaces the first D12. | not a claim | date |
| 3 | **What a yes means:** we may build and try the first | not a claim | the plan after a yes, unchanged |
| 4 | The second, a separate user on the server's machine, is too | reasoned | `part-40.md` 15.7, choice (c); nobody tried a separate user |
| 5 | A yes does not switch document reading on. | not a claim | what a yes means, unchanged |
| 6 | It stays off; only after every part of a trial on | not a claim | the rule for later, unchanged |
| 7 | **What was asked first:** may the server itself start a separate | tried | the reason of the first question: stalling and memory, D14 "Reason" (a PDF of 102 kB held the event loop for 8.7 s, one of 778 kB took 1.7 GB) and `hostile.test.ts`, 41 attacks |
| 8 | **What you answered** on 22 December 2026: "Allow the one file". | not a claim | the owner's words, as recorded in `docs/DECISIONS.md` |
| 9 | **What was wrong:** the description you answered was too strong. | tried | S14, S14 review: writing, UDP, DNS and handles were open |
| 10 | It said the reading process "would have no rights: it reads | not a claim | a quotation of the first question |
| 11 | That is not true. | tried | S14 review, problems 1 and 2 |
| 12 | As the process was first built, a harmful document that took | tried | read: S15 table and `host.test.ts` "the runtime refuses none of it" (`a compiler on env` and `on environ`: `what the file says`); write over: the same test, `savePng over a file: done`, and S17 review; send: S14 `Doors:` and S15; own program text: `node:vm`, S14 review. *Any* file is reasoned from the made-up ones tried, and so is that a document gets so far: code of ours played the document |
| 13 | We tried the reading and the writing over with made-up files | tried | the same two tests; S17 review ran both again against the code of S14 |
| 14 | Nobody has tried to delete a file through such a program | not tried | S17 review: no add-on on this disk deletes; `@swc/core` only reads |
| 15 | **What was refused when we tried it:** starting another program by | tried | `host.test.ts`, `start a process` and `start a worker`: `ERR_ACCESS_DENIED` |
| 16 | A program part loaded from the machine could perhaps have done | not tried | S17 review: "start-a-program via an add-on: NOT TRIED" |
| 17 | We do not hand the process our keys, but as said | tried | S14: environment `{}` and an empty `/proc/<pid>/environ`; the key fetched by `@swc/core`, S15 |
| 18 | Nothing of the document or the company is in the command | tried | `host.test.ts`, the same command line for two documents; S14 review read `host.ts` for it |
| 19 | It is ended after 5 seconds without a finished page and | tried | 5 s at the shipped limit, `host.test.ts` ("ended after 5969 ms, its start included"); 12 s at the shipped limit with a made-up reader and a set clock, `parent.test.ts`, and 3 s with a real one, `limits.test.ts`. The last part (a program it had started) is reasoned, S17 `Clock:`; nobody started one |
| 20 | In none of our 41 harmful test documents did our test | tried | `hostile.test.ts`, 41 of 41, in S15 to S18 and S16; what the test sees: `test/no-network.ts` |
| 21 | **A narrower version of that process** (step S15) has taken its | tried | `git log` of `src/process`; S15 |
| 22 | It is in our main program now, but nothing in a | tried | `Nothing uses it:` above, by search in the code; no running server was looked at. True of `main` from the merge of this branch on |
| 23 | The reading process is ended when it reaches a mark of | tried | S15 `Memory:`, `host.test.ts` |
| 24 | It can pass 512 MB when the server is busy: 645 | tried | 645: S15, a script, 12 runs each; 588: S15 review, "489 to 588 MB"; 468 to 492: S15, "Over all runs". Seen again in this step: 476 MB |
| 25 | This is measured, not guaranteed. | tried | S15: no true bound was found |
| 26 | If the server is killed, an endless loop ends by itself | tried | S15, `process.test.ts`, with a page limit of 1 s; S15 review, 21 kinds of loop, with a caller that does not look |
| 27 | In two kinds of cases that we know it does not: | tried | `host.test.ts`, "two cases STAY"; S15 `Child ends with its caller:`. That there are no other kinds is not claimed |
| 28 | The server's files and keys, and the writing over files, are | tried | `host.test.ts`, "closed in JavaScript only", and its opposite, "without what the entry closes, files are read and written" |
| 29 | Whoever gets around that has the rights of the server. | reasoned | S15: "That last step was not tried"; that the runtime does not stop it is tried (the opposite test above) |
| 30 | It can still send out what it has: in the trial, | tried | `host.test.ts`, "a secret of 32 bytes goes out"; the receiver was on the same machine (S15) |
| 31 | A further attack step (S17) went at what S15 closed, at | tried | S17 `Got around: none of 38`; S18 review, ten lines "Tried:"; `doors.test.ts`, run in this step: 43 answers, none a hole |
| 32 | That holds in JavaScript only and for what was tried; it | not a claim | the limit of the sentence before it |
| 33 | Nobody has tried four further ways that we know of (they | not tried | S18 review "Not tried:", four ways; the canvas: S15, S17 `Design gaps:` |
| 34 | The server itself would still open the picture of each page | reasoned | read in the code: `withPicture` in `src/pictures/bands.ts` (S17 `The caller decodes:`); that a harmful picture can come this way was not tried with a real fault |
| 35 | It checks the form of the picture strictly first; a harmful | tried | S17, `jpeg.test.ts`: 328 damaged copies and the forged ones, 0 exceptions; S17 review: 224 honest ones taken. The second half is reasoned |
| 36 | What was tried here was tried on our test machines; the | not tried | no report has a run on the hosted machine; S14 and S15 `Skipped:` |
| 37 | It does not change the default. | not a claim | the default, unchanged |
| 38 | **In force now:** reading documents is off for every customer, nothing | reasoned | use: searched (above); "ever" and "nothing was exposed" follow from it, as the code was never in `main` |
| 39 | **Why outside the server:** if a document takes that machine over, | reasoned | design, `part-40.md` 15.4; unchanged |
| 40 | But the machine is to hold no key of ours and | reasoned | design, `part-40.md` 15.2; unchanged |
| 41 | That its network is really closed is the host's promise until | not tried | `part-40.md` 15.8, the trial to come; unchanged |
| 42 | This is a design; nothing of it is built or tried. | not tried | says so itself; unchanged |
| 43 | **Cost**, from Vercel's price pages read on 24 December 2026, before | reasoned | price pages and a calculation, `part-40.md` 15.7; unchanged, not checked again here |
| 44 | A long PDF, and each page shown as a picture, count | reasoned | `part-40.md` 15.7; unchanged |
| 45 | Design: `docs/design/part-40.md`, section 15. | not a claim | a reference |
| 46 | Customers without any system start from documents and photos. | not a claim | why it matters, unchanged |
| 47 | No: document reading stays off for everyone. | not a claim | the default, unchanged |
| 48 | This question changes nothing for what a person types in or | not a claim | unchanged, not about the process |
| 49 | Importing Excel files, address-book files and connected platforms is separate work | not a claim | unchanged, not about the process and not checked here |
| 50 | Nothing is rented or set up for the reader. | not a claim | unchanged |
| 51 | Setting up the outside reader; switching on `intake.documents` | not a claim | what waits for the answer, unchanged |

### 12.TIMP-9

| | Sentence begins | Kind | Shown by |
| --- | --- | --- | --- |
| 1 | 12.TIMP-9 (replaced on 24 December 2026 by 12.TIMP-11) **Decide how | not a claim | a title |
| 2 | Answered on 22 December 2026 on a description that was too strong | tried | read with made-up files and keys: `host.test.ts` (as in the row above), S15 table; `in main`, used by nothing: `Nothing uses it:`; JavaScript only: `host.test.ts` |
| 3 | `intake.documents` stays off | not a claim | the default; no such key exists in the code yet (above) |

### 12.TIMP-11 (no word changed)

| | Sentence begins | Kind | Shown by |
| --- | --- | --- | --- |
| 1 | 12.TIMP-11 (**owner**) **Say yes or no to the document reader outside | not a claim | the request, unchanged |
| 2 | With a yes there are two things to do: say it | not a claim | what the owner would do, unchanged |
| 3 | No new account and no new key from you. | not a claim | unchanged |
| 4 | Claude then builds the reader and tries it with made-up documents. | not a claim | a plan, unchanged |
| 5 | Your yes does not switch document reading on: it stays off; | not a claim | a rule for later, unchanged |
| 6 | Without a yes nothing is rented or set up. | not a claim | unchanged |
| 7 | Imports from files and from connected platforms do not wait for | not a claim | unchanged, not about the process |

### Elsewhere: `docs/design/part-40.md`, section 15

| | Sentence begins | Kind | Shown by |
| --- | --- | --- | --- |
| 1 | **Nothing of this section is built or tried**, except | tried | `Nothing uses it:` above; the outside reader itself: not tried |
| 2 | Why: the reading process TIMPU1 built is a child | tried | S14, `host.test.ts` (unchanged, listed because its paragraph changed) |
| 3 | As step TIMPU1S14 built it on the owner's yes | tried | D12 row 12; fonts: `registerFromPath font: done` |
| 4 | Worse: it is started with `--allow-addons` | tried | `host.ts`; `reachedOpen` in `host.test.ts`; S17 review read the entry of S14 |
| 5 | So it could read any file the server's user may | tried | D12 row 12; what its brackets call not tried: S17 review |
| 6 | Step TIMPU1S15 has narrowed it since, and that version | tried | git; `Nothing uses it:` |
| 7 | The reading process is ended when it reaches | tried | D12 row 23 |
| 8 | It can pass 512 MB when the server is busy | tried | D12 row 24 |
| 9 | This is measured, not guaranteed | tried | D12 row 25 |
| 10 | If the server is killed, an endless loop ends | tried | D12 row 26 |
| 11 | Two kinds of cases are known in which it does not | tried | D12 row 27 |
| 12 | The server's files and keys, and the writing over files | tried | D12 row 28 |
| 13 | Whoever gets around that has the rights | reasoned | D12 row 29 |
| 14 | It can still send out what it has | tried | D12 row 30 |
| 15 | None of the 38 attacks of step TIMPU1S17 | tried | D12 row 31 |
| 16 | In both versions the server itself would decode | reasoned | D12 row 34; the check: `jpeg.test.ts`; point 3 of 15.1 is not built |
| 17 | 15.2: If no machine can be had, the reading fails | reasoned | a rule for a runner that is not built; its reason: D12 row 28 |
| 18 | 15.4: The memory watch of `host.ts` (its mark is 471 MB | tried | `host.ts`; D12 row 23 |
| 19 | 15.9: Its lines on D12 (`OPEN_QUESTIONS.md`) | not a claim | which text holds; 12.TIMP-10 is no longer in `docs/HUMAN_TODO.md` (`grep`) |

### Elsewhere: `docs/design/part-40-documents.md`

| | Sentence begins | Kind | Shown by |
| --- | --- | --- | --- |
| 1 | Correction, first sentence (… before step TIMPU1S15 that one could read | tried | D12 row 12; its last part (write, delete, start through an add-on): not tried, S17 review |
| 2 | The 512 MB of D14 and 10.1 is what the process | tried | S14 591 MB, S15 645 MB |
| 3 | Step TIMPU1S15 has narrowed it since; that version is in `main` | tried | `Nothing uses it:` |
| 4 | The reading process is ended when it reaches | tried | D12 row 23 |
| 5 | It can pass 512 MB when the server is busy | tried | D12 row 24 |
| 6 | This is measured, not guaranteed | tried | D12 row 25 |
| 7 | If the server is killed, an endless loop ends | tried | D12 row 26 |
| 8 | In the two kinds of cases that D14 names | tried | D12 row 27 |
| 9 | The server's files and keys, and the writing over files | tried | D12 row 28 |
| 10 | Whoever gets around that has the rights | reasoned | D12 row 29 |
| 11 | It can still send out what it has | tried | D12 row 30 |
| 12 | What was tried against it since, and what was not | not a claim | a reference |
| 13 | D14: What was tried against the row "Closed in JavaScript only" | tried | S17; S18 review; `doors.test.ts`, 43 answers |
| 14 | D14: That holds in JavaScript only and proves | not a claim | a limit |
| 15 | D14: Not tried: `module.register`, other events | not tried | S18 review, "Not tried:" |
| 16 | D14: The hosted machine was not looked at | not tried | no report has such a run |
| 17 | D14: Whether a hosted function may start a process | not tried | S14 `Skipped:` |
| 18 | 10.1: A decoder fault inside that shape stays possible | reasoned | S17 `Design gaps:`; `part-40.md` 15.1, point 3 (not built) |

### Elsewhere: `docs/THREAT_MODEL.md`, "Document picture decoded in the caller"

| | Sentence begins | Kind | Shown by |
| --- | --- | --- | --- |
| 1 | `checkImage` refuses it before `pictureOf` decodes it | tried | `jpeg.test.ts`, S17, S17 review. The check knows the form, not who wrote the picture |
| 2 | Residual: a decoder fault inside what our encoder's own shape | reasoned | as 10.1; no such fault is known, none was tried |

### Elsewhere: `docs/DECISIONS.md`

| | Sentence begins | Kind | Shown by |
| --- | --- | --- | --- |
| 1 | TIMPU1S19: what the documents say | not a claim | the record of this step |

## Changed

Changed: 16 passages, before (the last commit) and after, word for word (line breaks left out). `docs/DECISIONS.md` only gained its line `TIMPU1S19`.

`docs/OPEN_QUESTIONS.md`

Before:

> If a harmful document takes that process over, it **can still**, at least: read any file on the server's machine that the server itself may read, and the server's own keys, and probably also change or delete files there (nobody has tried that), if certain other program parts lie on that machine (they may; we have not checked the machine our product runs on); write picture files over other files even without them; send what it read out over the network in several ways; and run program text of its own inside itself. We tried the reading with made-up files and made-up keys only, and it worked.

After:

> As the process was first built, a harmful document that took it over **could**, at least: read any file on the server's machine that the server itself may read, and the server's own keys, if certain other program parts lie on that machine (they may; we have not checked the machine our product runs on); change files even without them, by writing a picture over them; send what it read out over the network in several ways; and run program text of its own inside itself. We tried the reading and the writing over with made-up files and made-up keys only, and both worked. Nobody has tried to delete a file through such a program part, or to change one through it.

`docs/OPEN_QUESTIONS.md`

Before:

> A program part loaded from the machine could still do it; nobody has tried that. We do not hand the process our keys, but as said above it can fetch them.

After:

> A program part loaded from the machine could perhaps have done it; nobody has tried that. We do not hand the process our keys, but as said above it could fetch them.

`docs/OPEN_QUESTIONS.md`

Before:

> **A narrower version of that process** (step S15) has been built since. It is not in our main program and not closed. The reading process is ended when it reaches a mark of 471 MB. It can pass 512 MB when the server is busy: 645 MB was the most we saw (631 MB in the reviewer's own runs, with the server held for 50 thousandths of a second at a time; 473 to 492 MB with an idle server). This is measured, not guaranteed. If the server is killed, an endless loop ends by itself about a second after the time for a page. In some rare cases it does not, and the process stays until something ends it. The server's files and keys are closed to it in JavaScript only.

After:

> **A narrower version of that process** (step S15) has taken its place since. It is in our main program now, but nothing in a running server uses it. The reading process is ended when it reaches a mark of 471 MB. It can pass 512 MB when the server is busy: 645 MB was the most we saw, with the server held for 50 thousandths of a second at a time (up to 588 MB in the reviewer's own runs of that kind; 468 to 492 MB with a server that nothing held up on purpose). This is measured, not guaranteed. If the server is killed, an endless loop ends by itself about a second after the time for a page. In two kinds of cases that we know it does not: a loop in one certain place stays until something ends it, and ready-made code that is not JavaScript stays for as long as it takes. The server's files and keys, and the writing over files, are closed to it in JavaScript only.

`docs/OPEN_QUESTIONS.md`

Before:

> A further attack step on this (S17) has not run yet, so none of it is to be read as closed.

After:

> A further attack step (S17) went at what S15 closed, at the time limits and at the check of the page pictures: none of its 38 attacks got through, and neither did what a later reviewer ran, three ways among it that had only been thought through before. That holds in JavaScript only and for what was tried; it does not prove that there is no way. Nobody has tried four further ways that we know of (they are named in `docs/design/part-40-documents.md`, D14), or to take over the part that draws the pictures, which is not JavaScript. The server itself would still open the picture of each page that the process draws, with that same kind of ready-made code. It checks the form of the picture strictly first; a harmful picture of the right form is not ruled out. What was tried here was tried on our test machines; the machine our product runs on was not looked at.

`docs/HUMAN_TODO.md`

Before:

> (a document that takes the process over may be able to read the server's files and keys), so the answer switches nothing on; the narrower process of step TIMPU1S15 is not in `main`, not closed, and changes nothing of this (

After:

> (a document that took the process over could read the server's files and keys where a suitable program part lay on the disk: tried with made-up ones, and it worked), so the answer switches nothing on; the narrower process of step TIMPU1S15 is in `main`, nothing in a running server uses it, it closes this in JavaScript only, and it changes nothing of the answer (

`docs/design/part-40.md`

Before:

> it names as existing in `packages/intake-docs` on the branch `claude/final-build-timpu1` (not in `main`). It waits

After:

> it names as existing in `packages/intake-docs` (track TIMPU1; in `main`, used by nothing in a running server). It waits

`docs/design/part-40.md`

Before:

> Why: the reading process TIMPU1 built is a child of the server. A document that takes it over can still, at least, open picture and font files by path, use UDP, DNS and raw network handles and run code of its own, on the server's machine. Worse: it is started with `--allow-addons`, `process.dlopen` stays open, and native code is outside Node's permission model. So it can read, and by the same route probably write or delete (not tried), any file the server's user may, and read the server's environment with its keys, wherever a suitable native add-on lies on the same disk, and send them out (tried with made-up values; the hosted build was not checked; `docs/DECISIONS.md`, "D12 corrected"). That is the code as step TIMPU1S14 built it on the owner's yes of 22 December and as it was then reviewed. Step TIMPU1S15 has narrowed it since; that version is not in `main` and not closed. The reading process is ended when it reaches a mark of 471 MB. It can pass 512 MB when the server is busy: 645 MB was the most we saw (631 MB in the reviewer's own runs, with the server held for 50 thousandths of a second at a time; 473 to 492 MB with an idle server). This is measured, not guaranteed. If the server is killed, an endless loop ends by itself about a second after the time for a page. In some rare cases it does not, and the process stays until something ends it. The server's files and keys are closed to it in JavaScript only. Whoever gets around that has the rights of the server. It can still send out what it has: in the trial, on our test machine, a made-up secret arrived by UDP and inside a DNS question. A further attack step on this (S17) has not run yet, so none of it is to be read as closed. In both versions the server itself decodes the page pictures the process sends back (`src/pictures/bands.ts`), so a harmful picture would reach a decoder inside the process that holds the keys; point 3 of 15.1 removes that.

After:

> Why: the reading process TIMPU1 built is a child of the server. As step TIMPU1S14 built it on the owner's yes of 22 December, and as it was then reviewed, a document that took it over could, at least, open picture and font files by path, write a picture over any file the server's user may write, use UDP, DNS and raw network handles and run code of its own, on the server's machine. Worse: it is started with `--allow-addons`, `process.dlopen` stayed open, and native code is outside Node's permission model. So it could read any file the server's user may, and the server's environment with its keys, wherever a suitable native add-on lies on the same disk (the reading and the writing over were tried with made-up values and worked; to write or delete a file, or to start a program, through such an add-on was not tried; the hosted build was not checked; `docs/DECISIONS.md`, "D12 corrected"). Step TIMPU1S15 has narrowed it since, and that version is the one in `main`. The reading process is ended when it reaches a mark of 471 MB. It can pass 512 MB when the server is busy: 645 MB was the most we saw, with the server held for 50 thousandths of a second at a time (up to 588 MB in the reviewer's own runs of that kind; 468 to 492 MB with a server that nothing held up on purpose). This is measured, not guaranteed. If the server is killed, an endless loop ends by itself about a second after the time for a page. Two kinds of cases are known in which it does not: a loop in the first part of a callback that Node calls stays until something ends it, and a call into native code stays for as long as it takes. The server's files and keys, and the writing over files, are closed to it in JavaScript only. Whoever gets around that has the rights of the server. It can still send out what it has: in the trial, on our test machine, a made-up secret arrived by UDP and inside a DNS question. None of the 38 attacks of step TIMPU1S17 and of the runs of the reviewer of TIMPU1S18 got through what is closed; that holds in JavaScript only and for what was tried (`part-40-documents.md`, D14, also for what was not). In both versions the server itself would decode the page pictures the process sends back (`src/pictures/bands.ts`), so a harmful picture could reach a decoder inside the process that holds the keys; since TIMPU1S17 a strict check of the picture's form stands before it, which does not rule out a harmful picture of that form; point 3 of 15.1 takes the decoding out of the server.

`docs/design/part-40.md`

Before:

> it **never** falls back to `host.ts`, because a document that takes that process over can reach the server's files and keys where a suitable native add-on lies on the disk (not checked on the hosted build), and only a reader outside the server takes them out of its reach. The narrowed version of step TIMPU1S15 closes them in JavaScript only and does not change this.

After:

> it **never** falls back to `host.ts`, because a document that takes that process over is kept from the server's files and keys in JavaScript only (step TIMPU1S15; before it, a suitable native add-on on the disk was enough; the hosted build was not checked), and only a reader outside the server is meant to have none of them near it.

`docs/design/part-40.md`

Before:

> (its mark is 471 MB in the version of TIMPU1S15, not in `main`)

After:

> (its mark is 471 MB since TIMPU1S15)

`docs/design/part-40.md`

Before:

> When it merges, its lines on D12 (`OPEN_QUESTIONS.md`), 12.TIMP-9 and 12.TIMP-10 (`HUMAN_TODO.md`) give way to those of `main`: the trial of 15.8 takes the place of 12.TIMP-10

After:

> Its lines on D12 (`OPEN_QUESTIONS.md`), 12.TIMP-9 and 12.TIMP-10 (`HUMAN_TODO.md`) gave way to those of `main`, in which step TIMPU1S19 then corrected what the track had changed or measured: the trial of 15.8 takes the place of 12.TIMP-10

`docs/design/part-40-documents.md`

Before:

> has taken over: that one may read the server's files and keys through a native add-on and send them out, and probably write or delete files (not tried). The 512 MB of D14 and 10.1 is what the process is meant to stay under, not a bound that holds: it can pass it, before and after the step named next. Step TIMPU1S15 has narrowed it since, not in `main` and not closed: The reading process is ended when it reaches a mark of 471 MB. It can pass 512 MB when the server is busy: 645 MB was the most we saw (631 MB in the reviewer's own runs, with the server held for 50 thousandths of a second at a time; 473 to 492 MB with an idle server). This is measured, not guaranteed. If the server is killed, an endless loop ends by itself about a second after the time for a page. In some rare cases it does not, and the process stays until something ends it. The server's files and keys are closed to it in JavaScript only. Whoever gets around that has the rights of the server. It can still send out what it has: in the trial, on our test machine, a made-up secret arrived by UDP and inside a DNS question. A further attack step on this (S17) has not run yet, so none of it is to be read as closed. It is used for no customer.

After:

> has taken over: before step TIMPU1S15 that one could read the server's files and keys through a native add-on and write a picture over a file through the canvas (both tried with made-up ones, and both worked); to write or delete a file, or to start a program, through an add-on was not tried. The 512 MB of D14 and 10.1 is what the process is meant to stay under, not a bound that holds: it can pass it, before and after that step. Step TIMPU1S15 has narrowed it since; that version is in `main`, and nothing in a running server uses it: The reading process is ended when it reaches a mark of 471 MB. It can pass 512 MB when the server is busy: 645 MB was the most we saw, with the server held for 50 thousandths of a second at a time (up to 588 MB in the reviewer's own runs of that kind; 468 to 492 MB with a server that nothing held up on purpose). This is measured, not guaranteed. If the server is killed, an endless loop ends by itself about a second after the time for a page. In the two kinds of cases that D14 names it does not. The server's files and keys, and the writing over files, are closed to it in JavaScript only. Whoever gets around that has the rights of the server. It can still send out what it has: in the trial, on our test machine, a made-up secret arrived by UDP and inside a DNS question. What was tried against it since, and what was not, stands under D14. It is used for no customer.

`docs/design/part-40-documents.md`

Before:

> - The smallest example of the gap, for code that already runs in the process:

After:

> - What was tried against the row "Closed in JavaScript only": none of the 38 attacks of TIMPU1S17 got through (they went at the loading of native code, the paths of the canvas, the clocks and the check of a page's picture), nor did the runs of the reviewer of TIMPU1S18 with `require.cache`, `import` with a type and `node:async_hooks` (`test/doors.test.ts`, 43 answers). That holds in JavaScript only and proves no more than what was tried. Not tried: `module.register`, other events of `node:async_hooks` than `init` and `before`, `node:diagnostics_channel`, and making the closing of the canvas fail half-way. The hosted machine was not looked at. - The smallest example of the gap, for code that already runs in the process:

`docs/design/part-40-documents.md`

Before:

> - Whether a hosted function may start a process at all is untested (`docs/HUMAN_TODO.md`, 12.TIMP-10); `intake.documents` stays off until that is checked.

After:

> - Whether a hosted function may start a process at all is untested; `intake.documents` stays off, and the trial of `part-40.md`, 15.8, has taken the place of that check.

`docs/design/part-40-documents.md`

Before:

> `corrupt`. A decoder fault inside that shape needs the reader outside the server to remove.

After:

> `corrupt`. A decoder fault inside that shape stays possible as long as the server decodes; `part-40.md`, 15.1, point 3, would take the decoding out of it.

`docs/THREAT_MODEL.md`

Before:

> unless it is one whole baseline JPEG our own encoder writes: `oneBaselineJpeg`

After:

> unless it has the form of one whole baseline JPEG as our own encoder writes it: `oneBaselineJpeg`

`docs/THREAT_MODEL.md`

Before:

> only running the reader outside the server (its own machine or user) removes it |

After:

> no test rules one out, and the reader outside the server removes it only when the pictures are cut there too (`docs/design/part-40.md`, 15.1, point 3; not built) |

## Done when

- **The table, one row for each sentence:** above.
- **`grep -rn` over docs for what the change makes untrue:**

| Words | What stands there now | Why it is right |
| --- | --- | --- |
| "not in our main program" | nowhere | |
| "not in `main`" | about this process only in `docs/DECISIONS.md`: lines 10436 and 10438 ("D12 corrected") and my line that names them | dated records of 24 December, before the merge; that file only gets new lines. The others (parts 41, 45, 47, 50, 54, 58, `docs/README.md`, DECISIONS 8230 and 10617) speak of other tracks |
| "has not run yet" | `docs/DECISIONS.md` 10438, and my line that names it | the same dated record. Line 1091 is about a timer |
| "nobody has tried that" | D12, on starting a program through a program part; `docs/DECISIONS.md` 10437, the same | still so: S17 review found no add-on on the disk that starts one |
| "probably" | about this process only in `docs/DECISIONS.md` 10436, and my line that names it | dated record. The others are vendor notes (`docs/design/part-40-vendors/`), research, part 50 and DECISIONS 9645 |

- `pnpm test` of `doors.test.ts`, `host.test.ts` and `parent.test.ts`: 120 passed. Printed: `Doors attacked: 43`, none a hole; `Doors: 10 closed (...); 5 open (dgram, dns, listen, TCP handle, unix handle)`; `Memory: limit 512 MB, highest 476 MB (one large buffer)`.
- `timpu1-checks.mjs guard TIMPU1S19`: `timpu1 guard: nothing out of bounds`
- `node tools/verify.mjs --only check`: `verify: pnpm check ok`, exit 0. Run before one sentence of D12 got its last wording ("What was tried here ...") and before this report; run again after both.
- `timpu1-checks.mjs report TIMPU1S19`: run last.

Deviations: where the brief's statements and the reports differ, the reports were followed.
- **631 MB** (the reviewer's own runs) is in no report. The review of S15 has 489 to 588 MB for a caller held for 50 ms at a time. D12 says "up to 588 MB".
- **473 MB** as the lowest peak with an idle caller is in no report as such. S15 has "between 468 and 492 MB". D12 says so, and "a server that nothing held up on purpose" for "idle".
- **"In some rare cases"** (a killed server): no report measured how rare. It names the two known kinds now.
- **"The server decodes one page picture for each drawn page":** `cutBands`, `wholeImage` and `cropPlace` each decode it again, so one page can be decoded several times. The texts say "the picture of each page", without a number, and "would", because nothing calls it yet.
- **"`module.register` from inside a hook":** the review of S18 says only `module.register`, so D14 does too. In D12 the four ways stand without code names, with a reference to D14.
- **"Change a file: it worked"** holds for the canvas writing a picture. Changing one through another add-on was not tried, and D12 says so.
- **The 38 attacks** went at the clocks and the check of the picture too, not only at the closed files and keys. The texts say it.
- **10.1 and the threat model** said that the reader outside the server removes a decoder fault. It does so only when the pictures are cut there too (15.1, point 3), so both are corrected.
- **15.9** said that the track's lines on D12 give way to those of `main`. That is done, and taken again at the next merge it would have undone this step, so it is told as past.

Skipped: nothing. The hosted machine is the trial of `part-40.md`, 15.8, after the owner's yes.

For the chain session:
1. "In our main program" is true only from the merge of this branch on. If `main`'s row D12 changes before, this branch's text has to be kept for the process.
2. `autobuild/CHAIN_D.md`, "The reading process (TIMPU1)", still has the old text (not in `main`, 631 MB, 473 MB, "S17 has not run yet"). It is not mine to change.
3. Where do 631 and 473 MB come from? If a run of a reviewer is behind them, its report is missing.
4. `autobuild/FINDINGS.md`, the line of TIMPU1S17, says that only the reader outside the server removes a decoder fault; see Deviations.
5. `docs/design/part-46.md` line 612 says that TIMPU1 reads in its own process once D12 is answered. Section 15 of part 40 says otherwise and wins. `docs/design/part-45.md` line 30 lists the package as "branch TIMPU1".
6. `intake.documents` is not in the list of feature keys. The track that adds it has to add it switched off.
