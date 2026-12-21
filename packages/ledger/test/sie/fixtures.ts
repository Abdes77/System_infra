// Two SIE 4 exports and the file lines they must give, written by hand (T18PS08). The golden
// files `golden/small.se` and `golden/dims.se` hold the same lines, each ended by CR LF, as code
// page 437 bytes.
import type { SieExport, SieTrans } from '../../src/index.ts';

function line(account: string, amount: number, more: Partial<SieTrans> = {}): SieTrans {
  return { account, amount, costCenter: null, project: null, text: null, ...more };
}

export const SMALL: SieExport = {
  program: { name: 'ERP Platform', version: '1.0' },
  generatedOn: '2027-01-15',
  entity: { name: 'Exempel AB', orgNumber: '556677-8899' },
  chartType: 'BAS2014',
  currency: 'SEK',
  digits: 2,
  years: [
    { index: 0, start: '2026-01-01', end: '2026-12-31' },
    { index: -1, start: '2025-01-01', end: '2025-12-31' },
  ],
  accounts: [
    { number: '1910', name: 'Kassa', type: 'T', sru: '7281' },
    { number: '1930', name: 'Företagskonto', type: 'T', sru: '7281' },
    { number: '2611', name: 'Utgående moms 25 %', type: 'S', sru: null },
    { number: '3001', name: 'Försäljning varor 25 %', type: 'I', sru: '7410' },
    { number: '5010', name: 'Lokalhyra', type: 'K', sru: null },
  ],
  dimensions: [],
  objects: [],
  opening: [{ year: 0, account: '1930', amount: 1000000 }],
  closing: [
    { year: 0, account: '1910', amount: 125000 },
    { year: 0, account: '1930', amount: 800000 },
    { year: 0, account: '2611', amount: -25000 },
  ],
  results: [
    { year: 0, account: '3001', amount: -100000 },
    { year: 0, account: '5010', amount: 200000 },
  ],
  vouchers: [
    {
      series: 'A',
      number: '1',
      date: '2026-01-15',
      text: 'Kontantförsäljning',
      lines: [line('1910', 125000), line('3001', -100000), line('2611', -25000)],
    },
    {
      series: 'A',
      number: '2',
      date: '2026-01-31',
      text: 'Hyra januari',
      lines: [line('5010', 200000), line('1930', -200000)],
    },
  ],
};

export const SMALL_TEXT: string[] = [
  '#FLAGGA 0',
  '#PROGRAM "ERP Platform" "1.0"',
  '#FORMAT PC8',
  '#GEN 20270115',
  '#SIETYP 4',
  '#FNAMN "Exempel AB"',
  '#ORGNR 556677-8899',
  '#RAR 0 20260101 20261231',
  '#RAR -1 20250101 20251231',
  '#KPTYP BAS2014',
  '#VALUTA SEK',
  '#KONTO 1910 "Kassa"',
  '#KONTO 1930 "Företagskonto"',
  '#KONTO 2611 "Utgående moms 25 %"',
  '#KONTO 3001 "Försäljning varor 25 %"',
  '#KONTO 5010 "Lokalhyra"',
  '#KTYP 1910 T',
  '#KTYP 1930 T',
  '#KTYP 2611 S',
  '#KTYP 3001 I',
  '#KTYP 5010 K',
  '#SRU 1910 7281',
  '#SRU 1930 7281',
  '#SRU 3001 7410',
  '#IB 0 1930 10000.00',
  '#UB 0 1910 1250.00',
  '#UB 0 1930 8000.00',
  '#UB 0 2611 -250.00',
  '#RES 0 3001 -1000.00',
  '#RES 0 5010 2000.00',
  '#VER A 1 20260115 "Kontantförsäljning"',
  '{',
  '#TRANS 1910 {} 1250.00',
  '#TRANS 3001 {} -1000.00',
  '#TRANS 2611 {} -250.00',
  '}',
  '#VER A 2 20260131 "Hyra januari"',
  '{',
  '#TRANS 5010 {} 2000.00',
  '#TRANS 1930 {} -2000.00',
  '}',
];

/**
 * Dimensions and objects of both kinds (a project code with a space), lines with a cost centre,
 * a project, both and neither, a line text, an entity name and a voucher text with `"` and `\`,
 * an account name with a tab and one with `€` (outside code page 437, written `?`), a series that
 * needs quotes, balances of years 0 and -1, an amount below one unit, no org number, no chart type.
 */
export const DIMS: SieExport = {
  program: { name: 'ERP Platform', version: '1.0' },
  generatedOn: '2027-02-01',
  entity: { name: 'Dims "Test" AB', orgNumber: null },
  chartType: null,
  currency: 'EUR',
  digits: 2,
  years: [
    { index: 0, start: '2026-07-01', end: '2027-06-30' },
    { index: -1, start: '2025-07-01', end: '2026-06-30' },
  ],
  accounts: [
    { number: '1930', name: 'Bank\tkonto', type: 'T', sru: null },
    { number: '2440', name: 'Leverantörsskulder', type: 'S', sru: null },
    { number: '3010', name: 'Försäljning €', type: 'I', sru: '7410' },
    { number: '4010', name: 'Inköp', type: 'K', sru: null },
  ],
  dimensions: [
    { dim: 1, name: 'Kostnadsställe' },
    { dim: 6, name: 'Projekt' },
  ],
  objects: [
    { dim: 1, code: '100', name: 'Försäljning' },
    { dim: 1, code: '200', name: 'Inköp' },
    { dim: 6, code: 'P 1', name: 'Projekt ett' },
    { dim: 6, code: 'P-2', name: 'Projekt två' },
  ],
  opening: [
    { year: 0, account: '1930', amount: 50000 },
    { year: -1, account: '1930', amount: 20000 },
  ],
  closing: [
    { year: 0, account: '1930', amount: 50500 },
    { year: 0, account: '2440', amount: -1545 },
    { year: -1, account: '1930', amount: 50000 },
  ],
  results: [
    { year: 0, account: '3010', amount: -500 },
    { year: 0, account: '4010', amount: 1545 },
    { year: -1, account: '3010', amount: -30000 },
  ],
  vouchers: [
    {
      series: 'B 2',
      number: '7',
      date: '2026-08-03',
      text: 'Faktura "12" \\ kund',
      lines: [
        line('1930', 500),
        line('3010', -500, { costCenter: '100', project: 'P 1', text: 'Rad ett' }),
      ],
    },
    {
      series: 'A',
      number: '1',
      date: '2026-09-30',
      text: 'Inköp',
      lines: [
        line('4010', 1550, { costCenter: '200' }),
        line('4010', -5, { project: 'P-2' }),
        line('2440', -1545, { text: 'Leverantör' }),
      ],
    },
  ],
};

export const DIMS_TEXT: string[] = [
  '#FLAGGA 0',
  '#PROGRAM "ERP Platform" "1.0"',
  '#FORMAT PC8',
  '#GEN 20270201',
  '#SIETYP 4',
  String.raw`#FNAMN "Dims \"Test\" AB"`,
  '#RAR 0 20260701 20270630',
  '#RAR -1 20250701 20260630',
  '#VALUTA EUR',
  '#KONTO 1930 "Bank konto"',
  '#KONTO 2440 "Leverantörsskulder"',
  '#KONTO 3010 "Försäljning ?"',
  '#KONTO 4010 "Inköp"',
  '#KTYP 1930 T',
  '#KTYP 2440 S',
  '#KTYP 3010 I',
  '#KTYP 4010 K',
  '#SRU 3010 7410',
  '#DIM 1 "Kostnadsställe"',
  '#DIM 6 "Projekt"',
  '#OBJEKT 1 "100" "Försäljning"',
  '#OBJEKT 1 "200" "Inköp"',
  '#OBJEKT 6 "P 1" "Projekt ett"',
  '#OBJEKT 6 "P-2" "Projekt två"',
  '#IB 0 1930 500.00',
  '#IB -1 1930 200.00',
  '#UB 0 1930 505.00',
  '#UB 0 2440 -15.45',
  '#UB -1 1930 500.00',
  '#RES 0 3010 -5.00',
  '#RES 0 4010 15.45',
  '#RES -1 3010 -300.00',
  String.raw`#VER "B 2" 7 20260803 "Faktura \"12\" \\ kund"`,
  '{',
  '#TRANS 1930 {} 5.00',
  '#TRANS 3010 {1 "100" 6 "P 1"} -5.00 "" "Rad ett"',
  '}',
  '#VER A 1 20260930 "Inköp"',
  '{',
  '#TRANS 4010 {1 "200"} 15.50',
  '#TRANS 4010 {6 "P-2"} -0.05',
  '#TRANS 2440 {} -15.45 "" "Leverantör"',
  '}',
];
