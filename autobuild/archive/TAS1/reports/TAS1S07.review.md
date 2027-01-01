# TAS1S07 · review

Two problems found, both repaired with a test. No hostile message of mine got a permit apart from the longer names of point 1.

## Found and changed

1. **Medium: the look for a longer name (F-94) missed names with a sign or a hyphen.** `isLonger` counted a sign that stands alone as a word. With a deal Norrvik beside "Norrvik - Syd", or Dal beside "Dal & Syd", "Set deal Norrvik stage to Lost" was saved unasked. The same happened with Berg-Old beside "Berg Old Syd", though the lookup treats those spellings as twins. Seen on the database for a member who may read them.
   Changed in `packages/server/src/assistant/resolve.ts`: a sign alone is no word, and the words before the last are compared as twins. This only asks more. Four cases added to `resolve.test.ts`, a sentence in `docs/HOWTO.md`, a line in `docs/DECISIONS.md`.
2. **Low: a record called "This" lost its name.** `Set deal "This" stage to Lost` gave a right permit, but `names` lacked the record, as if the open one was meant. TAS1S08 could not have seen that it was renamed in between (H13).
   Changed in `packages/server/src/assistant/turns/permit.ts` (`namesBehind`): the record's entry is found by the name that was said. Case added to `turn-permit.test.ts`.

## How far a longer name voids a permit

I keep the builder's "exactly one word more". The brief says "more words", but the frozen cases say "a word more or less" (rule 9), and the fact `id.deal.acme` says "exactly one word more" while the same world holds "Acme Holding AB" beside "Acme". Their saves of Acme would fail under the brief's wording. The reader's own look for shorter names also drops one word.
What stays open: "Set deal Sol stage to Lost" is saved on Sol when "Sol Syd AB" is there too. The typed name is then the whole label of the changed record. To ask there as well, change `isLonger` and that frozen fact together.

## Tried

- 35 messages, each for two members (contacts hidden; contacts to read only), through `namesIn`, `resolveNames` on the database and `readPermit`. The answers were every stretch of up to four words as record and as piece, with every readable field, both kinds, and no type or each type named in the message. They held denials, conditions, reports, jokes, half quotation marks, "not Lost", "Won Lost", "!!", grouped digits, and type words the member may not read or write. Permits came only for the names of point 1, for Sol, and for "This" in quotation marks, which is right.
- The probe was a temporary test file and is deleted. It did not go through `permitOf`; the builder's hostile tests do. For partly pasted text I read `typedParts` and the 17 cases of the builder, and wrote none of my own.

## Read and found right

- Rights: types and fields come from the user's own resolved configuration and policy; a hidden type or field is in neither the schema nor the request; the look for a longer name goes through the caller's record store, so a record they may not read changes nothing. People are visible to every member already.
- Once a turn: marker, lease and lock, the shared promise, and a permit handed out only after it was stored. An error leaves the marker, so it asks.
- The request: only the message, writable names and whether a record is open. Reports and audit rows hold no text.
- No word rule of our own in `turns/permit.ts`. `permit-forms.ts`, `decide.ts`, the frozen contracts, the injection cases and the evaluation cases are unchanged. No second implementation, no stub.
- The 24 orders: the four names without quotation marks (Dune 3 Industries, Grove 2 Industries, Novak, Okafor) have no longer one beside them in the world's list of facts. I read this and did not run it.

## Run on the final code

- `vitest run` of `turn-permit`, `permit-hostile`, `permit`, `resolve`, `injection-set`, `card`, `ai/model-callers` and `ai-eval/assistant-cases`: 8 files, 779 tests passed (`PGUSER=postgres`).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- Not run: the full `pnpm verify` (GitHub's run, order 1031). The builder's verify line is left open.

Frozen contract files changed by the step: none.
