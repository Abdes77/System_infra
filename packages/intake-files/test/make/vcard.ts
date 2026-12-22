// The vCard files. What each one must give is in `test/cases/vcard.ts`.
import { cp1252, joined, lines, type Maker, repeated, utf8, utf16 } from './bytes.ts';

/** One card of a version with its property lines. */
const card = (version: string, ...properties: string[]): string =>
  lines('BEGIN:VCARD', `VERSION:${version}`, ...properties, 'END:VCARD');

const SIMPLE = card('3.0', 'N:Doe;Jane;;;', 'FN:Jane Doe', 'TEL;TYPE=WORK:+44 20 1', 'UID:u-1');

export const fixed = {
  'version-21': () =>
    utf8(
      card(
        '2.1',
        'N:Doe;Jane',
        'FN:Jane Doe',
        'ORG:Acme Ltd;Sales',
        'TITLE:Buyer',
        'TEL;WORK;VOICE:+44 20 1234',
        'TEL;PREF;HOME;FAX:+44 20 5678',
        'EMAIL;INTERNET:jane@example.com',
        'ADR;WORK:;;12 High Street;London;;SW1A 1AA;United Kingdom',
        'URL:https://example.com/jane',
        'BDAY:19960415',
        'NOTE:Met in May',
        'PHOTO;JPEG;ENCODING=BASE64:',
        ' /9j/4AAQSkZJRgABAQAAAQABAAD/2wBD',
        ' AAgGBgcGBQgHBwcJCQgKDBQNDAsLDBk=',
        '',
        'UID:card-21',
      ),
    ),
  'version-30': () =>
    utf8(
      card(
        '3.0',
        'PRODID:-//Example//Address Book//EN',
        'N:Müller;Jürgen;Karl;Dr.;Jr.',
        'FN:Dr. Jürgen Müller',
        'ORG:Müller GmbH',
        'TITLE:Geschäftsführer',
        'EMAIL;TYPE=INTERNET;TYPE=WORK:j@example.com',
        'EMAIL;TYPE=HOME:privat@example.com',
        'TEL;TYPE=WORK;TYPE=VOICE:+49 30 1',
        'TEL;TYPE=CELL,PREF:+49 170 2',
        'TEL:+49 30 3',
        'ADR;TYPE=WORK:PO Box 7;Suite 2;1 Main St;Springfield;IL;62701;USA',
        'PHOTO;ENCODING=b;TYPE=JPEG:/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJ',
        ' CQgKDBQNDAsLDBk=',
        'URL:https://example.com',
        'BDAY:1996-04-15',
        'NOTE:VIP',
        'UID:card-30',
      ),
    ),
  'version-40': () =>
    utf8(
      card(
        '4.0',
        'KIND:individual',
        'FN:Ana García',
        'N:García;Ana;;;',
        'ORG:Ejemplo S.L.;Ventas;Madrid',
        'TITLE:Directora',
        'EMAIL;TYPE=work:ana@example.com',
        'TEL;PREF=1;TYPE="voice,home":+34 91 1',
        'TEL;TYPE=cell:+34 600 2',
        'ADR;TYPE=work:;;Calle Mayor 1;Madrid;Madrid;28013;España',
        'URL:https://example.com/ana',
        'BDAY:19960415',
        'NOTE:uno\\, dos',
        'UID:urn:uuid:4fbe8971-0bc3-424c-9c26-36c3e1eff6b1',
      ),
    ),
  'several-cards': () =>
    utf8(
      `${card('2.1', 'N:One;Card', 'FN:Card One', 'TEL;CELL:1')}${card(
        '3.0',
        'N:Two;Card;;;',
        'FN:Card Two',
        'TEL;TYPE=HOME:2',
      )}\r\n${card('4.0', 'FN:Card Three', 'TEL;TYPE=work:3')}`,
    ),
  folded: () =>
    utf8(
      card(
        '3.0',
        'N:Doe;Jane;;;',
        'FN:Jane',
        '  Doe',
        'NOTE:This is a lo',
        ' ng note',
        '\t with a tab fold',
        'TEL;TYPE=WO',
        ' RK;TYPE=VOICE:+1 5',
        ' 55 0100',
      ),
    ),
  'quoted-printable': () =>
    utf8(
      card(
        '2.1',
        'N;CHARSET=ISO-8859-1;ENCODING=QUOTED-PRINTABLE:M=FCller;J=FCrgen',
        'FN;CHARSET=ISO-8859-1;ENCODING=QUOTED-PRINTABLE:J=FCrgen M=FCller',
        'TITLE;QUOTED-PRINTABLE;CHARSET=ISO-8859-1:Gesch=E4ftsf=FChrer',
        'TEL;CELL;ENCODING=QUOTED-PRINTABLE:+49=20170=20=',
        '1',
        'NOTE;ENCODING=QUOTED-PRINTABLE;CHARSET=UTF-8:Zeile eins=0AZeile zw=',
        'ei: 1 =3D 1, caf=C3=',
        '=A9',
      ),
    ),
  'windows-1252': () =>
    cp1252(
      card(
        '2.1',
        'N:Lefèvre;François',
        'FN:François Lefèvre',
        'NOTE:Le client a été rappelé à Besançon après la fête, déjà prévenu',
      ),
    ),
  'quoted-printable-no-charset': () =>
    utf8(
      card(
        '2.1',
        'N:Lefevre;Paul',
        'FN:Paul Lefevre',
        'NOTE;ENCODING=QUOTED-PRINTABLE:Le client a =E9t=E9 rappel=E9 apr=E8s la f=EAte, d=E9j=E0 pr=E9venu',
      ),
    ),
  groups: () =>
    utf8(
      card(
        '3.0',
        'N:Curie;Marie;;;',
        'FN:Marie Curie',
        'EMAIL;type=INTERNET;type=HOME;type=pref:marie@example.com',
        'item1.TEL;type=pref:+33 1 1',
        'item1.X-ABLabel:Office',
        'TEL;type=IPHONE;type=CELL;type=VOICE;type=pref:+33 6 2',
        'item2.ADR;type=HOME;type=pref:;;5 Rue de Rivoli;Paris;;75001;France',
        'item2.X-ABADR:fr',
      ),
    ),
  escaped: () =>
    utf8(
      card(
        '3.0',
        'N:Smith\\; Jones;Al;;;',
        'FN:Al Smith\\; Jones',
        'ORG:Smith\\; Sons;R\\, D',
        'ADR:;;Unit 5\\; rear;Leeds;;LS1;UK',
        'NOTE:line one\\nline two\\, with \\; and C:\\\\new',
      ),
    ),
  'quoted-types': () =>
    utf8(
      card(
        '4.0',
        'FN:Q',
        'TEL;TYPE="home,voice":1',
        'TEL;TYPE="WORK";TYPE="FAX":2',
        'ADR;LABEL="Main: 1; W1";TYPE=home:;;1 Main Road;London;;W1;UK',
      ),
    ),
  'four-phones': () =>
    utf8(
      card(
        '3.0',
        'FN:Many',
        'TEL;TYPE=WORK:1',
        'EMAIL:a@example.com',
        'TEL:2',
        'EMAIL:b@example.com',
        'TEL;TYPE=CELL:3',
        'TEL;TYPE=HOME:4',
        'EMAIL:c@example.com',
        'EMAIL:d@example.com',
        'EMAIL:e@example.com',
      ) + card('3.0', 'FN:Few', 'TEL:5'),
    ),
  'lf-rows': () => utf8((SIMPLE + SIMPLE.replace('u-1', 'u-2')).replaceAll('\r\n', '\n')),
  'no-full-name': () =>
    utf8(
      card('3.0', 'N:Doe;Jane;;;') +
        card('3.0', 'N:Only;;;;') +
        card('4.0', 'FN:Just A Name') +
        card('3.0', 'N:;Cher;;;'),
    ),
  'unknown-version': () =>
    utf8(card('5.0', 'N:Doe;Jane;;;', 'FN:Jane Doe', 'TEL;TYPE=WORK,VOICE:1', 'NOTE:a\\, b')),
  birthdays: () =>
    utf8(
      card('4.0', 'FN:A', 'BDAY:19960415') +
        card('3.0', 'FN:B', 'BDAY;VALUE=date:1996-04-15') +
        card('4.0', 'FN:C', 'BDAY:--0415') +
        card('3.0', 'FN:D', 'BDAY:--04-15'),
    ),
  'lower-case': () =>
    utf8(
      lines(
        'begin:vcard',
        'version:3.0',
        'n:Doe;Jane;;;',
        'fn:Jane Doe',
        'tel;type=Work:1',
        'end:vcard',
      ),
    ),
  'first-of-many': () =>
    utf8(
      card(
        '3.0',
        'FN:Two Homes',
        'ADR;TYPE=HOME:;;First 1;Rome;;001;Italy',
        'ADR;TYPE=WORK:;;Second 2;Milan;;002;Italy',
        'URL:https://one.example.com',
        'URL:https://two.example.com',
        'NOTE:first note',
        'NOTE:second note',
      ),
    ),
  'utf16le-mark': () =>
    utf16(`\uFEFF${card('3.0', 'N:Çelik;Zoë;;;', 'FN:Zoë Çelik', 'NOTE:日本')}`, 'le'),
} satisfies Record<string, Maker>;

export const hostile = {
  'cut-off': () =>
    utf8(
      card('3.0', 'FN:A', 'TEL:1') +
        card('3.0', 'FN:B', 'TEL:2') +
        lines('BEGIN:VCARD', 'VERSION:3.0', 'FN:C') +
        'TEL:3',
    ),
  'cut-off-only': () => utf8('BEGIN:VCARD\r\nVERSION:3.0\r\nN:Doe;Jane;;;\r\nFN:Jane D'),
  'soft-breaks-2mb': () =>
    joined(
      utf8(`${lines('BEGIN:VCARD', 'VERSION:2.1', 'FN:Soft')}NOTE;ENCODING=QUOTED-PRINTABLE:`),
      repeated('a=\r\n', 500_000),
      utf8(lines('b', 'TEL;WORK:1', 'END:VCARD')),
    ),
  'folds-2mb': () =>
    joined(
      utf8(`${lines('BEGIN:VCARD', 'VERSION:3.0', 'FN:Folds')}NOTE:x`),
      repeated('\r\n a', 500_000),
      utf8(lines('', 'TEL;TYPE=WORK:1', 'END:VCARD')),
    ),
  'proto-property': () =>
    utf8(
      card(
        '3.0',
        '__PROTO__:polluted',
        '__proto__;TYPE=x:polluted',
        'CONSTRUCTOR:polluted',
        'toString:polluted',
        'FN:Safe',
        'TEL;__PROTO__=polluted;TYPE=HOME:1',
        'TEL;TYPE=constructor:2',
        '__proto__.EMAIL:a@example.com',
      ),
    ),
  'begin-without-end': () => repeated('BEGIN:VCARD\r\nVERSION:3.0\r\nFN:A\r\n', 20_000),
  'phones-100000': () =>
    joined(
      utf8(lines('BEGIN:VCARD', 'VERSION:3.0', 'FN:Phones')),
      repeated('TEL:1\r\n', 100_000),
      utf8(lines('END:VCARD')),
    ),
  'rows-over': () => repeated(card('3.0', 'FN:A'), 1_001),
  'cells-over': () => repeated(card('3.0', 'FN:A'), 100),
} satisfies Record<string, Maker>;
