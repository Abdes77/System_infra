// `toUbl` for type 380 (design part 15, D18 and 4.2): the fixed identifiers, the root, amount
// printing, the RangeError cases, absent members, `Percent` for `O` and the schema order. The byte
// comparison with the golden files is `golden.test.ts`; every output here is read back with the
// strict `readXml`, so each one is also in exactly `writeXml`'s format.
import { describe, expect, it } from 'vitest';
import type { EInvoice } from '../src/index.ts';
import { CUSTOMIZATION_ID, PROFILE_ID, toUbl } from '../src/index.ts';
import { SAMPLE_NAMES, SAMPLES } from './samples.ts';
import { type ReadNode, readXml } from './xml-read.ts';

function sample(name: string): EInvoice {
  const doc = SAMPLES[name];
  if (!doc) throw new Error(`no sample ${name}`);
  return structuredClone(doc);
}

function changed(f: (doc: EInvoice) => void, name = 'domestic-se'): EInvoice {
  const doc = sample(name);
  f(doc);
  return doc;
}

function root(doc: EInvoice): ReadNode {
  return readXml(toUbl(doc)).root;
}

function kids(node: ReadNode, name: string): ReadNode[] {
  return node.children.filter((c) => c.name === name);
}

/** Every node reached by the `/`-separated path of element names below `node`. */
function at(node: ReadNode, path: string): ReadNode[] {
  return path.split('/').reduce<ReadNode[]>((xs, s) => xs.flatMap((x) => kids(x, s)), [node]);
}

function texts(node: ReadNode, path: string): (string | null)[] {
  return at(node, path).map((n) => n.text);
}

function attr(node: ReadNode, name: string): string | undefined {
  return node.attrs.find(([k]) => k === name)?.[1];
}

function names(node: ReadNode | undefined): string[] {
  return node ? node.children.map((c) => c.name) : [];
}

/** Every element name anywhere in the document. */
function allNames(node: ReadNode): string[] {
  return [node.name, ...node.children.flatMap(allNames)];
}

/** Every member set, so every element this step writes appears. */
function full(): EInvoice {
  return changed((d) => {
    d.orderReference = 'PO-1';
    d.paymentTerms = '30 dagar netto';
    d.deliveryCountry = 'NO';
    d.seller.taxRegistrationId = 'Godkänd för F-skatt';
    d.seller.city = 'Stockholm';
    d.seller.postalCode = '111 34';
    d.seller.addressLines = ['Sveavägen 44', 'Plan 3', 'Box 17'];
    d.seller.email = 'faktura@akesson.example';
    d.buyer.taxRegistrationId = 'Godkänd för F-skatt';
    const line = d.lines[0];
    if (line) line.description = 'Arkitektur och granskning';
  });
}

const TOP_ORDER = [
  'cbc:CustomizationID',
  'cbc:ProfileID',
  'cbc:ID',
  'cbc:IssueDate',
  'cbc:DueDate',
  'cbc:InvoiceTypeCode',
  'cbc:Note',
  'cbc:DocumentCurrencyCode',
  'cbc:TaxCurrencyCode',
  'cbc:BuyerReference',
  'cac:OrderReference',
  'cac:BillingReference',
  'cac:AccountingSupplierParty',
  'cac:AccountingCustomerParty',
  'cac:Delivery',
  'cac:PaymentMeans',
  'cac:PaymentTerms',
  'cac:TaxTotal',
  'cac:LegalMonetaryTotal',
  'cac:InvoiceLine',
];

/** True when `list` uses only names of `order`, never going back in it. */
function inOrder(list: string[], order: string[]): boolean {
  let k = -1;
  for (const n of list) {
    const i = order.indexOf(n);
    if (i < k || i < 0) return false;
    k = i;
  }
  return true;
}

describe('toUbl: header', () => {
  it('fixes CustomizationID and ProfileID (BR-01, PEPPOL-EN16931-R001, R004, R007)', () => {
    expect(CUSTOMIZATION_ID).toBe(
      'urn:cen.eu:en16931:2017#compliant#urn:fdc:peppol.eu:2017:poacc:billing:3.0',
    );
    expect(PROFILE_ID).toBe('urn:fdc:peppol.eu:2017:poacc:billing:01:1.0');
    for (const name of SAMPLE_NAMES) {
      const r = root(sample(name));
      expect(texts(r, 'cbc:CustomizationID')).toEqual([CUSTOMIZATION_ID]);
      expect(texts(r, 'cbc:ProfileID')).toEqual([PROFILE_ID]);
      // R001 and R007: the process is given in the form urn:fdc:peppol.eu:2017:poacc:billing:NN:1.0
      expect(PROFILE_ID).toMatch(/^urn:fdc:peppol\.eu:2017:poacc:billing:[0-9]{2}:1\.0$/);
      // R004: the specification identifier starts with the Peppol BIS Billing 3.0 value
      expect(
        CUSTOMIZATION_ID.startsWith(
          'urn:cen.eu:en16931:2017#compliant#urn:fdc:peppol.eu:2017:poacc:billing:3.0',
        ),
      ).toBe(true);
    }
  });

  it('writes the same identifiers whatever the document holds', () => {
    const r = root(full());
    expect(r.children[0]?.name).toBe('cbc:CustomizationID');
    expect(r.children[0]?.text).toBe(CUSTOMIZATION_ID);
    expect(r.children[1]?.name).toBe('cbc:ProfileID');
    expect(r.children[1]?.text).toBe(PROFILE_ID);
    expect(texts(r, 'cbc:InvoiceTypeCode')).toEqual(['380']);
  });

  it('writes the declaration, the Invoice root and the three namespaces', () => {
    const xml = toUbl(sample('domestic-se'));
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<Invoice ')).toBe(true);
    expect(xml.endsWith('</Invoice>\n')).toBe(true);
    const r = readXml(xml).root;
    expect(r.name).toBe('Invoice');
    expect(r.attrs).toEqual([
      ['xmlns', 'urn:oasis:names:specification:ubl:schema:xsd:Invoice-2'],
      ['xmlns:cac', 'urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2'],
      ['xmlns:cbc', 'urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2'],
    ]);
  });
});

describe('toUbl: amounts', () => {
  const amountRe = /<cbc:[A-Za-z]*Amount currencyID="([A-Z]{3})">(-?[0-9]+)(?:\.([0-9]+))?</g;

  for (const digits of [0, 2, 3]) {
    it(`prints every amount with exactly ${digits} decimals and its currencyID`, () => {
      const doc = changed((d) => {
        d.digits = digits;
      });
      const found = [...toUbl(doc).matchAll(amountRe)];
      // 1 tax total, 2 x 2 subtotal amounts, 4 totals, 3 x 2 line amounts, 1 allowance
      expect(found.length).toBe(16);
      for (const m of found) {
        expect(m[1]).toBe('SEK');
        expect((m[3] ?? '').length).toBe(digits);
      }
    });
  }

  it('places the decimal point by digits, in integer arithmetic', () => {
    const cases: [number, number, string][] = [
      [12500, 0, '12500'],
      [12500, 2, '125.00'],
      [12500, 3, '12.500'],
      [5, 2, '0.05'],
      [5, 3, '0.005'],
      [-5, 2, '-0.05'],
      [-5, 0, '-5'],
      [-12345, 3, '-12.345'],
      [0, 2, '0.00'],
      [0, 0, '0'],
      [-0, 2, '0.00'],
      [-0, 0, '0'],
      [7, 4, '0.0007'],
      [Number.MAX_SAFE_INTEGER, 2, '90071992547409.91'],
      [-Number.MAX_SAFE_INTEGER, 4, '-900719925474.0991'],
    ];
    for (const [value, digits, text] of cases) {
      const r = root(
        changed((d) => {
          d.digits = digits;
          const line = d.lines[0];
          if (line) line.netAmount = value;
        }),
      );
      const node = at(r, 'cac:InvoiceLine/cbc:LineExtensionAmount')[0];
      expect(node?.text, `${value} with ${digits}`).toBe(text);
      expect(node && attr(node, 'currencyID')).toBe('SEK');
    }
  });

  it('never writes a negative zero', () => {
    const xml = toUbl(
      changed((d) => {
        d.totals.tax = -0;
        const row = d.taxRows[0];
        if (row) row.tax = -0;
      }),
    );
    expect(xml).not.toMatch(/>-0(\.0+)?</);
  });

  it('takes currencyID from doc.currency', () => {
    const xml = toUbl(
      changed((d) => {
        d.currency = 'EUR';
      }),
    );
    expect(xml).not.toContain('currencyID="SEK"');
    expect(xml).toContain('<cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode>');
    expect(xml).toContain('<cbc:PayableAmount currencyID="EUR">22353.40</cbc:PayableAmount>');
  });

  it('writes the line discount as an allowance with reason 95, none for null or 0', () => {
    const r = root(sample('domestic-se'));
    const lines = kids(r, 'cac:InvoiceLine');
    expect(lines.map((l) => kids(l, 'cac:AllowanceCharge').length)).toEqual([0, 1, 0]);
    const zero = root(
      changed((d) => {
        for (const l of d.lines) l.discount = 0;
      }),
    );
    expect(allNames(zero)).not.toContain('cac:AllowanceCharge');
  });

  it('writes quantities and rates as given', () => {
    const r = root(
      changed((d) => {
        const line = d.lines[0];
        if (line) {
          line.quantity = '-0.000001';
          line.rate = '12.50';
        }
      }),
    );
    expect(texts(r, 'cac:InvoiceLine/cbc:InvoicedQuantity')[0]).toBe('-0.000001');
    expect(texts(r, 'cac:InvoiceLine/cac:Item/cac:ClassifiedTaxCategory/cbc:Percent')[0]).toBe(
      '12.50',
    );
  });
});

describe('toUbl: RangeError for what it cannot write', () => {
  const cases: [string, (d: EInvoice) => void][] = [
    [
      'type code 381 (T15XS06)',
      (d) => {
        (d as { typeCode: number }).typeCode = 381;
      },
    ],
    [
      'type code 386',
      (d) => {
        (d as { typeCode: number }).typeCode = 386;
      },
    ],
    [
      'digits 5',
      (d) => {
        d.digits = 5;
      },
    ],
    [
      'digits -1',
      (d) => {
        d.digits = -1;
      },
    ],
    [
      'digits 1.5',
      (d) => {
        d.digits = 1.5;
      },
    ],
    [
      'digits NaN',
      (d) => {
        d.digits = Number.NaN;
      },
    ],
    [
      'line net 1.5',
      (d) => {
        if (d.lines[0]) d.lines[0].netAmount = 1.5;
      },
    ],
    [
      'line price NaN',
      (d) => {
        if (d.lines[0]) d.lines[0].price = Number.NaN;
      },
    ],
    [
      'line discount 0.5',
      (d) => {
        if (d.lines[1]) d.lines[1].discount = 0.5;
      },
    ],
    [
      'tax row taxable Infinity',
      (d) => {
        if (d.taxRows[0]) d.taxRows[0].taxable = Number.POSITIVE_INFINITY;
      },
    ],
    [
      'tax row tax above the safe integers',
      (d) => {
        if (d.taxRows[0]) d.taxRows[0].tax = 2 ** 53;
      },
    ],
    [
      'payable 2^53',
      (d) => {
        d.totals.payable = 2 ** 53;
      },
    ],
    [
      'line net total below the safe integers',
      (d) => {
        d.totals.lineNet = -(2 ** 53);
      },
    ],
    [
      'tax total as text',
      (d) => {
        (d.totals as { tax: unknown }).tax = '428868';
      },
    ],
    [
      'quantity 1,5',
      (d) => {
        if (d.lines[0]) d.lines[0].quantity = '1,5';
      },
    ],
    [
      'quantity 1.',
      (d) => {
        if (d.lines[0]) d.lines[0].quantity = '1.';
      },
    ],
    [
      'quantity .5',
      (d) => {
        if (d.lines[0]) d.lines[0].quantity = '.5';
      },
    ],
    [
      'quantity 1e3',
      (d) => {
        if (d.lines[0]) d.lines[0].quantity = '1e3';
      },
    ],
    [
      'quantity empty',
      (d) => {
        if (d.lines[0]) d.lines[0].quantity = '';
      },
    ],
    [
      'quantity +1',
      (d) => {
        if (d.lines[0]) d.lines[0].quantity = '+1';
      },
    ],
    [
      'line rate -25',
      (d) => {
        if (d.lines[0]) d.lines[0].rate = '-25';
      },
    ],
    [
      'line rate 25%',
      (d) => {
        if (d.lines[0]) d.lines[0].rate = '25%';
      },
    ],
    [
      'tax row rate empty',
      (d) => {
        if (d.taxRows[0]) d.taxRows[0].rate = '';
      },
    ],
    [
      'control character in the note',
      (d) => {
        d.note = `a${String.fromCharCode(1)}`;
      },
    ],
    [
      'lone surrogate in an item name',
      (d) => {
        if (d.lines[0]) d.lines[0].itemName = `x${String.fromCharCode(0xd800)}`;
      },
    ],
    [
      'U+FFFF in the buyer name',
      (d) => {
        d.buyer.name = `B${String.fromCharCode(0xffff)}`;
      },
    ],
  ];
  for (const [what, f] of cases) {
    it(what, () => {
      expect(() => toUbl(changed(f))).toThrow(RangeError);
    });
  }

  it('writes everything else as given (judging it is checkInvoice)', () => {
    const r = root(
      changed((d) => {
        d.issueDate = 'not a date';
        d.currency = 'sek';
        d.buyer.country = 'Sverige';
        const row = d.taxRows[0];
        if (row) {
          row.exemptionCode = 'VATEX-EU-79-C';
          row.exemptionText = 'on an S row';
        }
      }),
    );
    expect(texts(r, 'cbc:IssueDate')).toEqual(['not a date']);
    expect(texts(r, 'cbc:DocumentCurrencyCode')).toEqual(['sek']);
    expect(
      texts(
        r,
        'cac:AccountingCustomerParty/cac:Party/cac:PostalAddress/cac:Country/cbc:IdentificationCode',
      ),
    ).toEqual(['Sverige']);
    expect(
      texts(r, 'cac:TaxTotal/cac:TaxSubtotal/cac:TaxCategory/cbc:TaxExemptionReasonCode'),
    ).toEqual(['VATEX-EU-79-C']);
  });

  it('escapes text it can write', () => {
    const r = root(
      changed((d) => {
        d.buyer.name = `<B & "C"> 'D'`;
      }),
    );
    expect(
      texts(r, 'cac:AccountingCustomerParty/cac:Party/cac:PartyLegalEntity/cbc:RegistrationName'),
    ).toEqual([`<B & "C"> 'D'`]);
  });
});

describe('toUbl: absent members', () => {
  const optional: [string, (d: EInvoice, v: string | null) => void, string][] = [
    [
      'dueDate',
      (d, v) => {
        d.dueDate = v;
      },
      'cbc:DueDate',
    ],
    [
      'note',
      (d, v) => {
        d.note = v;
      },
      'cbc:Note',
    ],
    [
      'buyerReference',
      (d, v) => {
        d.buyerReference = v;
      },
      'cbc:BuyerReference',
    ],
    [
      'orderReference',
      (d, v) => {
        d.orderReference = v;
      },
      'cac:OrderReference',
    ],
    [
      'paymentTerms',
      (d, v) => {
        d.paymentTerms = v;
      },
      'cac:PaymentTerms',
    ],
    [
      'deliveryDate and deliveryCountry',
      (d, v) => {
        d.deliveryDate = v;
        d.deliveryCountry = v;
      },
      'cac:Delivery',
    ],
    [
      'deliveryCountry',
      (d, v) => {
        d.deliveryCountry = v;
      },
      'cac:DeliveryLocation',
    ],
    [
      'the buyer e-mail',
      (d, v) => {
        d.buyer.email = v;
      },
      'cac:Contact',
    ],
    [
      'the buyer endpoint id',
      (d, v) => {
        d.buyer.endpointId = v;
      },
      'cbc:EndpointID',
    ],
    [
      'city',
      (d, v) => {
        d.seller.city = v;
        d.buyer.city = v;
      },
      'cbc:CityName',
    ],
    [
      'postal code',
      (d, v) => {
        d.seller.postalCode = v;
        d.buyer.postalCode = v;
      },
      'cbc:PostalZone',
    ],
    [
      'line descriptions',
      (d, v) => {
        for (const l of d.lines) l.description = v;
      },
      'cbc:Description',
    ],
    [
      'seller tax registration',
      (d, v) => {
        d.seller.taxRegistrationId = v;
      },
      'TAX',
    ],
    [
      'payment id',
      (d, v) => {
        if (d.paymentMeans) d.paymentMeans.paymentId = v;
      },
      'cbc:PaymentID',
    ],
    [
      'account id',
      (d, v) => {
        if (d.paymentMeans) d.paymentMeans.accountId = v;
      },
      'cac:PayeeFinancialAccount',
    ],
  ];

  for (const [what, set, gone] of optional) {
    for (const value of [null, '', ' \t\n\r ']) {
      it(`${what} = ${JSON.stringify(value)} leaves no ${gone}`, () => {
        const xml = toUbl(
          changed((d) => {
            Object.assign(d, full());
            set(d, value);
          }),
        );
        const r = readXml(xml).root;
        if (gone === 'TAX') {
          const schemes = texts(
            r,
            'cac:AccountingSupplierParty/cac:Party/cac:PartyTaxScheme/cac:TaxScheme/cbc:ID',
          );
          expect(schemes).toEqual(['VAT']);
          return;
        }
        if (gone === 'cbc:EndpointID') {
          expect(at(r, 'cac:AccountingCustomerParty/cac:Party/cbc:EndpointID')).toEqual([]);
          expect(at(r, 'cac:AccountingSupplierParty/cac:Party/cbc:EndpointID').length).toBe(1);
          return;
        }
        if (gone === 'cac:Contact') {
          expect(at(r, 'cac:AccountingCustomerParty/cac:Party/cac:Contact')).toEqual([]);
          expect(at(r, 'cac:AccountingSupplierParty/cac:Party/cac:Contact').length).toBe(1);
          return;
        }
        if (gone === 'cbc:Note') {
          // the payment terms of `full()` keep their own `cac:PaymentTerms/cbc:Note`
          expect(kids(r, 'cbc:Note')).toEqual([]);
          return;
        }
        expect(allNames(r)).not.toContain(gone);
      });
    }
  }

  it('the full document has every element those tests remove', () => {
    const n = allNames(root(full()));
    for (const [, , gone] of optional) if (gone !== 'TAX') expect(n).toContain(gone);
    expect(
      texts(
        root(full()),
        'cac:AccountingSupplierParty/cac:Party/cac:PartyTaxScheme/cac:TaxScheme/cbc:ID',
      ),
    ).toEqual(['VAT', 'TAX']);
  });

  it('leaves out an absent VAT id, legal id scheme and the third address line', () => {
    const r = root(
      changed((d) => {
        d.buyer.vatId = '  ';
        d.buyer.legalIdScheme = null;
        d.buyer.addressLines = ['Kungsgatan 5'];
      }),
    );
    const p = at(r, 'cac:AccountingCustomerParty/cac:Party')[0];
    if (!p) throw new Error('no buyer party');
    expect(kids(p, 'cac:PartyTaxScheme')).toEqual([]);
    const company = at(p, 'cac:PartyLegalEntity/cbc:CompanyID')[0];
    expect(company?.attrs).toEqual([]);
    expect(names(kids(p, 'cac:PostalAddress')[0])).toEqual(['cbc:StreetName', 'cac:Country']);
  });

  it('writes no PaymentMeans without payment means and no buyer TAX scheme', () => {
    const r = root(
      changed((d) => {
        d.paymentMeans = null;
        d.buyer.taxRegistrationId = 'Godkänd för F-skatt';
      }),
    );
    expect(kids(r, 'cac:PaymentMeans')).toEqual([]);
    expect(
      texts(r, 'cac:AccountingCustomerParty/cac:Party/cac:PartyTaxScheme/cac:TaxScheme/cbc:ID'),
    ).toEqual(['VAT']);
  });
});

describe('toUbl: payment means', () => {
  const branchOf = (pm: Partial<NonNullable<EInvoice['paymentMeans']>>): (string | null)[] =>
    texts(
      root(
        changed((d) => {
          d.paymentMeans = {
            code: '30',
            accountId: '54321781',
            accountScheme: 'bankgiro',
            bic: null,
            paymentId: null,
            ...pm,
          };
        }),
      ),
      'cac:PaymentMeans/cac:PayeeFinancialAccount/cac:FinancialInstitutionBranch/cbc:ID',
    );

  it('writes SE:BANKGIRO and SE:PLUSGIRO in place of the BIC', () => {
    expect(branchOf({ accountScheme: 'bankgiro' })).toEqual(['SE:BANKGIRO']);
    expect(branchOf({ accountScheme: 'plusgiro', accountId: '4711' })).toEqual(['SE:PLUSGIRO']);
    expect(branchOf({ accountScheme: 'bankgiro', bic: 'ESSESESS' })).toEqual(['SE:BANKGIRO']);
    expect(branchOf({ accountScheme: 'plusgiro', bic: 'ESSESESS' })).toEqual(['SE:PLUSGIRO']);
  });

  it('writes the BIC only with an IBAN', () => {
    expect(branchOf({ accountScheme: 'iban', accountId: 'SE92', bic: 'ESSESESS' })).toEqual([
      'ESSESESS',
    ]);
    expect(branchOf({ accountScheme: 'iban', accountId: 'SE92', bic: ' ' })).toEqual([]);
    expect(branchOf({ accountScheme: null, bic: 'ESSESESS' })).toEqual([]);
  });

  it('writes code 58 with the account and the payment id', () => {
    const r = root(
      changed((d) => {
        d.paymentMeans = {
          code: '58',
          accountId: 'SE9250000000054217385609',
          accountScheme: 'iban',
          bic: null,
          paymentId: '202610010',
        };
      }),
    );
    const pm = kids(r, 'cac:PaymentMeans')[0];
    expect(names(pm)).toEqual([
      'cbc:PaymentMeansCode',
      'cbc:PaymentID',
      'cac:PayeeFinancialAccount',
    ]);
    expect(texts(r, 'cac:PaymentMeans/cbc:PaymentMeansCode')).toEqual(['58']);
    expect(names(at(r, 'cac:PaymentMeans/cac:PayeeFinancialAccount')[0])).toEqual(['cbc:ID']);
  });
});

describe('toUbl: tax categories', () => {
  it('leaves Percent out for category O on rows and lines, and does not check its rate', () => {
    const r = root(
      changed((d) => {
        for (const l of d.lines) {
          l.category = 'O';
          l.rate = '';
        }
        for (const row of d.taxRows) {
          row.category = 'O';
          row.rate = 'none';
          row.exemptionCode = 'VATEX-EU-O';
          row.exemptionText = 'Not subject to VAT';
        }
      }),
    );
    expect(at(r, 'cac:TaxTotal/cac:TaxSubtotal/cac:TaxCategory/cbc:Percent')).toEqual([]);
    expect(at(r, 'cac:InvoiceLine/cac:Item/cac:ClassifiedTaxCategory/cbc:Percent')).toEqual([]);
    expect(names(at(r, 'cac:TaxTotal/cac:TaxSubtotal/cac:TaxCategory')[0])).toEqual([
      'cbc:ID',
      'cbc:TaxExemptionReasonCode',
      'cbc:TaxExemptionReason',
      'cac:TaxScheme',
    ]);
  });

  it('writes Percent 0 and the exemption reason for a reverse-charge row', () => {
    const r = root(sample('reverse-charge-de'));
    expect(names(at(r, 'cac:TaxTotal/cac:TaxSubtotal/cac:TaxCategory')[0])).toEqual([
      'cbc:ID',
      'cbc:Percent',
      'cbc:TaxExemptionReasonCode',
      'cbc:TaxExemptionReason',
      'cac:TaxScheme',
    ]);
    expect(texts(r, 'cac:TaxTotal/cac:TaxSubtotal/cac:TaxCategory/cbc:Percent')).toEqual(['0']);
  });

  it('writes one TaxSubtotal per tax row, in the order given', () => {
    const r = root(sample('domestic-se'));
    expect(texts(r, 'cac:TaxTotal/cac:TaxSubtotal/cac:TaxCategory/cbc:Percent')).toEqual([
      '12',
      '25',
    ]);
    expect(kids(r, 'cac:TaxTotal').length).toBe(1);
  });
});

describe('toUbl: schema order', () => {
  it('writes the top-level elements in UBL 2.1 order', () => {
    const top = names(root(full()));
    expect(inOrder(top, TOP_ORDER)).toBe(true);
    expect([...new Set(top)]).toEqual(
      TOP_ORDER.filter((n) => n !== 'cbc:TaxCurrencyCode' && n !== 'cac:BillingReference'),
    );
    for (const name of SAMPLE_NAMES)
      expect(inOrder(names(root(sample(name))), TOP_ORDER)).toBe(true);
  });

  it('writes the parties in schema order', () => {
    const r = root(full());
    const seller = at(r, 'cac:AccountingSupplierParty/cac:Party')[0];
    expect(names(seller)).toEqual([
      'cbc:EndpointID',
      'cac:PostalAddress',
      'cac:PartyTaxScheme',
      'cac:PartyTaxScheme',
      'cac:PartyLegalEntity',
      'cac:Contact',
    ]);
    expect(names(at(r, 'cac:AccountingSupplierParty/cac:Party/cac:PostalAddress')[0])).toEqual([
      'cbc:StreetName',
      'cbc:AdditionalStreetName',
      'cbc:CityName',
      'cbc:PostalZone',
      'cac:AddressLine',
      'cac:Country',
    ]);
    expect(names(at(r, 'cac:AccountingSupplierParty/cac:Party/cac:PartyLegalEntity')[0])).toEqual([
      'cbc:RegistrationName',
      'cbc:CompanyID',
    ]);
  });

  it('writes the delivery, the totals and a line in schema order', () => {
    const r = root(full());
    expect(names(kids(r, 'cac:Delivery')[0])).toEqual([
      'cbc:ActualDeliveryDate',
      'cac:DeliveryLocation',
    ]);
    expect(
      texts(r, 'cac:Delivery/cac:DeliveryLocation/cac:Address/cac:Country/cbc:IdentificationCode'),
    ).toEqual(['NO']);
    expect(names(kids(r, 'cac:LegalMonetaryTotal')[0])).toEqual([
      'cbc:LineExtensionAmount',
      'cbc:TaxExclusiveAmount',
      'cbc:TaxInclusiveAmount',
      'cbc:PayableAmount',
    ]);
    expect(names(kids(r, 'cac:TaxTotal')[0])).toEqual([
      'cbc:TaxAmount',
      'cac:TaxSubtotal',
      'cac:TaxSubtotal',
    ]);
    expect(names(at(r, 'cac:TaxTotal/cac:TaxSubtotal')[0])).toEqual([
      'cbc:TaxableAmount',
      'cbc:TaxAmount',
      'cac:TaxCategory',
    ]);
    const lines = kids(r, 'cac:InvoiceLine');
    expect(names(lines[1])).toEqual([
      'cbc:ID',
      'cbc:InvoicedQuantity',
      'cbc:LineExtensionAmount',
      'cac:AllowanceCharge',
      'cac:Item',
      'cac:Price',
    ]);
    expect(names(kids(lines[1] as ReadNode, 'cac:AllowanceCharge')[0])).toEqual([
      'cbc:ChargeIndicator',
      'cbc:AllowanceChargeReasonCode',
      'cbc:Amount',
    ]);
    expect(names(kids(lines[0] as ReadNode, 'cac:Item')[0])).toEqual([
      'cbc:Description',
      'cbc:Name',
      'cac:ClassifiedTaxCategory',
    ]);
    expect(names(at(r, 'cac:InvoiceLine/cac:Item/cac:ClassifiedTaxCategory')[0])).toEqual([
      'cbc:ID',
      'cbc:Percent',
      'cac:TaxScheme',
    ]);
  });

  it('writes one InvoiceLine per line, in the order given, after the totals', () => {
    const r = root(sample('domestic-se'));
    expect(texts(r, 'cac:InvoiceLine/cbc:ID')).toEqual(['1', '2', '3']);
    const top = names(r);
    expect(top.slice(-4)).toEqual([
      'cac:LegalMonetaryTotal',
      'cac:InvoiceLine',
      'cac:InvoiceLine',
      'cac:InvoiceLine',
    ]);
  });
});
