// Three made-up targets the fixture tables are matched against. General words with English and
// Swedish labels; no template of this repository looks like them.
import type { TargetField, TargetType } from '../../src/index.ts';

type Extra = Partial<Omit<TargetField, 'key' | 'labels' | 'type' | 'concepts'>>;

function field(
  key: string,
  type: TargetField['type'],
  labels: string[],
  concepts: string[],
  extra: Extra = {},
): TargetField {
  const base = { key, labels, type, required: false, writable: true, indexed: false };
  return { ...base, ...(concepts.length > 0 ? { concepts } : {}), ...extra };
}

const option = (id: string, ...labels: string[]) => ({ id, labels });

const address: TargetField[] = [
  field('street', 'text', ['Street', 'Gatuadress'], ['address.street']),
  field('postal_code', 'text', ['Postal code', 'Postnummer'], ['address.postal_code']),
  field('city', 'text', ['City', 'Ort'], ['address.city']),
  field('country', 'text', ['Country', 'Land'], ['address.country']),
];
const note = field(
  'note',
  'longText',
  ['Note', 'Anteckning'],
  ['record.note', 'record.description'],
);

const person: TargetType = {
  key: 'person',
  labels: ['Person', 'Person'],
  fields: [
    field('first_name', 'text', ['First name', 'Förnamn'], ['person.first_name'], {
      required: true,
    }),
    field('last_name', 'text', ['Last name', 'Efternamn'], ['person.last_name']),
    field('email', 'email', ['Email', 'E-post'], ['person.email'], { indexed: true }),
    field('phone', 'phone', ['Phone', 'Telefon'], ['person.phone'], { indexed: true }),
    field('mobile', 'phone', ['Mobile', 'Mobil'], ['person.mobile'], { indexed: true }),
    field('job_title', 'text', ['Job title', 'Befattning'], ['person.job_title']),
    field('organisation', 'reference', ['Organisation', 'Organisation'], ['organisation.name'], {
      referenceTo: 'organisation',
    }),
    field('status', 'choice', ['Status', 'Status'], ['record.status'], {
      options: [
        option('lead', 'Lead', 'Intressent'),
        option('customer', 'Customer', 'Kund'),
        option('former', 'Former customer', 'Tidigare kund'),
      ],
    }),
    field('language', 'choice', ['Language', 'Språk'], ['person.language'], {
      options: [
        option('en', 'English', 'Engelska'),
        option('sv', 'Swedish', 'Svenska'),
        option('de', 'German', 'Tyska'),
        option('fr', 'French', 'Franska'),
      ],
    }),
    field('birthday', 'date', ['Birthday', 'Födelsedag'], ['person.birthday']),
    ...address,
    field('newsletter', 'boolean', ['Newsletter', 'Nyhetsbrev'], ['person.newsletter']),
    note,
    field('created', 'dateTime', ['Created', 'Skapad'], ['record.created_at'], { writable: false }),
  ],
};

const organisation: TargetType = {
  key: 'organisation',
  labels: ['Organisation', 'Organisation'],
  fields: [
    field('name', 'text', ['Name', 'Namn'], ['organisation.name', 'record.name'], {
      required: true,
      indexed: true,
    }),
    field(
      'number',
      'text',
      ['Organisation number', 'Organisationsnummer'],
      ['organisation.number'],
      { indexed: true },
    ),
    field('email', 'email', ['Email', 'E-post'], ['person.email'], { indexed: true }),
    field('phone', 'phone', ['Phone', 'Telefon'], ['person.phone'], { indexed: true }),
    field('website', 'url', ['Website', 'Webbplats'], ['organisation.website'], { indexed: true }),
    field('industry', 'choice', ['Industry', 'Bransch'], ['organisation.industry'], {
      options: [
        option('construction', 'Construction', 'Bygg'),
        option('food', 'Food', 'Livsmedel'),
        option('logistics', 'Logistics', 'Logistik'),
        option('retail', 'Retail', 'Detaljhandel'),
        option('software', 'Software', 'Programvara'),
      ],
    }),
    field('employees', 'number', ['Employees', 'Antal anställda'], ['organisation.employees']),
    field('turnover', 'money', ['Turnover', 'Omsättning'], ['organisation.turnover']),
    ...address,
    field('tags', 'multiChoice', ['Tags', 'Taggar'], ['record.tags'], {
      options: [
        option('partner', 'Partner', 'Partner'),
        option('priority', 'Priority', 'Prioriterad'),
        option('export', 'Export', 'Export'),
        option('local', 'Local', 'Lokal'),
      ],
    }),
    note,
  ],
};

const sale: TargetType = {
  key: 'sale',
  labels: ['Sale', 'Försäljning'],
  fields: [
    field('name', 'text', ['Name', 'Namn'], ['record.name', 'record.subject'], {
      required: true,
      indexed: true,
    }),
    field('amount', 'money', ['Amount', 'Belopp'], ['money.amount']),
    field('stage', 'choice', ['Stage', 'Fas'], ['record.stage', 'record.status'], {
      options: [
        option('new', 'New', 'Ny'),
        option('qualified', 'Qualified', 'Kvalificerad'),
        option('proposal', 'Proposal', 'Offert'),
        option('won', 'Won', 'Vunnen'),
        option('lost', 'Lost', 'Förlorad'),
      ],
    }),
    field('probability', 'number', ['Probability', 'Sannolikhet'], ['record.probability']),
    field('person', 'reference', ['Person', 'Person'], ['person.full_name'], {
      referenceTo: 'person',
    }),
    field('organisation', 'reference', ['Organisation', 'Organisation'], ['organisation.name'], {
      referenceTo: 'organisation',
    }),
    field('close_date', 'date', ['Close date', 'Avslutsdatum'], ['record.closed_at']),
    field('source', 'choice', ['Source', 'Källa'], ['record.source'], {
      options: [
        option('website', 'Website', 'Webbplats'),
        option('referral', 'Referral', 'Rekommendation'),
        option('fair', 'Trade fair', 'Mässa'),
        option('phone', 'Phone call', 'Telefonsamtal'),
      ],
    }),
    field('owner', 'user', ['Owner', 'Ansvarig'], ['record.owner', 'record.owner_email']),
    note,
    field('number', 'text', ['Number', 'Nummer'], [], { writable: false, indexed: true }),
  ],
};

export const TARGETS: TargetType[] = [person, organisation, sale];
