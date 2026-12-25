# Texts of the source `microsoft_contacts`, for track TIMPVW

What Outlook contacts can say to the person who runs an import, for the screens TIMPVW builds. Held by
`packages/server/test/intake/sources/microsoft-notices.test.ts`: the tables "Notices" and "Objects" here, the catalogs and
the source must have the same codes, so change them together. Proven against a made-up mailbox only, never against Microsoft.

## Notices

In both locales, in code `t('connectors:importNotices.<code>', { count })`; a sentence with a count has a form for one (`<code>_one`). One
code may come with many pages: add the counts up by code, object and column and show each code once. `folder_gone` has no count, since one
folder may be reported more than once; `too_many_folders` counts only the folders of the page that met the limit, so it says "at least".

| Code | Question that gives it | Sentence | What the person should do | Key |
| --- | --- | --- | --- | --- |
| `changes_not_kept` | `read` contacts, last page | The next update will read all contacts again instead of only the changed ones, so it will take longer. | Nothing. The next update takes longer. | `connectors.importNotices.changes_not_kept` |
| `default_folder_unknown` | `read` contacts | We could not tell which Outlook folder is the main one for contacts, so contacts in the folders inside it may be missing. | Compare the number of contacts with Outlook. The usual cause is that the main folder (Contacts) is empty: if some are missing, put one contact into it and import again. | `connectors.importNotices.default_folder_unknown` |
| `folder_gone` | `read` contacts | At least one contact folder was deleted in Outlook while we were reading, so contacts from it may be missing. | If the folder was not meant to go, put it back in Outlook. Then import again. | `connectors.importNotices.folder_gone` |
| `group_gone` | `read` contact_groups | {{count}} distribution lists were deleted in Outlook while we were reading and are not included. | Nothing if it was meant. Else put the lists back in Outlook and import again. | `connectors.importNotices.group_gone` |
| `groups_not_given` | `objects` (object `contact_groups`) | Outlook did not give us the distribution lists of this account, so only the contacts can be imported. | Nothing. If the lists are needed, add them by hand. | `connectors.importNotices.groups_not_given` |
| `internal_address` | `read` contacts, column `email`, every page with such rows | {{count}} contacts have an address that only works inside a company's own mail system, so it was not used as their email address. | Look at contacts without an email address and add the normal address by hand. The address as Outlook has it stays in the column `emailAddresses`. | `connectors.importNotices.internal_address` |
| `members_cut` | `read` contact_groups | {{count}} distribution lists have more members than Outlook gave us, so some of their members are missing. | Compare the lists with Outlook and add the missing members by hand. | `connectors.importNotices.members_cut` |
| `too_many_folders` | `read` contacts | Outlook has more contact folders than we can read, so the contacts of at least {{count}} folders are missing. | Bring the contacts together in at most 200 folders besides the main one and import again. | `connectors.importNotices.too_many_folders` |

## Objects

`objects` answers the English label (server catalog). A screen takes the text of its own language by the object's key.

| Object | Label | Key |
| --- | --- | --- |
| `contacts` | Contacts | `connectors.microsoft_contacts.objects.contacts` |
| `contact_groups` | Distribution lists | `connectors.microsoft_contacts.objects.contact_groups` |

The default folder has no name from the source: the cell `folder` is empty for its people. The labels of the columns are
Microsoft's own names (`givenName`), not texts; TIMPVW needs words for them.

## Codes that end or delay a read: no texts yet

They are the kit's (TIMPV1), of every source; no catalog has texts for them and none was added. Proposed, under `connectors.importErrors.<code>`:

| Code | Proposed sentence | What the person should do |
| --- | --- | --- |
| `signed_out` | The sign-in of this connection has ended, so nothing more can be read. | Sign in again. With Outlook also when the company's rules ask for a new sign-in |
| `not_allowed` | This account is not allowed to read this data. | Ask the administrator of the account |
| `not_found` | There is nothing to read at the other end for this account. | Outlook: the mailbox is probably not in Microsoft's cloud; import a file |
| `rate_limited` | The other service asks us to slow down, so the import goes on by itself in a while. | Wait |
| `quota_spent` | The other service allows no more reading for now, so we try again every hour. | Wait; it stops after a day |
| `unavailable` | The other service does not answer, so we try again by ourselves. | Wait. Stopped with it: try again later; nobody counts as deleted |
| `cursor_expired` | The place in the import was lost, so everything has to be read again from the start. | Start again; nothing is lost |
| `too_large` | One part of the data is larger than we can read, so the import has stopped. | Tell support |
| `too_many_rows` | There are more rows than one import can take. | Bring in fewer rows, or use files |
| `too_many_bytes` | There is more data than one import can take. | Bring in less data, or use files |
| `bad_answer` | The other service sent an answer we cannot use, so the import has stopped. | Try again once, then tell support |
| `refused` | The other service refused our question, so the import has stopped. | Try again once, then tell support |
| `connection_off` | This connection is switched off, so nothing can be read. | Switch it on, or ask an administrator |

The codes of a failed sign-in (`/settings/connections?oauth=failed&code=...`) have no texts for that page either, which TOAU owes. They are not
only `oauth_...`: also `tenant_locked`, `connector_off`, `secrets_unavailable`, `connection_missing`, `connection_disabled` and codes of the gate.

## Screens owed (report of TIMPVMS09; none is built)

- **Platform picker and sign-in.** Outlook contacts in the picker and "Connect with Microsoft" (`connections.create`,
  `connections.oauth.start`, `connections.oauth.status`; the button is also owed by TOAU). Words for: an administrator must allow the app
  (text of HUMAN_TODO 12.TIMPVM-5), the company's rule stops the sign-in, the mailbox is not in the cloud (use a file).
- **Choice of what to import.** The two objects; folders (the source reads all of them and takes no choice: filter by the columns
  `parentFolderId` and `folder`); private matters (birthday, spouse, children) left out until the person asks for them.
- **Progress and result.** The two tables of codes above.

## What TIMPVW has to bound or know

- Of a row and a deletion of one id in one run the LATER one counts (Q40.340 of its spec says the row wins: that keeps a deleted person).
- Remove nobody for good before the read is `done`; keep `since` the same for one whole read.
- Keep the account's id (the answer of `account`) beside the mark and compare it before EVERY read: a new sign-in may be another mailbox.
- `unavailable` at the end is "not read", never "nobody there". A whole read that is `done` without a row and with `default_folder_unknown`
  and `changes_not_kept` says nothing about who is there: say so, and take nobody for deleted.
- After `changes_not_kept`, and after `cursor_expired` in a read of changes, start a WHOLE read (`since: null`): the old mark can fail each time.
  A whole read that ends so is started again, but not without end: say after a few times in a row that it did not work.
- With `too_many_folders` take nobody for deleted who is only missing from a whole read. Who moved into a folder left out, or into Deleted
  Items, is not named and stays as last read, until a WHOLE read without that notice. Two wrong deletions remain: two outages, one at each
  question for a person (put right by the next WHOLE read), and a move into a folder made during the read (by the next read of changes).
- Groups are read whole each time; no read names a deleted group, and after `group_gone` a missing group is not proof by itself.
- The lists other than rows give no wait (`Paged` has no `waitMs`): TIMPVW paces them. 1,000 deletions take 1,000 pages, at least 5 minutes.
