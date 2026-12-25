# Draft for TAS1S07: the rule as a plain script

- `check.mjs`: rules W1 to W3 and 1 to 12 of the brief, and the word lists (`LISTS`). Short and unformatted: read it, write it anew in TypeScript.
- `hostile.mjs`: about 90 messages, the first member of `T(…)` is the hole (H1 to H12), `ok` an order that must pass, `ask` one that is asked; the fourth is the number of changes that must be kept.
- `brute.mjs`: 19 messages, every wrong or partial answer made of up to a few words of each.
- `data.mjs`: two types, records, people; `alone` runs TAS8's check by itself.

To run it: a copy of TAS8's `permit.ts` beside these files, its four imports pointed at the packages, then `node --experimental-transform-types hostile.mjs`.
With `permit.ts` of c3279f492: hostile 0 wrong, brute 0 wrong saves in 131,985 answers, TAS8's check alone keeps something in about 40 of the hostile messages. The names here come from a list, not from the database; the holes H13 to H18 are not in the scripts.
The brief is right where the two differ.
