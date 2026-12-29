// The bindings of the CRM template to the concepts of `@erp/intake`, and their loader.
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  type ColumnKind,
  type ColumnProfile,
  loadDictionary,
  matchHeaders,
  type TargetType,
} from '../../packages/intake/src/index.ts';
import { readIntake, targetsOf } from './template-intake.ts';
import { readTemplate, templatesDir } from './templates.mjs';

const crm = join(templatesDir, 'crm');
const targets = targetsOf(crm);
const { concepts } = readIntake(crm);
const TYPES = ['company', 'contact', 'deal', 'interaction', 'lead', 'note', 'task'];

/** `[type, field, concepts]` for every field of the bindings. */
const bindings = Object.entries(concepts.types).flatMap(([type, fields]) =>
  Object.entries(fields).map(([field, list]) => [type, field, list] as const),
);
const typeOf = (key: string, all: readonly TargetType[] = targets): TargetType => {
  const type = all.find((t) => t.key === key);
  if (!type) throw new Error(`no record type ${key}`);
  return type;
};
const fieldOf = (type: string, key: string, all?: readonly TargetType[]) =>
  typeOf(type, all).fields.find((f) => f.key === key);

const scratch = mkdtempSync(join(tmpdir(), 'template-intake-'));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

/** A copy of the template of its own, with these files of `intake/` and no others. */
function folderWith(name: string, files: Record<string, unknown>): string {
  const folder = join(scratch, name);
  cpSync(join(crm, 'template.json'), join(folder, 'template.json'));
  cpSync(join(crm, 'objects'), join(folder, 'objects'), { recursive: true });
  mkdirSync(join(folder, 'intake'));
  for (const [file, content] of Object.entries(files)) {
    if (file.startsWith('profiles/'))
      mkdirSync(join(folder, 'intake', 'profiles'), { recursive: true });
    const text = typeof content === 'string' ? content : JSON.stringify(content);
    writeFileSync(join(folder, 'intake', file), text);
  }
  return folder;
}
const GOOD = { version: 1, types: { company: { name: ['organisation.name'] } } };
const profile = (id: string) => ({
  id,
  version: 1,
  system: { name: 'Made up', kind: 'sheet' },
  tables: [{ id: 'staff', recognise: { required: [['name']] }, leaveOut: true, reason: 'Users' }],
});

describe('the bindings of the CRM template', () => {
  it('concepts: every concept is in the dictionaries of both languages', () => {
    for (const language of ['en', 'sv']) {
      const known = loadDictionary([language]);
      const unknown = bindings.flatMap(([, , list]) => list.filter((c) => !known[c]?.length));
      expect(unknown, language).toEqual([]);
    }
  });

  it('concepts: every type and field is in the template and writable', () => {
    const wrong = bindings.filter(([type, field]) => fieldOf(type, field)?.writable !== true);
    expect(wrong).toEqual([]);
  });

  it('concepts: a concept stands at most once in a type', () => {
    for (const [type, fields] of Object.entries(concepts.types)) {
      const all = Object.values(fields).flat();
      expect(all, type).toEqual([...new Set(all)]);
    }
  });

  it('concepts: exactly the seven types that take imports', () => {
    expect(Object.keys(concepts.types).sort()).toEqual(TYPES);
  });
});

describe('the loader', () => {
  it('loader: targets have labels, options, the key of the type referred to and what is writable', () => {
    expect(typeOf('company').labels).toEqual(['Company']);
    expect(fieldOf('deal', 'stage')).toMatchObject({
      labels: ['Stage'],
      type: 'choice',
      required: true,
      writable: true,
      indexed: true,
    });
    expect(fieldOf('deal', 'stage')?.options).toContainEqual({ id: 'won', labels: ['Won'] });
    expect(fieldOf('contact', 'company')).toMatchObject({
      type: 'reference',
      required: false,
      indexed: false,
      referenceTo: 'company',
    });
    expect(fieldOf('contact', 'email')).not.toHaveProperty('options');
    expect(fieldOf('contact', 'email')).not.toHaveProperty('referenceTo');
    // numbered, computed and stored, computed
    expect(fieldOf('quote', 'number')?.writable).toBe(false);
    expect(fieldOf('quote', 'total')?.writable).toBe(false);
    expect(fieldOf('quote_line', 'amount')?.writable).toBe(false);
  });

  it('loader: a required field with a default is not asked of an import', () => {
    const { objects } = readTemplate(crm).doc as {
      objects: { id: string; kind: string; key: string; body: Record<string, unknown> }[];
    };
    const bodyOf = (type: string, key: string) => {
      const typeId = objects.find((o) => o.kind === 'record_type' && o.key === type)?.id;
      return objects.find((o) => o.key === key && o.body.typeId === typeId)?.body;
    };
    // The store refuses neither: it gives a lead without a status `new`.
    expect(bodyOf('lead', 'status')).toMatchObject({
      required: true,
      defaultValue: { formula: '"new"' },
    });
    expect(fieldOf('lead', 'status')).toMatchObject({ required: false, writable: true });
    // Without a default the import has to bring it.
    expect(bodyOf('deal', 'stage')).toMatchObject({ required: true });
    expect(bodyOf('deal', 'stage')).not.toHaveProperty('defaultValue');
    expect(fieldOf('deal', 'stage')?.required).toBe(true);
    expect(fieldOf('lead', 'name')?.required).toBe(true);
  });

  it('loader: labels come in every language, each once', () => {
    const folder = folderWith('languages', { 'concepts.json': GOOD });
    const file = join(folder, 'objects', 'company.json');
    const company = JSON.parse(readFileSync(file, 'utf8'));
    for (const { key, body } of company.objects) {
      if (key === 'company') body.name.sv = 'Företag';
      if (key === 'phone') body.name.sv = 'Telefon';
      if (key === 'email') body.name.sv = 'Email';
      if (key === 'industry') body.options[0].label.sv = 'Teknik';
    }
    writeFileSync(file, JSON.stringify(company));
    const all = targetsOf(folder);
    expect(typeOf('company', all).labels).toEqual(['Company', 'Företag']);
    expect(fieldOf('company', 'phone', all)?.labels).toEqual(['Phone', 'Telefon']);
    expect(fieldOf('company', 'email', all)?.labels).toEqual(['Email']);
    expect(fieldOf('company', 'industry', all)?.options?.[0]?.labels).toEqual([
      'Technology',
      'Teknik',
    ]);
  });

  it('loader: every type and field of the template is a target; no field type is left out', () => {
    const { objects } = readTemplate(crm).doc as {
      objects: {
        id: string;
        kind: string;
        key: string;
        body: { typeId?: string; type?: string };
      }[];
    };
    const types = objects.filter((o) => o.kind === 'record_type');
    expect(targets.map((t) => t.key).sort()).toEqual(types.map((t) => t.key).sort());
    const leftOut = types.flatMap((type) =>
      objects
        .filter((o) => o.kind === 'field' && o.body.typeId === type.id)
        .filter((o) => !fieldOf(type.key, o.key))
        .map((o) => `${type.key}.${o.key}: ${o.body.type}`),
    );
    expect(leftOut).toEqual([]);
  });

  it('loader: the bindings arrive in the concepts of the fields, and only there', () => {
    const arrived = targets.flatMap((type) =>
      type.fields.flatMap((f) => (f.concepts ? [[type.key, f.key, f.concepts]] : [])),
    );
    expect(arrived).toHaveLength(bindings.length);
    expect(arrived).toEqual(expect.arrayContaining(bindings.map((b) => [...b])));
    expect(fieldOf('lead', 'channels')).not.toHaveProperty('concepts');
  });

  it('loader: a broken bindings file is refused by file and path', () => {
    const cases: [name: string, content: unknown, says: string][] = [
      ['syntax', '{ "version": 1,', ''],
      ['list', [], 'the file: not an object'],
      ['version', { ...GOOD, version: 2 }, 'version: not 1'],
      ['member', { ...GOOD, note: 'x' }, 'note: an unknown member'],
      ['types', { version: 1 }, 'types: not an object'],
      ['type', { version: 1, types: { company: ['name'] } }, 'types.company: not an object'],
      [
        'field',
        { version: 1, types: { company: { name: 'organisation.name' } } },
        'types.company.name: not a list of at least one concept',
      ],
      [
        'empty',
        { version: 1, types: { company: { name: [] } } },
        'types.company.name: not a list of at least one concept',
      ],
      [
        'concept',
        { version: 1, types: { company: { name: ['organisation.name', 3] } } },
        'types.company.name.1: not a text',
      ],
    ];
    for (const [name, content, says] of cases) {
      const folder = folderWith(`bindings-${name}`, { 'concepts.json': content });
      const start = `${join(folder, 'intake', 'concepts.json')}: ${says}`;
      expect(() => readIntake(folder), name).toThrow(start);
      expect(() => targetsOf(folder), name).toThrow(start);
    }
    const none = folderWith('bindings-none', {});
    expect(() => readIntake(none)).toThrow(join(none, 'intake', 'concepts.json'));
  });

  it('loader: a broken profile is refused by file and path', () => {
    const cases: [name: string, content: unknown, says: string][] = [
      ['syntax', '{', ''],
      ['version', { ...profile('one'), version: 2 }, 'version: '],
      ['tables', { ...profile('one'), tables: [{ id: 'staff' }] }, 'tables.0.'],
      ['name', profile('two'), 'id: two is not the name of the file'],
    ];
    for (const [name, content, says] of cases) {
      const files = { 'concepts.json': GOOD, 'profiles/one.json': content };
      const folder = folderWith(`profile-${name}`, files);
      const start = `${join(folder, 'intake', 'profiles', 'one.json')}: ${says}`;
      expect(() => readIntake(folder), name).toThrow(start);
    }
  });

  it('loader: profiles come sorted by id, and files it does not know are left alone', () => {
    const folder = folderWith('profiles', {
      'concepts.json': GOOD,
      'setup.json': 'not JSON',
      'README.md': '#',
      'profiles/a-b.json': profile('a-b'), // before a.json by file name, after it by id
      'profiles/a.json': profile('a'),
      'profiles/README.md': '#',
    });
    expect(readIntake(folder).profiles.map(({ id }) => id)).toEqual(['a', 'a-b']);
  });

  it('loader: a template without a folder of profiles has none', () => {
    const folder = folderWith('no-profiles', { 'concepts.json': GOOD });
    expect(readIntake(folder)).toEqual({ concepts: GOOD, profiles: [] });
  });
});

/** Header, kind of its cells, the field a person would choose (`null`: a new field or none). */
type Header = [header: string, kind: ColumnKind, field: string | null];

const columns = (headers: readonly Header[]): ColumnProfile[] =>
  headers.map(([name, kind], index) => ({
    index,
    name,
    filled: 100,
    distinct: kind === 'choice' || kind === 'multiChoice' ? 5 : 100,
    kind,
    confidence: 1,
    examples: [],
  }));

/** What the rules choose with the dictionaries of both languages, written like the expectation. */
function chosen(type: string, headers: readonly Header[]): Header[] {
  const matches = matchHeaders(columns(headers), typeOf(type), loadDictionary(['en', 'sv']));
  return headers.map(([header, kind], c) => [header, kind, matches[c]?.fieldKey ?? null]);
}

const ENGLISH: Record<string, Header[]> = {
  company: [
    ['Record ID', 'identifier', null],
    ['Company name', 'text', 'name'],
    ['Web address', 'url', 'website'],
    ['Phone number', 'phone', 'phone'],
    ['E-mail address', 'email', 'email'],
    ['Business sector', 'choice', 'industry'],
    ['Number of employees', 'choice', 'size'],
    ['Street address', 'text', 'address'],
    ['City', 'text', null],
    ['Account manager email', 'email', 'owner'],
  ],
  contact: [
    ['Given name', 'text', 'first_name'],
    ['Surname', 'text', 'last_name'],
    ['Work email', 'email', 'email'],
    ['Telephone', 'phone', 'phone'],
    ['Mobile', 'phone', null],
    ['Position', 'text', 'job_title'],
    ['Organization', 'text', 'company'],
    ['Contact owner', 'email', 'owner'],
    ['Labels', 'multiChoice', 'tags'],
    ['Last activity date', 'dateTime', 'last_contacted'],
  ],
  deal: [
    ['Deal name', 'text', 'name'],
    ['Account name', 'text', 'company'],
    ['Primary contact', 'text', 'contact'],
    ['Deal value', 'money', 'amount'],
    ['Currency', 'choice', null],
    ['Deal stage', 'choice', 'stage'],
    ['Deal status', 'choice', null],
    ['Close date', 'date', 'expected_close'],
    ['Win probability', 'number', 'probability'],
    ['Deal owner', 'email', 'owner'],
    ['Details', 'longText', 'description'],
    ['Notes', 'longText', null],
  ],
  lead: [
    ['Full name', 'text', 'name'],
    ['Email address', 'email', 'email'],
    ['Phone no', 'phone', 'phone'],
    ['Lead source', 'choice', null],
    ['Last contacted', 'dateTime', null],
    ['Lead owner', 'email', 'assignee'],
  ],
  interaction: [
    ['Activity type', 'choice', 'kind'],
    ['Topic', 'text', 'subject'],
    ['Start date', 'dateTime', 'happened_at'],
    ['End date', 'dateTime', 'ends_at'],
    ['Direction', 'choice', 'direction'],
    ['Comments', 'longText', 'body'],
    ['Company name', 'text', 'company'],
    ['Contact name', 'text', 'contact'],
    ['Deal name', 'text', 'deal'],
  ],
  note: [
    ['Note', 'longText', 'body'],
    ['Created at', 'dateTime', null],
    ['Owner email', 'email', 'author'],
    ['Company name', 'text', 'company'],
    ['Contact person', 'text', 'contact'],
    ['Opportunity', 'text', 'deal'],
  ],
  task: [
    ['Subject', 'text', 'title'],
    ['Due date', 'date', 'due'],
    ['Done', 'boolean', 'done'],
    ['Assigned to', 'email', 'assignee'],
    ['Task priority', 'choice', 'priority'],
    ['Deal', 'text', 'deal'],
    ['Contact name', 'text', 'contact'],
  ],
};

const SWEDISH: Record<string, Header[]> = {
  company: [
    ['Företagsnamn', 'text', 'name'],
    ['Organisationsnummer', 'identifier', null],
    ['Hemsida', 'url', 'website'],
    ['Växel', 'phone', 'phone'],
    ['E-post', 'email', 'email'],
    ['Bransch', 'choice', 'industry'],
    ['Antal anställda', 'choice', 'size'],
    ['Adress', 'text', 'address'],
    ['Postnummer', 'identifier', null],
    ['Ort', 'text', null],
    ['Kundansvarig', 'email', 'owner'],
  ],
  contact: [
    ['Förnamn', 'text', 'first_name'],
    ['Efternamn', 'text', 'last_name'],
    ['E-postadress', 'email', 'email'],
    ['Telefon', 'phone', 'phone'],
    ['Mobil', 'phone', null],
    ['Befattning', 'text', 'job_title'],
    ['Företag', 'text', 'company'],
    ['Ansvarig', 'email', 'owner'],
    ['Taggar', 'multiChoice', 'tags'],
    ['Senaste kontakt', 'date', 'last_contacted'],
  ],
  deal: [
    ['Affär', 'text', 'name'],
    ['Företag', 'text', 'company'],
    ['Kontaktperson', 'text', 'contact'],
    ['Belopp', 'money', 'amount'],
    ['Fas', 'choice', 'stage'],
    ['Status', 'choice', null],
    ['Förväntat avslut', 'date', 'expected_close'],
    ['Sannolikhet', 'number', 'probability'],
    ['Säljare', 'email', 'owner'],
    ['Beskrivning', 'longText', 'description'],
    ['Anteckningar', 'longText', null],
  ],
  lead: [
    ['Namn', 'text', 'name'],
    ['Mejl', 'email', 'email'],
    ['Telefonnummer', 'phone', 'phone'],
    ['Källa', 'choice', null],
    ['Handläggare', 'email', 'assignee'],
  ],
  interaction: [
    ['Aktivitetstyp', 'choice', 'kind'],
    ['Ämne', 'text', 'subject'],
    ['Startdatum', 'dateTime', 'happened_at'],
    ['Slutdatum', 'dateTime', 'ends_at'],
    ['Anteckningar', 'longText', 'body'],
    ['Företag', 'text', 'company'],
    ['Kontakt', 'text', 'contact'],
    ['Affär', 'text', 'deal'],
  ],
  note: [
    ['Anteckning', 'longText', 'body'],
    ['Skapad', 'dateTime', null],
    ['Ansvarig', 'email', 'author'],
    ['Företag', 'text', 'company'],
    ['Kontaktperson', 'text', 'contact'],
    ['Affär', 'text', 'deal'],
  ],
  task: [
    ['Rubrik', 'text', 'title'],
    ['Förfallodatum', 'date', 'due'],
    ['Tilldelad till', 'email', 'assignee'],
    ['Prioritet', 'choice', 'priority'],
    ['Affär', 'text', null], // `Namn` is the same concept, and means the task itself
    ['Kontaktperson', 'text', 'contact'],
  ],
};

describe('the fields the rules of @erp/intake choose', () => {
  it('headers: plain English headers get the fields a person would choose', () => {
    expect(Object.keys(ENGLISH).sort()).toEqual(TYPES);
    for (const [type, headers] of Object.entries(ENGLISH)) {
      expect(chosen(type, headers), type).toEqual(headers);
    }
  });

  it('headers: plain Swedish headers get the fields a person would choose', () => {
    expect(Object.keys(SWEDISH).sort()).toEqual(TYPES);
    for (const [type, headers] of Object.entries(SWEDISH)) {
      expect(chosen(type, headers), type).toEqual(headers);
    }
  });
});
