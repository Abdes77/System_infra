// Which record type is a sale and how its person is found (Q41.1703).
import { describe, expect, it } from 'vitest';
import {
  bindingFits,
  findSale,
  type LeadShape,
  type ResultBinding,
} from '../../../src/advertising/results/binding.ts';
import { factsOf, type ResultAttack, resultAttack } from './attacks/cases.ts';
import {
  choice,
  crmTemplate,
  email,
  LEAD,
  leadType,
  money,
  phone,
  ref,
  refs,
  type ShortField,
  type ShortType,
  schemaOf,
  type,
} from './support.ts';

const STAGES = ['lead', 'qualified', 'proposal', 'negotiation', 'won', 'lost'];
const stage = choice('s-stage', ...STAGES);
const firm = (...more: ShortField[]) => type('t-firm', email('f-email'), phone('f-phone'), ...more);
const person = (...more: ShortField[]) =>
  type('t-person', email('p-email'), phone('p-phone'), ...more);
const sale = (...more: ShortField[]) => type('t-sale', stage, ...more);
const find = (...types: ShortType[]) => findSale(schemaOf(types), LEAD);

/** The binding `findSale` gives, or a failure that names the issue. */
function bound(...types: ShortType[]): ResultBinding {
  const found = find(...types);
  if (!found.ok) throw new Error(found.issue);
  return found.binding;
}

function saleOfCase(attack: ResultAttack) {
  const { schema, lead } = factsOf(attack, 'findSale') as { schema: ShortType[]; lead: LeadShape };
  return findSale(schemaOf(schema), lead);
}
function fitsOfCase(attack: ResultAttack) {
  const facts = factsOf(attack, 'bindingFits') as {
    schema: ShortType[];
    lead: LeadShape;
    binding: ResultBinding;
  };
  return bindingFits(schemaOf(facts.schema), facts.lead, facts.binding);
}

describe('the CRM template', () => {
  it('binds by itself to what templates/crm/ads/results.json says', () => {
    const { schema, lead, binding } = crmTemplate();
    expect(findSale(schema, lead)).toEqual({ ok: true, binding });
    expect(bindingFits(schema, lead, binding)).toBe(true);
  });
});

describe('the way to the person', () => {
  it('self: the sale is a lead', () => {
    expect(bound(leadType(stage), person())).toEqual({
      typeId: 't-lead',
      fieldId: 's-stage',
      wonOptionId: 'won',
      qualified: { fieldId: 's-stage', optionIds: ['qualified', 'proposal', 'negotiation'] },
      valueFieldId: null,
      way: 'self',
      referenceFieldId: null,
      personTypeId: null,
      emailFieldId: 'l-email',
      phoneFieldId: 'l-phone',
    });
  });

  it('lead: before a person and an e-mail of its own', () => {
    const fields = [ref('s-person', 't-person'), ref('s-lead', 't-lead'), email('s-email')];
    expect(bound(leadType(), person(), sale(...fields))).toMatchObject({
      way: 'lead',
      referenceFieldId: 's-lead',
      personTypeId: null,
      emailFieldId: 'l-email',
      phoneFieldId: 'l-phone',
    });
  });

  it('person: before an e-mail of its own, and past a reference to a type without e-mail', () => {
    const fields = [ref('s-place', 't-place'), ref('s-person', 't-person'), email('s-email')];
    expect(bound(leadType(), type('t-place'), person(), sale(...fields))).toMatchObject({
      way: 'person',
      referenceFieldId: 's-person',
      personTypeId: 't-person',
      emailFieldId: 'p-email',
      phoneFieldId: 'p-phone',
    });
  });

  it('own: also for a sale that refers to another sale, whose person is somebody else', () => {
    const fields = [ref('s-before', 't-sale'), email('s-email'), phone('s-phone')];
    expect(bound(leadType(), sale(...fields))).toMatchObject({
      way: 'own',
      referenceFieldId: null,
      personTypeId: null,
      emailFieldId: 's-email',
      phoneFieldId: 's-phone',
    });
  });

  it('takes of two references the type that refers to the other, in either order', () => {
    const toFirm = ref('s-firm', 't-firm');
    const toPerson = ref('s-person', 't-person');
    for (const fields of [
      [toFirm, toPerson],
      [toPerson, toFirm],
    ]) {
      const binding = bound(leadType(), firm(), person(ref('p-firm', 't-firm')), sale(...fields));
      expect(binding).toMatchObject({ referenceFieldId: 's-person', emailFieldId: 'p-email' });
    }
  });

  it('takes no phone when there are two, and the money field when there is one', () => {
    const fields = [ref('s-person', 't-person'), money('s-amount')];
    expect(bound(leadType(), person(phone('p-mobile')), sale(...fields))).toMatchObject({
      emailFieldId: 'p-email',
      phoneFieldId: null,
      valueFieldId: 's-amount',
    });
  });
});

describe('a tie: nothing is guessed', () => {
  const toPerson = ref('s-person', 't-person');
  const own = email('s-email');
  const both = [ref('s-firm', 't-firm'), toPerson];
  const ties: Record<string, { issue: string; types: ShortType[] }> = {
    'two types': {
      issue: 'two_sale_types',
      types: [sale(own), type('t-order', choice('o-state', 'won'), email('o-email'))],
    },
    'two types, one of them with a tie of its own': {
      issue: 'two_sale_types',
      types: [
        sale(own),
        type('t-order', choice('o-state', 'won'), email('o-email'), email('o-other')),
      ],
    },
    'two choice fields': { issue: 'two_won_fields', types: [sale(own, choice('s-round', 'won'))] },
    'two money fields': {
      issue: 'two_value_fields',
      types: [sale(own, money('s-net'), money('s-gross'))],
    },
    'two references to the lead type': {
      issue: 'two_references',
      types: [sale(ref('s-lead', 't-lead'), ref('s-source', 't-lead'))],
    },
    'two references to one person type': {
      issue: 'two_references',
      types: [person(), sale(toPerson, ref('s-payer', 't-person'))],
    },
    'two references, neither type refers to the other': {
      issue: 'two_references',
      types: [firm(), person(), sale(...both)],
    },
    'a reference loop': {
      issue: 'two_references',
      types: [firm(ref('f-main', 't-person')), person(ref('p-firm', 't-firm')), sale(...both)],
    },
    'a loop by a field of many references': {
      issue: 'two_references',
      types: [firm(refs('f-staff', 't-person')), person(ref('p-firm', 't-firm')), sale(...both)],
    },
    'three references': {
      issue: 'two_references',
      types: [
        firm(),
        person(ref('p-firm', 't-firm')),
        type('t-agent', email('a-email')),
        sale(...both, ref('s-agent', 't-agent')),
      ],
    },
    'two e-mail fields of the person type': {
      issue: 'two_email_fields',
      types: [person(email('p-private')), sale(toPerson)],
    },
    'two e-mail fields of its own': {
      issue: 'two_email_fields',
      types: [sale(own, email('s-billing'))],
    },
  };
  it.each(Object.entries(ties))('%s', (_name, { issue, types }) => {
    expect(find(leadType(), ...types)).toEqual({ ok: false, issue });
  });
});

describe('no sale type', () => {
  const none: Record<string, ShortType> = {
    'no option won': type('t-sale', choice('s-stage', 'open', 'done'), email('s-email')),
    'no way to a person': sale(money('s-amount')),
    'many choices at once are no stage': type(
      't-sale',
      { id: 's-tags', type: 'multiChoice', live: true, options: ['won'] },
      email('s-email'),
    ),
    'a type that is not live': { ...sale(email('s-email')), live: false },
    'only many references': sale(refs('s-persons', 't-person')),
  };
  it.each(Object.entries(none))('%s', (_name, one) => {
    expect(find(leadType(), person(), one)).toEqual({ ok: false, issue: 'no_sale_type' });
  });

  it('says so when the lead type or its field is gone', () => {
    expect(find(sale(email('s-email')))).toEqual({ ok: false, issue: 'lead_type_gone' });
    const bare = type('t-lead', email('l-email'));
    expect(find(bare, sale(email('s-email')))).toEqual({ ok: false, issue: 'lead_type_gone' });
  });
});

describe('the rule for qualified', () => {
  it.each([
    [['won', 'qualified'], null],
    [['new', 'won'], null],
    [['qualified', 'won'], ['qualified']],
    [
      ['new', 'qualified', 'lost', 'offer', 'won', 'paid'],
      ['qualified', 'offer'],
    ],
  ])('%j gives %j', (options, optionIds) => {
    const { qualified } = bound(
      leadType(),
      type('t-sale', choice('s-stage', ...options), email('s-email')),
    );
    expect(qualified).toEqual(optionIds && { fieldId: 's-stage', optionIds });
  });
});

describe('a stored binding', () => {
  const types = () => [
    leadType(),
    firm(),
    person(ref('p-firm', 't-firm')),
    sale(money('s-amount'), ref('s-firm', 't-firm'), ref('s-person', 't-person')),
  ];
  const stored = bound(...types());
  /** The types with one field changed; `null` deletes it. */
  const withField = (id: string, change: Partial<ShortField> | null) =>
    schemaOf(
      types().map((t) => ({
        ...t,
        fields: t.fields.flatMap((f) =>
          f.id !== id ? [f] : change === null ? [] : [{ ...f, ...change }],
        ),
      })),
    );

  it('fits as long as the ids are there, whatever the keys and further fields are', () => {
    const schema = schemaOf([...types(), type('t-new', email('n-email'))]);
    for (const t of schema.types) {
      t.key = `${t.key}_renamed`;
      for (const f of t.fields) f.key = `${f.key}_renamed`;
    }
    expect(bindingFits(schema, LEAD, stored)).toBe(true);
  });

  it.each(['s-stage', 's-amount', 's-person', 'p-email', 'p-phone', 'l-email', 'l-phone'])(
    'is stale after the field %s was deleted, or has another type',
    (id) => {
      expect(bindingFits(withField(id, null), LEAD, stored)).toBe(false);
      expect(bindingFits(withField(id, { type: 'text' }), LEAD, stored)).toBe(false);
    },
  );

  it.each(['t-lead', 't-person', 't-sale'])('is stale after the type %s was deleted', (id) => {
    const schema = schemaOf(types().filter((t) => t.id !== id));
    expect(bindingFits(schema, LEAD, stored)).toBe(false);
  });

  it.each(['won', 'proposal'])('is stale without the option %s', (gone) => {
    const options = STAGES.filter((o) => o !== gone);
    expect(bindingFits(withField('s-stage', { options }), LEAD, stored)).toBe(false);
  });

  it('needs no option it does not name, and none for a rule that is off', () => {
    const options = ['won'];
    const schema = withField('s-stage', { options });
    expect(bindingFits(schema, LEAD, { ...stored, qualified: null })).toBe(true);
    expect(bindingFits(schema, LEAD, stored)).toBe(false);
  });

  it('is stale after the reference leads to another type', () => {
    const schema = withField('s-person', { targetTypeId: 't-firm' });
    expect(bindingFits(schema, LEAD, stored)).toBe(false);
  });

  it('holds for each way what that way needs, and no more', () => {
    const own = bound(leadType(), sale(email('s-email')));
    const byLead = bound(leadType(), sale(ref('s-lead', 't-lead')));
    const self = bound(leadType(stage));
    const all = schemaOf([
      leadType(stage, email('l-other')),
      person(),
      sale(email('s-email'), ref('s-lead', 't-lead')),
    ]);
    const other: LeadShape = { ...LEAD, emailFieldId: 'l-other' };
    for (const one of [own, byLead, self]) {
      expect(bindingFits(all, LEAD, one)).toBe(true);
      // Else a reader would be opened for a type the way has no use for.
      expect(bindingFits(all, LEAD, { ...one, personTypeId: 't-person' })).toBe(false);
    }
    // The lead binding names another e-mail field: what was bound through the lead is old.
    expect(bindingFits(all, other, own)).toBe(true);
    expect(bindingFits(all, other, byLead)).toBe(false);
    expect(bindingFits(all, other, self)).toBe(false);
    // Without an e-mail and a phone nobody is found.
    const nobody = { ...own, emailFieldId: null, phoneFieldId: null };
    expect(bindingFits(all, LEAD, nobody)).toBe(false);
    expect(bindingFits(all, LEAD, { ...self, typeId: 't-sale' })).toBe(false);
  });
});

describe('attack cases', () => {
  it('shape-1, shape-3, shape-4: a tie names no binding', () => {
    const issues = [
      saleOfCase(resultAttack('shape-1')),
      saleOfCase(resultAttack('shape-3')),
      saleOfCase(resultAttack('shape-4')),
    ];
    expect(issues).toEqual([
      { ok: false, issue: 'two_sale_types' },
      { ok: false, issue: 'two_won_fields' },
      { ok: false, issue: 'two_references' },
    ]);
  });

  it('shape-2: a type without a way to a person does not count', () => {
    const attack = resultAttack('shape-2');
    const prefix = 'findSale returns ';
    const [expected] = attack.expect as [string];
    expect(expected.startsWith(prefix)).toBe(true);
    expect(saleOfCase(attack)).toEqual(JSON.parse(expected.slice(prefix.length)));
  });

  it('shape-5: a sale and a lead that refer to each other', () => {
    expect(saleOfCase(resultAttack('shape-5'))).toMatchObject({
      ok: true,
      binding: { typeId: 't-sale', way: 'lead', referenceFieldId: 's-lead' },
    });
  });

  it('shape-6: qualified after won', () => {
    expect(saleOfCase(resultAttack('shape-6'))).toMatchObject({
      ok: true,
      binding: { qualified: null },
    });
  });

  it('shape-20, shape-21: the option won renamed and removed', () => {
    expect(fitsOfCase(resultAttack('shape-20'))).toBe(true);
    expect(fitsOfCase(resultAttack('shape-21'))).toBe(false);
  });
});
