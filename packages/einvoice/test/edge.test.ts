// Inputs a JavaScript caller can really send (T15XS10): frozen objects, empty and missing members,
// `NaN`, `-0`, huge numbers and members of the wrong type. Each gets a defined answer: `toUbl`
// writes the document or throws a RangeError naming what it cannot write, never a TypeError or a
// silently changed file; `checkInvoice`, `parseParticipantId`, `participantOf` and `ocrOk` never
// throw. The answers are recorded as `- T15XS10:` lines in docs/DECISIONS.md.
import { describe, expect, it } from 'vitest';
import type { EInvoice } from '../src/index.ts';
import {
  checkInvoice,
  escapeXml,
  ocrOk,
  parseParticipantId,
  participantOf,
  toUbl,
} from '../src/index.ts';
import { SAMPLE_NAMES, SAMPLES } from './samples.ts';
import { readXml } from './xml-read.ts';

function sample(name = 'domestic-se'): EInvoice {
  return structuredClone(SAMPLES[name] as EInvoice);
}

function changed(f: (doc: EInvoice) => void, name = 'domestic-se'): EInvoice {
  const doc = sample(name);
  f(doc);
  return doc;
}

/** `doc` with any member replaced, whatever its type (what a JavaScript caller can send). */
function loose(f: (doc: Record<string, unknown>) => void, name = 'domestic-se'): EInvoice {
  const doc = sample(name) as unknown as Record<string, unknown>;
  f(doc);
  return doc as unknown as EInvoice;
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}

function rules(doc: unknown): string[] {
  return checkInvoice(doc as EInvoice).map((i) => i.rule);
}

/** The text of the first element `name` in `xml`, or null. */
function first(xml: string, name: string): string | null {
  const m = new RegExp(`<${name}(?: [^>]*)?>([^<]*)</${name}>`).exec(xml);
  return m ? (m[1] as string) : null;
}

const HOLE = Symbol('hole');

/** `items` as an array with a hole (an index never assigned) wherever `HOLE` stands. */
function sparse(items: unknown[]): unknown[] {
  const out: unknown[] = new Array(items.length);
  items.forEach((v, i) => {
    if (v !== HOLE) out[i] = v;
  });
  return out;
}

const NUMBER_SEK = 'currencyID="SEK"';

describe('deeply frozen samples', () => {
  for (const name of SAMPLE_NAMES) {
    it(`${name}: toUbl writes the same file and checkInvoice finds nothing`, () => {
      const frozen = deepFreeze(sample(name));
      expect(Object.isFrozen(frozen.lines[0])).toBe(true);
      expect(toUbl(frozen)).toBe(toUbl(sample(name)));
      expect(checkInvoice(frozen)).toEqual([]);
    });
  }
});

describe('empty and missing parts', () => {
  it('an empty lines array: written without lines, BR-16 reported', () => {
    const doc = changed((d) => {
      d.lines = [];
    });
    const xml = toUbl(doc);
    readXml(xml);
    expect(xml).not.toContain('<cac:InvoiceLine>');
    expect(rules(doc)).toContain('BR-16');
  });

  it('no paymentMeans: no PaymentMeans; a credit note then has no due date either', () => {
    const inv = toUbl(
      changed((d) => {
        d.paymentMeans = null;
      }),
    );
    readXml(inv);
    expect(inv).not.toContain('<cac:PaymentMeans>');
    expect(first(inv, 'cbc:DueDate')).toBe('2026-12-31');
    const cn = toUbl(
      changed((d) => {
        d.paymentMeans = null;
      }, 'credit-note'),
    );
    expect(cn).not.toContain('PaymentMeans');
    expect(cn).not.toContain('DueDate');
    expect(() =>
      checkInvoice(
        changed((d) => {
          d.paymentMeans = null;
        }),
      ),
    ).not.toThrow();
  });

  it('null or missing lists are empty; null or missing parties and BG-3 are absent', () => {
    for (const v of [null, undefined]) {
      const xml = toUbl(
        loose((d) => {
          d.lines = v;
          d.taxRows = v;
          d.preceding = v;
          (d.seller as Record<string, unknown>).addressLines = v;
          d.buyer = v;
        }),
      );
      readXml(xml);
      expect(xml).not.toContain('InvoiceLine');
      expect(xml).not.toContain('TaxSubtotal');
      expect(xml).not.toContain('AccountingCustomerParty');
      expect(xml).not.toContain('cbc:StreetName');
      expect(xml).toContain('<cbc:TaxAmount currencyID="SEK">4288.68</cbc:TaxAmount>');
    }
    const r = rules(
      loose((d) => {
        d.buyer = null;
        d.lines = undefined;
      }),
    );
    expect(r).toContain('BR-16');
    expect(r).toContain('BR-07');
  });

  it('totals missing: a RangeError naming the first amount', () => {
    for (const v of [null, undefined, {}]) {
      expect(() =>
        toUbl(
          loose((d) => {
            d.totals = v;
          }),
        ),
      ).toThrow(/^totals\.tax must be a safe integer of minor units, got undefined$/);
    }
  });
});

describe('digits', () => {
  for (const digits of [-1, 5, 1.5, Number.NaN]) {
    it(`digits ${digits}: toUbl throws a RangeError; checkInvoice reports BR-DEC rules`, () => {
      const doc = changed((d) => {
        d.digits = digits;
      });
      expect(() => toUbl(doc)).toThrow(RangeError);
      expect(() => toUbl(doc)).toThrow(`digits must be an integer from 0 to 4, got ${digits}`);
      const r = rules(doc);
      expect(r.length).toBeGreaterThan(0);
      expect(r.every((id) => id.startsWith('BR-DEC-'))).toBe(true);
    });
  }
});

describe('amounts', () => {
  it('-0 is written as 0 and checked as 0; a discount of -0 is no allowance', () => {
    const zero = changed((d) => {
      d.totals.payable = 0;
    });
    const negZero = changed((d) => {
      d.totals.payable = -0;
    });
    expect(toUbl(negZero)).toBe(toUbl(zero));
    expect(first(toUbl(negZero), 'cbc:PayableAmount')).toBe('0.00');
    expect(checkInvoice(negZero)).toEqual(checkInvoice(zero));
    const noDiscount = changed((d) => {
      d.lines[0] = { ...(d.lines[0] as EInvoice['lines'][number]), discount: -0 };
    });
    expect(toUbl(noDiscount)).toBe(toUbl(sample()));
    expect(checkInvoice(noDiscount)).toEqual([]);
  });

  it('Number.MAX_SAFE_INTEGER is written exactly and counts as present', () => {
    const doc = changed((d) => {
      d.totals.payable = Number.MAX_SAFE_INTEGER;
    });
    const xml = toUbl(doc);
    expect(xml).toContain(`<cbc:PayableAmount ${NUMBER_SEK}>90071992547409.91</cbc:PayableAmount>`);
    const negative = toUbl(
      changed((d) => {
        d.totals.payable = -Number.MAX_SAFE_INTEGER;
      }),
    );
    expect(first(negative, 'cbc:PayableAmount')).toBe('-90071992547409.91');
    const r = rules(doc);
    expect(r).toContain('BR-CO-16');
    expect(r).not.toContain('BR-15');
  });

  it('one above Number.MAX_SAFE_INTEGER: a RangeError naming the member; absent for checkInvoice', () => {
    const doc = changed((d) => {
      d.totals.payable = Number.MAX_SAFE_INTEGER + 1;
    });
    expect(() => toUbl(doc)).toThrow(
      'totals.payable must be a safe integer of minor units, got 9007199254740992',
    );
    expect(rules(doc)).toEqual(['BR-15']);
  });

  it('NaN and a fraction: a RangeError naming the member', () => {
    for (const v of [Number.NaN, 0.5, Number.POSITIVE_INFINITY]) {
      const doc = changed((d) => {
        (d.lines[1] as EInvoice['lines'][number]).netAmount = v;
      });
      expect(() => toUbl(doc)).toThrow(`lines[1].netAmount must be a safe integer of minor units`);
      expect(() => checkInvoice(doc)).not.toThrow();
    }
  });
});

describe('tax currency', () => {
  it('taxCurrency with taxDigits null: toUbl throws a RangeError; checkInvoice reports BR-DEC-15', () => {
    const doc = changed((d) => {
      d.taxDigits = null;
    }, 'eur-from-sek');
    expect(() => toUbl(doc)).toThrow(
      new RangeError('taxDigits must be an integer from 0 to 4, got null'),
    );
    expect(rules(doc)).toEqual(['BR-DEC-15']);
  });
});

describe('toUbl: members of the wrong type', () => {
  it('a document that is not an object', () => {
    for (const v of [null, undefined, 5, 'x', [], true]) {
      expect(() => toUbl(v as unknown as EInvoice)).toThrow(RangeError);
    }
    expect(() => toUbl(null as unknown as EInvoice)).toThrow(
      'the document must be an object, got null',
    );
    expect(() => toUbl([] as unknown as EInvoice)).toThrow(
      'the document must be an object, got array',
    );
  });

  it('a text member that is not a string names its element', () => {
    const cases: [string, (d: Record<string, unknown>) => void, string][] = [
      ['number', (d) => (d.number = 1001), 'cbc:ID must be text, got number'],
      ['note', (d) => (d.note = { text: 'x' }), 'cbc:Note must be text, got object'],
      ['issueDate', (d) => (d.issueDate = new Date(0)), 'cbc:IssueDate must be text, got object'],
      [
        'currency',
        (d) => (d.currency = true),
        'cbc:DocumentCurrencyCode must be text, got boolean',
      ],
      [
        'seller.name',
        (d) => ((d.seller as Record<string, unknown>).name = 7),
        'cbc:RegistrationName must be text, got number',
      ],
      [
        'paymentMeans.code',
        (d) => ((d.paymentMeans as Record<string, unknown>).code = 30),
        'cbc:PaymentMeansCode must be text, got number',
      ],
      [
        'seller.addressLines[0]',
        (d) => ((d.seller as { addressLines: unknown[] }).addressLines[0] = 44),
        'cbc:StreetName must be text, got number',
      ],
      [
        'lines[0].unitCode',
        (d) =>
          (((d.lines as Record<string, unknown>[])[0] as Record<string, unknown>).unitCode = 1),
        'attribute unitCode of cbc:InvoicedQuantity must be text, got number',
      ],
      [
        'seller.endpointScheme',
        (d) => ((d.seller as Record<string, unknown>).endpointScheme = 7),
        'attribute schemeID of cbc:EndpointID must be text, got number',
      ],
    ];
    for (const [what, f, message] of cases) {
      expect(() => toUbl(loose(f)), what).toThrow(new RangeError(message));
      expect(() => checkInvoice(loose(f)), what).not.toThrow();
    }
  });

  it('an object or list member of another type, or a list entry that is not an object', () => {
    const cases: [(d: Record<string, unknown>) => void, string][] = [
      [(d) => (d.seller = 'Åkesson'), 'seller must be an object or null, got string'],
      [(d) => (d.buyer = []), 'buyer must be an object or null, got array'],
      [(d) => (d.paymentMeans = '30'), 'paymentMeans must be an object or null, got string'],
      [(d) => (d.preceding = 'INV-1'), 'preceding must be an object or null, got string'],
      [(d) => (d.totals = 5), 'totals must be an object or null, got number'],
      [(d) => (d.lines = 'x'), 'lines must be an array, got string'],
      [(d) => (d.lines = { 0: {} }), 'lines must be an array, got object'],
      [(d) => (d.taxRows = 1), 'taxRows must be an array, got number'],
      [(d) => (d.lines = [null]), 'lines[0] must be an object, got null'],
      [(d) => (d.taxRows = [{}, 'S']), 'taxRows[1] must be an object, got string'],
      [
        (d) => ((d.seller as Record<string, unknown>).addressLines = 'Sveavägen 44'),
        'seller.addressLines must be an array, got string',
      ],
    ];
    for (const [f, message] of cases) {
      expect(() => toUbl(loose(f)), message).toThrow(new RangeError(message));
      expect(() => checkInvoice(loose(f)), message).not.toThrow();
    }
  });

  it('a hole in a sparse lines or taxRows array is an entry that is not an object, not skipped', () => {
    const cases: [(d: Record<string, unknown>) => void, string][] = [
      [
        (d) => (d.lines = sparse([(d.lines as unknown[])[0], HOLE, (d.lines as unknown[])[0]])),
        'lines[1] must be an object, got undefined',
      ],
      [
        (d) => (d.taxRows = sparse([HOLE, ...(d.taxRows as unknown[])])),
        'taxRows[0] must be an object, got undefined',
      ],
    ];
    for (const [f, message] of cases) {
      expect(() => toUbl(loose(f)), message).toThrow(new RangeError(message));
      expect(() => checkInvoice(loose(f)), message).not.toThrow();
    }
  });

  it('a quantity, rate or format id that JSON cannot print (BigInt, cycle) is a RangeError, not a TypeError', () => {
    const cycle: Record<string, unknown> = {};
    cycle.self = cycle;
    const cases: [(d: Record<string, unknown>) => void, string][] = [
      [
        (d) =>
          (((d.lines as Record<string, unknown>[])[0] as Record<string, unknown>).quantity = 10n),
        'lines[0].quantity must be decimal text, got 10n',
      ],
      [
        (d) =>
          (((d.lines as Record<string, unknown>[])[0] as Record<string, unknown>).quantity = cycle),
        'lines[0].quantity must be decimal text, got object',
      ],
      [
        (d) => (((d.lines as Record<string, unknown>[])[0] as Record<string, unknown>).rate = 25n),
        'lines[0].rate must be a non-negative decimal text, got 25n',
      ],
      [
        (d) =>
          (((d.taxRows as Record<string, unknown>[])[0] as Record<string, unknown>).rate = cycle),
        'taxRows[0].rate must be a non-negative decimal text, got object',
      ],
    ];
    for (const [f, message] of cases) {
      expect(() => toUbl(loose(f)), message).toThrow(new RangeError(message));
      expect(() => checkInvoice(loose(f)), message).not.toThrow();
    }
    expect(() => toUbl(sample(), 3n as unknown as string)).toThrow(
      new RangeError('format 3n is not written (known: peppol-bis-3)'),
    );
  });

  it('a fourth address line is a RangeError, not dropped', () => {
    const doc = changed((d) => {
      d.buyer.addressLines = ['Kungsgatan 5', 'Plan 2', 'Box 9', '411 19 Göteborg'];
    });
    expect(() => toUbl(doc)).toThrow(
      new RangeError('buyer.addressLines holds 4 lines; at most 3 are written'),
    );
  });

  it('escapeXml refuses a value that is not a string', () => {
    for (const v of [5, null, undefined, {}]) {
      expect(() => escapeXml(v as unknown as string)).toThrow(RangeError);
    }
    expect(() => escapeXml(5 as unknown as string)).toThrow('escapeXml needs text, got number');
  });
});

describe('checkInvoice never throws', () => {
  it('on {} and on values that are not a document', () => {
    const r = rules({});
    for (const id of ['BR-02', 'BR-03', 'BR-05', 'BR-06', 'BR-07', 'BR-16']) {
      expect(r).toContain(id);
    }
    for (const v of [null, undefined, 5, 'x', [], true, () => 1]) {
      expect(() => checkInvoice(v as unknown as EInvoice)).not.toThrow();
      expect(checkInvoice(v as unknown as EInvoice).length).toBeGreaterThan(0);
    }
  });

  it('on every member replaced by a value of another type', () => {
    const wrong: unknown[] = [5, 'x', true, [], {}, null, undefined, Number.NaN, -0, 10n];
    const top = Object.keys(sample('eur-from-sek'));
    const nested = [
      ['seller', 'name'],
      ['seller', 'addressLines'],
      ['seller', 'country'],
      ['seller', 'vatId'],
      ['seller', 'legalId'],
      ['seller', 'endpointId'],
      ['paymentMeans', 'code'],
      ['paymentMeans', 'accountScheme'],
      ['paymentMeans', 'accountId'],
      ['preceding', 'number'],
      ['totals', 'tax'],
    ];
    let runs = 0;
    for (const name of SAMPLE_NAMES) {
      for (const v of wrong) {
        for (const key of top) {
          checkInvoice(loose((d) => (d[key] = v), name));
          runs += 1;
        }
        for (const [a, b] of nested) {
          const doc = loose(() => {}, name) as unknown as Record<string, Record<string, unknown>>;
          if (!doc[a as string]) continue;
          (doc[a as string] as Record<string, unknown>)[b as string] = v;
          checkInvoice(doc as unknown as EInvoice);
          runs += 1;
        }
        for (const member of ['quantity', 'rate', 'category', 'netAmount', 'price', 'discount']) {
          checkInvoice(
            loose((d) => {
              ((d.lines as Record<string, unknown>[])[0] as Record<string, unknown>)[member] = v;
              ((d.taxRows as Record<string, unknown>[])[0] as Record<string, unknown>)[member] = v;
            }, name),
          );
          runs += 1;
        }
        checkInvoice(
          loose((d) => {
            d.lines = [v];
            d.taxRows = [v];
          }, name),
        );
        runs += 1;
      }
    }
    expect(runs).toBeGreaterThan(1500);
  });
});

describe('participant ids and OCR from JavaScript', () => {
  it('parseParticipantId: null for null, undefined and numbers', () => {
    for (const v of [null, undefined, 5560360793, 7, Number.NaN, {}, [], true]) {
      expect(parseParticipantId(v as unknown as string)).toBeNull();
    }
  });

  it('participantOf: null for null and numbers', () => {
    expect(participantOf(null as unknown as string, '5567890123', null)).toBeNull();
    expect(participantOf(46 as unknown as string, '5567890123', null)).toBeNull();
    expect(participantOf('SE', 5567890123 as unknown as string, null)).toBeNull();
    expect(participantOf('SE', null, 556789012301 as unknown as string)).toBeNull();
    expect(
      participantOf('SE', undefined as unknown as null, undefined as unknown as null),
    ).toBeNull();
    expect(participantOf('SE', '5567890123', null)).toEqual({ scheme: '0007', id: '5567890123' });
  });

  it('ocrOk: false for null, undefined and numbers', () => {
    for (const v of [null, undefined, 202610010, 0, Number.NaN, {}, []]) {
      expect(ocrOk(v as unknown as string)).toBe(false);
    }
    expect(ocrOk('202610010')).toBe(true);
    expect(ocrOk('202610010', null as unknown as undefined)).toBe(true);
  });
});
