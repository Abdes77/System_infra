# Review of TADRS02c

Seven problems found and repaired in the working tree, each with a test. No frozen contract file, brief, spec, gate script, fixture or wire was changed, and nothing was copied (no row in `THIRD_PARTY.md` is due).

How it was looked at: six extra broken speakers and several lists that hide a mistake, tried on the toy; and the real speakers of Meta, LinkedIn and TikTok from their own branches, run against this check in a scratch folder outside the repository (nothing of them was taken over). The builder's report says rightly that this had not been done.

## Found and changed

1. **High: the check did not fit Meta.** Meta writes an account as `act_1001`; the check only knew `1001` as a whole segment. With the real Meta speaker 21 creates were findings ("the id 5001 of another tenant is heard with the account 1001, not with 8998"), and an account that was named and not heard went unnoticed there. `namesAccount` in `check/heard.ts` knows both forms.
2. **Medium: another tenant's id that stands in the input alone was never tried.** A speaker that silently dropped another tenant's place passed, and so did one that changed the amount, the kind or the manager when an id was another tenant's. Now the ids of the input that stand in the request are tried too, and everything but the account must be heard as without it.
3. **Medium: an identity nobody hears.** When the speaker did not say the identity and `namedIds` forgot it too, nothing was found, although the table `Covers:` said the check itself holds LinkedIn's "the Page is named and not heard". It does now.
4. **Medium: `listAccounts` of TikTok could not hold.** Its requests go through accounts that only the cursor names, and four fixtures were findings with `notHeld` as the only way out. Google's fixtures have the same form (cursor in base64). In `listAccounts` alone, an account or manager now counts when the request names it and the cursor or the context gives it.
5. **Medium: LinkedIn's upload could not hold.** The platform gives the whole address: the id in it counted as "nobody gave", and a further query had to be refused although the speaker passes the address on whole. An id in a given address counts as given, and a further query is fine only where the speaker hears it in the input. A speaker that swallows it is still found.
6. **Low: a speaker that only looks at the end of the host passed.** `other-<host>` is tried as well.
7. **Low: a limit was not written down.** A member on `unheard` whose value leaves as another word (`calls` as `TRAFFIC`), when the speaker does not say it either, is not seen: by the brief only whole values count. It stands in the head of `speaker-check.ts` now.

`docs/DECISIONS.md`: two lines, for 1 to 5. One expression of an existing test names the third host; no test was loosened.

## For the tracks that move to this check

What was left with the real speakers, all of it from their lists or their side:

- LinkedIn: values in `alike.json` that no fixture has, and bytes heard as `$base64` instead of `$bytes`.
- Meta: `seen` on `unheard`, as the builder's report says.
- TikTok: its `unheard` allows null where the shared one wants the member missing, so its lists must be rewritten; its paths need `[]`; and its speaker hears `listLeads` without the header `x-lead-region`.

In these runs `namedIds` was taken from the speakers themselves and `malformed` was empty, so they say nothing about those two. Google and Microsoft have no speaker yet.

Left as it is: a request that names only an object may be heard with no account, also where a speaker could look the owner up. LinkedIn's speaker does so, and the builder's comment says it.

## Checked

- `C quick PS/`: 8 files, 640 tests passed; typecheck, lint and check exit 0. `C types`, `C free`, `C scope TADRS02c`: ok. All after the last change of code.
- The toy passes; each of the eight broken speakers or lists and the broken wire of the brief is found by its rule only.
- The full verify was started for TADRS02c over this code, just before this file was written. Its result is not known to me; the track session reads it.
