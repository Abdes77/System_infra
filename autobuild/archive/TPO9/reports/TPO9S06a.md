STATUS: DONE

Verify: full `pnpm verify` not run, as the brief says (TPO9S02 and TPO9S10 run it). The gate's four commands were run.
Package tests: 3.1 s (`npx vitest run packages/posts`: 13 files, 962 tests passed).

## Done when
- `test/read-doc.test.ts`: a good document comes back equal; wrong type, missing and extra member at each level with its path; every limit at and above (bytes: 262,144 taken, 262,145 refused); getters, proxies, a cycle, very deep, sparse and class values; `fast-check` over `fc.anything()`, alone and placed in a good document. Passes.
- `test/signs.test.ts`: each clause of the hidden signs, phone numbers and mail addresses with a text that has it and one that has not; time for 200,000 signs at most 40 times that for 20,000 (with a floor of 1 ms) for the worst kinds. Passes.
- Gate: `node autobuild/steps/tpo9-checks.mjs step TPO9S06a` printed `tpo9 step TPO9S06a: ok`; `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` each exit 0.

## Built
- `packages/posts/src/check/read-doc.ts` (`readDoc`), `packages/posts/src/check/signs.ts` (`hiddenSigns`, `phonesIn`, `mailsIn`).
- `mailsIn` is the existing one of `src/finders.ts`, now exported from that file and re-exported by `signs.ts`; the entry `src/index.ts` is unchanged.
- Three lines in `docs/DECISIONS.md`: joiners, phone numbers without a country, limits of `readDoc`.
- No package searched or added: the brief says written by hand.

Deviations:
- A transparent Proxy cannot be told from a plain object in JavaScript (no Node built-in in `src`), so it is read as one. A Proxy that throws, is revoked or tells no true length is a fault.
- Limits the brief does not name: at most 100 wishes and 100 facts in one claim; the answer names at most 50 faults of the document (plus one for the byte limit) and 10 for each channel.
- Known misses of the phone rule (in `docs/DECISIONS.md`): a number after other digits that begins with a group of three before a space; two numbers side by side with 15 digits or fewer together count as one.

Skipped: none.
