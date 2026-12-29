// The inputs of an operation (`@erp/builder/operation-inputs`): the form to JSON and back, the
// component on its own as the imports page uses it, and that it brings no other file of the
// builder along.
import { readFileSync } from 'node:fs';
import {
  type FormValues,
  type InputField,
  inputOf,
  inputValues,
  OperationInputs,
  type OperationInputsProps,
} from '@erp/builder/operation-inputs';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { byLabel, click, type Mounted, mount, setValue } from '../forms/helpers.tsx';

const label = (name: string) => `connectors:http.operations.request.${name}`;
const fields: InputField[] = [
  { name: 'path', type: 'text', labelKey: label('path'), max: 20, pattern: '/[a-z/]*' },
  { name: 'method', type: 'choice', labelKey: label('method'), options: ['GET', 'header'] },
  {
    name: 'headers',
    type: 'json',
    labelKey: label('headers'),
    requiredWhen: { field: 'method', equals: 'header' },
  },
  { name: 'limit', type: 'number', labelKey: label('query'), max: 100 },
  { name: 'home', type: 'url', labelKey: 'connectors:http.settings.baseUrl' },
  { name: 'strict', type: 'boolean', labelKey: label('body') },
];

let view: Mounted | undefined;
afterEach(() => {
  view?.unmount();
  view = undefined;
});

describe('inputOf and inputValues', () => {
  it('leave out what nobody filled in, a boolean too', () => {
    expect(inputOf(fields, inputValues(fields, {}))).toEqual({ input: {}, errors: {} });
  });

  it('read each kind of field, and give it back', () => {
    const input = {
      path: '/a',
      method: 'GET',
      headers: { a: [1] },
      limit: 5,
      home: 'https://a.example',
      strict: false,
    };
    const values = inputValues(fields, input);
    expect(values).toEqual({
      path: '/a',
      method: 'GET',
      headers: JSON.stringify({ a: [1] }, null, 2),
      limit: '5',
      home: 'https://a.example',
      strict: false,
    });
    expect(inputOf(fields, values)).toEqual({ input, errors: {} });
  });

  it('keep the stored value of an untouched field and the members no field stands for', () => {
    const stored = { path: '  /A ', limit: '{{param:n}}', method: 'PUT', extra: { a: null } };
    const values = inputValues(fields, stored);
    expect(inputOf(fields, values, { stored })).toEqual({ input: stored, errors: {} });
    const { input } = inputOf(fields, { ...values, path: '', method: 'GET' }, { stored });
    expect(input).toEqual({ limit: '{{param:n}}', method: 'GET', extra: { a: null } });
  });

  it('name each field that cannot be read or that the server would refuse', () => {
    const values: FormValues = {
      path: 'x',
      method: 'header',
      limit: 'many',
      home: 'no address',
    };
    expect(inputOf(fields, values).errors).toEqual({
      path: 'pattern',
      headers: 'required',
      limit: 'invalid',
      home: 'invalid_url',
    });
    expect(
      inputOf(fields, { path: `/${'a'.repeat(20)}`, method: 'PUT', headers: '{', limit: '101' })
        .errors,
    ).toEqual({ path: 'too_long', method: 'choice', headers: 'invalid_json', limit: 'too_big' });
  });

  it('take a web address only as the server does', () => {
    for (const home of ['http://a.example', 'https://u:p@a.example', 'https://a.example/?q=1']) {
      expect(inputOf(fields, { home }).errors, home).toEqual({ home: 'invalid_url' });
    }
    expect(inputOf(fields, { home: 'https://a.example/x' }).errors).toEqual({});
  });

  it('judge the form of a text with a parameter only where there are parameters', () => {
    const values = { path: 'x{{param:a}}' };
    expect(inputOf(fields, values).errors).toEqual({ path: 'pattern' });
    expect(inputOf(fields, values, { params: true }).errors).toEqual({});
  });
});

describe('OperationInputs', () => {
  function Form(props: Pick<OperationInputsProps, 'issues' | 'params'>) {
    const [value, setValue] = useState<FormValues>({ path: '/a' });
    return (
      <>
        <OperationInputs fields={fields} value={value} onChange={setValue} {...props} />
        <output>{JSON.stringify(value)}</output>
      </>
    );
  }
  async function draw(props: Pick<OperationInputsProps, 'issues' | 'params'> = {}) {
    view = mount();
    await view.render(<Form {...props} />);
    return view.host;
  }

  it('draws each kind of field and says nothing of parameters without them', async () => {
    const host = await draw();
    expect(
      [...host.querySelectorAll('[data-input]')].map((p) => (p as HTMLElement).dataset.input),
    ).toEqual(fields.map((f) => f.name));
    expect(host.querySelector('[data-slot="insert-parameter"]')).toBeNull();
    expect(host.textContent).not.toContain('Insert parameter');
    await setValue(host.querySelector('[data-input="method"] select'), 'header');
    // Required while the other field holds the value it names.
    const headers = host.querySelector('[data-input="headers"] textarea');
    expect(headers?.getAttribute('aria-required')).toBe('true');
    await click(host.querySelector('[data-input="strict"] button'));
    expect(JSON.parse(host.querySelector('output')?.textContent ?? '')).toEqual({
      path: '/a',
      method: 'header',
      strict: true,
    });
  });

  it('shows an issue at its field, one it does not know with a general text', async () => {
    const host = await draw({
      issues: { path: { code: 'param_unknown', names: ['a', 'b'] }, limit: 'some_code' },
    });
    const path = byLabel(host, 'Path');
    const error = host.querySelector(`[id="${path?.getAttribute('aria-describedby')}"]`);
    expect(error?.textContent).toContain('There is no parameter "a", "b".');
    expect(host.querySelector('[data-input="limit"]')?.textContent).toContain(
      'This value is not valid.',
    );
    expect(host.textContent).not.toContain('some_code');
  });
});

describe('the entry @erp/builder/operation-inputs', () => {
  const read = (path: string) => readFileSync(path, 'utf8');
  /** Everything a file imports or exports from, dynamic imports included. */
  const importsOf = (code: string) =>
    [...code.matchAll(/(?:\bfrom|\bimport)\s*\(?\s*'([^']+)'/g)].map((m) => m[1]);

  it('imports only the catalog, the parts, the rules of the configuration and React', () => {
    const { exports } = JSON.parse(read('packages/builder/package.json'));
    const file = exports['./operation-inputs'] as string;
    const imports = importsOf(read(`packages/builder/${file}`));
    expect([...new Set(imports)].sort()).toEqual(['@erp/config', '@erp/i18n', '@erp/ui', 'react']);
  });

  it('holds the one copy of the rules the connections page uses', () => {
    const page = read('apps/client/src/views/settings/connections.tsx');
    expect(importsOf(page)).toContain('@erp/builder/operation-inputs');
    expect(page).not.toMatch(/function (emptyValues|settingsFromForm)/);
    expect(page).not.toContain('JSON.parse');
  });
});
