// The rules of the WhatsApp templates without React (TUI17, QU17.14).
import { describe, expect, it } from 'vitest';
import {
  chosenTemplate,
  fillTemplate,
  languageName,
  paramKeys,
  searchTemplates,
  type TemplateOption,
  templateId,
  templateToSend,
  VALUE_MAX,
  valueFor,
  valueProblem,
} from '../../src/blocks/inboxConversation/template-model.ts';

const template = (
  name: string,
  keys: string[] = [],
  over: Partial<TemplateOption> = {},
): TemplateOption => ({
  name,
  language: 'en_US',
  body: keys.map((key) => `{{${key}}}`).join(' and '),
  positional: keys.length > 0 && keys.every((key) => /^\d+$/.test(key)),
  params: keys.map((key) => ({ key })),
  ...over,
});

describe('the list', () => {
  const all = [template('order_update'), template('Welcome'), template('order_late')];

  it('is searched by name, whatever the case and with spaces for underscores', () => {
    const names = (query: string) => searchTemplates(all, query).map((t) => t.name);
    expect(names('')).toEqual(['order_update', 'Welcome', 'order_late']);
    expect(names('  ORDER ')).toEqual(['order_update', 'order_late']);
    expect(names('order up')).toEqual(['order_update']);
    expect(names('der_la')).toEqual(['order_late']);
    expect(names('en_US')).toEqual([]);
  });

  it('knows the chosen one by name and language', () => {
    const two = [template('a'), template('a', [], { language: 'fr' })];
    expect(chosenTemplate(two, { name: 'a', language: 'fr', values: {} })).toBe(two[1]);
    expect(chosenTemplate(two, { name: 'a', language: 'de', values: {} })).toBe(null);
    expect(chosenTemplate(two, null)).toBe(null);
    expect(templateId(two[0] as TemplateOption)).not.toBe(templateId(two[1] as TemplateOption));
  });

  it('names a language in the member’s own, and keeps a code it cannot read', () => {
    expect(languageName('fr', 'en')).toBe('French');
    expect(languageName('en_US', 'en')).toBe('American English');
    expect(languageName('de', 'fr')).toBe('allemand');
    expect(languageName('not a code', 'en')).toBe('not a code');
  });
});

describe('a value', () => {
  it('is named for what is wrong with it', () => {
    expect(valueProblem('Ada')).toBe(null);
    expect(valueProblem('two  spaces, or    four')).toBe(null);
    expect(valueProblem('')).toBe('valueRequired');
    expect(valueProblem('  \n ')).toBe('valueRequired');
    for (const broken of ['a\nb', 'a\rb', 'a\tb', 'a\u2028b', 'a     b']) {
      expect(valueProblem(broken)).toBe('valueLines');
    }
    // What stands at the ends is not sent, so it is not held against the value.
    expect(valueProblem('a\n')).toBe(null);
    expect(valueProblem('x'.repeat(VALUE_MAX))).toBe(null);
    expect(valueProblem(` ${'x'.repeat(VALUE_MAX)} `)).toBe(null);
    // The server makes one space of several and counts then.
    expect(valueProblem(`a  ${'x'.repeat(VALUE_MAX - 2)}`)).toBe(null);
    expect(valueProblem('x'.repeat(VALUE_MAX + 1))).toBe('valueTooLong');
  });

  it('is only what was typed, also for a name an object has', () => {
    expect(valueFor({}, 'constructor')).toBe('');
    expect(valueFor({ constructor: 'x' }, 'constructor')).toBe('x');
  });
});

describe('the filled text', () => {
  it('puts each value at its places and leaves an empty one as its place holder', () => {
    const body = 'Hi {{name}},\n{{ name }}: {{when}} $& {{other}}';
    expect(fillTemplate(body, { name: ' Ada  L ', when: '$1' })).toBe(
      'Hi Ada L,\nAda L: $1 $& {{other}}',
    );
    expect(fillTemplate(body, { name: ' ' })).toBe(body);
  });
});

describe('what is sent', () => {
  const late = template('order_late', ['1', '2'], { body: 'Order {{2}} is late, {{1}}.' });

  it('is a list in number order for positions, whatever their order in the text', () => {
    const values = { '2': 'A-7', '1': ' Ada ' };
    expect(templateToSend(late, values)).toEqual({
      name: 'order_late',
      language: 'en_US',
      params: ['Ada', 'A-7'],
      preview: 'Order A-7 is late, Ada.',
    });
    const many = template('t', ['10', '2', '1'], { positional: true });
    expect(paramKeys(many)).toEqual(['1', '2', '10']);
  });

  it('is an object for names, also a name an object has', () => {
    const named = template('hello', ['first_name', 'constructor']);
    expect(templateToSend(named, { first_name: 'Ada', constructor: 'c' })?.params).toEqual({
      first_name: 'Ada',
      constructor: 'c',
    });
    expect(templateToSend(named, { first_name: 'Ada' })).toBe(null);
  });

  it('has no preview without a body, and nothing to fill without parameters', () => {
    expect(templateToSend(template('photo', [], { body: null }), {})).toEqual({
      name: 'photo',
      language: 'en_US',
      params: {},
      preview: null,
    });
  });

  it('is nothing while a value cannot be sent', () => {
    expect(templateToSend(late, { '1': 'Ada' })).toBe(null);
    expect(templateToSend(late, { '1': 'Ada', '2': 'a\nb' })).toBe(null);
  });
});
