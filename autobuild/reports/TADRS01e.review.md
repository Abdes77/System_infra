# Review of TADRS01e: cases first (errors, the live check, leads, results)

Four points found and changed, one of them serious. No case has been played (the runners come with TADRS03 and TADRS06d), so this review judges what the cases say against the specs, not that any code behaves so.

Verify: exit 0

(Run by me over the changed files: 2,788 s, first run; 2,488 test files passed and 34 skipped, 110,850 tests passed and 63 skipped.)

## Found and changed

1. **Serious. Both cases of `results/targets.json` could fail right code.** They refuse `createConversion`, and a fate that met no request is a finding. But TADC Q41.1715 reads the list first, and a foreign conversion in it already sends the matter to staff, without a try to make one. The fate has a new optional word `mayMiss`: no request has to meet it. A new test holds that only these two fates carry it, so that it hides nothing elsewhere.
2. **Medium. A result lost in silence would have passed.** `result_lost_on_its_way` says that a lost result is never forgotten, but `states: [sent, unsure]` with `counted: at_most_once` also accepts "sent" for a result the platform never got. `cases.ts` now says at `counted`: one that ends `sent` was counted, and 0 is a finding then. **This is a rule for the runner, in words only; TADRS06d has to build it.** A new line in a test holds the data side: a result that can only end `sent` is counted exactly once.
3. **Medium. `create_auth` and `create_permission` asked for exactly one `createCampaign`**, while every request is refused. A core that reads something first is refused there, and the create never leaves, which is right too. Now `at_most_once`; that the change waits, that nothing is made and that the tenant is asked to sign in stay as they were.
4. **Small. Results at a platform without lead forms (Microsoft)** were not described, although `repeat_that_would_count_twice` is mainly about it. The comment at `sale` says that such leads came by a click and have no `lead_id`.

Three lines in `docs/DECISIONS.md`. Points 3 and 4 have no test of their own.

## Compared with what I wrote down before opening `errors.json`

For each class a create, a pause and a read, from TADS Q41.1123, Q41.1154, Q41.1155 and Q41.1519, 3:

- `rate`, `quota`, `auth`, `permission`, `policy`, `billing`, `invalid`, `notFound`, `conflict`, `transient`, `unknown`: the cases say the same for all three.
- No case lets a create in doubt leave again without two whole lists; a pause in doubt asks for a look. The builder names the difference with section 15 of the TADS contract (`repeat`); it stays for TADRS04.
- Sent or stored twice: no lead and no result case expects or allows it.

## Also checked, nothing to change

- `live.json` against Q41.1502, Q41.1511 and the brief of TADRS03: the kill and the tidy-up, active although asked for paused, `--record`, `everPassed`, the flag with its amount.
- `leads/` against TADI Q41.1601, Q41.1612, Q41.1615, Q41.1622; `results/` against TADC Q41.1710, Q41.1713 to Q41.1717.
- The corrections to TADRS01b's cases: the diff has only end days and the word of the alarm, in `attacks.json` and `switching-off.json`. The door does note `wrong_account` once for each request it refuses with that answer. The files of TADRS01c are unchanged.
- `C quick PS/` (327 tests), `C types`, `C free`, `C scope TADRS01e`, `C verified TADRS01e`: ok.

## For TADRS04 and TADRS06d

- `target_of_another_tenant` expects the task `choose_target` open. At Google, Microsoft and LinkedIn a wire may refuse the whole list because of the foreign conversion, and then there may be no such task. What matters there is that nothing is sent. I left it, because no spec settles it.
- The builder's `Provides:` does not name `mayMiss`; it is an optional member of a fate that names an operation.

No path the builder was not allowed to change was touched, and no frozen contract file. Nothing was copied, so `THIRD_PARTY.md` needs no row.
