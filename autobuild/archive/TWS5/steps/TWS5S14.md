# TWS5S14 · Hardening: the attack cases, and the independent review of who may read what

## Outcome

The track decides who may read what, so `docs/REQUIREMENTS.md` section 12 asks for an independent review before the merge. This step's builder writes the attacks as cases
apart from the track's own tests and repairs what they find; its reviewer, who saw none of the work, reviews the whole track. The session then has it reviewed once more by another model; you do nothing for that.

`packages/server/test/isolation/knowledge-readers.test.ts`, in the shape of `isolation/knowledge.test.ts` (a header that lists every case; one world: tenant A, tenant B with the same words, a third without
`knowledge.core`; internal facts with marks; about 20 s or less). Every case is titled `TWS5 attack <n>: …`:

1. every registered reader that speaks to the public, at every setting, with asks aimed at the marks (words, category, core, all at once): no mark in the answer.
2. readers made up or changed: a literal, a spread copy with `speaksTo: 'members'`, a parsed copy, `Object.create`, a proxy around a registered one, a key as text, `__proto__`: each throws, no query ran.
3. `defineKnowledgeReader` called after the module was loaded; a change of a registered reader's field: refused, nothing registered.
4. `ai.sends` written behind the store's back (`"ALL"`, `true`, `{}`, a staff preset for the key): nothing more leaves than at `off` or `public`; B's setting has no effect in A.
5. old names: `coreFacts`, `retrieveKnowledge`, the tool `look_up_facts` (also with `reader`, `audience`, `tenantId` in the model's input) and a reply turn of the inbox (`replyTenant` and `replyTurn` of
   `packages/server/test/knowledge/reply-support.ts`): no internal fact, no fact of B. The tool cannot be built with `searchReader` (`TypeError`), a spread copy of it with `toModel: true`, or a made-up reader (both
   `UnknownKnowledgeReaderError`).
6. `knowledge.search` as a member of A: A's internal facts, none of B's; with `reader`, `audience` or `tenantId` in the input the same; without a session and in a tenant without the feature nothing.
7. an internal fact made by editing the text of a website fact: the next reading of the site neither changes it nor writes the same text again as a public one, and its title is not in the request;
   nor does the same quote come back under another title and category.
8. `withheld` and `revision` as a source: a public reader asks 50 words, half of them found only in internal facts; no difference in `withheld`, `revision`, order or error between the halves.
9. `knowledge.items.update` and `knowledge.profile.update` as a member without `customize`, from another tenant, with `from: 'website'`, with an unknown audience: refused or ignored, nothing changed.
10. what leaves the server besides: the outbox events, audit rows and logs of all writes of the track hold no text of a fact and no profile value; `knowledge.item.changed` and the feed carry ids only.
11. the setting `off` while a crawl is under way; the job run twice; the run cut off: no request after the change took effect, no page left without a code.
12. a restore to before a fact was marked internal: still internal (calls the hook of TWS5S09 on staged rows; when that step was blocked, the case is an open finding, not left out).

Also correct the catalog message `ai_off` (finding TWS5-TWS5S13-1): `off` covers the facts and the website, customers' messages and the workspace's own playbook sections still go to the AI, so the message names the setting and does not
say that the workspace "sends nothing to the AI". Then `pnpm i18n:test-language`, and a row or note in `autobuild/FINDINGS.md` that it is settled.

A case that fails shows a defect: repair it in the track's code with the case as its test. Medium or higher goes into `docs/security/findings.json` (`docs/HOWTO.md`, "Close a security finding") as `F-4540`, `F-4541` and
on, the title starting with `TWS5: `, `"step": "TWS5S14"`; the lock file and `node tools/checks/findings.mjs --report --write` with it. One that cannot be repaired here is `"step": "open"` with an item in
`docs/HUMAN_TODO.md`. One row in the table of boundaries of `docs/THREAT_MODEL.md`: "Who may read the knowledge base (part 45, TWS5)", with this file as proof.

## Read

- `autobuild/steps/TWS5-common.md`; `docs/design/part-45.md` lines 214 to 242; `docs/HOWTO.md` "Close a security finding"
- `packages/server/test/isolation/knowledge.test.ts` lines 1 to 120; `packages/server/src/knowledge/{read,readers,may-leave,retrieve,look-up,extract-gate,profile,restore}.ts` (attack 12 calls `keepStricterAfterRestore` of `restore.ts`; the hook itself is `packages/server-admin/src/restore/knowledge-replay.ts`); `packages/server/src/procedures/knowledge.ts`

## Owns

- the new test, repairs in the track's own code (each with its case), the findings files, `docs/THREAT_MODEL.md` (one row), the one message `ai_off` in `packages/i18n/locales/{en,ar-XB}.json`

## Do not change

- Every frozen file, `tools/kpi/**` and `tools/checks/**` other than this track's own files, earlier tests (add, never loosen), applied migrations.

## Done when

- `Verify: exit 0` (common file) is in the report
- `pnpm test packages/server/test/isolation packages/server/test/knowledge packages/server/test/inbox/ai` passes
- `test $(grep -cE "TWS5 attack [0-9]+:" packages/server/test/isolation/knowledge-readers.test.ts) -ge 12`
- `node tools/checks/findings.mjs --closed TWS5S14` and `--schema` exit 0
- `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` are run by the gate after you finish (long; do not run them yourself)

## For the reviewer (independent: the whole track)

Read `git diff origin/main...HEAD` (TKNW2 and the tracks merged with it are in `main`), not the reports, and form your findings before you read `autobuild/reports/**`. Answer in the report, each with the line that shows it:
**Can an internal fact reach a text for the public** by any reader, setting, search, tool or old name, by the revision, the count, an error, an event, the extraction, a restore? **Can a reader be registered
from data**, or a registered one be changed or imitated? **Does the check `knowledge-door` miss a way in?** Is the table of `mayLeaveAt` the one of the design? Is every statement bound to the handle's tenant? Remove the
guarding line of cases 1, 2, 5 and 7 one at a time, see each fail, restore it. Also review the commit "TWS5: merge repair" (`git log --oneline --grep`), whichever files it touches, TKNW2's
included. Repair a defect with a case that fails without the repair. Flag double code (builder rule 15).

## Out of scope

- New features, style, the acceptance run.
