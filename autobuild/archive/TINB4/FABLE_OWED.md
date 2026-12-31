# Fable reviews of track TINB4: none is owed

**Closed on 31 December 2026.** The one review on Fable that the rules require before the merge was done on the whole
track: every line of `packages`, `apps`, `templates` and `tools` against main ac70546ee, read at 575e3fa900 by an agent
that did not see the work, for tenant isolation and permissions. No way across a tenant; two findings of medium weight
(F-TINB4-14 and F-TINB4-15) and lower ones. What was repaired is in `reports/TINB4closing-repairs.md`; the repairs were
read three times on Opus by one fresh agent (its findings M1 and N1, both on F-TINB4-14, were repaired too; last word: PASS).
It covers every step in the table below, and also these, which the table never had: TINB4S06, S06b, S06c, S06d, S08e,
S08f, S08g, S08h, S08i and the merge of main ac70546ee. The plan review is closed as done on Opus. The merges of main
833fdb67bb and ebb138158a came later and were read on Opus, which the rule of 22 December 2026 takes as sufficient.

The list as it stood before:

Fable reviews wait for the owner (autobuild/CHAIN.md, "Fable reviews wait for the owner"). Each
review below was done on Opus at high effort, by an agent that did not see the work; the Fable
second look is owed. At closing this file moves to `autobuild/archive/TINB4/FABLE_OWED.md` and
the same lines go into the trunk's `autobuild/FABLE_OWED.md`.

| Step | What Fable was to do | Commits |
| --- | --- | --- |
| plan review | completeness and architecture critic of the plan (run on Opus at high) | `PLAN_REVIEW.md` |
| TINB4S01 | independent review of tenant 3630, 3631 and the lead fields (tenant isolation) done on Opus at high; Fable second look owed. The Opus reviewer read the builder's report before forming its own findings, so do not count that review as blind | git log --oneline --grep '^TINB4S01' |
| TINB4S03 | independent review of matching and of which keys attach an identity (lead isolation) done on Opus at high; one high problem repaired (a typed key could attach the person who later proves it); Fable second look owed | git log --oneline --grep '^TINB4S03' |
| merge of TINB2 | independent review of the merge (which lead an identity joins, what the AI reads of a lead) done on Opus at high; Fable second look owed | 45f5d8f45 and the commit after it; `autobuild/archive/TINB4/reports/TINB4mergeTINB2.review.md` |
| TINB4S04 | independent review of mergeLeads and the job inbox.leads.merge (system store writes, tenant isolation) done on Opus at high; four faults repaired; Fable second look owed. The Opus reviewer had read the builder's report first, so do not count that review as blind | git log --oneline --grep '^TINB4S04' |
| TINB4S07a | independent review of the lead writes (system store writes, member edits) done on Opus at high; three problems repaired, migration 3633 added; Fable second look owed. The Opus reviewer had read the builder's report first, so do not count that review as blind | git log --oneline --grep '^TINB4S07a' |
| TINB4S07b | independent review of the assess job (tenant data to a model, system writes, a visitor's words kept out) done on Opus at high; four problems repaired; Fable second look owed | git log --oneline --grep '^TINB4S07b' |
| TINB4S08 | independent review of the nine lead procedures (permissions, what a caller may see) done on Opus at high; two problems repaired, one serious; Fable second look owed. The Opus reviewer had read the builder's report first, so do not count that review as blind | git log --oneline --grep '^TINB4S08' |
| TINB4S08b | independent review of what a merge confirmation covers (permissions) and of the cap on staff notices done on Opus at high; four problems repaired; Fable second look owed | git log --oneline --grep '^TINB4S08b' |
| TINB4S08c | independent review of what an email's sender proves for merges and assessments (isolation between customers) done on Opus at high; two problems repaired; Fable second look owed. The Opus reviewer had read the builder's report first, so do not count that review as blind (TINB4S09 reviews it blind) | git log --oneline --grep '^TINB4S08c' |
| TINB4mergeMain | independent review of the merge with main (booking rights, staff notices, forged mail) done on Opus at high, blind; four problems repaired, two of them MUST; Fable second look owed | f5f1912d7 and the commit after it; `autobuild/archive/TINB4/reports/TINB4mergeMain.review.md` |
| TINB4S08d | independent review of what an unproven email's facts may do on a lead done on Opus at high; three problems repaired; Fable second look owed. The Opus reviewer had the builder's report before its own findings, so do not count that review as blind (TINB4S09 reviews it blind) | git log --oneline --grep '^TINB4S08d' |
| TINB4S08j | independent review of who is told that a fact is unconfirmed, and of the reasons without values (permissions, what a caller may see), done on Opus at high, blind, because the account's Fable usage could not be read; Fable second look owed | git log --oneline --grep '^TINB4S08j' |
| TINB4S09 | independent whole-track review (merges, suggestions, lead writes, model input, conversation keys, permissions) done on Opus at high, blind, by four agents (reports `TINB4S09.review-a.md` to `-d.md`), because the account's Fable usage could not be read; Fable second look owed | git log --oneline --grep '^TINB4S09' |
| merge of main b7b7de539b | independent review of the merge done on Opus at high, blind: PASS; Fable second look owed | d2d9bbe429; `autobuild/archive/TINB4/reports/TINB4mergemain5.review.md` |
| merges of main c504fa1d67, ce3475a2dd and 44b7b2e62c | independent reviews of the merges done on Opus at high, blind: PASS; Fable second look owed | 052273f09e, e11da9ee7b, 117c4f3e86; `autobuild/archive/TINB4/reports/TINB4S11-documents.review.md` (part A), `TINB4mergemain7.review.md` |
