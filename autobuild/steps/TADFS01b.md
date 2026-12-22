# TADFS01b · Read Meta's pages: changing, manager, open points

## Outcome

The research document is complete: the 16 operations that change something, our manager account, and an answer or
an honest "not found" for every open point. These requests spend money or make things that cannot be undone.

## Read

- autobuild/steps/TADF-common.md (all of it)
- `node autobuild/steps/tadf-checks.mjs show facts 704 716 717 718 719 720 721 722 723 724 725 726 727 decisions`
- `sed -n 96,152p docs/research/advertising-managed-accounts.md`
- docs/research/advertising-wire-meta.md (what TADFS01a wrote)
- Meta's pages

## Owns

- docs/research/advertising-wire-meta.md: `## Changing` and `## Open points`, more rows in `## Tables`; corrections of the first part are named in the report
- .tmp/meta-pages/** (git-ignored)

## Do not change

- `src/wire.ts`, `autobuild/steps/tadf-checks.mjs`, every other package

## Rules

Sections: createCampaign, createAdGroup, createAd, uploadImage, uploadVideo, setStatus, setBudget, setEndDay,
setBid, setAccountCap, createLeadForm, subscribeLeads, createConversion, sendResults, createAccount,
requestIdentity. Each operation is one section `### <operation>` with the lines `- Method and path:`, `- Fields:` (type and limit
of each), `- Answer:`, `- Errors:`, `- Page:` (addresses), `- Read: YYYY-MM-DD`, `- Confirmed: yes` or
`no`, `- Not confirmed:` (what, or "nothing"). After a label stands text or an indented sub-list.

`## Open points`, each with the answer, its page, or "found nowhere":

- does a new `spend_cap` count only what is spent after it is set, and does `amount_spent` start again;
- the **smallest `spend_cap`** Meta takes, per kind of currency; the unit when written;
- the host for `/advideos` with `file_url` (`graph.facebook.com` or another);
- `UNFOUND` for `end_advertiser` and `media_agency`, in Meta's own words;
- payor and beneficiary for places in the European Union (`dsa_payor`, `dsa_beneficiary` or account defaults):
  required when, for which countries, refused how;
- what each change answers on success (`success`, id, `events_received`), and what partly taken results look like;
- the greatest age of a result, and whether a value of 0 is allowed;
- special categories: Meta's value for none, the limits on age, place and radius;
- the exact names of all switches for Meta's own changes to a creative, and for the shop (into `## Tables`);
- which operations need the Page's token.
- Save the text of every page you open to `.tmp/meta-pages/<short name>.txt` (first line the address, then
  the text without scripts and tags) and name the file on the `- Page:` line. Later agents search there.
- Where a page says something else than the spec: `Page differs:` in that section with both statements; the
  page wins. If a page cannot be opened, use the research and write `- Confirmed: no`. Quote at most one
  sentence of a page at a time.
- What stands in the spec's or the common file's text without a page is a question, not a fact.
- `Plan changes needed:` in the report lists each later brief that a finding makes wrong, with the
  correction, or says `none`.

## Done when

- `node autobuild/steps/tadf-checks.mjs research b` passes: 31 operations and all sections
- each open point above has its own entry
- the report has the lines `Not confirmed:` and `Plan changes needed:` (this one also repeats what TADFS01a listed and is still open)

## Out of scope

- Any file under `packages/`; HUMAN_TODO lines (TADFS16).

## For the reviewer

- Open the page of **every** operation of this step and compare method, path, field names, types, units and answer. Money first: cap, budget, bid.
- Check each open point's answer against the page it names; bring the builder's `Plan changes needed:` up to date, because the orchestrator acts on it.
