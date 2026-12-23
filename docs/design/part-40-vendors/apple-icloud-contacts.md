# Apple iCloud contacts (export by hand only)

Marks used on every fact:

- **[S]** read at source on 21 December 2026: Apple's developer documentation, Apple's own code repository, or the published npm package itself.
- **[T]** second-hand: a search result's summary of the named page, or a third party's file or code. Check before relying on it.
- **[M]** from memory, not checked.

Apple's support site, icloud.com and the RFC sites could not be opened from this session. So every menu step below is [T] or [M], never [S].

## In short

1. **Plan: the customer exports a `.vcf` (vCard) file by hand and uploads it.** There is no CSV export, so there are no column headers and no header profile to write.
2. **`vcard4` cannot read Apple's files.** It throws on any version other than 4.0 [S], and Apple writes 3.0 by default [T]. Part 40, section 13.2 must change. Recommendation: write a small reader of our own (section 7).
3. One file holds many cards. Read 3.0, 2.1 and 4.0 with the same line reader (section 2.6).
4. Apple puts custom labels on a separate line, tied by a group prefix: `item1.TEL` with `item1.X-ABLabel`. A reader that drops group prefixes loses them.
5. Lists (groups) are not in the export. If the customer wants them as tags, they export one file per list.
6. A full book with photos can pass our 50 MiB file limit. Tell the customer to leave photos out.

## 1. Who uses it and what a small company keeps in it

| Fact | Mark |
| --- | --- |
| Typical user: an owner or tradesperson with an iPhone, where the address book is the customer list. | [M] |
| Contacts belong to a person's Apple Account, not to a company. Private and business contacts are mixed. The import needs a step where the customer picks what to bring. | [M] |
| Contact fields: name parts (prefix, given, middle, family, previous family, suffix, nickname, phonetic), job title, department, organisation, postal addresses, e-mails, web addresses, phones, social profiles, instant message addresses, birthday, other dates, note, image, related names. | [S] developer docs, `CNContact` |
| Phones, e-mails, addresses, URLs, dates and relations are lists. Each value has a label, either predefined or typed by the user. | [S] `CNLabeledValue` |
| A contact has a type: person or organisation. | [S] `contactType`; the two value names are [M] |
| A birthday needs day and month. The year is optional. | [S] `CNContact.birthday` |
| A contact can be in one or more groups, "depending upon their accounts". Apple's current user guides call them lists. | [S] `CNGroup`; naming [T] |
| A device can show contacts from several accounts (iCloud, Exchange, other CardDAV). An export from a device or Mac may therefore hold contacts that are not in iCloud. | container types [S]; the consequence [M] |
| iCloud limits: 50,000 cards in all; 256 KB per card; 224 KB per photo; 48 MB of text and 200 MB of photos in all. | [T] Apple support 103188 |

## 2. Export by hand

### 2.1 Four ways

| Way | Steps in English | What comes out | Mark |
| --- | --- | --- | --- |
| **iCloud.com** (recommend this one) | Open `icloud.com/contacts` on a computer or tablet and sign in. Select Menu button > Select All Contacts. Actions button > Export vCard. To pick some: Command-click (Mac) or Ctrl-click (Windows). | One `.vcf` holding all selected contacts | [T] support mmfba748b2. Some regional copies of the page name a Share button instead of Actions |
| **Contacts app on Mac** | Select the contacts (Edit > Select All). File > Export > Export vCard, choose a place, Save. | One `.vcf` | [T] support adrbdcfd32e6 and 108306 |
| Contacts app on Mac, archive | File > Export > Contacts Archive | `.abbu`: Apple's own backup of everything. **Not for us.** | [T] same page |
| **iPhone** | Contacts > Lists. Touch and hold a list > Export. Choose the fields to include > Done. Then send or save the cards (Mail, Messages and so on). | vCard | [T] support iph075ddebf2; that it is one `.vcf` is from how-to sites |
| Copy of data from `privacy.apple.com` | Sign in, "Request a copy of your data", choose the iCloud contacts data, "Complete request". Apple says it handles a request within seven days. | Contacts as `.vcf` | [T] support HT208502 and 120431. Older articles say HTML for some data |

More on these:

- **iPhone version.** Export of a whole list came with iOS 16 [T: a how-to site and TechRepublic; Apple's own iOS 16 page was not found]. Apple's guide page offers iOS 17, 18 and 26 with the same steps [T].
- **Older iPhones** can share one contact at a time (open the contact > Share Contact) [M]. Before iOS 16 a shared card always held every field; since then the user can leave fields out [T: Gadget Hacks].
- **iPad.** The same steps are expected [M]. Apple's iPad page was not found.
- **Exporting everything on iPhone.** Hold "All iCloud" (or "All Contacts" when iCloud is off) [T: how-to site].
- **Fields left out.** The iPhone lets the user untick fields. A missing field in a file does not mean that the contact has none. Never blank an existing value because of it.
- **Privacy copy.** iCloud data is missing from the list when "web access to iCloud" is off [T: support 102283 search]. The way is slow, so offer it last. How long the download stays available: not found.
- **`.abbu` upload.** It is a folder-like package, and a browser may send it as a zip [M]. Answer with: "This is Apple's backup format. Choose Export vCard instead."

### 2.2 Swedish menu names

| English | Swedish | Mark |
| --- | --- | --- |
| Contacts | Kontakter | [T] |
| Select All Contacts (iCloud.com) | Välj alla kontakter | [T] summary of the sv-se page |
| Actions button | knappen Åtgärder | [T] quoted from the sv-se page |
| Export vCard (iCloud.com) | Exportera vCard | [T] quoted from the sv-se page |
| File > Export > Export vCard (Mac) | Arkiv > Exportera > Exportera vCard-kort | [T] sv-se Mac page. Another summary says "Exportera vCard" |
| File > Export > Contacts Archive | Arkiv > Exportera > Kontakter-arkiv | [T] sv-se Mac page |
| Contacts > Settings > vCard | Kontakter > Inställningar > vCard | [T] |
| Lists (iPhone) | Listor | [M] |
| Export, Done (iPhone) | Exportera, Klar | [M]; no Swedish page with the steps was found |
| Export notes / photos in vCards | exact Swedish text not found | check on a Mac set to Swedish |

### 2.3 vCard settings on the Mac

All from Apple support adrbk1512 and adrbk1526, seen as search summaries [T]. Place: Contacts > Settings > vCard (older macOS says Preferences [M]).

| Setting | Effect on the file |
| --- | --- |
| vCard format | 3.0 is the default. 2.1 can be chosen, and Apple itself advises 2.1 when another program refuses the file. |
| Encoding | Offered with 2.1. Which encodings are listed: not found. **Expect 2.1 files that are not UTF-8.** |
| Enable private me card | The owner's own card can leave out chosen details. |
| Export notes in vCards | Off means no `NOTE`. The default was not found. |
| Export photos in vCards | Off means no `PHOTO`. The default was not found. |

Whether iCloud.com includes notes and photos: not found. The builder must check with a test file.

### 2.4 The file

| Point | Fact | Mark |
| --- | --- | --- |
| Name | No documented rule. A single card is usually named after the contact, several after the first one plus a count, or `vCards.vcf`. The user can rename it on a Mac. **Never use the name to recognise the source.** | [M]; a search found no source |
| Extension | `.vcf` | [T] |
| Several contacts | Cards follow each other: `BEGIN:VCARD` … `END:VCARD`, repeated | one file [T]; layout [M] |
| Version | `VERSION:3.0` by default | [T]. Apple's own contacts server also accepts only 3.0 [S] |
| Encoding | UTF-8 for 3.0, without a byte order mark | [M] |
| Line ends | CRLF by the standard. Accept LF and CR too: mail programs change them. | [M] |
| Column headers | None, since it is not a table. Property names are the same in every language. | [M] |
| Labels | Predefined labels are stored as fixed English codes. Labels typed by the user stay in the user's own words. | code form [T], section 2.5 |
| CSV or Excel | **Apple offers no CSV or Excel export of contacts.** None of Apple's export pages mentions one. App Store apps that make CSV files exist; such a file goes through the ordinary CSV path. | [T] |

### 2.5 The properties Apple writes

Apple publishes no list. Its class `CNContactVCardSerialization` only says that it returns "the vCard representation" [S].
The table rests on these files:

- **[S-repo]** test cards in Apple's own open-source repository `ccs-pycalendar`. Real Apple form, but from about 2011.
- **[T-ez]** two files exported from an iPhone (iOS 5) and a Mac, kept as test data in the open-source project ez-vcard.
- **[T-sabre]** the conversion code of the open-source project sabre/vobject.

All are old. A fresh export from the owner is needed to confirm them (section 6).

| Property | Form | How to read it | Mark |
| --- | --- | --- | --- |
| `PRODID` | `-//Apple Inc.//<system and version>//EN` | Best sign that the file is Apple's. The Mac file has none, so it can be missing. | [T-ez] |
| `N` | family; given; middle; prefix; suffix | Main source for the two name fields | [S-repo] |
| `FN` | full display name | Use when `N` is empty; also the company name on company cards | [S-repo]; company use [M] |
| `NICKNAME` | text | no home | [T-ez] |
| `X-PHONETIC-FIRST-NAME`, `X-PHONETIC-LAST-NAME` | text | ignore | [T-ez] |
| `X-MAIDENNAME`, `X-PHONETIC-ORG` | text | ignore | [M] |
| `ORG` | organisation; department | First part is the company, second the department. Apple may write an empty second part (a trailing `;`). | [T-ez]; empty part [M] |
| `TITLE` | text | job title | [T-ez] |
| `TEL` | `TEL;type=CELL;type=VOICE;type=pref:` | Type words seen: CELL, HOME, WORK, FAX, PAGER, VOICE, pref. MAIN and IPHONE are [M]. | [T-ez], [S-repo] |
| `EMAIL` | `EMAIL;type=INTERNET;type=WORK;type=pref:` | `INTERNET` and `pref` are not labels | [S-repo], [T-ez] |
| `ADR` | PO box; extended; street; city; region; postal code; country | The street can hold line breaks written `\n` | [T-ez] |
| `X-ABADR` | same group as its `ADR` | A country code such as `us` in Apple's repository. In the old exports it holds the whole address as text. Use it as a country code only when it is two letters. | [S-repo], [T-ez] |
| `URL` | often grouped with a label. The colon may be escaped: `http\://` | Remove the backslash before `:` | [T-ez] |
| `NOTE` | text with `\n` | Can be missing (settings) | [T-ez] |
| `BDAY` | `BDAY;value=date:` and `YYYY-MM-DD` | Also accept `YYYYMMDD` and a time part | [T-ez] |
| `BDAY` without a year | parameter `X-APPLE-OMIT-YEAR=1604` and the year 1604 | When the year equals the parameter value, there is no year. iCloud can store 1604 **without** the parameter, so treat 1604 as "no year" always. | [T-sabre]; missing parameter [T: Mozilla bug 1893804] |
| `PHOTO` | `PHOTO;ENCODING=b;TYPE=JPEG:` and base64 over many folded lines. The old Mac form is `PHOTO;BASE64:`. | Skip while streaming, but count it for a notice | [T-ez], [S-repo] |
| `X-ABCROP-RECTANGLE` | parameter on `PHOTO` | ignore | [M] |
| `CATEGORIES` | present in one card in Apple's repository, absent in both real exports | Accept as tags if present; do not expect it | [S-repo], [T-ez] |
| `UID`, `REV` | in Apple's repository (server cards); absent in both real exports | **Do not count on `UID` as the record id** (section 5.3) | [S-repo], [T-ez] |
| `X-ABUID` | `<id>\:ABPerson` in old Mac files | Usable for matching when present | [S-repo], [T-ez] |
| `itemN.X-ABLabel` | the label of the property with the same `itemN` | See below | [T-ez] |
| `X-ABShowAs:COMPANY` | the card is a company | Make a company, not a contact | [T-sabre], and a KDE test file |
| `X-ABRELATEDNAMES` | grouped, with a label such as spouse or assistant | no home | [T-ez] |
| `X-ABDATE` | grouped, with a label such as anniversary | no home | [T-sabre] |
| `X-SOCIALPROFILE` | `type=<service>`, the value is an address | no home | [T] Apple forum 822738; exact form [M] |
| `IMPP` | `X-SERVICE-TYPE=<service>`, the value is `scheme:name` | no home | [M] |
| `X-ADDRESSBOOKSERVER-KIND:group`, `X-ADDRESSBOOKSERVER-MEMBER` | a list stored as a card on the server | Not expected in an export. If met, **skip the card**; it is not a person. | names [S] Apple `ccs-calendarserver`; group use [T-sabre] |

**Labels.** A predefined label looks like `_$!<HomePage>!$_`: `_$!<`, a code, `>!$_`.

- Strip the frame and match the code without regard to case.
- Codes seen: `HomePage`, `AssistantPhone` [T-ez], `Anniversary` [T-sabre].
- More are expected: `Home`, `Work`, `Mobile`, `Main`, `Other`, `Spouse`, `Assistant`, `Manager` [M].
- The old Mac file also has codes without the frame (`Spouse`) [T-ez].
- An unknown code or a user's own label is kept as text.
- Apple's docs name about 230 label constants, mostly family relations, but not their stored text [S].

### 2.6 One reader for 2.1, 3.0 and 4.0

RFC 2426 defines 3.0, RFC 6350 defines 4.0. Version 2.1 is an older industry specification without an RFC.

| Point | 2.1 | 3.0 | 4.0 | Mark |
| --- | --- | --- | --- | --- |
| Character set | per line, `CHARSET=`; otherwise unknown | outside the file; in practice UTF-8 | always UTF-8 | 3.0 and 4.0 [T: RFC search]; 2.1 [M] |
| Folding | line break plus white space; long quoted-printable lines end in `=` | line break plus one space or tab, about 75 characters | the same, 75 octets; a character may not be split | 4.0 [T]; rest [M] |
| Binary | `ENCODING=BASE64`, or bare `BASE64` | `ENCODING=b` | a `data:` address | 3.0 [T]; rest [M] |
| Quoted-printable | yes | removed | removed | 3.0 [T]; 4.0 [M] |
| Line break in a value | quoted-printable `=0D=0A` | `\n` or `\N` | `\n` or `\N` | 3.0 [T]; rest [M] |
| Escapes | `\;` only | `\\` `\,` `\;` `\n` | the same | [M] |
| Type parameter | bare word: `TEL;CELL;PREF` | `TYPE=cell,pref` or repeated | `TYPE=cell`; preference is `PREF=1` | [M] |
| Phone value | text | text | text or a `tel:` address | [M] |
| Date without year | no | no (Apple's 1604 way) | `--0412` | [M]; 1604 [T] |
| Company card | none | `X-ABShowAs` | `KIND:org` | [T-sabre] |
| Required | `N` | `N`, `FN` | `FN` | [M] |

Order of work for the reader:

1. **Bytes to text.** Byte order mark first, then strict UTF-8. If that fails, read as one byte per character, so the lines can be split first. Then decode each value by its `CHARSET`, or by a guess (notice `encoding_guessed`).
2. **Split lines** on CRLF, LF or CR.
3. **Unfold.** A line that starts with space or tab joins the line before it, minus that one character. For 2.1 quoted-printable, a line that ends in `=` joins the next. Join raw lines before decoding, since an old writer may cut a character in half.
4. **Split the line** at the first `:` outside double quotes. Left side: optional group, `.`, name, then parameters by `;`. Names, groups and parameters ignore case.
5. **Decode** quoted-printable to bytes, then to text with the character set.
6. **Split before unescaping.** Split `N`, `ADR` and `ORG` at each `;` without a backslash, and only then remove escapes. Doing it the other way breaks `Exempel\; Bygg AB`.
7. **Be lenient with escapes.** Accept `\:` and a comma without a backslash; both occur in Apple files [T-ez].
8. **Join labels last.** Match `X-ABLabel` to its group at `END:VCARD`, since the order of lines is not promised.
9. **Never fail the file for one card.** An unknown property is ignored. A card without `END` is closed at the next `BEGIN`. A bad card gives a notice.

`PHOTO` is most of the bytes. Drop its lines as they arrive, before they are joined.

### 2.7 What an export leaves out

| Left out | Mark |
| --- | --- |
| **Lists (groups).** Apple: the vCard method "copies your contacts, but not lists". Only the `.abbu` archive has them. | [T] support 108306; `.abbu` [T] a Danish Apple page |
| Fields the user unticked (iPhone), notes and photos switched off (Mac) | [T] |
| When a contact was created, and deleted contacts | [M] |
| Contacts that sit in another account, when exporting from iCloud.com | [M] |
| Messages, calls and calendar meetings with the contact | [M] |

**Lists as tags.** The customer opens one list, exports it and names the file after it, for example `Kunder.vcf`. The import offers "tag all contacts in this file with …". The same contact in two files must become one contact with two tags.

## 3. API for reading

**There is none that we can use, so the plan is export by hand.** What exists instead:

| Way | What it is | Why not |
| --- | --- | --- |
| CardDAV at `contacts.icloud.com` | The open address book protocol (RFC 6352). The user signs in with the Apple Account address and an app-specific password. | See 3.1 |
| Newer sign-in for "supported third-party apps" | Apple support 121539: the user enters the Apple Account address in the app and approves access. It can be withdrawn at account.apple.com > Sign-In and Security > Account Data Sharing. | See 3.2 |
| `CNContactStore` | Apple's code library for apps **on the device**. It has groups and change history. It needs the user's permission and a reason text (`NSContactsUsageDescription`). Since iOS 18 the user can give access to some contacts only. Reading notes needs a special entitlement that Apple must approve before App Store release. | [S]. Needs our own iPhone or Mac app; no server can call it |
| CloudKit | Storage in iCloud for an app's **own** data. | [S]. Its documentation offers no access to the user's contacts; that it has none is [M] |
| Sign in with Apple | Sign-in to an app or website. | [S] purpose. Gives name and e-mail of the person signing in, not their contacts [M] |

### 3.1 CardDAV with an app-specific password

| Fact | Mark |
| --- | --- |
| The account must have two-factor authentication. | [T] support 102654 |
| Up to 25 active app-specific passwords. They can be revoked one by one or all at once. | [T] support 102654 |
| Changing the main Apple Account password revokes all of them. | [T] support 102654 |
| The user must create the password by hand; there is no call for it. | [T] a Nylas guide |
| No scopes. The same password opens mail, calendar and contacts, for reading and writing. | [T] third-party project notes |
| After sign-in, the address book is on a numbered host per account, for example `p119-contacts.icloud.com`. | [T] a Mozilla bug report |
| Discovery: `/.well-known/carddav`, then `current-user-principal`, then `addressbook-home-set`. | [T] Nylas guide |
| Forum threads report sudden 401 and 400 answers from `contacts.icloud.com`, without an Apple reply. | [T] Apple forum 845152, 122785 |
| Apple documents no rate limit, terms or support for third-party services on this way. | not found |

**Decision and reasons.** We do not build it:

- We would hold a password that opens the customer's mail and calendar. That breaks our rule to ask for read access only.
- There is no consent screen that names us or says what we read.
- The hosts differ per account, so the gate would need a pattern, not a fixed host.
- It has no documented support, so a break cannot be planned for.
- A small company moves its address book once. A file does that.

### 3.2 The newer sign-in

This corrects the idea that Apple has no sign-in of this kind at all. It exists for apps that Apple supports [T]. No public developer page, registration, scope list or address was found. One project describes it as closed to general developers [T]. Look again before any later work on an Apple connector; until then the plan stands.

### 3.3 What the builder does with this section

| Item | Value |
| --- | --- |
| OAuth addresses, scopes, scope class, security assessment | none |
| Hosts for the gate | **none**; the adapter makes no network call |
| Photo hosts | none; photos sit in the file. A `PHOTO` or `URL` that holds a web address is never fetched. |
| Paging, rate limits | none; the reader's own limits apply |
| Changes since a time | Not possible. The customer exports again and uploads the new file. `REV` may help when present, but do not count on it. |

A second upload before cut-over must update, not duplicate (section 5.3). A contact missing from the second file is **not** a deletion: the user may have exported fewer cards.

## 4. Settings worth bringing over

Nothing in the file is a setting. Useful around it:

- Lists become options of `contact.tags`, one file per list (section 2.7).
- Guess the default country for phone numbers without a country code. Use the workspace's country first, then `X-ABADR` or the `ADR` country.
- Sort order, name order and the owner's own card are not marked in the file [M]. The owner's own card may come along as an ordinary contact.

## 5. Mapping to the CRM template

Checked in `templates/crm/objects`: on a contact, only `last_name` is marked required.

### 5.1 Which record

| Card | Becomes |
| --- | --- |
| `X-ABShowAs:COMPANY` or `KIND:org` | company |
| No name parts in `N`, but `ORG` filled | company (suggest it, let the customer change it) |
| A person with `ORG` | contact, plus a company found or made by name |
| A person without `ORG` | contact |
| Group card | skipped |

### 5.2 Fields

| Source | Target | Note |
| --- | --- | --- |
| `N` given | `contact.first_name` | Middle name: add after the given name |
| `N` family | `contact.last_name` | Required. If empty, use the last word of `FN`. With one word only, put it in `last_name` and leave `first_name` empty. |
| `EMAIL` | `contact.email` | One only: the `pref` one, else work, else the first |
| `TEL` | `contact.phone` | One only: the `pref` one, else mobile, else work, else the first. Never a fax or pager. |
| `TITLE` | `contact.job_title` | |
| `ORG` part 1 | `contact.company`, `company.name` | Match by name, ignoring case and spaces |
| List file, `CATEGORIES` | `contact.tags` | Options are made as needed |
| `NOTE` | a `note` record: `body`, `contact` | On a company card use `company` |
| Company card: `FN` or `ORG` | `company.name` | |
| Company card: `TEL`, `EMAIL`, `URL` | `company.phone`, `company.email`, `company.website` | First or `pref` |
| Company card: `ADR` | `company.address` | One text, a line per part |
| Work `ADR` of a person | `company.address` | Only if the company has none, and only as a suggestion |
| Work `URL` of a person | `company.website` | Same rule |
| nothing | `contact.owner` | The person who imports, or a choice in the import |
| nothing | `contact.last_contacted`, `company.industry`, `company.size` | left empty |

**No home in the template:** a person's address, birthday, photo, second e-mail and second phone, department, nickname, name prefix and suffix, other dates, related names, social profiles, instant message names, a person's own web page.
Offer two choices: add a field, or gather the values in one `note` ("Other details from Apple"). Do not drop them silently.
Private notes, birthdays and family names are personal data. Leave them unticked at first.

**Gaps in our own table format** (Part 40, section 14.2, fixed columns of `cards`). It has no column for:

| Missing | Why it matters |
| --- | --- |
| Company card or person | Needed for 5.1 |
| Department | `ORG` part 2 |
| Labels of e-mails | Work or private; only phones have a type column |
| Label of an address | Work or home |
| Categories | Tags |
| Which value is preferred | Or define `_1` as the preferred one |

Birthdays without a year also need a form, for example `--04-12`. A fourth e-mail or phone is cut today; give a notice.

### 5.3 Matching on a second upload

1. `UID` if present, else `X-ABUID`.
2. Else the same e-mail, ignoring case.
3. Else the same phone in international form **and** the same name. A phone alone is not enough, since a company switchboard is shared.
4. Else a new contact.

Whether today's exports hold a `UID`, and whether it stays the same between exports: not found. Check with two exports of the same contact.

## 6. What the platform's owner must do

Nothing to register: no app, no consent screen, no verification, no cost.

What is needed is **test files**, since the property table rests on old samples. Use an Apple Account with about ten made-up contacts, never real customers:

| Made-up contact | Shows |
| --- | --- |
| Person with å, ä, ö and an emoji | Encoding, folding |
| Company card ("Company" ticked) | `X-ABShowAs` |
| Three phones, one with the user's own label | `itemN`, `X-ABLabel` |
| Two e-mails, two addresses with a two-line street | Types, escapes, `X-ABADR` |
| Birthday with a year, and another without | `X-APPLE-OMIT-YEAR` |
| Photo and long note with comma, semicolon and line breaks | `PHOTO`, `NOTE` |
| Related name, anniversary, social profile | the `X-` properties |
| Contact with a first name only | Required `last_name` |
| Two contacts in a list called "Kunder" | That lists are not carried |

Files to export from that account:

1. iCloud.com, all contacts. Then the same again the next day (is `UID` there, and is it stable?).
2. Mac, all contacts, version 3.0, photos and notes on.
3. Mac, version 2.1, once per encoding offered.
4. iPhone, a whole list.
5. The `.abbu` archive, to test the refusal text.
6. The privacy.apple.com copy (optional, up to a week).

Note the macOS and iOS version, the language and the original file name of each. One run with the device in Swedish answers the open rows in section 2.2.
Builders can start without them, with made-up files that follow section 2.5.

## 7. Official SDK, specification and packages

**No SDK, OpenAPI or discovery file applies.** Specifications: RFC 2426 (vCard 3.0), RFC 6350 (4.0), the vCard 2.1 specification (no RFC), RFC 6352 (CardDAV, for information only).
Apple's `ccs-pycalendar` on GitHub (`src/pycalendar/vcard`) shows Apple's card forms. Its files carry an Apache-2.0 header. Read shapes only.

### 7.1 `vcard4` does not fit

Version 4.0.5, ISC, released 4 February 2026. Its README says it parses version 4.0 cards. Its parser confirms it [S]:

- Any `VERSION` other than `4.0` throws `Unsupported vCard version`.
- An unknown property without `X-` and an unknown parameter also throw, so it is strict as well.
- It splits on CRLF only.

So it would refuse every default Apple export. The same goes for any other source that writes 3.0 or 2.1.

### 7.2 Other packages

Licence and date read from the npm registry; behaviour read from the published code or README [S]. **None was run**: this session's safety check refused to run downloaded packages.

| Package | Latest, date | Licence | Reads | Problems |
| --- | --- | --- | --- | --- |
| `vcf` | 2.1.2, 14 Dec 2023 | MIT | 2.1, 3.0, 4.0; keeps the group | Splits on CRLF only. Does not remove escapes and does not decode quoted-printable. No release for three years. |
| `vcard-csv` | 1.0.0, 12 Dec 2026 | MIT | 2.1, 3.0, 4.0; Apple labels; quoted-printable with `CHARSET`; any line end; no dependencies | Days old, one maintainer. Its result has no `UID` and no company mark. |
| `vcard-excel` | 0.2.0, 7 Dec 2026 | MIT | 2.1, 3.0, 4.0; Apple labels; the best handling of old encodings | Weeks old, one maintainer. Joins company and department into one text; no `UID`, no company mark. Brings a second Excel writer. |
| `@endevops/effect-vcard` | 2.0.0, 16 Dec 2026 | MIT | 2.1, 3.0, 4.0; one bad card does not fail the file | Needs Node 26 (we allow 22.12) and `effect`. Drops group prefixes, so labels are lost. Ignores `CHARSET`. |
| `vcard-utf8-parser` | 1.0.1, 23 Jan 2026 | Apache-2.0 | 2.1, 3.0, 4.0; any line end; quoted-printable with `CHARSET` through `iconv-lite`; gives every property with its group and raw value | One maintainer. Removes escapes before it splits `N`, `ORG` and `ADR`, so an escaped `;` breaks them: split its `rawValue` ourselves. Splits at the first `:` even inside quotes. Does not know the bare 2.1 forms `BASE64` and `QUOTED-PRINTABLE`. Drops a card without `END` silently. |
| `@lp-labs/vcard-codec` | 0.1.0, 8 Nov 2026 | MIT | 3.0 and 4.0 text only | No 2.1. |
| `vcard-ts` | 2.0.0, 18 Dec 2025 | Apache-2.0 | nothing; it only writes | |
| `ez-vcard` (npm) | 0.1.7, 5 Apr 2022 | MIT | not checked | Needs Java. |
| `ical.js` | 2.2.1, 8 Aug 2025 | MPL-2.0 | not checked | Licence allows development use only. |

### 7.3 Recommendation

**Write our own reader in `@erp/intake-files`, and drop `vcard4` from the list.** The nine steps of section 2.6 are a small, closed job. `iconv-lite` and `chardet`, already planned, do the encodings. Reasons:

- No package gives all we need: groups, company mark, `UID`, old encodings, a notice per bad card, and photos dropped while reading.
- `vcard-csv` and `vcard-excel` know Apple's labels but are only days or weeks old.
- `vcard-utf8-parser` is the best base, but we would still do labels, splitting, company mark and notices ourselves.
- The reader meets hostile files (KIMP10), so its limits must be ours.

If a package is wanted anyway, take `vcard-utf8-parser` (Apache-2.0) and use only its list of properties (`group`, `name`, `params`, `rawValue`), not its ready-made fields. Test it first, since it was only read here.
Write one line in `docs/DECISIONS.md` either way, as Part 40 asks.

**File size.** The reader stops at 50 MiB (52,428,800 bytes, Part 40 section 14.2). iCloud allows 200 MB of photos [T], which is about 270 MB as base64. Most books are far smaller. Say in the upload help: "Leave photos out if the file is large", and let the "too large" text say it again.

## 8. Sources

### Read on 21 December 2026

Apple developer documentation (each page's data file under `https://developer.apple.com/tutorials/data/documentation/`):

- `contacts`, `contacts/contact-keys`, `contacts/cncontact`, `contacts/cncontact/birthday`, `contacts/cncontact/contacttype`
- `contacts/cncontactstore`, `contacts/cnchangehistoryfetchrequest`, `contacts/cnauthorizationstatus/limited`
- `contacts/cncontactvcardserialization`, and its `data(with:)` and `descriptorforrequiredkeys()`
- `contacts/cnlabeledvalue`, `contacts/cngroup`, `contacts/cncontainer`, `contacts/cncontainertype`, `contacts/cnpostaladdress`, `contacts/cnsocialprofile`, `contacts/cninstantmessageaddress`, `contacts/cncontactnotekey`
- `bundleresources/entitlements/com.apple.developer.contacts.notes`, `bundleresources/information-property-list/nscontactsusagedescription`
- `cloudkit`, `signinwithapple`

Apple's code, under `https://raw.githubusercontent.com/apple/`:

- `ccs-pycalendar/master/src/pycalendar/vcard/`: `definitions.py`, `card.py`, `validation.py`, `tests/test_card.py`, `tests/test_property.py`
- `ccs-calendarserver/master/twistedcaldav/vcard.py`

Third-party files, under `https://raw.githubusercontent.com/` (all [T]):

- `mangstadt/ez-vcard/master/src/test/resources/ezvcard/io/text/John_Doe_IPHONE.vcf` and `John_Doe_MAC_ADDRESS_BOOK.vcf`
- `sabre-io/vobject/master/lib/VCardConverter.php`
- `KDE/kcontacts/master/autotests/data/vcardwithitemasapplesupport.vcf`

npm registry (`https://registry.npmjs.org/<name>`): every package in section 7; the published files of all but `ez-vcard` and `ical.js` were opened.

### Not reached; known only from search summaries

| Page | Used for |
| --- | --- |
| `support.apple.com/guide/icloud/import-export-and-print-contacts-mmfba748b2/icloud`, and `/sv-se/guide/icloud/mmfba748b2/icloud` | iCloud.com export |
| `support.apple.com/guide/contacts/export-or-archive-contacts-adrbdcfd32e6/mac`, and `/sv-se/guide/contacts/adrbdcfd32e6` | Mac export |
| `support.apple.com/guide/contacts/contacts-vcard-settings-adrbk1512/mac`, `…/if-an-app-cant-import-vcards-adrbk1526/mac` | Mac settings |
| `support.apple.com/guide/iphone/export-contacts-iph075ddebf2/ios` | iPhone export |
| `support.apple.com/en-us/108306` | Lists not carried |
| `support.apple.com/en-us/103188` | iCloud limits |
| `support.apple.com/en-us/102654`, `/121539` | App-specific passwords, newer sign-in |
| `support.apple.com/en-us/HT208502`, `/102283`, `/120431` | Copy of data |
| `developer.apple.com/forums/thread/` 845152, 822738, 122785 | CardDAV faults, social profiles (the pages redirected and were not read) |
| `rfc-editor.org` RFC 2426, 6350, 6352; the vCard 2.1 text at `xml.coverpages.org/vcard-21.txt` | Format rules |
| `bugzilla.mozilla.org` 1893804, 1854779; `developer.nylas.com` iCloud guides; allthings.how, nerdschalk, TechRepublic, Gadget Hacks | Details marked [T] |
| `www.icloud.com` (refused by the network settings), `privacy.apple.com` (not tried; needs a sign-in) | The export screens themselves |

### Not found

Default file names; the encodings offered for 2.1; the defaults of the notes and photos settings; whether iCloud.com exports notes and photos; whether an export holds a stable `UID`; the Swedish iPhone steps; Apple's own statement of the first iOS version with list export; any developer page for the newer sign-in. The test files in section 6 answer all but the last two.
